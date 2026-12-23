-- Conversation memory for the WhatsApp agent. The message id deduplicates Meta's retries.
create table public.whatsapp_messages (
  id text primary key,
  phone text not null,
  direction text not null check (direction in ('in', 'out')),
  body text not null,
  created_at timestamptz not null default now()
);

create index whatsapp_messages_phone_idx on public.whatsapp_messages (phone, created_at desc);
create index whatsapp_messages_created_idx on public.whatsapp_messages (created_at);

alter table public.whatsapp_messages enable row level security;
revoke all on public.whatsapp_messages from public, anon, authenticated;
grant select, insert on public.whatsapp_messages to service_role;

grant execute on function public.lookup_order_by_tracking_code(text) to service_role;

-- Chats hold personal data, so they are kept for 90 days only.
select cron.schedule(
  'purge-whatsapp-messages',
  '17 8 * * *',
  $$delete from public.whatsapp_messages where created_at < now() - interval '90 days'$$
);
