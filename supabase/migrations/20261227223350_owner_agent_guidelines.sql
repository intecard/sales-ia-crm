create table public.crm_owner_agent_guidelines (
  id uuid primary key,
  organization_id text not null check (organization_id = 'org_inteca_main'),
  agent_id text not null check (agent_id ~ '^agent_[a-z0-9_]{1,60}$'),
  short_id text generated always as (left(id::text, 8)) stored,
  guideline text not null check (char_length(btrim(guideline)) between 3 and 1200),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index crm_owner_agent_guidelines_active
  on public.crm_owner_agent_guidelines (organization_id, agent_id, created_at desc, id)
  where active;
create index crm_owner_agent_guidelines_lookup
  on public.crm_owner_agent_guidelines (organization_id, agent_id, short_id);
alter table public.crm_owner_agent_guidelines enable row level security;
revoke all on table public.crm_owner_agent_guidelines from public, anon, authenticated, service_role;
grant select, insert, update (active) on table public.crm_owner_agent_guidelines to service_role;
