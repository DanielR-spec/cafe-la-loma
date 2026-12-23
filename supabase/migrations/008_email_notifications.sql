-- One row per email already sent, so retries never send it twice.
create table public.email_notifications (
  key text primary key,
  sent_at timestamptz not null default now()
);

alter table public.email_notifications enable row level security;
revoke all on public.email_notifications from public, anon, authenticated;
grant select, insert on public.email_notifications to service_role;

create function public.pending_order_emails()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(pending), '[]'::jsonb)
  from (
    select o.id, o.tracking_code, o.total_amount, o.contact_email, o.recipient_name,
      o.shipping_address, o.shipping_city, o.shipping_department, o.shipping_phone,
      not exists (select 1 from public.email_notifications n where n.key = 'buyer:' || o.id) as needs_buyer,
      not exists (select 1 from public.email_notifications n where n.key = 'owner:' || o.id) as needs_owner,
      (select jsonb_agg(jsonb_build_object(
          'product', product.name, 'variant', variant.name,
          'quantity', item.quantity, 'unit_price', item.unit_price) order by product.name, variant.name)
        from public.order_items item
        join public.products product on product.id = item.product_id
        join public.product_variants variant on variant.id = item.variant_id
        where item.order_id = o.id) as items
    from public.orders o
    where o.status in ('paid', 'processing', 'shipped', 'completed')
      and (select count(*) from public.email_notifications n
           where n.key in ('buyer:' || o.id, 'owner:' || o.id)) < 2
    order by o.created_at
    limit 10
  ) pending;
$$;

-- Orders whose payment needs a person, and whether the payment check stopped running.
create function public.pending_payment_alert()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  with affected as (
    select o.tracking_code
    from public.orders o
    where exists (select 1 from public.checkout_requests c where c.order_id = o.id and c.status = 'manual_review')
      or exists (select 1 from public.checkout_reconciliation_failures f
                 where f.order_id = o.id and f.failed_at > now() - interval '1 hour')
    order by o.tracking_code
  ), state as (
    select coalesce((select jsonb_agg(tracking_code) from affected), '[]'::jsonb) as orders,
      coalesce((select last_invoked_at < now() - interval '10 minutes'
                from public.checkout_reconciliation_scan), true) as check_stalled
  ), alert as (
    -- A new key for a different situation, or once a day while it lasts.
    select orders, check_stalled, 'alert:' || current_date || ':' || md5(orders::text || check_stalled::text) as key
    from state
    where orders <> '[]'::jsonb or check_stalled
  )
  select to_jsonb(alert) from alert
  where not exists (select 1 from public.email_notifications n where n.key = alert.key);
$$;

revoke all on function public.pending_order_emails() from public, anon, authenticated;
revoke all on function public.pending_payment_alert() from public, anon, authenticated;
grant execute on function public.pending_order_emails() to service_role;
grant execute on function public.pending_payment_alert() to service_role;
