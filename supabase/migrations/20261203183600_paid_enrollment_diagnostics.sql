-- Dashboard only: one bank payment per contact; campus provisioning is separate from first login.
create or replace function public.crm_sales_pipeline_diagnostics()
returns jsonb language sql stable security invoker set search_path='' as $$
  with local_day as (
    select date_trunc('day', now() at time zone 'America/Santo_Domingo')
      at time zone 'America/Santo_Domingo' as start_at,
      (date_trunc('day', now() at time zone 'America/Santo_Domingo') - interval '6 days')
        at time zone 'America/Santo_Domingo' as week_start_at,
      (date_trunc('day', now() at time zone 'America/Santo_Domingo') + interval '1 day')
        at time zone 'America/Santo_Domingo' as tomorrow_at
  ), tam as (
    select contact_key, stage
    from public.crm_sales_opportunities
    where lower(trim(coalesce(profile->>'course',''))) in (
      'técnico en oficial de autorizaciones médicas',
      'técnico u oficial de autorizaciones médicas',
      'técnico/oficial de autorizaciones médicas',
      'técnico en autorizaciones médicas'
    )
  )
  select jsonb_build_object(
    'contacts_today', count(distinct e.contact_key) filter(where e.kind='inbound' and e.created_at >= day.start_at),
    'contacts_7d', count(distinct e.contact_key) filter(where e.kind='inbound' and e.created_at >= now() - interval '7 days'),
    'contacts_30d', count(distinct e.contact_key) filter(where e.kind='inbound'),
    'replies_30d', count(*) filter(where e.kind='reply'),
    'payments_30d', (select count(*) from public.crm_sales_payments where verified_at >= now() - interval '30 days'),
    'verified_bank_payments_7d', (
      select count(*) from public.crm_sales_payments p, local_day d
      where p.verified_at >= d.week_start_at and p.verified_at < d.tomorrow_at
    ),
    'paid_without_campus_access', (
      select count(*) from public.crm_sales_payments p
      left join public.crm_student_enrollments s on s.payment_id = p.id
      where s.campus_status is distinct from 'active'
         or nullif(s.campus_uid, '') is null or nullif(s.campus_course_id, '') is null
    ),
    'paid_with_campus_access_7d', (
      select count(*) from public.crm_sales_payments p
      join public.crm_student_enrollments s on s.payment_id = p.id
      cross join local_day d
      where p.verified_at >= d.week_start_at and p.verified_at < d.tomorrow_at
        and s.campus_status = 'active' and nullif(s.campus_uid, '') is not null
        and nullif(s.campus_course_id, '') is not null
    ),
    'old_without_consent', (
      select count(*) from public.crm_sales_opportunities
      where control='auto' and stage not in ('won','payment_review')
        and follow_up_at <= now() and last_inbound_at <= now() - interval '23 hours'
        and coalesce(profile->>'followUpConsent','') = ''
        and (coalesce(profile->>'phone','') <> '' or coalesce(profile->>'whatsappUserId','') <> '')
    ),
    'tam_contacts_today', count(distinct e.contact_key) filter(
      where e.kind='inbound' and e.created_at >= day.start_at and t.contact_key is not null
    ),
    'tam_paid_today', (select count(distinct p.contact_key)
      from public.crm_sales_payments p join tam on tam.contact_key=p.contact_key
      cross join local_day d where p.verified_at >= d.start_at
        and p.verified_at < d.tomorrow_at
    ),
    'tam_payment_pending', (select count(*) from tam where stage='payment_pending'),
    'tam_payment_review', (select count(*) from tam where stage='payment_review')
  )
  from public.crm_sales_events e left join tam t on e.contact_key=t.contact_key cross join local_day day
  where e.kind in ('inbound','reply') and e.created_at >= now() - interval '30 days';
$$;
revoke all on function public.crm_sales_pipeline_diagnostics() from public, anon, authenticated;
grant execute on function public.crm_sales_pipeline_diagnostics() to service_role;
