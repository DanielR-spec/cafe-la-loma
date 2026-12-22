create extension if not exists pgcrypto;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.categories (id) on delete set null,
  slug text not null unique,
  name text not null,
  description text,
  image_url text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  sku text unique,
  name text not null default 'Default',
  price numeric(12, 2) not null check (price >= 0),
  currency text not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.inventory (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null unique references public.product_variants (id) on delete cascade,
  quantity integer not null default 0 check (quantity >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  status text not null default 'pending' check (status in ('pending', 'paid', 'processing', 'shipped', 'completed', 'cancelled', 'refunded')),
  tracking_code text,
  currency text not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  total_amount numeric(12, 2) not null default 0 check (total_amount >= 0),
  mp_preference_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete restrict,
  variant_id uuid not null references public.product_variants (id) on delete restrict,
  quantity integer not null check (quantity > 0),
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  subtotal numeric(12, 2) generated always as (quantity * unit_price) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  provider text not null default 'mercado_pago' check (provider = 'mercado_pago'),
  provider_reference text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'refunded')),
  amount numeric(12, 2) not null check (amount >= 0),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, provider)
);

create index products_category_id_idx on public.products (category_id);
create index product_variants_product_id_idx on public.product_variants (product_id);
create index orders_user_id_created_at_idx on public.orders (user_id, created_at desc);
create index order_items_order_id_idx on public.order_items (order_id);
create index payments_order_id_idx on public.payments (order_id);

alter table public.orders
  add constraint orders_tracking_code_unique unique (tracking_code);

update public.orders
set tracking_code = 'ORD-' || upper(replace(gen_random_uuid()::text, '-', ''))
where tracking_code is null;

alter table public.orders
  alter column tracking_code set not null;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.profiles (id, full_name)
select id, coalesce(raw_user_meta_data ->> 'full_name', '')
from auth.users
on conflict (id) do nothing;

create or replace function public.upsert_checkout_order(
  p_order_id uuid,
  p_user_id uuid,
  p_total_amount numeric,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
begin
  if p_user_id is null or p_total_amount is null or p_total_amount < 0
    or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Invalid checkout order';
  end if;

  if p_order_id is null then
    insert into public.orders (user_id, tracking_code, total_amount)
    values (
      p_user_id,
      'ORD-' || upper(replace(gen_random_uuid()::text, '-', '')),
      p_total_amount
    )
    returning id into v_order_id;
  else
    update public.orders
    set total_amount = p_total_amount, updated_at = now()
    where id = p_order_id and user_id = p_user_id and status = 'pending'
    returning id into v_order_id;

    if v_order_id is null then
      raise exception 'Order is not available for checkout';
    end if;

    delete from public.order_items where order_id = v_order_id;
  end if;

  insert into public.order_items (order_id, product_id, variant_id, quantity, unit_price)
  select v_order_id, item.product_id, item.variant_id, item.quantity, item.unit_price
  from jsonb_to_recordset(p_items) as item(
    product_id uuid,
    variant_id uuid,
    quantity integer,
    unit_price numeric
  );

  if not found then
    raise exception 'An order must contain at least one item';
  end if;

  return v_order_id;
end;
$$;

revoke all on function public.upsert_checkout_order(uuid, uuid, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.upsert_checkout_order(uuid, uuid, numeric, jsonb) to service_role;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.inventory enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;

create policy "Users read own profile or admins read all"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "Users update own profile or admins update profiles"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()))
  with check (id = (select auth.uid()) or (select public.is_admin()));

create policy "Public read active categories"
  on public.categories for select to anon, authenticated using (is_active);
create policy "Admins manage categories"
  on public.categories for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Public read published products"
  on public.products for select to anon, authenticated using (is_published);
create policy "Admins manage products"
  on public.products for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Public read active variants of published products"
  on public.product_variants for select to anon, authenticated
  using (
    is_active
    and exists (
      select 1 from public.products
      where products.id = product_variants.product_id and products.is_published
    )
  );
create policy "Admins manage product variants"
  on public.product_variants for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Admins manage inventory"
  on public.inventory for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Customers read own orders or admins read all"
  on public.orders for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy "Admins manage orders"
  on public.orders for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Customers read own order items or admins read all"
  on public.order_items for select to authenticated
  using (
    exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and (orders.user_id = (select auth.uid()) or (select public.is_admin()))
    )
  );
create policy "Admins manage order items"
  on public.order_items for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "Customers read own payments or admins read all"
  on public.payments for select to authenticated
  using (
    exists (
      select 1 from public.orders
      where orders.id = payments.order_id
        and (orders.user_id = (select auth.uid()) or (select public.is_admin()))
    )
  );
create policy "Admins manage payments"
  on public.payments for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

grant select on public.categories, public.products, public.product_variants to anon, authenticated;
grant select on public.profiles, public.orders, public.order_items, public.payments to authenticated;
grant select on public.inventory to authenticated;
grant insert, update, delete on public.categories, public.products, public.product_variants, public.inventory,
  public.orders, public.order_items, public.payments to authenticated;
grant update (full_name, phone, updated_at) on public.profiles to authenticated;
grant usage, select on all sequences in schema public to authenticated;

create or replace function public.lookup_order_by_tracking_code(p_tracking_code text)
returns table (
  id uuid,
  tracking_code text,
  status text,
  currency text,
  total_amount numeric,
  created_at timestamptz,
  items jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    orders.id,
    orders.tracking_code,
    orders.status,
    orders.currency,
    orders.total_amount,
    orders.created_at,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', products.name,
        'quantity', order_items.quantity,
        'price', order_items.unit_price
      ) order by order_items.created_at)
      from public.order_items
      join public.products on products.id = order_items.product_id
      where order_items.order_id = orders.id
    ), '[]'::jsonb)
  from public.orders
  where orders.tracking_code = upper(trim(p_tracking_code))
  limit 1;
$$;

revoke all on function public.lookup_order_by_tracking_code(text) from public;
grant execute on function public.lookup_order_by_tracking_code(text) to anon, authenticated;
