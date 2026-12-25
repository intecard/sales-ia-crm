begin;
create table if not exists public.crm_whatsapp_groups (
  code text primary key check (code ~ '^[0-9a-f]{8}$'),
  subject text not null unique check (char_length(subject) between 3 and 128),
  topic text not null check (char_length(topic) between 3 and 100),
  state text not null default 'creating' check (state in ('creating','uncertain','ready','failed','deleted')),
  meta_group_id text unique,
  invite_link text,
  owner_joined boolean not null default false,
  owner_invite_claimed boolean not null default false,
  owner_requested_at timestamptz not null default now(),
  owner_presence_at timestamptz,
  last_message_at timestamptz,
  check (state <> 'ready' or (meta_group_id is not null and invite_link is not null))
);

create table if not exists public.crm_whatsapp_group_consents (
  group_code text not null references public.crm_whatsapp_groups(code) on delete cascade,
  recipient text not null check (char_length(recipient) between 6 and 135),
  state text not null default 'invited' check (state in ('invited','approving','joined','left')),
  requested_at timestamptz not null default now(),
  primary key (group_code,recipient)
);

create table if not exists public.crm_whatsapp_group_notices (
  code text primary key check (code ~ '^[0-9a-f]{8}$'),
  group_code text not null references public.crm_whatsapp_groups(code) on delete cascade,
  body text not null check (char_length(body) between 5 and 700),
  scheduled_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > scheduled_at),
  state text not null default 'queued' check (state in ('queued','sending','accepted','failed','expired','cancelled')),
  delivery text check (delivery in ('accepted','sent','delivered','read','failed')),
  meta_message_id text unique
);

create index if not exists crm_whatsapp_group_notices_queue on public.crm_whatsapp_group_notices (scheduled_at,code) where state='queued';
create index if not exists crm_whatsapp_group_notices_by_group on public.crm_whatsapp_group_notices (group_code,scheduled_at desc);

alter table public.crm_whatsapp_groups enable row level security;
alter table public.crm_whatsapp_group_consents enable row level security;
alter table public.crm_whatsapp_group_notices enable row level security;
revoke all on public.crm_whatsapp_groups, public.crm_whatsapp_group_consents, public.crm_whatsapp_group_notices from public, anon, authenticated;
grant select, insert, update on public.crm_whatsapp_groups, public.crm_whatsapp_group_consents, public.crm_whatsapp_group_notices to service_role;
commit;
