alter table public.payments
  drop constraint if exists payments_provider_check,
  add constraint payments_provider_check check (provider in ('mercado_pago', 'stripe')),
  alter column status set default 'pending';

alter table public.payments
  add column if not exists currency text not null default 'COP'
    constraint payments_currency_check check (currency ~ '^[A-Z]{3}$'),
  add column if not exists idempotency_key text;

alter table public.payments
  drop constraint if exists payments_status_check,
  add constraint payments_status_check check (
    status in ('pending', 'approved', 'in_process', 'rejected', 'cancelled', 'refunded')
  );

alter table public.orders
  add column if not exists stripe_checkout_session_id text;

create table if not exists public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  provider text not null check (provider in ('mercado_pago', 'stripe')),
  provider_reference text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'in_process', 'rejected', 'cancelled', 'refunded')),
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  idempotency_key text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, provider, idempotency_key)
);

create index if not exists payment_attempts_order_id_idx
  on public.payment_attempts (order_id, created_at desc);
create index if not exists payment_attempts_provider_reference_idx
  on public.payment_attempts (provider, provider_reference);

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('mercado_pago', 'stripe')),
  event_id text not null,
  event_type text,
  provider_payment_id text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create index if not exists payment_webhook_events_provider_payment_idx
  on public.payment_webhook_events (provider, provider_payment_id);

alter table public.payment_attempts enable row level security;
alter table public.payment_webhook_events enable row level security;

create policy "Customers read own payment attempts or admins read all"
  on public.payment_attempts for select to authenticated
  using (
    exists (
      select 1 from public.orders
      where orders.id = payment_attempts.order_id
        and (orders.user_id = (select auth.uid()) or (select public.is_admin()))
    )
  );

create policy "Customers read own webhook events or admins read all"
  on public.payment_webhook_events for select to authenticated
  using (
    exists (
      select 1 from public.orders
      join public.payment_attempts
        on payment_attempts.order_id = orders.id
      where payment_attempts.provider = payment_webhook_events.provider
        and payment_attempts.provider_reference = payment_webhook_events.provider_payment_id
        and (orders.user_id = (select auth.uid()) or (select public.is_admin()))
    )
  );

grant select on public.payment_attempts, public.payment_webhook_events to authenticated;
