-- The Edge Functions read these tables directly with the service role.
grant select on public.products, public.product_variants, public.profiles to service_role;

alter table public.orders
  add column contact_email text
    check (contact_email is null or (
      char_length(contact_email) <= 254 and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ));

alter function public.begin_checkout_reservation(uuid, uuid, text, text, numeric, jsonb, jsonb)
  rename to begin_checkout_reservation_base;

-- Saves the contact email in the same transaction that creates the order.
create function public.begin_checkout_reservation(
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
  v_result jsonb;
begin
  v_result := public.begin_checkout_reservation_base(
    p_user_id, p_request_key, p_request_hash, p_provider, p_total_amount, p_items, p_shipping
  );
  update public.orders
  set contact_email = nullif(btrim(p_shipping ->> 'email'), '')
  where id = (v_result ->> 'order_id')::uuid
    and user_id = p_user_id
    and contact_email is null;
  return v_result;
end;
$$;

revoke all on function public.begin_checkout_reservation(
  uuid, uuid, text, text, numeric, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.begin_checkout_reservation(
  uuid, uuid, text, text, numeric, jsonb, jsonb
) to service_role;
