create table public.crm_inteca_course_campaigns (
  id text primary key check (id ~ '^[a-f0-9]{32}$'),
  organization_id text not null default 'org_inteca_main' check (organization_id='org_inteca_main'),
  course_title text not null check (char_length(btrim(course_title)) between 3 and 220),
  classes_start date not null,
  promote_from date not null,
  promote_until date not null,
  enroll_from date not null,
  enroll_until date not null,
  source text not null check (source in ('whatsapp','crm')),
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  check (promote_from <= enroll_from and enroll_from <= enroll_until and enroll_until <= promote_until and promote_until <= classes_start)
);
create unique index crm_inteca_course_campaign_one_current on public.crm_inteca_course_campaigns (organization_id) where is_current;
alter table public.crm_inteca_course_campaigns enable row level security;
revoke all on public.crm_inteca_course_campaigns from public, anon, authenticated, service_role;
grant select, insert, update (is_current) on public.crm_inteca_course_campaigns to service_role;

create function public.crm_set_inteca_course_campaign(
 p_id text, p_course text, p_classes date, p_promote_from date, p_promote_until date, p_enroll_from date, p_enroll_until date, p_source text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare campaign public.crm_inteca_course_campaigns;
begin
 perform pg_advisory_xact_lock(427116,1);
 if exists (select 1 from public.crm_inteca_course_campaigns where id=p_id) then
   select * into strict campaign from public.crm_inteca_course_campaigns where is_current;
   return to_jsonb(campaign);
 end if;
 if p_promote_until<timezone('America/Santo_Domingo',now())::date then raise exception 'CAMPAIGN_DATES'; end if;
 update public.crm_inteca_course_campaigns set is_current=false where is_current;
 insert into public.crm_inteca_course_campaigns (id,course_title,classes_start,promote_from,promote_until,enroll_from,enroll_until,source)
   values (p_id,p_course,p_classes,p_promote_from,p_promote_until,p_enroll_from,p_enroll_until,p_source)
   returning * into campaign;
 update public.crm_community_jobs
   set state=case when state='preparing' then 'blocked' else 'missed' end,
       last_error='CM_CAMPAIGN_SUPERSEDED',updated_at=now()
   where organization_id='org_inteca_main' and state in ('queued','preparing');
 update public.crm_community_calendar_state set last_planned_day=null,updated_at=now() where id='inteca';
 return to_jsonb(campaign);
end;
$$;

create function public.crm_community_roll_course_campaign(p_jobs jsonb,p_destinations jsonb,p_day text,p_catalog_hash text,p_campaign_id text)
returns integer language plpgsql security invoker set search_path='' as $$
declare campaign public.crm_inteca_course_campaigns;
begin
 perform pg_advisory_xact_lock(427116,1);
 select * into campaign from public.crm_inteca_course_campaigns where is_current;
 if campaign.id is distinct from p_campaign_id then raise exception 'CM_CAMPAIGN_CHANGED'; end if;
 if exists(select 1 from jsonb_array_elements(p_jobs) j where
   j->'payload'->'courseCampaign'->>'id' is distinct from p_campaign_id
   or (p_campaign_id is not null and (
     j->'payload'->>'courseTitle' is distinct from campaign.course_title
     or j->'payload'->'courseCampaign'->>'classes_start' is distinct from campaign.classes_start::text
     or j->'payload'->'courseCampaign'->>'enroll_from' is distinct from campaign.enroll_from::text
     or j->'payload'->'courseCampaign'->>'enroll_until' is distinct from campaign.enroll_until::text
     or timezone('America/Santo_Domingo',(j->>'scheduled_at')::timestamptz)::date not between campaign.promote_from and campaign.promote_until
   ))
 ) then raise exception 'CM_CAMPAIGN_MISMATCH'; end if;
 return public.crm_community_roll_plan_v8(p_jobs,p_destinations,p_day,p_catalog_hash);
end;
$$;
revoke all on function public.crm_set_inteca_course_campaign(text,text,date,date,date,date,date,text),
 public.crm_community_roll_course_campaign(jsonb,jsonb,text,text,text) from public, anon, authenticated;
grant execute on function public.crm_set_inteca_course_campaign(text,text,date,date,date,date,date,text),
 public.crm_community_roll_course_campaign(jsonb,jsonb,text,text,text) to service_role;

create function public.crm_enforce_course_campaign_job() returns trigger
language plpgsql security invoker set search_path='' as $$
declare campaign public.crm_inteca_course_campaigns;
begin
 if new.organization_id<>'org_inteca_main' or new.state not in ('queued','preparing','executing') then return new; end if;
 if tg_op='UPDATE' then
   if new.state=old.state then return new; end if;
 end if;
 select * into campaign from public.crm_inteca_course_campaigns where is_current;
 if campaign.id is distinct from new.payload->'courseCampaign'->>'id'
   or (campaign.id is not null and
       (new.payload->>'courseTitle' is distinct from campaign.course_title
        or timezone('America/Santo_Domingo',new.scheduled_at)::date not between campaign.promote_from and campaign.promote_until
        or (new.state in ('preparing','executing') and
            timezone('America/Santo_Domingo',now())::date not between campaign.promote_from and campaign.promote_until)))
 then raise exception 'CM_CAMPAIGN_MISMATCH'; end if;
 return new;
end;
$$;
revoke all on function public.crm_enforce_course_campaign_job() from public, anon, authenticated;
grant execute on function public.crm_enforce_course_campaign_job() to service_role;
create trigger crm_community_campaign_scope before insert or update on public.crm_community_jobs
 for each row execute function public.crm_enforce_course_campaign_job();
