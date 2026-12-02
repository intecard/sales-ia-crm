create function public.crm_sales_pipeline_diagnostics()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'contacts_today', count(distinct contact_key) filter(where kind='inbound' and created_at >= (date_trunc('day', now() at time zone 'America/Santo_Domingo') at time zone 'America/Santo_Domingo')),
    'contacts_7d', count(distinct contact_key) filter(where kind='inbound' and created_at >= now() - interval '7 days'),
    'contacts_30d', count(distinct contact_key) filter(where kind='inbound'),
    'replies_30d', count(*) filter(where kind='reply'),
    'payments_30d', (select count(*) from public.crm_sales_payments where verified_at >= now() - interval '30 days'),
    'old_without_consent', (
      select count(*) from public.crm_sales_opportunities
      where control='auto' and stage not in ('won','payment_review')
        and follow_up_at <= now() and last_inbound_at <= now() - interval '23 hours'
        and coalesce(profile->>'followUpConsent','') = ''
        and (coalesce(profile->>'phone','') <> '' or coalesce(profile->>'whatsappUserId','') <> '')
    )
  )
  from public.crm_sales_events
  where kind in ('inbound','reply') and created_at >= now() - interval '30 days';
$$;
revoke all on function public.crm_sales_pipeline_diagnostics() from public, anon, authenticated;
grant execute on function public.crm_sales_pipeline_diagnostics() to service_role;
