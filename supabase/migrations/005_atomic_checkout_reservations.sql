create table public.inventory_pools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit_label text not null,
  available_units bigint not null check (available_units >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inventory_pool_variants (
  variant_id uuid primary key references public.product_variants (id) on delete restrict,
  pool_id uuid not null references public.inventory_pools (id) on delete restrict,
  units_per_item bigint not null check (units_per_item > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index inventory_pool_variants_pool_id_idx
  on public.inventory_pool_variants (pool_id);

create table public.inventory_reservations (
  order_id uuid not null references public.orders (id) on delete restrict,
  variant_id uuid not null references public.product_variants (id) on delete restrict,
  pool_id uuid not null references public.inventory_pools (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  reserved_units bigint not null check (reserved_units > 0),
  expires_at timestamptz not null,
  status text not null default 'reserved'
    check (status in ('reserved', 'committed', 'released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (order_id, variant_id)
);

create index inventory_reservations_pool_status_idx
  on public.inventory_reservations (pool_id, status);

create table public.checkout_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  request_key uuid not null,
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  provider text not null check (provider in ('mercado_pago', 'stripe')),
  order_id uuid not null unique references public.orders (id) on delete restrict,
  provider_reference text,
  checkout_url text,
  dispatch_claimed_at timestamptz,
  status text not null default 'reserved'
    check (status in ('reserved', 'dispatching', 'ready', 'closed', 'manual_review')),
  recovery_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, request_key)
);

create index checkout_requests_provider_reference_idx
  on public.checkout_requests (provider, provider_reference);

create index payment_attempts_reconciliation_scan_idx
  on public.payment_attempts (id) include (order_id, status, provider_reference)
  where provider = 'mercado_pago';

alter table public.payment_attempts
  add column if not exists manual_review boolean not null default false,
  add column if not exists status_detail text;

alter table public.payment_webhook_events
  add column if not exists process_status text not null default 'received'
    check (process_status in ('received', 'processed', 'manual_review')),
  add column if not exists failure_reason text;

create table public.payment_manual_reconciliations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.payment_webhook_events (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  result text not null default 'in_progress',
  created_at timestamptz not null default now()
);

create table public.checkout_terminal_conflicts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  event_id uuid not null references public.payment_webhook_events (id) on delete restrict,
  kind text not null check (kind in ('nonzero_paid', 'terminal_status', 'unverified_observation')),
  prior_status text not null,
  observed_status text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete restrict,
  resolution_event_id uuid references public.payment_webhook_events (id) on delete restrict,
  check ((resolved_at is null and resolved_by is null and resolution_event_id is null)
    or (resolved_at is not null and resolved_by is not null and resolution_event_id is not null)),
  unique (order_id, event_id)
);

create table public.checkout_unclaimed_releases (
  order_id uuid primary key references public.orders (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.checkout_reconciliation_scan (
  singleton boolean primary key default true check (singleton),
  scan_id uuid not null default gen_random_uuid(),
  cursor uuid,
  processed bigint not null default 0 check (processed >= 0),
  failures bigint not null default 0 check (failures >= 0 and failures <= processed),
  started_at timestamptz not null default now(),
  last_invoked_at timestamptz,
  last_advanced_at timestamptz
);

create table public.checkout_reconciliation_reports (
  scan_id uuid primary key,
  processed bigint not null check (processed >= 0),
  failures bigint not null check (failures >= 0 and failures <= processed),
  unresolved bigint not null check (unresolved >= 0),
  started_at timestamptz not null,
  completed_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.profiles(id) on delete restrict,
  check ((acknowledged_at is null) = (acknowledged_by is null))
);

create table public.checkout_reconciliation_failures (
  scan_id uuid not null,
  attempt_id uuid not null,
  order_id uuid not null,
  failed_at timestamptz not null default now(),
  primary key (scan_id, attempt_id)
);

insert into public.checkout_reconciliation_scan default values;

alter table public.inventory_pools enable row level security;
alter table public.inventory_pool_variants enable row level security;
alter table public.inventory_reservations enable row level security;
alter table public.checkout_requests enable row level security;
alter table public.payment_manual_reconciliations enable row level security;
alter table public.checkout_terminal_conflicts enable row level security;
alter table public.checkout_unclaimed_releases enable row level security;
alter table public.checkout_reconciliation_scan enable row level security;
alter table public.checkout_reconciliation_reports enable row level security;
alter table public.checkout_reconciliation_failures enable row level security;

revoke all on public.inventory_pools, public.inventory_pool_variants,
  public.inventory_reservations, public.checkout_requests,
  public.payment_manual_reconciliations, public.checkout_terminal_conflicts, public.checkout_unclaimed_releases,
  public.checkout_reconciliation_scan, public.checkout_reconciliation_reports,
  public.checkout_reconciliation_failures
  from public, anon, authenticated;
grant select, insert, update, delete on public.inventory_pools,
  public.inventory_pool_variants, public.inventory_reservations,
  public.checkout_requests, public.payment_manual_reconciliations, public.checkout_terminal_conflicts,
  public.checkout_unclaimed_releases, public.checkout_reconciliation_scan,
  public.checkout_reconciliation_reports, public.checkout_reconciliation_failures to service_role;

create or replace function public.get_checkout_request(
  p_user_id uuid, p_request_key uuid, p_request_hash text, p_provider text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.checkout_requests%rowtype;
  v_order public.orders%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_payment public.payments%rowtype;
begin
  if p_user_id is null or p_request_key is null
    or p_request_hash is null or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_provider is null or p_provider not in ('mercado_pago', 'stripe') then
    raise exception using errcode = '22023', message = 'Invalid checkout request';
  end if;
  select * into v_request from public.checkout_requests
  where user_id = p_user_id and request_key = p_request_key;
  if not found then return null; end if;
  select * into strict v_order from public.orders where id = v_request.order_id;
  if v_request.provider = 'mercado_pago'
    and v_request.status = 'closed'
    and v_request.dispatch_claimed_at is null
    and v_request.provider_reference is null and v_request.checkout_url is null
    and v_order.status = 'cancelled'
    and exists (select 1 from public.checkout_unclaimed_releases where order_id = v_order.id)
    and exists (select 1 from public.inventory_reservations where order_id = v_order.id)
    and not exists (select 1 from public.inventory_reservations where order_id = v_order.id and status <> 'released')
    and exists (select 1 from public.payment_attempts where order_id = v_order.id and provider = 'mercado_pago')
    and not exists (
      select 1 from public.payment_attempts where order_id = v_order.id
        and (status <> 'cancelled' or provider_reference is not null)
    )
    and exists (select 1 from public.payments where order_id = v_order.id and provider = 'mercado_pago')
    and not exists (
      select 1 from public.payments where order_id = v_order.id
        and (status <> 'cancelled' or provider_reference is not null)
    ) then
    return jsonb_build_object('status', 'released_unclaimed');
  end if;
  select * into v_attempt from public.payment_attempts
  where order_id = v_order.id and provider = 'mercado_pago'
    and idempotency_key = p_request_key::text;
  select * into v_payment from public.payments
  where order_id = v_order.id and provider = 'mercado_pago';
  if v_request.provider = 'mercado_pago'
    and v_request.dispatch_claimed_at is not null
    and v_request.provider_reference is not null
    and v_request.recovery_reason is null
    and not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = v_order.id and resolved_at is null)
    and v_attempt.provider_reference = v_request.provider_reference
    and v_payment.provider_reference = v_request.provider_reference
    and not v_attempt.manual_review
    and v_attempt.status = v_payment.status
    and v_attempt.amount = v_order.total_amount and v_payment.amount = v_order.total_amount
    and v_attempt.currency = v_order.currency and v_payment.currency = v_order.currency
    and (select count(*) from public.payment_attempts where order_id = v_order.id) = 1
    and (select count(*) from public.payments where order_id = v_order.id) = 1
    and not exists (
      select 1 from public.payment_attempts
      where provider = 'mercado_pago' and provider_reference = v_request.provider_reference
        and order_id <> v_order.id
    )
    and exists (
      select 1 from public.payment_webhook_events
      where provider = 'mercado_pago' and provider_payment_id = v_request.provider_reference
        and process_status = 'processed'
    )
    and exists (select 1 from public.inventory_reservations where order_id = v_order.id)
    and not exists (
      select 1 from public.order_items item
      full join public.inventory_reservations reservation
        on reservation.order_id = item.order_id and reservation.variant_id = item.variant_id
      where coalesce(item.order_id, reservation.order_id) = v_order.id
        and (item.id is null or reservation.order_id is null or item.quantity <> reservation.quantity)
    )
    and (select count(*) = count(distinct variant_id) from public.order_items where order_id = v_order.id)
    and (
      (v_request.status = 'ready' and v_attempt.status = 'approved'
        and v_order.status in ('paid', 'processing', 'shipped', 'completed')
        and not exists (select 1 from public.inventory_reservations where order_id = v_order.id and status <> 'committed'))
      or (v_request.status = 'closed' and v_attempt.status = 'refunded' and v_order.status = 'refunded'
        and not exists (select 1 from public.inventory_reservations where order_id = v_order.id and status <> 'committed'))
      or (v_request.status = 'closed' and v_attempt.status in ('rejected', 'cancelled')
        and v_order.status = 'cancelled'
        and not exists (select 1 from public.inventory_reservations where order_id = v_order.id and status <> 'released'))
    ) then
    return jsonb_build_object('status', 'verified_terminal', 'payment_status', v_attempt.status);
  end if;
  if v_request.request_hash <> p_request_hash or v_request.provider <> p_provider then
    raise exception using errcode = '22023', message = 'Idempotency key reused with different checkout data';
  end if;
  return jsonb_build_object(
    'order_id', v_order.id,
    'tracking_code', v_order.tracking_code,
    'total_amount', v_order.total_amount,
    'order_status', v_order.status,
    'provider_reference', v_request.provider_reference,
    'checkout_url', v_request.checkout_url,
    'status', v_request.status,
    'idempotent', true
  );
end;
$$;

revoke all on function public.get_checkout_request(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.get_checkout_request(uuid, uuid, text, text)
  to service_role;

create or replace function public.begin_checkout_reservation(
  p_user_id uuid,
  p_request_key uuid,
  p_request_hash text,
  p_provider text,
  p_total_amount numeric,
  p_items jsonb,
  p_shipping jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.checkout_requests%rowtype;
  v_order_id uuid;
  v_tracking_code text;
  v_item_count integer;
  v_valid_item_count integer;
  v_mapped_item_count integer;
  v_locked_item_count integer;
  v_calculated_total numeric;
  v_pool record;
begin
  if p_user_id is null
    or p_request_key is null
    or p_request_hash is null
    or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_provider is null
    or p_provider not in ('mercado_pago', 'stripe')
    or p_total_amount is null
    or p_total_amount <= 0
    or p_total_amount <> trunc(p_total_amount)
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) not between 1 and 20
    or jsonb_typeof(p_shipping) <> 'object'
    or char_length(btrim(coalesce(p_shipping ->> 'recipient_name', ''))) not between 1 and 120
    or char_length(btrim(coalesce(p_shipping ->> 'address', ''))) not between 1 and 250
    or char_length(btrim(coalesce(p_shipping ->> 'city', ''))) not between 1 and 100
    or char_length(btrim(coalesce(p_shipping ->> 'department', ''))) not between 1 and 100
    or char_length(btrim(coalesce(p_shipping ->> 'phone', ''))) not between 7 and 25 then
    raise exception using errcode = '22023', message = 'Invalid checkout request';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('checkout-user:' || p_user_id::text, 0));
  select * into v_existing
  from public.checkout_requests
  where user_id = p_user_id and request_key = p_request_key
  for update;

  if found then
    if v_existing.request_hash <> p_request_hash or v_existing.provider <> p_provider then
      raise exception using errcode = '22023', message = 'Idempotency key reused with different checkout data';
    end if;
    if v_existing.status in ('closed', 'manual_review') then
      raise exception using errcode = 'P0001', message = 'Checkout attempt is closed';
    end if;
    return public.get_checkout_request(p_user_id, p_request_key, p_request_hash, p_provider);
  end if;

  if exists (
    select 1
    from public.checkout_requests request
    join public.orders existing_order on existing_order.id = request.order_id
    where request.user_id = p_user_id
      and (existing_order.status = 'pending' or request.status = 'manual_review')
  ) then
    raise exception using errcode = 'P0001', message = 'Unresolved checkout exists for account';
  end if;

  select count(*) into v_item_count
  from jsonb_to_recordset(p_items) as item(
    product_id uuid, variant_id uuid, quantity integer, unit_price numeric
  );

  select
    count(*),
    coalesce(sum(item.quantity * item.unit_price), 0)
  into v_valid_item_count, v_calculated_total
  from jsonb_to_recordset(p_items) as item(
    product_id uuid, variant_id uuid, quantity integer, unit_price numeric
  )
  join public.product_variants variant
    on variant.id = item.variant_id
    and variant.product_id = item.product_id
    and variant.is_active
    and variant.currency = 'COP'
    and variant.price = item.unit_price
  join public.products product
    on product.id = variant.product_id and product.is_published
  where item.quantity between 1 and 20
    and item.unit_price >= 0
    and item.unit_price = trunc(item.unit_price);

  if v_valid_item_count <> v_item_count
    or v_calculated_total <> p_total_amount
    or v_item_count <> (select count(distinct item.variant_id)
      from jsonb_to_recordset(p_items) as item(
        product_id uuid, variant_id uuid, quantity integer, unit_price numeric
      )) then
    raise exception using errcode = 'P0001', message = 'Cart validation failed';
  end if;

  perform 1 from public.inventory_pool_variants
  where variant_id in (
    select item.variant_id
    from jsonb_to_recordset(p_items) as item(
      product_id uuid, variant_id uuid, quantity integer, unit_price numeric
    )
  )
  order by variant_id
  for share;
  get diagnostics v_locked_item_count = row_count;
  if v_locked_item_count <> v_item_count then
    raise exception using errcode = 'P0001', message = 'Inventory pool mapping missing or inactive';
  end if;

  select count(*) into v_mapped_item_count
  from jsonb_to_recordset(p_items) as item(
    product_id uuid, variant_id uuid, quantity integer, unit_price numeric
  )
  join public.inventory_pool_variants pool_variant
    on pool_variant.variant_id = item.variant_id and pool_variant.is_active
  join public.inventory_pools pool
    on pool.id = pool_variant.pool_id and pool.is_active;
  if v_mapped_item_count <> v_item_count then
    raise exception using errcode = 'P0001', message = 'Inventory pool mapping missing or inactive';
  end if;

  insert into public.orders (
    user_id, tracking_code, status, currency, total_amount,
    recipient_name, shipping_address, shipping_city,
    shipping_department, shipping_phone, shipping_amount
  )
  values (
    p_user_id,
    'ORD-' || upper(replace(gen_random_uuid()::text, '-', '')),
    'pending',
    'COP',
    p_total_amount,
    btrim(p_shipping ->> 'recipient_name'),
    btrim(p_shipping ->> 'address'),
    btrim(p_shipping ->> 'city'),
    btrim(p_shipping ->> 'department'),
    btrim(p_shipping ->> 'phone'),
    0
  )
  returning id, tracking_code into v_order_id, v_tracking_code;

  for v_pool in
    select pool_variant.pool_id,
      sum(pool_variant.units_per_item * item.quantity)::bigint as required_units
    from jsonb_to_recordset(p_items) as item(
      product_id uuid, variant_id uuid, quantity integer, unit_price numeric
    )
    join public.inventory_pool_variants pool_variant
      on pool_variant.variant_id = item.variant_id and pool_variant.is_active
    group by pool_variant.pool_id
    order by pool_variant.pool_id
  loop
    update public.inventory_pools
    set available_units = available_units - v_pool.required_units,
        updated_at = now()
    where id = v_pool.pool_id
      and is_active
      and available_units >= v_pool.required_units;
    if not found then
      raise exception using errcode = 'P0001', message = 'Insufficient available stock';
    end if;
  end loop;

  insert into public.order_items (order_id, product_id, variant_id, quantity, unit_price)
  select v_order_id, item.product_id, item.variant_id, item.quantity, item.unit_price
  from jsonb_to_recordset(p_items) as item(
    product_id uuid, variant_id uuid, quantity integer, unit_price numeric
  );

  insert into public.inventory_reservations (
    order_id, variant_id, pool_id, quantity, reserved_units, expires_at
  )
  select v_order_id, item.variant_id, pool_variant.pool_id, item.quantity,
    item.quantity * pool_variant.units_per_item, now() + interval '1 day'
  from jsonb_to_recordset(p_items) as item(
    product_id uuid, variant_id uuid, quantity integer, unit_price numeric
  )
  join public.inventory_pool_variants pool_variant
    on pool_variant.variant_id = item.variant_id and pool_variant.is_active;

  insert into public.checkout_requests (
    user_id, request_key, request_hash, provider, order_id
  )
  values (p_user_id, p_request_key, p_request_hash, p_provider, v_order_id);

  insert into public.payment_attempts (
    order_id, provider, status, amount, currency, idempotency_key, metadata
  )
  values (
    v_order_id, p_provider, 'pending', p_total_amount, 'COP', p_request_key::text, '{}'::jsonb
  );
  insert into public.payments (
    order_id, provider, status, amount, currency, idempotency_key, metadata
  )
  values (
    v_order_id, p_provider, 'pending', p_total_amount, 'COP', p_request_key::text, '{}'::jsonb
  );

  return jsonb_build_object(
    'order_id', v_order_id,
    'tracking_code', v_tracking_code,
    'total_amount', p_total_amount,
    'order_status', 'pending',
    'provider_reference', null,
    'checkout_url', null,
    'status', 'reserved',
    'idempotent', false
  );
end;
$$;

revoke all on function public.begin_checkout_reservation(
  uuid, uuid, text, text, numeric, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.begin_checkout_reservation(
  uuid, uuid, text, text, numeric, jsonb, jsonb
) to service_role;

create or replace function public.claim_mercado_pago_dispatch(p_user_id uuid, p_request_key uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.checkout_requests
  set status = 'dispatching', dispatch_claimed_at = now(), updated_at = now()
  where user_id = p_user_id and request_key = p_request_key
    and provider = 'mercado_pago' and status = 'reserved'
    and provider_reference is null and dispatch_claimed_at is null;
  return found;
end;
$$;

revoke all on function public.claim_mercado_pago_dispatch(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.claim_mercado_pago_dispatch(uuid, uuid)
  to service_role;

create or replace function public.mark_mercado_pago_dispatch_ambiguous(
  p_user_id uuid, p_request_key uuid, p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_reason not in ('provider_unreachable', 'provider_rejected',
    'invalid_provider_response', 'persistence_failed') then
    raise exception using errcode = '22023', message = 'Invalid recovery reason';
  end if;
  update public.checkout_requests
  set status = 'manual_review', recovery_reason = p_reason, updated_at = now()
  where user_id = p_user_id and request_key = p_request_key
    and provider = 'mercado_pago' and status = 'dispatching'
    and provider_reference is null;
end;
$$;

revoke all on function public.mark_mercado_pago_dispatch_ambiguous(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.mark_mercado_pago_dispatch_ambiguous(uuid, uuid, text)
  to service_role;

create or replace function public.release_unclaimed_checkout(p_order_id uuid, p_actor_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.checkout_requests%rowtype;
  v_order public.orders%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_payment public.payments%rowtype;
  v_reservation record;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin') then
    raise exception using errcode = '22023', message = 'Administrator required';
  end if;
  select * into v_request from public.checkout_requests
  where order_id = p_order_id and provider = 'mercado_pago' for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Checkout request not found';
  end if;
  if exists (select 1 from public.checkout_unclaimed_releases where order_id = p_order_id) then
    return 'released';
  end if;
  select * into strict v_order from public.orders where id = p_order_id for update;
  select * into strict v_attempt from public.payment_attempts
  where order_id = p_order_id and provider = 'mercado_pago'
    and idempotency_key = v_request.request_key::text for update;
  select * into strict v_payment from public.payments
  where order_id = p_order_id and provider = 'mercado_pago' for update;

  if v_request.status <> 'manual_review'
    or v_request.recovery_reason is distinct from 'dispatch_not_confirmed'
    or v_request.dispatch_claimed_at is not null
    or v_request.provider_reference is not null or v_request.checkout_url is not null
    or v_order.status <> 'pending'
    or v_attempt.status <> 'pending' or v_attempt.provider_reference is not null
    or v_payment.status <> 'pending' or v_payment.provider_reference is not null
    or not exists (select 1 from public.inventory_reservations where order_id = p_order_id)
    or exists (
      select 1 from public.order_items item
      full join public.inventory_reservations reservation
        on reservation.order_id = item.order_id and reservation.variant_id = item.variant_id
      where coalesce(item.order_id, reservation.order_id) = p_order_id
        and (item.id is null or reservation.order_id is null
          or item.quantity <> reservation.quantity or reservation.status <> 'reserved')
    )
    or (select count(*) <> count(distinct variant_id)
      from public.order_items where order_id = p_order_id) then
    raise exception using errcode = 'P0001', message = 'Checkout cannot be safely released';
  end if;

  for v_reservation in
    select pool_id, sum(reserved_units)::bigint as reserved_units
    from public.inventory_reservations where order_id = p_order_id
    group by pool_id order by pool_id
  loop
    update public.inventory_pools
    set available_units = available_units + v_reservation.reserved_units, updated_at = now()
    where id = v_reservation.pool_id;
    update public.inventory_reservations set status = 'released', updated_at = now()
    where order_id = p_order_id and pool_id = v_reservation.pool_id;
  end loop;
  update public.payment_attempts set status = 'cancelled', updated_at = now()
  where id = v_attempt.id;
  update public.payments set status = 'cancelled', updated_at = now()
  where id = v_payment.id;
  update public.orders set status = 'cancelled', updated_at = now() where id = p_order_id;
  update public.checkout_requests set status = 'closed', recovery_reason = null, updated_at = now()
  where id = v_request.id;
  insert into public.checkout_unclaimed_releases (order_id, actor_id)
  values (p_order_id, p_actor_id);
  return 'released';
end;
$$;

revoke all on function public.release_unclaimed_checkout(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.release_unclaimed_checkout(uuid, uuid)
  to service_role;

create or replace function public.complete_checkout_attempt(
  p_user_id uuid,
  p_request_key uuid,
  p_provider_reference text,
  p_checkout_url text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.checkout_requests%rowtype;
  v_order public.orders%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_payment public.payments%rowtype;
begin
  -- Keep the lock order aligned with webhook reconciliation: request, order, attempt.
  select * into v_request
  from public.checkout_requests
  where user_id = p_user_id and request_key = p_request_key
  for update;
  if not found or (
    v_request.status not in ('reserved', 'dispatching', 'ready')
    and not (v_request.status = 'manual_review'
      and v_request.provider = 'mercado_pago'
      and v_request.recovery_reason = 'checkout_url_unavailable')
  ) then
    raise exception using errcode = 'P0001', message = 'Checkout request is unavailable';
  end if;
  if v_request.provider = 'mercado_pago' and v_request.status = 'reserved' then
    raise exception using errcode = 'P0001', message = 'Mercado Pago dispatch was not claimed';
  end if;
  select * into v_order from public.orders where id = v_request.order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'Order is not available for payment';
  end if;
  if v_request.status = 'manual_review' then
    select * into strict v_attempt from public.payment_attempts
    where order_id = v_request.order_id and provider = v_request.provider
      and idempotency_key = p_request_key::text for update;
    select * into strict v_payment from public.payments
    where order_id = v_request.order_id and provider = v_request.provider for update;
    if v_order.status <> 'pending'
      or v_request.dispatch_claimed_at is null
      or exists (select 1 from public.checkout_terminal_conflicts
        where order_id = v_order.id and resolved_at is null)
      or v_request.provider_reference is distinct from p_provider_reference
      or p_provider_reference is null or p_checkout_url is null
      or v_request.checkout_url is not null
      or v_attempt.provider_reference is distinct from p_provider_reference
      or v_payment.provider_reference is distinct from p_provider_reference
      or v_attempt.status not in ('pending', 'in_process')
      or not v_attempt.manual_review
      or v_attempt.status_detail is distinct from 'checkout_url_unavailable'
      or v_payment.status not in ('pending', 'in_process')
      or not exists (select 1 from public.inventory_reservations where order_id = v_order.id)
      or exists (select 1 from public.inventory_reservations where order_id = v_order.id and status <> 'reserved')
      or exists (
        select 1 from public.order_items item
        full join public.inventory_reservations reservation
          on reservation.order_id = item.order_id and reservation.variant_id = item.variant_id
        where coalesce(item.order_id, reservation.order_id) = v_order.id
          and (item.id is null or reservation.order_id is null or item.quantity <> reservation.quantity)
      )
      or (select count(*) <> count(distinct variant_id)
        from public.order_items where order_id = v_order.id) then
      raise exception using errcode = 'P0001', message = 'Checkout recovery does not match verified state';
    end if;
    update public.checkout_requests
    set checkout_url = p_checkout_url, status = 'ready', recovery_reason = null, updated_at = now()
    where id = v_request.id;
    update public.payment_attempts
    set manual_review = false, status_detail = null, updated_at = now()
    where id = v_attempt.id;
    return jsonb_build_object(
      'order_id', v_request.order_id,
      'provider_reference', p_provider_reference,
      'checkout_url', p_checkout_url,
      'status', 'ready',
      'idempotent', true
    );
  end if;
  if v_request.status = 'ready' then
    if (v_request.provider_reference is not null and v_request.provider_reference <> p_provider_reference)
      or (v_request.checkout_url is not null and v_request.checkout_url <> p_checkout_url) then
      raise exception using errcode = 'P0001', message = 'Idempotent provider response mismatch';
    end if;
    update public.checkout_requests
    set provider_reference = coalesce(provider_reference, p_provider_reference),
        checkout_url = coalesce(checkout_url, p_checkout_url),
        updated_at = now()
    where id = v_request.id;
    update public.payment_attempts
    set provider_reference = coalesce(provider_reference, p_provider_reference),
        updated_at = now()
    where order_id = v_request.order_id
      and provider = v_request.provider
      and idempotency_key = p_request_key::text;
    update public.payments
    set provider_reference = coalesce(provider_reference, p_provider_reference),
        updated_at = now()
    where order_id = v_request.order_id and provider = v_request.provider;
    return jsonb_build_object(
      'order_id', v_request.order_id,
      'provider_reference', coalesce(v_request.provider_reference, p_provider_reference),
      'checkout_url', coalesce(v_request.checkout_url, p_checkout_url),
      'status', 'ready',
      'idempotent', true
    );
  end if;

  if v_order.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'Order is not available for payment';
  end if;

  insert into public.payment_attempts (
    order_id, provider, provider_reference, status, amount, currency,
    idempotency_key, metadata
  )
  values (
    v_request.order_id,
    v_request.provider,
    p_provider_reference,
    'pending',
    v_order.total_amount,
    v_order.currency,
    p_request_key::text,
    '{}'::jsonb
  )
  on conflict (order_id, provider, idempotency_key) do update
    set provider_reference = excluded.provider_reference,
        updated_at = now();

  insert into public.payments as current_payment (
    order_id, provider, provider_reference, status, amount, currency, idempotency_key, metadata
  )
  values (
    v_request.order_id, v_request.provider, p_provider_reference, 'pending',
    v_order.total_amount, v_order.currency, p_request_key::text, '{}'::jsonb
  )
  on conflict (order_id, provider) do update
    set provider_reference = excluded.provider_reference,
        status = case when current_payment.status = 'approved'
          then current_payment.status else 'pending' end,
        amount = excluded.amount,
        currency = excluded.currency,
        idempotency_key = excluded.idempotency_key,
        updated_at = now();

  update public.checkout_requests
  set provider_reference = p_provider_reference,
      checkout_url = p_checkout_url,
      status = 'ready',
      recovery_reason = null,
      updated_at = now()
  where id = v_request.id;

  return jsonb_build_object(
    'order_id', v_request.order_id,
    'provider_reference', p_provider_reference,
    'checkout_url', p_checkout_url,
    'status', 'ready',
    'idempotent', false
  );
end;
$$;

revoke all on function public.complete_checkout_attempt(uuid, uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.complete_checkout_attempt(uuid, uuid, text, text)
  to service_role;

create or replace function public.finish_manual_reconciliation_audit(p_audit_id uuid, p_result text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_audit_id is not null then
    update public.payment_manual_reconciliations set result = p_result where id = p_audit_id;
    if not found then raise exception 'Manual reconciliation audit not found'; end if;
  end if;
  return p_result;
end;
$$;

revoke all on function public.finish_manual_reconciliation_audit(uuid, text)
  from public, anon, authenticated, service_role;

create or replace function public.reconcile_mercado_pago_order(
  p_event_id text,
  p_event_type text,
  p_provider_order jsonb,
  p_actor_id uuid default null,
  p_checkout_url text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.payment_webhook_events%rowtype;
  v_request public.checkout_requests%rowtype;
  v_attempt public.payment_attempts%rowtype;
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_order_id uuid;
  v_provider_id text;
  v_external_reference text;
  v_total numeric;
  v_total_paid numeric;
  v_provider_status text;
  v_detail text;
  v_next_payment_status text;
  v_next_order_status text;
  v_result text;
  v_pool record;
  v_reservation record;
  v_audit_id uuid;
  v_has_terminal_conflict boolean;
begin
  if p_event_id is null or length(p_event_id) not between 1 and 128
    or p_event_type is null or length(p_event_type) not between 1 and 128
    or (p_event_type = 'manual_reconciliation' and not exists (
      select 1 from public.profiles where id = p_actor_id and role = 'admin'
    ))
    or jsonb_typeof(p_provider_order) <> 'object' then
    raise exception using errcode = '22023', message = 'Invalid Mercado Pago event';
  end if;

  insert into public.payment_webhook_events (
    provider, event_id, event_type, provider_payment_id
  )
  values (
    'mercado_pago', p_event_id, p_event_type,
    nullif(p_provider_order ->> 'id', '')
  )
  on conflict (provider, event_id) do nothing;

  select * into v_event
  from public.payment_webhook_events
  where provider = 'mercado_pago' and event_id = p_event_id
  for update;
  if p_event_type = 'manual_reconciliation' and (
    v_event.event_type is distinct from p_event_type
    or v_event.provider_payment_id is distinct from nullif(p_provider_order ->> 'id', '')
  ) then
    raise exception using errcode = '22023', message = 'Manual event belongs to another request';
  end if;
  if p_event_type = 'manual_reconciliation' then
    insert into public.payment_manual_reconciliations (event_id, actor_id)
    values (v_event.id, p_actor_id) returning id into v_audit_id;
  end if;
  v_provider_id := p_provider_order ->> 'id';
  v_external_reference := p_provider_order ->> 'external_reference';
  v_provider_status := p_provider_order ->> 'status';
  v_detail := p_provider_order ->> 'status_detail';
  if v_provider_id is null or v_external_reference !~*
    '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'Invalid provider order reference',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  v_order_id := v_external_reference::uuid;
  -- Complete and reconcile must acquire these rows in the same order.
  select * into v_request from public.checkout_requests
  where order_id = v_order_id and provider = 'mercado_pago' for update;
  if not found then
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'No matching local checkout request',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  select * into v_order
  from public.orders where id = v_order_id for update;
  if not found then
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'Local order not found',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  select * into v_attempt
  from public.payment_attempts
  where order_id = v_order_id
    and provider = 'mercado_pago'
    and (provider_reference = v_provider_id or provider_reference is null)
  for update;
  if not found then
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'No matching local payment attempt',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if p_event_type = 'scheduled_reconciliation' and (
    v_request.status = 'closed'
    or (select count(*) from public.payment_attempts where order_id = v_order_id) <> 1
  ) then
    if v_event.process_status <> 'processed' then
      update public.payment_webhook_events
      set process_status = 'manual_review', failure_reason = 'Checkout or attempt state requires investigation',
          processed_at = now()
      where id = v_event.id;
    end if;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;
  if v_request.provider_reference is not null and v_request.provider_reference <> v_provider_id then
    update public.checkout_requests
    set status = 'manual_review', recovery_reason = 'provider_reference_mismatch', updated_at = now()
    where id = v_request.id;
    update public.payment_webhook_events
    set process_status = 'manual_review', failure_reason = 'Provider reference mismatch', processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;
  if v_event.process_status = 'processed' and p_event_type <> 'manual_reconciliation' then return 'duplicate'; end if;

  select exists (
    select 1 from public.checkout_terminal_conflicts
    where order_id = v_order_id and resolved_at is null
  ) into v_has_terminal_conflict;
  if v_has_terminal_conflict and p_event_type <> 'manual_reconciliation' then
    v_result := null;
    if v_provider_status in ('failed', 'canceled', 'expired')
      and coalesce(p_provider_order ->> 'country_code', '') = 'COL'
      and coalesce(p_provider_order ->> 'currency', '') = v_attempt.currency
      and v_attempt.currency = 'COP'
      and coalesce(p_provider_order ->> 'total_amount', '') ~ '^[0-9]+(\.[0-9]{1,2})?$'
      and coalesce(p_provider_order ->> 'total_paid_amount', '') ~ '^[0-9]+(\.[0-9]{1,2})?$' then
      if (p_provider_order ->> 'total_amount')::numeric = v_attempt.amount
        and v_attempt.amount = v_order.total_amount
        and (p_provider_order ->> 'total_paid_amount')::numeric = 0 then
        v_result := case when v_provider_status = 'failed' then 'rejected' else 'cancelled' end;
      end if;
    end if;
    insert into public.checkout_terminal_conflicts (order_id, event_id, kind, prior_status, observed_status)
    values (v_order_id, v_event.id,
      case when v_result is null then 'unverified_observation' else 'terminal_status' end,
      v_attempt.status, coalesce(v_result, v_provider_status, 'missing'))
    on conflict (order_id, event_id) do nothing;
    update public.payment_webhook_events
    set process_status = 'manual_review', failure_reason = 'Conflicting terminal payment requires manual reconciliation',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_provider_status in ('failed', 'canceled', 'expired')
    and coalesce(p_provider_order ->> 'total_paid_amount', '') ~ '^[0-9]+(\.[0-9]{1,2})?$' then
    if (p_provider_order ->> 'total_paid_amount')::numeric <> 0 then
      insert into public.checkout_terminal_conflicts (order_id, event_id, kind, prior_status, observed_status)
      values (v_order_id, v_event.id, 'nonzero_paid', v_attempt.status, v_provider_status)
      on conflict (order_id, event_id) do nothing;
      update public.payment_attempts
      set manual_review = true, status_detail = v_detail, updated_at = now()
      where id = v_attempt.id;
      update public.checkout_requests
      set status = 'manual_review', recovery_reason = 'nonzero_paid_on_terminal', updated_at = now()
      where id = v_request.id;
      update public.payment_webhook_events
      set process_status = 'manual_review',
          failure_reason = 'Terminal provider state has nonzero paid amount', processed_at = now()
      where id = v_event.id;
      return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
    end if;
  end if;

  if coalesce(p_provider_order ->> 'country_code', '') <> 'COL'
    or coalesce(p_provider_order ->> 'currency', '') <> v_attempt.currency
    or v_attempt.currency <> 'COP'
    or coalesce(p_provider_order ->> 'total_amount', '') !~ '^[0-9]+(\.[0-9]{1,2})?$'
    or coalesce(p_provider_order ->> 'total_paid_amount', '') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
    update public.payment_attempts
    set manual_review = true, status_detail = v_detail, updated_at = now()
    where id = v_attempt.id;
    update public.checkout_requests
    set status = 'manual_review', recovery_reason = 'provider_currency_or_amount_invalid', updated_at = now()
    where order_id = v_order_id;
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'Invalid provider currency or amount',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  v_total := (p_provider_order ->> 'total_amount')::numeric;
  v_total_paid := (p_provider_order ->> 'total_paid_amount')::numeric;
  if v_total <> v_attempt.amount or v_total <> v_order.total_amount then
    update public.payment_attempts
    set manual_review = true, status_detail = v_detail, updated_at = now()
    where id = v_attempt.id;
    update public.checkout_requests
    set status = 'manual_review', recovery_reason = 'provider_amount_mismatch', updated_at = now()
    where order_id = v_order_id;
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'Provider amount does not match order',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_provider_status = 'processed' and v_detail = 'accredited'
    and v_total_paid = v_attempt.amount then
    v_result := 'approved';
  elsif v_provider_status = 'processed' and v_detail = 'partially_refunded' then
    v_result := 'manual_review';
  elsif v_provider_status = 'refunded' and v_detail = 'refunded' then
    v_result := 'refunded';
  elsif v_provider_status = 'failed' and v_total_paid = 0 then
    v_result := 'rejected';
  elsif v_provider_status in ('canceled', 'expired') and v_total_paid = 0 then
    v_result := 'cancelled';
  elsif v_provider_status in ('created', 'processing', 'action_required') then
    v_result := 'pending';
  else
    v_result := 'manual_review';
  end if;

  if p_event_type = 'manual_reconciliation' and v_has_terminal_conflict
    and v_attempt.status in ('rejected', 'cancelled') and v_result in ('rejected', 'cancelled')
    and v_attempt.status <> v_result then
    select * into v_payment from public.payments
    where order_id = v_order_id and provider = 'mercado_pago' for update;
    if not found or v_request.status <> 'manual_review'
      or v_request.dispatch_claimed_at is null
      or v_request.provider_reference is distinct from v_provider_id
      or v_attempt.provider_reference is distinct from v_provider_id
      or v_payment.provider_reference is distinct from v_provider_id
      or v_attempt.idempotency_key is distinct from v_request.request_key::text
      or v_payment.idempotency_key is distinct from v_request.request_key::text
      or not v_attempt.manual_review
      or v_payment.status <> v_attempt.status
      or v_payment.amount <> v_order.total_amount
      or v_payment.currency <> v_attempt.currency or v_order.currency <> v_attempt.currency
      or v_order.status <> 'cancelled'
      or v_order.user_id <> v_request.user_id
      or (select coalesce(sum(subtotal), 0) from public.order_items where order_id = v_order_id) <> v_order.total_amount
      or (select count(*) from public.payment_attempts where order_id = v_order_id) <> 1
      or (select count(*) from public.payments where order_id = v_order_id) <> 1
      or exists (select 1 from public.payment_attempts
        where provider = 'mercado_pago' and provider_reference = v_provider_id and order_id <> v_order_id)
      or exists (
        select 1 from public.checkout_terminal_conflicts
        where order_id = v_order_id and (
          kind <> 'terminal_status'
          or prior_status not in ('rejected', 'cancelled')
          or observed_status not in ('rejected', 'cancelled')
        )
      )
      or not exists (select 1 from public.inventory_reservations where order_id = v_order_id)
      or exists (select 1 from public.inventory_reservations
        where order_id = v_order_id and status <> 'released')
      or exists (
        select 1 from public.order_items item
        full join public.inventory_reservations reservation
          on reservation.order_id = item.order_id and reservation.variant_id = item.variant_id
        where coalesce(item.order_id, reservation.order_id) = v_order_id
          and (item.id is null or reservation.order_id is null or item.quantity <> reservation.quantity)
      )
      or (select count(*) <> count(distinct variant_id)
        from public.order_items where order_id = v_order_id) then
      update public.payment_attempts set manual_review = true, status_detail = 'negative_terminal_inconsistent', updated_at = now()
      where id = v_attempt.id;
      update public.checkout_requests set status = 'manual_review', recovery_reason = 'negative_terminal_inconsistent', updated_at = now()
      where id = v_request.id;
      update public.payment_webhook_events set process_status = 'manual_review',
        failure_reason = 'Equivalent terminal states lack consistent no-payment evidence', processed_at = now()
      where id = v_event.id;
      return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
    end if;
    update public.payment_attempts
    set status = v_result, manual_review = false, status_detail = v_detail, updated_at = now()
    where id = v_attempt.id;
    update public.payments set status = v_result, updated_at = now() where id = v_payment.id;
    update public.checkout_requests set status = 'closed', recovery_reason = null, updated_at = now()
    where id = v_request.id;
    update public.payment_webhook_events set process_status = 'processed', failure_reason = null, processed_at = now()
    where id = v_event.id;
    update public.checkout_terminal_conflicts
    set resolved_at = now(), resolved_by = p_actor_id, resolution_event_id = v_event.id
    where order_id = v_order_id and resolved_at is null;
    return public.finish_manual_reconciliation_audit(v_audit_id, v_result);
  end if;

  if v_attempt.status in ('approved', 'rejected', 'cancelled', 'refunded')
    and v_result in ('approved', 'rejected', 'cancelled', 'refunded')
    and v_attempt.status <> v_result
    and not (v_attempt.status = 'approved' and v_result = 'refunded') then
    insert into public.checkout_terminal_conflicts (order_id, event_id, kind, prior_status, observed_status)
    values (v_order_id, v_event.id, 'terminal_status', v_attempt.status, v_result)
    on conflict (order_id, event_id) do nothing;
    update public.payment_attempts
    set manual_review = true, status_detail = 'terminal_status_conflict', updated_at = now()
    where id = v_attempt.id;
    update public.checkout_requests
    set status = 'manual_review', recovery_reason = 'terminal_status_conflict', updated_at = now()
    where id = v_request.id;
    update public.payment_webhook_events
    set process_status = 'manual_review', failure_reason = 'Verified terminal payment statuses conflict',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_result in ('rejected', 'cancelled')
    and exists (
      select 1 from public.checkout_terminal_conflicts
      where order_id = v_order_id and (
        kind in ('nonzero_paid', 'unverified_observation')
        or prior_status in ('approved', 'refunded', 'processed')
        or observed_status in ('approved', 'refunded', 'processed')
      )
    ) then
    update public.payment_attempts
    set manual_review = true, status_detail = 'historical_payment_evidence', updated_at = now()
    where id = v_attempt.id;
    update public.checkout_requests
    set status = 'manual_review', recovery_reason = 'historical_payment_evidence', updated_at = now()
    where id = v_request.id;
    update public.payment_webhook_events
    set process_status = 'manual_review', failure_reason = 'Historical payment evidence requires further investigation',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_has_terminal_conflict and v_result = 'pending' then
    update public.checkout_requests set status = 'manual_review', updated_at = now()
    where id = v_request.id;
    update public.payment_attempts set manual_review = true, updated_at = now()
    where id = v_attempt.id;
    update public.payment_webhook_events
    set process_status = 'manual_review', failure_reason = 'Conflicting terminal payment remains unresolved',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_result = 'manual_review' then
    update public.payment_attempts
    set manual_review = true, status_detail = v_detail, updated_at = now()
    where id = v_attempt.id;
    update public.checkout_requests
    set status = 'manual_review', recovery_reason = 'provider_state_ambiguous', updated_at = now()
    where order_id = v_order_id;
    update public.payment_webhook_events
    set process_status = 'manual_review',
        failure_reason = 'Provider state requires manual reconciliation',
        processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_result = 'pending' and v_attempt.status in ('pending', 'in_process') and (
    (p_checkout_url is not null and p_checkout_url is distinct from p_provider_order ->> 'checkout_url')
    or (v_request.checkout_url is not null and p_checkout_url is not null
      and v_request.checkout_url <> p_checkout_url)
    or (v_request.checkout_url is null and p_checkout_url is null)
  ) then
    update public.payment_attempts
    set provider_reference = v_provider_id, manual_review = true,
        status_detail = 'checkout_url_unavailable', updated_at = now()
    where id = v_attempt.id;
    update public.payments set provider_reference = v_provider_id, updated_at = now()
    where order_id = v_order_id and provider = 'mercado_pago';
    update public.checkout_requests
    set provider_reference = v_provider_id, status = 'manual_review',
        recovery_reason = 'checkout_url_unavailable', updated_at = now()
    where id = v_request.id;
    update public.payment_webhook_events
    set process_status = 'manual_review', failure_reason = 'Valid checkout URL unavailable', processed_at = now()
    where id = v_event.id;
    return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
  end if;

  if v_attempt.status = 'refunded' then
    v_next_payment_status := 'refunded';
  elsif v_attempt.status = 'approved' and v_result not in ('refunded') then
    v_next_payment_status := 'approved';
  elsif v_attempt.status in ('rejected', 'cancelled') and v_result = 'pending' then
    v_next_payment_status := v_attempt.status;
  else
    v_next_payment_status := v_result;
  end if;

  if v_result = 'refunded' then
    v_next_order_status := 'refunded';
  elsif v_order.status in ('processing', 'shipped', 'completed') then
    v_next_order_status := v_order.status;
  elsif v_order.status in ('paid', 'refunded') and v_result <> 'refunded' then
    v_next_order_status := v_order.status;
  elsif v_order.status = 'cancelled' then
    v_next_order_status := 'cancelled';
  elsif v_next_payment_status = 'approved' then
    v_next_order_status := 'paid';
  elsif v_next_payment_status in ('rejected', 'cancelled') then
    v_next_order_status := 'cancelled';
  else
    v_next_order_status := 'pending';
  end if;

  if v_next_payment_status in ('approved', 'refunded') then
    if not exists (
      select 1 from public.inventory_reservations
      where order_id = v_order_id
    ) or (
      select count(*) <> count(distinct variant_id)
      from public.order_items where order_id = v_order_id
    ) or exists (
      select 1
      from public.order_items item
      full join public.inventory_reservations reservation
        on reservation.order_id = item.order_id
        and reservation.variant_id = item.variant_id
      where coalesce(item.order_id, reservation.order_id) = v_order_id
        and (item.id is null or reservation.order_id is null
          or item.quantity <> reservation.quantity)
    ) or exists (
      select 1 from public.inventory_reservations
      where order_id = v_order_id
        and status <> case when v_attempt.status in ('approved', 'refunded')
          then 'committed' else 'reserved' end
    ) then
      update public.payment_attempts
      set manual_review = true, status_detail = 'paid_or_refunded_without_consistent_reservation', updated_at = now()
      where id = v_attempt.id;
      update public.checkout_requests
      set status = 'manual_review', recovery_reason = 'reservation_inconsistent', updated_at = now()
      where order_id = v_order_id;
      update public.payment_webhook_events
      set process_status = 'manual_review',
          failure_reason = 'Paid or refunded payment has inconsistent stock reservation',
          processed_at = now()
      where id = v_event.id;
      return public.finish_manual_reconciliation_audit(v_audit_id, 'manual_review');
    end if;
  end if;

  if v_next_payment_status in ('rejected', 'cancelled') then
    for v_pool in
      select distinct pool_id
      from public.inventory_reservations
      where order_id = v_order_id and status = 'reserved'
      order by pool_id
    loop
      perform 1 from public.inventory_pools
      where id = v_pool.pool_id
      for update;
    end loop;
  end if;

  if v_next_payment_status in ('approved', 'refunded') then
    update public.inventory_reservations
    set status = 'committed', updated_at = now()
    where order_id = v_order_id and status = 'reserved';
  elsif v_next_payment_status in ('rejected', 'cancelled') then
    for v_reservation in
      select pool_id, sum(reserved_units)::bigint as reserved_units
      from public.inventory_reservations
      where order_id = v_order_id and status = 'reserved'
      group by pool_id
      order by pool_id
    loop
      update public.inventory_pools
      set available_units = available_units + v_reservation.reserved_units,
          updated_at = now()
      where id = v_reservation.pool_id;
      update public.inventory_reservations
      set status = 'released', updated_at = now()
      where order_id = v_order_id
        and pool_id = v_reservation.pool_id
        and status = 'reserved';
    end loop;
  end if;

  update public.payment_attempts
  set status = v_next_payment_status,
      provider_reference = v_provider_id,
      manual_review = false,
      status_detail = v_detail,
      updated_at = now()
  where id = v_attempt.id;
  update public.payments
  set provider_reference = v_provider_id,
      status = v_next_payment_status,
      amount = v_attempt.amount,
      currency = v_attempt.currency,
      metadata = '{}'::jsonb,
      updated_at = now()
  where order_id = v_order_id and provider = 'mercado_pago';
  update public.orders
  set status = v_next_order_status, updated_at = now()
  where id = v_order_id;
  update public.checkout_requests
  set provider_reference = v_provider_id,
      checkout_url = coalesce(checkout_url, p_checkout_url),
      status = case when v_next_payment_status in ('rejected', 'cancelled', 'refunded')
      then 'closed' else 'ready' end,
      recovery_reason = null,
      updated_at = now()
  where order_id = v_order_id;
  update public.payment_webhook_events
  set process_status = 'processed', failure_reason = null, processed_at = now()
  where id = v_event.id;
  if v_has_terminal_conflict and p_event_type = 'manual_reconciliation' then
    update public.checkout_terminal_conflicts
    set resolved_at = now(), resolved_by = p_actor_id, resolution_event_id = v_event.id
    where order_id = v_order_id and resolved_at is null;
  end if;

  return public.finish_manual_reconciliation_audit(v_audit_id, v_next_payment_status);
end;
$$;

revoke all on function public.reconcile_mercado_pago_order(text, text, jsonb, uuid, text)
  from public, anon, authenticated;
grant execute on function public.reconcile_mercado_pago_order(text, text, jsonb, uuid, text)
  to service_role;

create or replace function public.flag_stale_mercado_pago_checkouts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_unresolved integer;
begin
  update public.checkout_requests
  set status = 'manual_review',
      recovery_reason = case when status = 'reserved'
        then 'dispatch_not_confirmed' else 'dispatch_outcome_unknown' end,
      updated_at = now()
  where provider = 'mercado_pago'
    and status in ('reserved', 'dispatching')
    and provider_reference is null
    and updated_at < now() - interval '15 minutes';

  select count(*) into v_unresolved
  from public.checkout_requests
  where provider = 'mercado_pago' and status = 'manual_review';
  return v_unresolved;
end;
$$;

revoke all on function public.flag_stale_mercado_pago_checkouts()
  from public, anon, authenticated;
grant execute on function public.flag_stale_mercado_pago_checkouts()
  to service_role;

create or replace function public.get_checkout_reconciliation_scan()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan public.checkout_reconciliation_scan%rowtype;
begin
  update public.checkout_reconciliation_scan set last_invoked_at = now()
  where singleton returning * into strict v_scan;
  return jsonb_build_object('scan_id', v_scan.scan_id, 'cursor', v_scan.cursor,
    'processed', v_scan.processed, 'failures', v_scan.failures,
    'unacknowledged_failures', (
      select count(*) from public.checkout_reconciliation_reports
      where acknowledged_at is null and (failures > 0 or unresolved > 0)
    ));
end;
$$;

revoke all on function public.get_checkout_reconciliation_scan()
  from public, anon, authenticated;
grant execute on function public.get_checkout_reconciliation_scan()
  to service_role;

create or replace function public.get_checkout_reconciliation_health(p_max_idle_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan public.checkout_reconciliation_scan%rowtype;
  v_threshold timestamptz;
  v_unacknowledged bigint;
begin
  if p_max_idle_seconds is null or p_max_idle_seconds not between 60 and 86400 then
    raise exception using errcode = '22023', message = 'Invalid monitoring threshold';
  end if;
  select * into strict v_scan from public.checkout_reconciliation_scan where singleton;
  v_threshold := clock_timestamp() - make_interval(secs => p_max_idle_seconds);
  select count(*) into v_unacknowledged from public.checkout_reconciliation_reports
  where acknowledged_at is null and (failures > 0 or unresolved > 0);
  return jsonb_build_object(
    'never_invoked', v_scan.last_invoked_at is null,
    'missing_invocation', coalesce(v_scan.last_invoked_at, v_scan.started_at) < v_threshold,
    'stale_progress', coalesce(v_scan.last_advanced_at, v_scan.started_at) < v_threshold,
    'last_invoked_at', v_scan.last_invoked_at,
    'last_advanced_at', v_scan.last_advanced_at,
    'last_completed_at', (select max(completed_at) from public.checkout_reconciliation_reports),
    'unacknowledged_failures', v_unacknowledged
  );
end;
$$;

revoke all on function public.get_checkout_reconciliation_health(integer)
  from public, anon, authenticated;
grant execute on function public.get_checkout_reconciliation_health(integer)
  to service_role;

create or replace function public.advance_checkout_reconciliation_scan(
  p_scan_id uuid, p_expected_cursor uuid, p_next_cursor uuid, p_failed boolean, p_finished boolean,
  p_order_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_scan public.checkout_reconciliation_scan%rowtype;
  v_unresolved bigint;
  v_unacknowledged bigint;
begin
  if p_scan_id is null or p_finished is null or p_failed is null then
    raise exception using errcode = '22023', message = 'Invalid reconciliation progress';
  end if;
  select * into strict v_scan from public.checkout_reconciliation_scan where singleton for update;
  if v_scan.scan_id <> p_scan_id or v_scan.cursor is distinct from p_expected_cursor then
    raise exception using errcode = 'P0001', message = 'Reconciliation scan has advanced';
  end if;
  if p_finished then
    if p_next_cursor is not null or p_failed or p_order_id is not null then
      raise exception using errcode = '22023', message = 'Invalid reconciliation completion';
    end if;
    select count(*) into v_unresolved from public.checkout_requests
    where provider = 'mercado_pago' and status = 'manual_review';
    insert into public.checkout_reconciliation_reports
      (scan_id, processed, failures, unresolved, started_at)
    values (v_scan.scan_id, v_scan.processed, v_scan.failures, v_unresolved, v_scan.started_at);
    select count(*) into v_unacknowledged from public.checkout_reconciliation_reports
    where acknowledged_at is null and (failures > 0 or unresolved > 0);
    update public.checkout_reconciliation_scan
    set scan_id = gen_random_uuid(), cursor = null, processed = 0, failures = 0,
        started_at = now(), last_advanced_at = now()
    where singleton;
    return jsonb_build_object('scan_id', v_scan.scan_id, 'cursor', v_scan.cursor,
      'processed', v_scan.processed, 'failures', v_scan.failures, 'finished', true,
      'unresolved', v_unresolved, 'unacknowledged_failures', v_unacknowledged);
  end if;
  if p_next_cursor is null or p_order_id is null or (v_scan.cursor is not null and p_next_cursor <= v_scan.cursor) then
    raise exception using errcode = '22023', message = 'Reconciliation cursor did not advance';
  end if;
  if p_failed then
    insert into public.checkout_reconciliation_failures (scan_id, attempt_id, order_id)
    values (v_scan.scan_id, p_next_cursor, p_order_id);
  end if;
  update public.checkout_reconciliation_scan
  set cursor = p_next_cursor, processed = processed + 1,
      failures = failures + case when p_failed then 1 else 0 end, last_advanced_at = now()
  where singleton returning * into v_scan;
  return jsonb_build_object('scan_id', v_scan.scan_id, 'cursor', v_scan.cursor,
    'processed', v_scan.processed, 'failures', v_scan.failures, 'finished', false,
    'unacknowledged_failures', (
      select count(*) from public.checkout_reconciliation_reports
      where acknowledged_at is null and (failures > 0 or unresolved > 0)
    ));
end;
$$;

revoke all on function public.advance_checkout_reconciliation_scan(uuid, uuid, uuid, boolean, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.advance_checkout_reconciliation_scan(uuid, uuid, uuid, boolean, boolean, uuid)
  to service_role;

create or replace function public.acknowledge_checkout_reconciliation_report(p_scan_id uuid, p_actor_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_scan_id is null or p_actor_id is null or not exists (
    select 1 from public.profiles where id = p_actor_id and role = 'admin'
  ) then
    raise exception using errcode = '22023', message = 'Administrator required';
  end if;
  update public.checkout_reconciliation_reports
  set acknowledged_at = now(), acknowledged_by = p_actor_id
  where scan_id = p_scan_id and acknowledged_at is null;
  if found then return 'acknowledged'; end if;
  if exists (select 1 from public.checkout_reconciliation_reports
    where scan_id = p_scan_id and acknowledged_at is not null) then return 'acknowledged'; end if;
  raise exception using errcode = 'P0001', message = 'Reconciliation report not found';
end;
$$;

revoke all on function public.acknowledge_checkout_reconciliation_report(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.acknowledge_checkout_reconciliation_report(uuid, uuid)
  to service_role;

create or replace function public.list_pending_mercado_pago_checkouts(
  p_after uuid default null, p_limit integer default 50
)
returns table (attempt_id uuid, order_id uuid, provider_reference text, can_reconcile boolean)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode = '22023', message = 'Invalid reconciliation page size';
  end if;
  return query
  select attempt.id, attempt.order_id, coalesce(attempt.provider_reference, request.provider_reference),
    (request.id is not null and request.status <> 'closed'
      and (attempt.provider_reference is null or request.provider_reference is null
        or attempt.provider_reference = request.provider_reference)
      and (select count(*) from public.payment_attempts other where other.order_id = attempt.order_id) = 1)
  from public.payment_attempts attempt
  left join public.checkout_requests request
    on request.order_id = attempt.order_id and request.provider = 'mercado_pago'
  where attempt.provider = 'mercado_pago'
    and (attempt.status in ('pending', 'in_process') or request.status = 'manual_review')
    and coalesce(attempt.provider_reference, request.provider_reference) is not null
    and (p_after is null or attempt.id > p_after)
  order by attempt.id
  limit p_limit;
end;
$$;

revoke all on function public.list_pending_mercado_pago_checkouts(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.list_pending_mercado_pago_checkouts(uuid, integer)
  to service_role;
