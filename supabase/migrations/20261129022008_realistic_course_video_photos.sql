-- The same local workstation serves flyers and automatic videos. The old RPC
-- stays available to the previous Render process during a deployment or rollback.
create function public.crm_claim_native_course_photo(p_hash text,p_include_video boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  target record;
  lease public.crm_flyer_engine_jobs;
begin
  perform 1 from public.crm_flyer_engine_settings
    where id='inteca' and enabled and token_hash=p_hash for update;
  if not found then return '{"authorized":false}'::jsonb; end if;
  update public.crm_flyer_engine_settings set last_seen=now()
    where id='inteca' and (last_seen is null or last_seen<now()-interval '2 minutes');
  if exists(select 1 from public.crm_flyer_engine_jobs
       where state in ('rendering','uploading') and expires_at>now())
  then return '{"authorized":true}'::jsonb; end if;

  select j.payload,j.scheduled_at,j.payload->>'assetKey' asset_key,
    case when j.payload->>'kind'='flyer' then interval '2 hours' else interval '90 minutes' end as tolerance
    into target
  from public.crm_community_jobs j
  left join public.crm_flyer_engine_jobs f on f.asset_key=j.payload->>'assetKey'
  where exists(select 1 from public.crm_community_settings where id='inteca' and enabled)
    and j.state='queued' and j.organization_id='org_inteca_main'
    and j.payload->'creative'->>'version'='v8'
    and (
      (j.payload->>'kind'='flyer' and j.channel in ('facebook','instagram')
        and j.slot like 'v6:%:flyer:%:editorial-v8' and j.scheduled_at>=now()-interval '85 minutes')
      or (p_include_video and j.scheduled_at>=now()-interval '55 minutes' and (
        (j.payload->>'kind'='short' and j.channel in ('facebook','instagram')
          and j.slot like 'v6:%:short:%:autorender-20261029:editorial-v8')
        or (j.payload->>'kind'='promo_video' and j.channel='youtube'
          and j.slot like 'v6:%:promo_video:%:autorender-20261029:editorial-v8')
      ))
    )
    and j.payload->>'assetKey' ~ '^[a-f0-9]{32}$'
    and (j.media_url is null or j.media_url !~ '/(f2[a-f0-9]{30}[.]jpg|v2[a-f0-9]{30}[.]mp4)$')
    and j.scheduled_at between now()-interval '85 minutes' and now()+interval '42 hours'
    and (f.asset_key is null or (f.attempts<2 and (f.state='failed' or (f.state<>'ready' and f.expires_at<=now()))))
    and not exists (select 1 from public.crm_community_jobs other
      where other.payload->>'assetKey'=j.payload->>'assetKey' and other.media_url ~ '/(f2[a-f0-9]{30}[.]jpg|v2[a-f0-9]{30}[.]mp4)$')
  order by j.scheduled_at,j.id limit 1;
  if not found or target.scheduled_at>now()+interval '45 minutes' then
    update public.crm_flyer_engine_jobs set
      state='rendering', attempts=attempts+1, claim_token=gen_random_uuid(),
      expires_at=least(now()+interval '30 minutes',scheduled_at),
      fingerprint=null, error_code=null
    where asset_key=(
      select asset_key from public.crm_flyer_engine_jobs where studio_payload is not null
        and scheduled_at>now()+interval '10 minutes' and attempts<2
        and (state='queued' or state='failed' or (state='rendering' and expires_at<=now()))
      order by scheduled_at limit 1
    ) returning * into lease;
    if found then return jsonb_build_object('authorized',true,'payload',lease.studio_payload,
      'lease',lease.claim_token,'assetKey',lease.asset_key,'attempt',lease.attempts,'expiresAt',lease.expires_at,'studio',true);
    end if;
  end if;
  if target.asset_key is null then return '{"authorized":true}'::jsonb; end if;

  insert into public.crm_flyer_engine_jobs as f (asset_key,scheduled_at,state,claim_token,expires_at,attempts)
  values(target.asset_key,target.scheduled_at,'rendering',gen_random_uuid(),least(target.scheduled_at+target.tolerance,now()+interval '30 minutes'),1)
  on conflict (asset_key) do update set state='rendering',claim_token=excluded.claim_token,
     expires_at=excluded.expires_at,attempts=f.attempts+1, error_code=null, fingerprint=null,media_key=null,completed_at=null
  returning * into lease;
  return jsonb_build_object('authorized',true,'payload',target.payload,'lease',lease.claim_token,
    'assetKey',lease.asset_key,'attempt',lease.attempts,'expiresAt',lease.expires_at);
end;
$$;

revoke all on function public.crm_claim_native_course_photo(text,boolean) from public, anon, authenticated;
grant execute on function public.crm_claim_native_course_photo(text,boolean) to service_role;
