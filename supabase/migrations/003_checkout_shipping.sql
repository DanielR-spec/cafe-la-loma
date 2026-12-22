alter table public.orders
  add column if not exists recipient_name text,
  add column if not exists shipping_address text,
  add column if not exists shipping_city text,
  add column if not exists shipping_department text,
  add column if not exists shipping_phone text,
  add column if not exists shipping_amount numeric(12, 2) not null default 0
    constraint orders_shipping_amount_check check (shipping_amount >= 0);

create or replace function public.create_checkout_order(
  p_order_id uuid,
  p_user_id uuid,
  p_total_amount numeric,
  p_items jsonb,
  p_shipping jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
begin
  if p_user_id is null
    or p_total_amount is null
    or p_total_amount < 0
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_typeof(p_shipping) <> 'object'
    or char_length(btrim(coalesce(p_shipping ->> 'recipient_name', ''))) not between 1 and 120
    or char_length(btrim(coalesce(p_shipping ->> 'address', ''))) not between 1 and 250
    or char_length(btrim(coalesce(p_shipping ->> 'city', ''))) not between 1 and 100
    or char_length(btrim(coalesce(p_shipping ->> 'department', ''))) not between 1 and 100
    or char_length(btrim(coalesce(p_shipping ->> 'phone', ''))) not between 7 and 25
    or btrim(p_shipping ->> 'phone') !~ '^[0-9+(). -]{7,25}$'
    or char_length(regexp_replace(p_shipping ->> 'phone', '[^0-9]', '', 'g')) not between 7 and 15 then
    raise exception 'Invalid checkout order';
  end if;

  if p_order_id is null then
    insert into public.orders (
      user_id,
      tracking_code,
      total_amount,
      recipient_name,
      shipping_address,
      shipping_city,
      shipping_department,
      shipping_phone,
      shipping_amount
    )
    values (
      p_user_id,
      'ORD-' || upper(replace(gen_random_uuid()::text, '-', '')),
      p_total_amount,
      btrim(p_shipping ->> 'recipient_name'),
      btrim(p_shipping ->> 'address'),
      btrim(p_shipping ->> 'city'),
      btrim(p_shipping ->> 'department'),
      btrim(p_shipping ->> 'phone'),
      0
    )
    returning id into v_order_id;
  else
    update public.orders
    set
      total_amount = p_total_amount,
      recipient_name = btrim(p_shipping ->> 'recipient_name'),
      shipping_address = btrim(p_shipping ->> 'address'),
      shipping_city = btrim(p_shipping ->> 'city'),
      shipping_department = btrim(p_shipping ->> 'department'),
      shipping_phone = btrim(p_shipping ->> 'phone'),
      shipping_amount = 0,
      updated_at = now()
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

revoke all on function public.create_checkout_order(uuid, uuid, numeric, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_checkout_order(uuid, uuid, numeric, jsonb, jsonb)
  to service_role;
