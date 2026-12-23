-- When each order reached each status, for the tracking timeline.
create table public.order_status_history (
  order_id uuid not null references public.orders (id) on delete cascade,
  status text not null,
  changed_at timestamptz not null default now(),
  primary key (order_id, status)
);

alter table public.order_status_history enable row level security;
revoke all on public.order_status_history from public, anon, authenticated;

create function public.record_order_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.order_status_history (order_id, status)
  values (new.id, new.status)
  on conflict (order_id, status) do nothing;
  return new;
end;
$$;

revoke all on function public.record_order_status() from public, anon, authenticated;

create trigger orders_record_status
  after insert or update of status on public.orders
  for each row execute function public.record_order_status();

insert into public.order_status_history (order_id, status, changed_at)
select id, 'pending', created_at from public.orders
union all
select id, status, updated_at from public.orders where status <> 'pending';

alter table public.orders
  add column shipping_reference text check (char_length(shipping_reference) <= 120);

-- Administrators move a paid order one step at a time.
create function public.admin_set_order_status(
  p_order_id uuid,
  p_status text,
  p_shipping_reference text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current text;
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select status into v_current from public.orders where id = p_order_id for update;
  if v_current is null or p_status is distinct from (
    case v_current
      when 'paid' then 'processing'
      when 'processing' then 'shipped'
      when 'shipped' then 'completed'
    end
  ) then
    raise exception using errcode = 'P0001', message = 'Invalid status change';
  end if;
  update public.orders
  set status = p_status,
      shipping_reference = coalesce(nullif(btrim(p_shipping_reference), ''), shipping_reference),
      updated_at = now()
  where id = p_order_id;
  return p_status;
end;
$$;

revoke all on function public.admin_set_order_status(uuid, text, text) from public, anon;
grant execute on function public.admin_set_order_status(uuid, text, text) to authenticated;

drop function public.lookup_order_by_tracking_code(text);

create function public.lookup_order_by_tracking_code(p_tracking_code text)
returns table (
  id uuid,
  tracking_code text,
  status text,
  currency text,
  total_amount numeric,
  created_at timestamptz,
  items jsonb,
  shipping_reference text,
  history jsonb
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
        'name', products.name || ' · ' || product_variants.name,
        'quantity', order_items.quantity,
        'price', order_items.unit_price
      ) order by order_items.created_at)
      from public.order_items
      join public.products on products.id = order_items.product_id
      join public.product_variants on product_variants.id = order_items.variant_id
      where order_items.order_id = orders.id
    ), '[]'::jsonb),
    orders.shipping_reference,
    coalesce((
      select jsonb_object_agg(history.status, history.changed_at)
      from public.order_status_history history
      where history.order_id = orders.id
    ), '{}'::jsonb)
  from public.orders
  where orders.tracking_code = upper(trim(p_tracking_code))
  limit 1;
$$;

revoke all on function public.lookup_order_by_tracking_code(text) from public;
grant execute on function public.lookup_order_by_tracking_code(text) to anon, authenticated;

create or replace function public.pending_order_emails()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(pending), '[]'::jsonb)
  from (
    select *
    from (
      select o.id, o.tracking_code, o.status, o.total_amount, o.contact_email, o.recipient_name,
        o.shipping_address, o.shipping_city, o.shipping_department, o.shipping_phone,
        o.shipping_reference, o.created_at,
        not exists (select 1 from public.email_notifications n where n.key = 'buyer:' || o.id) as needs_buyer,
        not exists (select 1 from public.email_notifications n where n.key = 'owner:' || o.id) as needs_owner,
        o.status = 'shipped'
          and not exists (select 1 from public.email_notifications n where n.key = 'shipped:' || o.id) as needs_shipped,
        o.status = 'completed'
          and not exists (select 1 from public.email_notifications n where n.key = 'completed:' || o.id) as needs_completed,
        (select jsonb_agg(jsonb_build_object(
            'product', product.name, 'variant', variant.name, 'image', variant.image_url,
            'quantity', item.quantity, 'unit_price', item.unit_price) order by product.name, variant.name)
          from public.order_items item
          join public.products product on product.id = item.product_id
          join public.product_variants variant on variant.id = item.variant_id
          where item.order_id = o.id) as items
      from public.orders o
      where o.status in ('paid', 'processing', 'shipped', 'completed')
    ) candidate
    where needs_buyer or needs_owner or needs_shipped or needs_completed
    order by created_at
    limit 10
  ) pending;
$$;
