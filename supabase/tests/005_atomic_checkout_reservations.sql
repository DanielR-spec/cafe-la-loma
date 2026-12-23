begin;

do $$
declare
  u uuid := '11111111-1111-4111-8111-111111111111';
  p uuid := '22222222-2222-4222-8222-222222222222';
  v uuid := '33333333-3333-4333-8333-333333333333';
  v2 uuid := '33333333-3333-4333-8333-333333333334';
  pool uuid := '44444444-4444-4444-8444-444444444444';
  k1 uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  k2 uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  k3 uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  k4 uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  k5 uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  k6 uuid := 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  k7 uuid := '77777777-7777-4777-8777-777777777777';
  items jsonb;
  shipping jsonb := '{"recipient_name":"Test","address":"Street 1","city":"Test","department":"Test","phone":"1234567890"}';
  request jsonb;
  order1 uuid;
  attempt1 uuid;
  order2 uuid;
  order3 uuid;
  order4 uuid;
  order5 uuid;
  order6 uuid;
  order7 uuid;
  operator_id uuid;
  extra_order uuid;
  extra_key uuid;
  expected_checkout_url text;
  test_scan_id uuid;
  scan_result jsonb;
  mp jsonb;
  result text;
  stock bigint;
  rejected boolean := false;
  negative_case record;
  reservation_snapshot public.inventory_reservations%rowtype;
begin
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  insert into public.products (id, slug, name, is_published) values (p, 'test', 'Test', true);
  insert into public.product_variants (id, product_id, name, price)
    values (v, p, 'Test', 100);
  insert into public.inventory_pools (id, name, unit_label, available_units)
    values (pool, 'Test', 'unit', 20);
  insert into public.inventory_pool_variants (variant_id, pool_id, units_per_item)
    values (v, pool, 1);
  items := jsonb_build_array(jsonb_build_object(
    'product_id', p, 'variant_id', v, 'quantity', 1, 'unit_price', 100
  ));

  request := public.begin_checkout_reservation(u, k1, repeat('a', 64), 'mercado_pago', 100, items, shipping);
  order1 := (request ->> 'order_id')::uuid;
  select id into strict attempt1 from public.payment_attempts where order_id = order1;
  if exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50) where order_id = order1) then
    raise exception 'checkout without provider reference entered polling';
  end if;
  if (public.begin_checkout_reservation(u, k1, repeat('a', 64), 'mercado_pago', 100, items, shipping) ->> 'order_id')::uuid <> order1
    or not public.claim_mercado_pago_dispatch(u, k1)
    or public.claim_mercado_pago_dispatch(u, k1) then
    raise exception 'idempotency or dispatch claim failed';
  end if;
  begin
    perform public.begin_checkout_reservation(u, k1, repeat('f', 64), 'mercado_pago', 100, items, shipping);
  exception when sqlstate '22023' then
    rejected := true;
  end;
  if not rejected then raise exception 'different data accepted with same idempotency key'; end if;
  perform public.complete_checkout_attempt(u, k1, 'ORD111', 'https://example.test/checkout');
  if not exists (select 1 from public.inventory_reservations where order_id = order1 and expires_at > now())
    or not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50) where order_id = order1)
    or exists (select 1 from public.list_pending_mercado_pago_checkouts(attempt1, 50) where attempt_id = attempt1) then
    raise exception 'unexpired pending checkout was skipped or cursor was not exclusive';
  end if;
  select * into strict reservation_snapshot from public.inventory_reservations where order_id = order1;
  delete from public.inventory_reservations where order_id = order1;
  if not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50) where order_id = order1) then
    raise exception 'inconsistent missing reservation concealed pending checkout';
  end if;
  insert into public.inventory_reservations select (reservation_snapshot).*;
  update public.checkout_requests set status = 'dispatching' where order_id = order1;
  if not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50) where order_id = order1) then
    raise exception 'dispatched pending checkout with reference was skipped';
  end if;
  update public.checkout_requests set status = 'ready' where order_id = order1;
  update public.checkout_requests set provider_reference = null where order_id = order1;
  if not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50)
    where attempt_id = attempt1 and provider_reference = 'ORD111' and can_reconcile) then
    raise exception 'reference present only on attempt was skipped';
  end if;
  update public.checkout_requests set provider_reference = 'ORDMISMATCH' where order_id = order1;
  if not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50)
    where attempt_id = attempt1 and provider_reference = 'ORD111' and not can_reconcile) then
    raise exception 'inconsistent references were not flagged';
  end if;
  update public.checkout_requests set provider_reference = 'ORD111', status = 'closed' where order_id = order1;
  if not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50)
    where attempt_id = attempt1 and not can_reconcile) then
    raise exception 'closed checkout with pending attempt was skipped or treated as safe';
  end if;
  update public.checkout_requests set status = 'ready' where order_id = order1;
  insert into public.orders (user_id, total_amount, tracking_code)
    values (u, 100, 'ORPHAN-TEST') returning id into extra_order;
  insert into public.payment_attempts (order_id, provider, provider_reference, status, amount, currency)
  values (extra_order, 'mercado_pago', 'ORDORPHAN', 'pending', 100, 'COP');
  if not exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50)
    where order_id = extra_order and provider_reference = 'ORDORPHAN' and not can_reconcile) then
    raise exception 'attempt without checkout request was skipped or treated as safe';
  end if;
  delete from public.orders where id = extra_order;
  mp := jsonb_build_object('id', 'ORD111', 'external_reference', order1, 'status', 'processed',
    'status_detail', 'accredited', 'country_code', 'COL', 'currency', 'COP',
    'total_amount', '100', 'total_paid_amount', '100');
  insert into public.payment_attempts (order_id, provider, provider_reference, status, amount, currency, idempotency_key)
  values (order1, 'mercado_pago', 'ORDOTHER', 'pending', 100, 'COP', 'other-attempt');
  if (select count(*) from public.list_pending_mercado_pago_checkouts(null, 50) where order_id = order1) <> 2
    or exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50)
      where order_id = order1 and can_reconcile) then
    raise exception 'multiple pending attempts were hidden or treated as unambiguous';
  end if;
  result := public.reconcile_mercado_pago_order('multi-attempt-poll', 'scheduled_reconciliation', mp);
  if result <> 'manual_review'
    or (select status from public.orders where id = order1) <> 'pending'
    or (select status from public.inventory_reservations where order_id = order1) <> 'reserved' then
    raise exception 'ambiguous scheduled reconciliation modified the order or stock';
  end if;
  delete from public.payment_attempts where order_id = order1 and id <> attempt1;
  result := public.reconcile_mercado_pago_order('approval-1', 'test', mp);
  if result <> 'approved' then raise exception 'first approval: %', result; end if;
  if exists (select 1 from public.list_pending_mercado_pago_checkouts(null, 50) where order_id = order1) then
    raise exception 'approved checkout remained in pending polling';
  end if;
  select available_units into stock from public.inventory_pools where id = pool;
  result := public.reconcile_mercado_pago_order('approval-2', 'test', mp);
  if result <> 'approved' then raise exception 'repeated approval: %', result; end if;
  result := public.reconcile_mercado_pago_order('late-pending', 'test',
    mp || '{"status":"processing","status_detail":"waiting","total_paid_amount":"0"}'::jsonb);
  if result <> 'approved'
    or (select available_units from public.inventory_pools where id = pool) <> stock
    or (select status from public.inventory_reservations where order_id = order1) <> 'committed'
    or (select manual_review from public.payment_attempts where order_id = order1)
    or (select status from public.orders where id = order1) <> 'paid' then
    raise exception 'repeated or delayed approved event modified stock or state';
  end if;
  request := public.get_checkout_request(u, k1, repeat('f', 64), 'mercado_pago');
  if request ->> 'status' <> 'verified_terminal' or request ->> 'payment_status' <> 'approved' then
    raise exception 'verified approved checkout did not produce its terminal result';
  end if;
  update public.payment_attempts set manual_review = true where order_id = order1;
  if public.get_checkout_request(u, k1, repeat('a', 64), 'mercado_pago') ->> 'status' = 'verified_terminal' then
    raise exception 'payment needing review was treated as verified terminal';
  end if;
  update public.payment_attempts set manual_review = false where order_id = order1;
  update public.payments set amount = 99 where order_id = order1;
  if public.get_checkout_request(u, k1, repeat('a', 64), 'mercado_pago') ->> 'status' = 'verified_terminal' then
    raise exception 'inconsistent payment amount was treated as verified terminal';
  end if;
  update public.payments set amount = 100 where order_id = order1;
  update public.payment_webhook_events set process_status = 'manual_review'
  where provider_payment_id = 'ORD111';
  if public.get_checkout_request(u, k1, repeat('a', 64), 'mercado_pago') ->> 'status' = 'verified_terminal' then
    raise exception 'terminal checkout without processed provider event was accepted';
  end if;
  update public.payment_webhook_events set process_status = 'processed'
  where provider_payment_id = 'ORD111';

  request := public.begin_checkout_reservation(u, k2, repeat('b', 64), 'mercado_pago', 100, items, shipping);
  order2 := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, k2);
  perform public.mark_mercado_pago_dispatch_ambiguous(u, k2, 'provider_unreachable');
  if public.claim_mercado_pago_dispatch(u, k2)
    or (select status from public.checkout_requests where order_id = order2) <> 'manual_review'
    or (select recovery_reason from public.checkout_requests where order_id = order2) <> 'provider_unreachable'
    or (select status from public.inventory_reservations where order_id = order2) <> 'reserved' then
    raise exception 'ambiguous dispatch was not retained for review';
  end if;
  mp := mp || jsonb_build_object('id', 'ORD222', 'external_reference', order2);
  rejected := false;
  begin
    perform public.reconcile_mercado_pago_order('missing-actor', 'manual_reconciliation', mp);
  exception when sqlstate '22023' then
    rejected := true;
  end;
  if not rejected then raise exception 'manual reconciliation accepted without an actor'; end if;
  rejected := false;
  begin
    perform public.reconcile_mercado_pago_order('nonadmin-actor', 'manual_reconciliation', mp, u);
  exception when sqlstate '22023' then
    rejected := true;
  end;
  if not rejected then raise exception 'manual reconciliation accepted a non-admin actor'; end if;
  update public.profiles set role = 'admin' where id = u;
  result := public.reconcile_mercado_pago_order('recovered-approval', 'manual_reconciliation', mp, u);
  if result <> 'approved'
    or (select status from public.inventory_reservations where order_id = order2) <> 'committed'
    or (select recovery_reason from public.checkout_requests where order_id = order2) is not null
    or (select audit.actor_id from public.payment_manual_reconciliations audit
      join public.payment_webhook_events event on event.id = audit.event_id
      where event.event_id = 'recovered-approval') <> u then
    raise exception 'webhook did not recover an ambiguous dispatch';
  end if;
  result := public.reconcile_mercado_pago_order('approval-amount-conflict', 'test',
    mp || '{"total_amount":"99"}'::jsonb);
  if result <> 'manual_review' then raise exception 'mismatch did not reopen review'; end if;
  result := public.reconcile_mercado_pago_order('recovered-approval', 'manual_reconciliation', mp, u);
  if result <> 'approved'
    or (select status from public.checkout_requests where order_id = order2) <> 'ready'
    or (select status from public.inventory_reservations where order_id = order2) <> 'committed'
    or (select count(*) from public.payment_manual_reconciliations audit
      join public.payment_webhook_events event on event.id = audit.event_id
      where event.event_id = 'recovered-approval' and audit.result = 'approved') <> 2 then
    raise exception 'repeated processed manual event did not re-evaluate and audit current state';
  end if;
  select available_units into stock from public.inventory_pools where id = pool;
  result := public.reconcile_mercado_pago_order('approved-nonzero-failure', 'test',
    mp || '{"status":"failed","status_detail":"failed","total_paid_amount":"100"}'::jsonb);
  if result <> 'manual_review' then raise exception 'paid terminal contradiction was not flagged'; end if;
  result := public.reconcile_mercado_pago_order('approved-manual-zero-failure', 'manual_reconciliation',
    mp || '{"status":"failed","status_detail":"failed","total_paid_amount":"0"}'::jsonb, u);
  if result <> 'manual_review'
    or (select status from public.checkout_requests where order_id = order2) <> 'manual_review'
    or (select status from public.payment_attempts where order_id = order2) <> 'approved'
    or not (select manual_review from public.payment_attempts where order_id = order2)
    or (select status from public.payments where order_id = order2) <> 'approved'
    or (select status from public.orders where id = order2) <> 'paid'
    or (select status from public.inventory_reservations where order_id = order2) <> 'committed'
    or (select available_units from public.inventory_pools where id = pool) <> stock
    or (select count(*) from public.checkout_terminal_conflicts where order_id = order2 and resolved_at is null) <> 2
    or public.get_checkout_request(u, k2, repeat('b', 64), 'mercado_pago') ->> 'status' <> 'manual_review'
    or not exists (
      select 1 from public.payment_manual_reconciliations audit
      join public.payment_webhook_events event on event.id = audit.event_id
      where event.event_id = 'approved-manual-zero-failure' and audit.actor_id = u and audit.result = 'manual_review'
    ) then
    raise exception 'contradictory terminal manual response cleared review or changed paid stock';
  end if;
  if public.reconcile_mercado_pago_order('approved-auto-after-conflict', 'test', mp) <> 'manual_review' then
    raise exception 'automatic event cleared terminal conflict';
  end if;
  result := public.reconcile_mercado_pago_order('approved-manual-consistent', 'manual_reconciliation', mp, u);
  if result <> 'approved'
    or exists (select 1 from public.checkout_terminal_conflicts where order_id = order2 and resolved_at is null)
    or (select available_units from public.inventory_pools where id = pool) <> stock then
    raise exception 'consistent manual approval did not safely resolve conflicts';
  end if;
  result := public.reconcile_mercado_pago_order('approved-to-refunded', 'test',
    mp || '{"status":"refunded","status_detail":"refunded","total_paid_amount":"0"}'::jsonb);
  if result <> 'refunded' or (select available_units from public.inventory_pools where id = pool) <> stock then
    raise exception 'valid approved-to-refunded transition was not preserved';
  end if;
  result := public.reconcile_mercado_pago_order('refunded-to-approved', 'test', mp);
  if result <> 'manual_review'
    or (select status from public.payment_attempts where order_id = order2) <> 'refunded'
    or (select status from public.orders where id = order2) <> 'refunded'
    or (select status from public.inventory_reservations where order_id = order2) <> 'committed'
    or (select available_units from public.inventory_pools where id = pool) <> stock then
    raise exception 'refunded payment accepted a conflicting approved terminal state';
  end if;
  result := public.reconcile_mercado_pago_order('refunded-manual-consistent', 'manual_reconciliation',
    mp || '{"status":"refunded","status_detail":"refunded","total_paid_amount":"0"}'::jsonb, u);
  if result <> 'refunded'
    or exists (select 1 from public.checkout_terminal_conflicts where order_id = order2 and resolved_at is null) then
    raise exception 'consistent manual refund did not resolve terminal conflict';
  end if;

  request := public.begin_checkout_reservation(u, k3, repeat('c', 64), 'mercado_pago', 100, items, shipping);
  order3 := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, k3);
  update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = order3;
  if public.flag_stale_mercado_pago_checkouts() <> 1
    or (select recovery_reason from public.checkout_requests where order_id = order3) <> 'dispatch_outcome_unknown'
    or (select status from public.inventory_reservations where order_id = order3) <> 'reserved'
    or public.claim_mercado_pago_dispatch(u, k3) then
    raise exception 'stale dispatch not safely flagged';
  end if;

  rejected := false;
  begin
    perform public.begin_checkout_reservation(u, k4, repeat('d', 64), 'mercado_pago', 100, items, shipping);
  exception when sqlstate 'P0001' then
    rejected := sqlerrm = 'Unresolved checkout exists for account';
  end;
  if not rejected or (select count(*) from public.orders where user_id = u and status = 'pending') <> 1 then
    raise exception 'new tab or device was allowed to create an additional unresolved order';
  end if;
  u := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, k4, repeat('d', 64), 'mercado_pago', 100, items, shipping);
  order4 := (request ->> 'order_id')::uuid;
  update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = order4;
  if public.flag_stale_mercado_pago_checkouts() <> 2
    or (select recovery_reason from public.checkout_requests where order_id = order4) <> 'dispatch_not_confirmed'
    or (select status from public.inventory_reservations where order_id = order4) <> 'reserved' then
    raise exception 'stale undispatched request not flagged';
  end if;

  update public.inventory_reservations set status = 'released' where order_id = order4;
  mp := mp || jsonb_build_object('id', 'ORD444', 'external_reference', order4);
  result := public.reconcile_mercado_pago_order('released-approval', 'test', mp);
  if result <> 'manual_review'
    or not (select manual_review from public.payment_attempts where order_id = order4)
    or (select status from public.orders where id = order4) <> 'pending' then
    raise exception 'released reservation was not escalated';
  end if;

  update public.inventory_reservations set quantity = 2 where order_id = order3;
  mp := mp || jsonb_build_object('id', 'ORD333', 'external_reference', order3);
  result := public.reconcile_mercado_pago_order('inconsistent-approval', 'test', mp);
  if result <> 'manual_review'
    or (select status from public.orders where id = order3) <> 'pending' then
    raise exception 'inconsistent reservation was not escalated';
  end if;

  u := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, k5, repeat('e', 64), 'mercado_pago', 100, items, shipping);
  order5 := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, k5);
  perform public.complete_checkout_attempt(u, k5, 'ORD555', 'https://example.test/checkout');
  mp := mp || jsonb_build_object('id', 'ORD555', 'external_reference', order5,
    'status', 'expired', 'status_detail', 'expired', 'total_paid_amount', '0');
  select available_units into stock from public.inventory_pools where id = pool;
  result := public.reconcile_mercado_pago_order('expired-1', 'test', mp);
  if result <> 'cancelled' then raise exception 'first expiry: %', result; end if;
  result := public.reconcile_mercado_pago_order('expired-2', 'test', mp);
  if result <> 'cancelled' or
    (select available_units from public.inventory_pools where id = pool) <> stock + 1 then
    raise exception 'terminal events did not release stock exactly once';
  end if;
  request := public.get_checkout_request(u, k5, repeat('e', 64), 'mercado_pago');
  if request ->> 'status' <> 'verified_terminal' or request ->> 'payment_status' <> 'cancelled' then
    raise exception 'verified cancellation did not produce its terminal result';
  end if;
  result := public.reconcile_mercado_pago_order('late-paid', 'test',
    mp || '{"status":"processed","status_detail":"accredited","total_paid_amount":"100"}'::jsonb);
  if result <> 'manual_review' or (select available_units from public.inventory_pools where id = pool) <> stock + 1 then
    raise exception 'late payment after release was not escalated';
  end if;
  if public.get_checkout_request(u, k5, repeat('e', 64), 'mercado_pago') ->> 'status' = 'verified_terminal' then
    raise exception 'cancelled order with late ambiguous payment was treated as terminal';
  end if;
  result := public.reconcile_mercado_pago_order('late-refund-after-release', 'test',
    mp || '{"status":"refunded","status_detail":"refunded"}'::jsonb);
  if result <> 'manual_review' or (select available_units from public.inventory_pools where id = pool) <> stock + 1 then
    raise exception 'refund after stock release was not escalated';
  end if;

  insert into public.product_variants (id, product_id, name, price) values (v2, p, 'Second', 100);
  insert into public.inventory_pool_variants (variant_id, pool_id, units_per_item) values (v2, pool, 1);
  u := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, k6, repeat('f', 64), 'mercado_pago', 200,
    items || jsonb_build_array(jsonb_build_object(
      'product_id', p, 'variant_id', v2, 'quantity', 1, 'unit_price', 100)), shipping);
  order6 := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, k6);
  update public.inventory_reservations set status = 'committed'
    where order_id = order6 and variant_id = v;
  mp := mp || jsonb_build_object('id', 'ORD666', 'external_reference', order6,
    'status', 'processed', 'status_detail', 'accredited', 'total_amount', '200', 'total_paid_amount', '200');
  if public.reconcile_mercado_pago_order('mixed-approval', 'test', mp) <> 'manual_review'
    or (select status from public.orders where id = order6) <> 'pending' then
    raise exception 'mixed reservation states were not escalated';
  end if;

  u := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, k7, repeat('7', 64), 'mercado_pago', 100, items, shipping);
  order7 := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, k7);
  mp := mp || jsonb_build_object('id', 'ORD777', 'external_reference', order7,
    'total_amount', '100', 'total_paid_amount', '100');
  result := public.reconcile_mercado_pago_order('webhook-first', 'test', mp);
  if result <> 'approved' then raise exception 'webhook-before-response failed'; end if;
  perform public.complete_checkout_attempt(u, k7, 'ORD777', 'https://example.test/checkout');
  if (select status from public.inventory_reservations where order_id = order7) <> 'committed'
    or (select checkout_url from public.checkout_requests where order_id = order7) <> 'https://example.test/checkout'
    or (select status from public.orders where id = order7) <> 'paid' then
    raise exception 'provider response after webhook was not persisted safely';
  end if;

  operator_id := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (operator_id, '{}');
  update public.profiles set role = 'admin' where id = operator_id;
  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('8', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = extra_order;
  perform public.flag_stale_mercado_pago_checkouts();
  select available_units into stock from public.inventory_pools where id = pool;
  rejected := false;
  begin
    perform public.release_unclaimed_checkout(extra_order, u);
  exception when sqlstate '22023' then
    rejected := true;
  end;
  if not rejected then raise exception 'unclaimed release accepted a non-admin'; end if;
  result := public.release_unclaimed_checkout(extra_order, operator_id);
  if result <> 'released' then raise exception 'unclaimed release failed: %', result; end if;
  result := public.release_unclaimed_checkout(extra_order, operator_id);
  if result <> 'released'
    or (select available_units from public.inventory_pools where id = pool) <> stock + 1
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'released'
    or (select status from public.orders where id = extra_order) <> 'cancelled'
    or (select actor_id from public.checkout_unclaimed_releases where order_id = extra_order) <> operator_id
    or public.claim_mercado_pago_dispatch(u, extra_key) then
    raise exception 'unclaimed checkout was not released once with admin audit';
  end if;
  if public.get_checkout_request(u, extra_key, repeat('f', 64), 'mercado_pago') ->> 'status' <> 'released_unclaimed' then
    raise exception 'released checkout did not produce an unequivocal terminal result';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('9', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = extra_order;
  perform public.flag_stale_mercado_pago_checkouts();
  rejected := false;
  begin
    perform public.release_unclaimed_checkout(extra_order, operator_id);
  exception when sqlstate 'P0001' then
    rejected := true;
  end;
  if not rejected or (select status from public.inventory_reservations where order_id = extra_order) <> 'reserved' then
    raise exception 'ambiguous dispatched checkout was released';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('a', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  select available_units into stock from public.inventory_pools where id = pool;
  mp := jsonb_build_object('id', 'ORDREFUND', 'external_reference', extra_order,
    'status', 'refunded', 'status_detail', 'refunded', 'country_code', 'COL',
    'currency', 'COP', 'total_amount', '100', 'total_paid_amount', '0');
  result := public.reconcile_mercado_pago_order('refund-first', 'test', mp);
  if result <> 'refunded' then raise exception 'first refund: %', result; end if;
  result := public.reconcile_mercado_pago_order('refund-repeat', 'test', mp);
  if result <> 'refunded'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'committed'
    or (select status from public.orders where id = extra_order) <> 'refunded'
    or (select available_units from public.inventory_pools where id = pool) <> stock then
    raise exception 'first observed refund left stock reserved or returned it implicitly';
  end if;
  request := public.get_checkout_request(u, extra_key, repeat('a', 64), 'mercado_pago');
  if request ->> 'status' <> 'verified_terminal' or request ->> 'payment_status' <> 'refunded' then
    raise exception 'verified refund did not produce its terminal result';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('b', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  perform public.mark_mercado_pago_dispatch_ambiguous(u, extra_key, 'provider_unreachable');
  if public.get_checkout_request(u, extra_key, repeat('b', 64), 'mercado_pago') ->> 'status' <> 'manual_review'
    or public.get_checkout_request(gen_random_uuid(), extra_key, repeat('b', 64), 'mercado_pago') is not null then
    raise exception 'ambiguous checkout was treated as released or exposed to another user';
  end if;
  rejected := false;
  begin
    perform public.complete_checkout_attempt(u, extra_key, 'ORDAMBIGUOUS', 'https://example.test/checkout');
  exception when sqlstate 'P0001' then
    rejected := true;
  end;
  if not rejected then raise exception 'unrelated review reason was cleared by a late response'; end if;
  expected_checkout_url := 'https://www.mercadopago.com.co/checkout/v1/redirect?order_id=ORDPENDING';
  mp := jsonb_build_object('id', 'ORDPENDING', 'external_reference', extra_order,
    'status', 'created', 'status_detail', 'created', 'country_code', 'COL',
    'currency', 'COP', 'total_amount', '100', 'total_paid_amount', '0',
    'checkout_url', expected_checkout_url);
  result := public.reconcile_mercado_pago_order('pending-no-url', 'manual_reconciliation', mp, operator_id);
  if result <> 'manual_review' or (select status from public.checkout_requests where order_id = extra_order) <> 'manual_review' then
    raise exception 'pending recovery without checkout URL was not escalated';
  end if;
  result := public.reconcile_mercado_pago_order('pending-valid-url', 'manual_reconciliation', mp, operator_id, expected_checkout_url);
  if result <> 'pending'
    or (select checkout_requests.checkout_url from public.checkout_requests where order_id = extra_order) <> expected_checkout_url
    or (select status from public.checkout_requests where order_id = extra_order) <> 'ready' then
    raise exception 'pending recovery did not require and persist a verified checkout URL';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('c', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  mp := mp || jsonb_build_object('id', 'ORDEARLY', 'external_reference', extra_order);
  result := public.reconcile_mercado_pago_order('early-pending-no-url', 'test', mp);
  if result <> 'manual_review' then raise exception 'early pending was not escalated'; end if;
  rejected := false;
  begin
    perform public.complete_checkout_attempt(u, extra_key, 'ORDOTHER', expected_checkout_url);
  exception when sqlstate 'P0001' then
    rejected := true;
  end;
  if not rejected or (select status from public.checkout_requests where order_id = extra_order) <> 'manual_review' then
    raise exception 'early pending accepted a different provider reference';
  end if;
  expected_checkout_url := 'https://www.mercadopago.com.co/checkout/v1/redirect?order_id=ORDEARLY';
  perform public.complete_checkout_attempt(u, extra_key, 'ORDEARLY', expected_checkout_url);
  if (select status from public.checkout_requests where order_id = extra_order) <> 'ready'
    or (select checkout_url from public.checkout_requests where order_id = extra_order) <> expected_checkout_url
    or (select manual_review from public.payment_attempts where order_id = extra_order)
    or (select status from public.payment_attempts where order_id = extra_order) <> 'pending'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'reserved' then
    raise exception 'valid response did not resolve early pending without changing payment or stock';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('d', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  mp := mp || jsonb_build_object('id', 'ORDREJECT', 'external_reference', extra_order,
    'status', 'failed', 'status_detail', 'failed', 'total_paid_amount', '0');
  if public.reconcile_mercado_pago_order('contradictory-failure', 'test',
    mp || '{"total_paid_amount":"100"}'::jsonb) <> 'manual_review'
    or public.get_checkout_request(u, extra_key, repeat('d', 64), 'mercado_pago') ->> 'status' = 'verified_terminal'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'reserved' then
    raise exception 'failure with paid funds was treated as safe terminal';
  end if;
  result := public.reconcile_mercado_pago_order('manual-conflict-invalid-currency', 'manual_reconciliation',
    mp || '{"currency":"USD","total_paid_amount":"100"}'::jsonb, operator_id);
  if result <> 'manual_review'
    or (select count(*) from public.checkout_terminal_conflicts
      where order_id = extra_order and resolved_at is null) <> 2 then
    raise exception 'invalid currency concealed a separate paid-funds contradiction';
  end if;
  result := public.reconcile_mercado_pago_order('manual-bad-currency', 'manual_reconciliation',
    mp || '{"currency":"USD"}'::jsonb, operator_id);
  if result <> 'manual_review' then raise exception 'invalid currency was not rejected'; end if;
  result := public.reconcile_mercado_pago_order('manual-bad-amount', 'manual_reconciliation',
    mp || '{"total_amount":"99"}'::jsonb, operator_id);
  if result <> 'manual_review' then raise exception 'invalid amount was not rejected'; end if;
  if public.reconcile_mercado_pago_order('manual-still-pending', 'manual_reconciliation',
    mp || '{"status":"processing","status_detail":"waiting"}'::jsonb, operator_id) <> 'manual_review' then
    raise exception 'pending status incorrectly resolved the contradiction';
  end if;
  rejected := false;
  begin
    perform public.reconcile_mercado_pago_order('missing-type', null, mp);
  exception when sqlstate '22023' then
    rejected := true;
  end;
  if not rejected then raise exception 'missing event type bypassed conflict protection'; end if;
  if public.reconcile_mercado_pago_order('later-failure', 'test', mp) <> 'manual_review' then
    raise exception 'conflicting terminal state was cleared without an administrator';
  end if;
  if (select status from public.inventory_reservations where order_id = extra_order) <> 'reserved'
    or (select status from public.orders where id = extra_order) <> 'pending'
    or not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = extra_order and resolved_at is null)
    or (select count(*) from public.payment_manual_reconciliations audit
      join public.payment_webhook_events event on event.id = audit.event_id
      where event.event_id in ('manual-bad-currency', 'manual-bad-amount', 'manual-still-pending')
        and audit.result = 'manual_review') <> 3 then
    raise exception 'failed manual reconciliation lost conflict, stock, or audit history';
  end if;
  result := public.reconcile_mercado_pago_order('verified-failure', 'manual_reconciliation', mp, operator_id);
  if result <> 'manual_review'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'reserved'
    or not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = extra_order and kind = 'nonzero_paid' and resolved_at is null)
    or public.get_checkout_request(u, extra_key, repeat('d', 64), 'mercado_pago') ->> 'status' <> 'manual_review' then
    raise exception 'contradictory paid funds were resolved by a later zero-paid observation';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('d', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  mp := mp || jsonb_build_object('id', 'ORDREJECTCLEAN', 'external_reference', extra_order);
  result := public.reconcile_mercado_pago_order('clean-rejection', 'test', mp);
  if result <> 'rejected' then raise exception 'clean zero-paid failure was not rejected'; end if;
  select available_units into stock from public.inventory_pools where id = pool;
  result := public.reconcile_mercado_pago_order('rejected-to-cancelled', 'test',
    mp || '{"status":"canceled","status_detail":"canceled"}'::jsonb);
  if result <> 'manual_review'
    or (select status from public.payment_attempts where order_id = extra_order) <> 'rejected'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'released'
    or (select available_units from public.inventory_pools where id = pool) <> stock then
    raise exception 'different terminal no-payment states changed local status or stock';
  end if;
  result := public.reconcile_mercado_pago_order('rejected-manual-consistent', 'manual_reconciliation', mp, operator_id);
  if result <> 'rejected'
    or exists (select 1 from public.checkout_terminal_conflicts where order_id = extra_order and resolved_at is null)
    or (select available_units from public.inventory_pools where id = pool) <> stock then
    raise exception 'matching rejected state did not safely resolve terminal conflict';
  end if;

  for negative_case in
    select * from (values
      ('failed', 'rejected', 'canceled', 'cancelled'),
      ('canceled', 'cancelled', 'failed', 'rejected')
    ) as cases(initial_provider, initial_local, later_provider, later_local)
  loop
    u := gen_random_uuid();
    extra_key := gen_random_uuid();
    insert into auth.users (id, raw_user_meta_data) values (u, '{}');
    request := public.begin_checkout_reservation(u, extra_key, repeat('e', 64), 'mercado_pago', 100, items, shipping);
    extra_order := (request ->> 'order_id')::uuid;
    perform public.claim_mercado_pago_dispatch(u, extra_key);
    mp := jsonb_build_object('id', 'ORDNEG' || replace(extra_key::text, '-', ''), 'external_reference', extra_order,
      'status', negative_case.initial_provider, 'status_detail', negative_case.initial_provider,
      'country_code', 'COL', 'currency', 'COP', 'total_amount', '100', 'total_paid_amount', '0');
    result := public.reconcile_mercado_pago_order('negative-initial-' || extra_key, 'test', mp);
    if result <> negative_case.initial_local then raise exception 'initial no-payment state failed'; end if;
    select available_units into stock from public.inventory_pools where id = pool;
    mp := mp || jsonb_build_object('status', negative_case.later_provider, 'status_detail', negative_case.later_provider);
    result := public.reconcile_mercado_pago_order('negative-later-' || extra_key, 'test', mp);
    if result <> 'manual_review' then raise exception 'automatic equivalent terminal change bypassed review'; end if;

    result := public.reconcile_mercado_pago_order('negative-bad-amount-' || extra_key, 'manual_reconciliation',
      mp || '{"total_amount":"99"}'::jsonb, operator_id);
    if result <> 'manual_review' then raise exception 'mismatched provider amount was accepted'; end if;
    result := public.reconcile_mercado_pago_order('negative-bad-currency-' || extra_key, 'manual_reconciliation',
      mp || '{"currency":"USD"}'::jsonb, operator_id);
    if result <> 'manual_review' then raise exception 'mismatched provider currency was accepted'; end if;
    select * into strict reservation_snapshot from public.inventory_reservations where order_id = extra_order;
    delete from public.inventory_reservations where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-missing-reservation-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' then raise exception 'missing reservation was accepted'; end if;
    insert into public.inventory_reservations select (reservation_snapshot).*;
    update public.inventory_reservations set status = 'reserved' where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-bad-reservation-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' or (select available_units from public.inventory_pools where id = pool) <> stock then
      raise exception 'inconsistent reservation was accepted or moved stock';
    end if;
    update public.inventory_reservations set status = 'committed' where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-committed-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' then raise exception 'committed reservation was accepted'; end if;
    update public.inventory_reservations set status = 'released' where order_id = extra_order;
    update public.inventory_reservations set quantity = quantity + 1 where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-bad-quantity-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' then raise exception 'inconsistent reservation quantity was accepted'; end if;
    update public.inventory_reservations set quantity = quantity - 1 where order_id = extra_order;
    update public.payments set provider_reference = 'ORDOTHER' where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-bad-reference-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' then raise exception 'mismatched payment reference was accepted'; end if;
    update public.payments set provider_reference = mp ->> 'id' where order_id = extra_order;
    update public.payments set idempotency_key = 'other' where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-bad-key-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' then raise exception 'mismatched payment key was accepted'; end if;
    update public.payments set idempotency_key = extra_key::text where order_id = extra_order;
    update public.payments set status = 'approved' where order_id = extra_order;
    result := public.reconcile_mercado_pago_order('negative-bad-payment-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> 'manual_review' or (select available_units from public.inventory_pools where id = pool) <> stock then
      raise exception 'inconsistent payment was accepted or moved stock';
    end if;
    update public.payments set status = negative_case.initial_local where order_id = extra_order;
    rejected := false;
    begin
      perform public.reconcile_mercado_pago_order('negative-nonadmin-' || extra_key, 'manual_reconciliation', mp, u);
    exception when sqlstate '22023' then
      rejected := true;
    end;
    if not rejected then raise exception 'non-admin resolved negative terminal states'; end if;
    result := public.reconcile_mercado_pago_order('negative-resolved-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> negative_case.later_local
      or (select status from public.checkout_requests where order_id = extra_order) <> 'closed'
      or (select status from public.payment_attempts where order_id = extra_order) <> negative_case.later_local
      or (select status from public.payments where order_id = extra_order) <> negative_case.later_local
      or (select status from public.orders where id = extra_order) <> 'cancelled'
      or (select status from public.inventory_reservations where order_id = extra_order) <> 'released'
      or (select available_units from public.inventory_pools where id = pool) <> stock
      or exists (select 1 from public.checkout_terminal_conflicts where order_id = extra_order and resolved_at is null)
      or not exists (
        select 1 from public.payment_manual_reconciliations audit
        join public.payment_webhook_events event on event.id = audit.event_id
        where event.event_id = 'negative-resolved-' || extra_key and audit.actor_id = operator_id
          and audit.result = negative_case.later_local
      ) then
      raise exception 'equivalent no-payment terminal resolution changed stock or lacked audit';
    end if;
    result := public.reconcile_mercado_pago_order('negative-resolved-' || extra_key,
      'manual_reconciliation', mp, operator_id);
    if result <> negative_case.later_local or
      (select available_units from public.inventory_pools where id = pool) <> stock then
      raise exception 'repeated manual resolution was not safe';
    end if;
  end loop;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('f', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  mp := jsonb_build_object('id', 'ORDEVIDENCE', 'external_reference', extra_order,
    'status', 'failed', 'status_detail', 'failed', 'country_code', 'COL', 'currency', 'COP',
    'total_amount', '100', 'total_paid_amount', '0');
  if public.reconcile_mercado_pago_order('evidence-initial', 'test', mp) <> 'rejected' then
    raise exception 'evidence scenario did not reach rejected';
  end if;
  mp := mp || '{"status":"canceled","status_detail":"canceled"}'::jsonb;
  if public.reconcile_mercado_pago_order('evidence-conflict', 'test', mp) <> 'manual_review' then
    raise exception 'evidence scenario did not enter review';
  end if;
  select available_units into stock from public.inventory_pools where id = pool;
  result := public.reconcile_mercado_pago_order('evidence-approved', 'test',
    mp || '{"status":"processed","status_detail":"accredited","total_paid_amount":"100"}'::jsonb);
  if result <> 'manual_review' or not exists (select 1 from public.checkout_terminal_conflicts
    where order_id = extra_order and kind = 'unverified_observation' and observed_status = 'processed') then
    raise exception 'payment evidence observed during review was not recorded';
  end if;
  result := public.reconcile_mercado_pago_order('evidence-manual', 'manual_reconciliation', mp, operator_id);
  if result <> 'manual_review' or (select available_units from public.inventory_pools where id = pool) <> stock
    or not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = extra_order and kind = 'unverified_observation' and resolved_at is null) then
    raise exception 'payment evidence was lost or resolved as equivalent negative states';
  end if;
  result := public.reconcile_mercado_pago_order('evidence-original-negative', 'manual_reconciliation',
    mp || '{"status":"failed","status_detail":"failed"}'::jsonb, operator_id);
  if result <> 'manual_review'
    or (select status from public.checkout_requests where order_id = extra_order) <> 'manual_review'
    or (select status from public.payment_attempts where order_id = extra_order) <> 'rejected'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'released'
    or (select available_units from public.inventory_pools where id = pool) <> stock
    or not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = extra_order and kind = 'unverified_observation' and resolved_at is null)
    or not exists (
      select 1 from public.payment_manual_reconciliations audit
      join public.payment_webhook_events event on event.id = audit.event_id
      where event.event_id = 'evidence-original-negative' and audit.actor_id = operator_id
        and audit.result = 'manual_review'
    )
    or public.get_checkout_request(u, extra_key, repeat('f', 64), 'mercado_pago') ->> 'status' <> 'manual_review' then
    raise exception 'matching original rejection concealed later payment evidence';
  end if;
  update public.checkout_terminal_conflicts
  set resolved_at = now(), resolved_by = operator_id,
      resolution_event_id = (select id from public.payment_webhook_events where event_id = 'evidence-original-negative')
  where order_id = extra_order and kind = 'unverified_observation';
  result := public.reconcile_mercado_pago_order('evidence-resolved-history', 'manual_reconciliation',
    mp || '{"status":"failed","status_detail":"failed"}'::jsonb, operator_id);
  if result <> 'manual_review'
    or (select available_units from public.inventory_pools where id = pool) <> stock
    or not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = extra_order and kind = 'terminal_status' and resolved_at is null) then
    raise exception 'resolved historical payment evidence was ignored';
  end if;
  update public.checkout_terminal_conflicts
  set resolved_at = now(), resolved_by = operator_id,
      resolution_event_id = (select id from public.payment_webhook_events where event_id = 'evidence-original-negative')
  where order_id = extra_order and resolved_at is null;
  result := public.reconcile_mercado_pago_order('evidence-all-resolved-auto', 'test',
    mp || '{"status":"failed","status_detail":"failed"}'::jsonb);
  if result <> 'manual_review' then raise exception 'automatic rejection ignored resolved payment history'; end if;
  result := public.reconcile_mercado_pago_order('evidence-all-resolved-manual', 'manual_reconciliation',
    mp || '{"status":"failed","status_detail":"failed"}'::jsonb, operator_id);
  if result <> 'manual_review'
    or (select status from public.checkout_requests where order_id = extra_order) <> 'manual_review'
    or (select available_units from public.inventory_pools where id = pool) <> stock
    or public.get_checkout_request(u, extra_key, repeat('f', 64), 'mercado_pago') ->> 'status' <> 'manual_review' then
    raise exception 'negative reconciliation ignored resolved payment history';
  end if;

  u := gen_random_uuid();
  extra_key := gen_random_uuid();
  insert into auth.users (id, raw_user_meta_data) values (u, '{}');
  request := public.begin_checkout_reservation(u, extra_key, repeat('f', 64), 'mercado_pago', 100, items, shipping);
  extra_order := (request ->> 'order_id')::uuid;
  perform public.claim_mercado_pago_dispatch(u, extra_key);
  mp := jsonb_build_object('id', 'ORDEVIDENCEREVERSE', 'external_reference', extra_order,
    'status', 'canceled', 'status_detail', 'canceled', 'country_code', 'COL', 'currency', 'COP',
    'total_amount', '100', 'total_paid_amount', '0');
  result := public.reconcile_mercado_pago_order('reverse-evidence-initial', 'test', mp);
  if result <> 'cancelled' then raise exception 'reverse evidence scenario did not reach cancelled'; end if;
  result := public.reconcile_mercado_pago_order('reverse-evidence-conflict', 'test',
    mp || '{"status":"failed","status_detail":"failed"}'::jsonb);
  if result <> 'manual_review' then raise exception 'reverse terminal conflict was not recorded'; end if;
  result := public.reconcile_mercado_pago_order('reverse-evidence-approved', 'test',
    mp || '{"status":"processed","status_detail":"accredited","total_paid_amount":"100"}'::jsonb);
  if result <> 'manual_review' then raise exception 'reverse approval evidence was not held'; end if;
  select available_units into stock from public.inventory_pools where id = pool;
  result := public.reconcile_mercado_pago_order('reverse-evidence-original', 'manual_reconciliation', mp, operator_id);
  if result <> 'manual_review'
    or (select status from public.payment_attempts where order_id = extra_order) <> 'cancelled'
    or (select status from public.inventory_reservations where order_id = extra_order) <> 'released'
    or (select available_units from public.inventory_pools where id = pool) <> stock
    or not exists (select 1 from public.checkout_terminal_conflicts
      where order_id = extra_order and kind = 'unverified_observation' and resolved_at is null) then
    raise exception 'matching original cancellation concealed later payment evidence';
  end if;

  scan_result := public.get_checkout_reconciliation_health(120);
  if not (scan_result ->> 'never_invoked')::boolean then
    raise exception 'monitor did not detect a never-invoked scheduler';
  end if;
  scan_result := public.get_checkout_reconciliation_scan();
  test_scan_id := (scan_result ->> 'scan_id')::uuid;
  perform public.advance_checkout_reconciliation_scan(test_scan_id, null, '00000000-0000-4000-8000-000000000001', true, false, order1);
  scan_result := public.advance_checkout_reconciliation_scan(
    test_scan_id, '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', false, false, order1
  );
  if (scan_result ->> 'processed')::integer <> 2 or (scan_result ->> 'failures')::integer <> 1
    or not exists (select 1 from public.checkout_reconciliation_failures
      where scan_id = test_scan_id and order_id = order1 and attempt_id = '00000000-0000-4000-8000-000000000001') then
    raise exception 'reconciliation progress discarded failures';
  end if;
  rejected := false;
  begin
    perform public.advance_checkout_reconciliation_scan(test_scan_id, null, '00000000-0000-4000-8000-000000000003', false, false, order1);
  exception when sqlstate 'P0001' then
    rejected := true;
  end;
  if not rejected then raise exception 'stale reconciliation cursor was accepted'; end if;
  scan_result := public.advance_checkout_reconciliation_scan(
    test_scan_id, '00000000-0000-4000-8000-000000000002', null, false, true
  );
  if (scan_result ->> 'failures')::integer <> 1
    or (public.get_checkout_reconciliation_scan() ->> 'scan_id')::uuid = test_scan_id
    or (public.get_checkout_reconciliation_scan() ->> 'unacknowledged_failures')::integer <> 1
    or not exists (select 1 from public.checkout_reconciliation_reports
      where checkout_reconciliation_reports.scan_id = test_scan_id and failures = 1 and acknowledged_at is null)
    or (select last_invoked_at from public.checkout_reconciliation_scan where singleton) is null then
    raise exception 'reconciliation scan did not finish and rotate';
  end if;
  rejected := false;
  begin
    perform public.acknowledge_checkout_reconciliation_report(test_scan_id, u);
  exception when sqlstate '22023' then
    rejected := true;
  end;
  if not rejected then raise exception 'non-admin acknowledged reconciliation report'; end if;
  result := public.acknowledge_checkout_reconciliation_report(test_scan_id, operator_id);
  if result <> 'acknowledged' then raise exception 'acknowledgment failed'; end if;
  result := public.acknowledge_checkout_reconciliation_report(test_scan_id, operator_id);
  scan_result := public.get_checkout_reconciliation_scan();
  if result <> 'acknowledged'
    or (scan_result ->> 'unacknowledged_failures')::integer <> 0
    or not exists (select 1 from public.checkout_reconciliation_reports
      where checkout_reconciliation_reports.scan_id = test_scan_id and acknowledged_by = operator_id and acknowledged_at is not null)
    or not exists (select 1 from public.checkout_reconciliation_failures where scan_id = test_scan_id) then
    raise exception 'reconciliation report acknowledgment was not durable and auditable';
  end if;
  update public.checkout_reconciliation_scan
  set last_invoked_at = clock_timestamp() - interval '121 seconds',
      last_advanced_at = clock_timestamp() - interval '121 seconds'
  where singleton;
  scan_result := public.get_checkout_reconciliation_health(120);
  if not (scan_result ->> 'missing_invocation')::boolean
    or not (scan_result ->> 'stale_progress')::boolean
    or scan_result ->> 'last_completed_at' is null then
    raise exception 'monitor did not detect missing invocations or stale progress';
  end if;
  perform public.get_checkout_reconciliation_scan();
  scan_result := public.get_checkout_reconciliation_health(120);
  if (scan_result ->> 'missing_invocation')::boolean then
    raise exception 'monitor did not observe a resumed invocation';
  end if;

  if has_function_privilege('anon', 'public.claim_mercado_pago_dispatch(uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.list_pending_mercado_pago_checkouts(uuid,integer)', 'execute')
    or has_function_privilege('authenticated', 'public.flag_stale_mercado_pago_checkouts()', 'execute')
    or has_function_privilege('authenticated', 'public.reconcile_mercado_pago_order(text,text,jsonb,uuid,text)', 'execute')
    or has_function_privilege('authenticated', 'public.release_unclaimed_checkout(uuid,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.advance_checkout_reconciliation_scan(uuid,uuid,uuid,boolean,boolean,uuid)', 'execute')
    or has_function_privilege('authenticated', 'public.get_checkout_reconciliation_health(integer)', 'execute')
    or has_function_privilege('authenticated', 'public.acknowledge_checkout_reconciliation_report(uuid,uuid)', 'execute')
    or has_table_privilege('authenticated', 'public.payment_manual_reconciliations', 'select')
    or has_table_privilege('authenticated', 'public.checkout_terminal_conflicts', 'select')
    or has_function_privilege('service_role', 'public.finish_manual_reconciliation_audit(uuid,text)', 'execute')
    or has_table_privilege('authenticated', 'public.checkout_unclaimed_releases', 'select')
    or has_table_privilege('authenticated', 'public.checkout_reconciliation_scan', 'select')
    or has_table_privilege('authenticated', 'public.checkout_reconciliation_reports', 'select')
    or has_table_privilege('authenticated', 'public.checkout_reconciliation_failures', 'select') then
    raise exception 'privileged recovery RPC exposed to client';
  end if;
end;
$$;

rollback;
