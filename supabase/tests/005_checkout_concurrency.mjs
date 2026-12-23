import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const shipping = { recipient_name: 'Test', address: 'Street', city: 'Test', department: 'Test', phone: '1234567890' };

const waitForLock = async (monitor, pid) => {
  for (let count = 0; count < 150; count += 1) {
    const { rows } = await monitor.query(
      'select wait_event_type from pg_stat_activity where pid = $1', [pid]
    );
    if (rows[0]?.wait_event_type === 'Lock') return;
    await delay(20);
  }
  throw new Error('Second connection did not reach the expected PostgreSQL lock');
};

export async function runCheckoutConcurrencyTests({ client1, client2, monitor }) {
  const [pid1, pid2] = await Promise.all([client1, client2].map(async client =>
    (await client.query('select pg_backend_pid() as pid')).rows[0].pid
  ));
  for (const client of [client1, client2]) {
    await client.query("set statement_timeout = '4s'; set deadlock_timeout = '200ms'");
  }
  const product = randomUUID();
  const variant = randomUUID();
  const pool = randomUUID();
  await monitor.query('insert into public.products (id, slug, name, is_published) values ($1,$2,$3,true)', [product, product, 'Test']);
  await monitor.query('insert into public.product_variants (id, product_id, name, price) values ($1,$2,$3,100)', [variant, product, 'Test']);
  await monitor.query('insert into public.inventory_pools (id, name, unit_label, available_units) values ($1,$2,$3,10)', [pool, 'Test', 'unit']);
  await monitor.query('insert into public.inventory_pool_variants (variant_id, pool_id, units_per_item) values ($1,$2,1)', [variant, pool]);
  const items = [{ product_id: product, variant_id: variant, quantity: 1, unit_price: 100 }];
  const makeUser = async () => {
    const user = randomUUID();
    await monitor.query("insert into auth.users (id, raw_user_meta_data) values ($1,'{}')", [user]);
    return user;
  };
  const begin = (client, user, key, cart = items) => client.query(
    'select public.begin_checkout_reservation($1,$2,$3,$4,$5,$6,$7) as request',
    [user, key, 'a'.repeat(64), 'mercado_pago', 100, JSON.stringify(cart), JSON.stringify(shipping)]
  );
  const createClaimed = async () => {
    const user = await makeUser();
    const key = randomUUID();
    const order = (await begin(monitor, user, key)).rows[0].request.order_id;
    assert.equal((await monitor.query('select public.claim_mercado_pago_dispatch($1,$2) as claimed', [user, key])).rows[0].claimed, true);
    return { user, key, order };
  };
  const providerOrder = (order, id) => JSON.stringify({
    id, external_reference: order, status: 'processed', status_detail: 'accredited',
    country_code: 'COL', currency: 'COP', total_amount: '100', total_paid_amount: '100'
  });
  const complete = (client, fixture, id) => client.query(
    'select public.complete_checkout_attempt($1,$2,$3,$4)',
    [fixture.user, fixture.key, id, 'https://example.test/checkout']
  );
  const reconcile = (client, fixture, id) => client.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result',
    [randomUUID(), 'test', providerOrder(fixture.order, id)]
  );

  const responseFirst = await createClaimed();
  await client1.query('begin');
  await client1.query('select id from public.checkout_requests where order_id = $1 for update', [responseFirst.order]);
  const waitingWebhook = reconcile(client2, responseFirst, 'ORDRACE1');
  await waitForLock(monitor, pid2);
  await monitor.query('begin');
  try {
    await monitor.query('select id from public.payment_attempts where order_id = $1 for update nowait', [responseFirst.order]);
  } finally {
    await monitor.query('rollback');
  }
  await complete(client1, responseFirst, 'ORDRACE1');
  await client1.query('commit');
  assert.equal((await waitingWebhook).rows[0].result, 'approved');

  const webhookFirst = await createClaimed();
  await client2.query('begin');
  await client2.query('select id from public.checkout_requests where order_id = $1 for update', [webhookFirst.order]);
  const waitingResponse = complete(client1, webhookFirst, 'ORDRACE2');
  await waitForLock(monitor, pid1);
  assert.equal((await reconcile(client2, webhookFirst, 'ORDRACE2')).rows[0].result, 'approved');
  await client2.query('commit');
  await waitingResponse;
  const final = await monitor.query(
    `select o.status, r.status as reservation_status, c.checkout_url, p.status as payment_status
       from public.orders o join public.inventory_reservations r on r.order_id = o.id
       join public.checkout_requests c on c.order_id = o.id
       join public.payment_attempts p on p.order_id = o.id where o.id = $1`,
    [webhookFirst.order]
  );
  assert.deepEqual(final.rows[0], {
    status: 'paid', reservation_status: 'committed',
    checkout_url: 'https://example.test/checkout', payment_status: 'approved'
  });

  const pendingFirst = await createClaimed();
  const pendingOrder = JSON.stringify({
    id: 'ORDRACEPENDING', external_reference: pendingFirst.order, status: 'created',
    status_detail: 'created', country_code: 'COL', currency: 'COP',
    total_amount: '100', total_paid_amount: '0'
  });
  await client1.query('begin');
  assert.equal((await client1.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', [randomUUID(), 'test', pendingOrder]
  )).rows[0].result, 'manual_review');
  const waitingPendingResponse = complete(client2, pendingFirst, 'ORDRACEPENDING');
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  await waitingPendingResponse;
  assert.deepEqual((await monitor.query(`
    select c.status, c.checkout_url, p.manual_review, p.status as payment_status, r.status as reservation_status
    from public.checkout_requests c
    join public.payment_attempts p on p.order_id = c.order_id
    join public.inventory_reservations r on r.order_id = c.order_id
    where c.order_id = $1`, [pendingFirst.order])).rows[0], {
    status: 'ready', checkout_url: 'https://example.test/checkout',
    manual_review: false, payment_status: 'pending', reservation_status: 'reserved'
  });

  const scan = (await monitor.query('select public.get_checkout_reconciliation_scan() as result')).rows[0].result;
  const cursor = 'f0000000-0000-4000-8000-000000000001';
  await client1.query('begin');
  await client1.query(
    'select public.advance_checkout_reconciliation_scan($1,null,$2,false,false,$3)', [scan.scan_id, cursor, responseFirst.order]
  );
  const staleAdvance = client2.query(
    'select public.advance_checkout_reconciliation_scan($1,null,$2,false,false,$3)', [scan.scan_id, cursor, responseFirst.order]
  ).then(() => null, error => error);
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  const conflict = await staleAdvance;
  assert.equal(conflict?.code, 'P0001', 'a competing scheduler must not advance a stale cursor');
  const progressed = (await monitor.query('select public.get_checkout_reconciliation_scan() as result')).rows[0].result;
  assert.equal(progressed.processed, 1);
  await monitor.query('select public.advance_checkout_reconciliation_scan($1,$2,null,false,true)', [scan.scan_id, cursor]);

  const conflictFixture = await createClaimed();
  const conflictAdmin = await makeUser();
  await monitor.query("update public.profiles set role = 'admin' where id = $1", [conflictAdmin]);
  const failedOrder = {
    id: 'ORDCONFLICTRACE', external_reference: conflictFixture.order, status: 'failed',
    status_detail: 'failed', country_code: 'COL', currency: 'COP', total_amount: '100', total_paid_amount: '100'
  };
  assert.equal((await monitor.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', [randomUUID(), 'test', JSON.stringify(failedOrder)]
  )).rows[0].result, 'manual_review');
  await client1.query('begin');
  assert.equal((await client1.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3,$4) as result',
    [randomUUID(), 'manual_reconciliation', JSON.stringify({ ...failedOrder, currency: 'USD', total_paid_amount: '0' }), conflictAdmin]
  )).rows[0].result, 'manual_review');
  const waitingZeroPaid = client2.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result',
    [randomUUID(), 'test', JSON.stringify({ ...failedOrder, total_paid_amount: '0' })]
  );
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  assert.equal((await waitingZeroPaid).rows[0].result, 'manual_review');
  assert.deepEqual((await monitor.query(`
    select c.status, r.status as reservation_status,
      (select count(*)::int from public.checkout_terminal_conflicts t where t.order_id = c.order_id and t.resolved_at is null) as conflicts
    from public.checkout_requests c join public.inventory_reservations r on r.order_id = c.order_id
    where c.order_id = $1`, [conflictFixture.order])).rows[0],
  { status: 'manual_review', reservation_status: 'reserved', conflicts: 2 });

  const negativeFixture = await createClaimed();
  const negativeOrder = {
    id: 'ORDNEGATIVERACE', external_reference: negativeFixture.order, status: 'failed',
    status_detail: 'failed', country_code: 'COL', currency: 'COP', total_amount: '100', total_paid_amount: '0'
  };
  assert.equal((await monitor.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', [randomUUID(), 'test', JSON.stringify(negativeOrder)]
  )).rows[0].result, 'rejected');
  const cancelledOrder = { ...negativeOrder, status: 'canceled', status_detail: 'canceled' };
  assert.equal((await monitor.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', [randomUUID(), 'test', JSON.stringify(cancelledOrder)]
  )).rows[0].result, 'manual_review');
  const stockBefore = (await monitor.query('select available_units from public.inventory_pools where id = $1', [pool])).rows[0].available_units;
  await client1.query('begin');
  assert.equal((await client1.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3,$4) as result',
    [randomUUID(), 'manual_reconciliation', JSON.stringify(cancelledOrder), conflictAdmin]
  )).rows[0].result, 'cancelled');
  const waitingPaid = client2.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result',
    [randomUUID(), 'test', providerOrder(negativeFixture.order, negativeOrder.id)]
  );
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  assert.equal((await waitingPaid).rows[0].result, 'manual_review');
  const negativeState = (await monitor.query(`
    select c.status, r.status as reservation_status, p.status as payment_status,
      (select available_units from public.inventory_pools where id = $2) as stock
    from public.checkout_requests c
    join public.inventory_reservations r on r.order_id = c.order_id
    join public.payment_attempts p on p.order_id = c.order_id
    where c.order_id = $1`, [negativeFixture.order, pool])).rows[0];
  assert.deepEqual(negativeState, {
    status: 'manual_review', reservation_status: 'released', payment_status: 'cancelled', stock: stockBefore
  });

  const sameUser = await makeUser();
  await client1.query('begin');
  await begin(client1, sameUser, randomUUID());
  const secondRequest = begin(client2, sameUser, randomUUID()).then(
    () => null, error => error
  );
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  const error = await secondRequest;
  assert.equal(error?.message, 'Unresolved checkout exists for account');
  assert.equal((await monitor.query('select count(*)::int as count from public.orders where user_id = $1', [sameUser])).rows[0].count, 1);

  const concurrentEvent = await createClaimed();
  await complete(monitor, concurrentEvent, 'ORDRACE3');
  const eventId = randomUUID();
  const eventArgs = [eventId, 'test', providerOrder(concurrentEvent.order, 'ORDRACE3')];
  await client1.query('begin');
  assert.equal((await client1.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', eventArgs
  )).rows[0].result, 'approved');
  const duplicate = client2.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', eventArgs
  );
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  assert.equal((await duplicate).rows[0].result, 'duplicate');
  assert.equal((await monitor.query(
    'select status from public.inventory_reservations where order_id = $1', [concurrentEvent.order]
  )).rows[0].status, 'committed');

  const limitedVariant = randomUUID();
  const limitedPool = randomUUID();
  await monitor.query('insert into public.product_variants (id, product_id, name, price) values ($1,$2,$3,100)', [limitedVariant, product, 'Limited']);
  await monitor.query('insert into public.inventory_pools (id, name, unit_label, available_units) values ($1,$2,$3,1)', [limitedPool, 'Limited', 'unit']);
  await monitor.query('insert into public.inventory_pool_variants (variant_id, pool_id, units_per_item) values ($1,$2,1)', [limitedVariant, limitedPool]);
  const limitedItems = [{ product_id: product, variant_id: limitedVariant, quantity: 1, unit_price: 100 }];
  const firstUser = await makeUser();
  const secondUser = await makeUser();
  const firstKey = randomUUID();
  const secondKey = randomUUID();
  await client1.query('begin');
  const firstOrder = (await begin(client1, firstUser, firstKey, limitedItems)).rows[0].request.order_id;
  const oversell = begin(client2, secondUser, secondKey, limitedItems).then(() => null, caught => caught);
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  assert.equal((await oversell)?.message, 'Insufficient available stock');
  assert.equal((await monitor.query('select count(*)::int as count from public.orders where user_id = $1', [secondUser])).rows[0].count, 0);
  assert.equal((await monitor.query('select available_units from public.inventory_pools where id = $1', [limitedPool])).rows[0].available_units, '0');

  const mappedVariant = randomUUID();
  const oldPool = randomUUID();
  const newPool = randomUUID();
  await monitor.query('insert into public.product_variants (id, product_id, name, price) values ($1,$2,$3,100)', [mappedVariant, product, 'Mapped']);
  await monitor.query('insert into public.inventory_pools (id, name, unit_label, available_units) values ($1,$3,$4,10),($2,$3,$4,10)', [oldPool, newPool, 'Mapped', 'unit']);
  await monitor.query('insert into public.inventory_pool_variants (variant_id, pool_id, units_per_item) values ($1,$2,1)', [mappedVariant, oldPool]);
  const mappedItems = [{ product_id: product, variant_id: mappedVariant, quantity: 1, unit_price: 100 }];
  const mappedUser = await makeUser();
  await client1.query('begin');
  const mappedOrder = (await begin(client1, mappedUser, randomUUID(), mappedItems)).rows[0].request.order_id;
  const changeMapping = client2.query(
    'update public.inventory_pool_variants set pool_id = $1, units_per_item = 2 where variant_id = $2',
    [newPool, mappedVariant]
  );
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  await changeMapping;
  const mappedState = (await monitor.query(`
    select r.pool_id, r.reserved_units, a.available_units as old_units, b.available_units as new_units
    from public.inventory_reservations r
    join public.inventory_pools a on a.id = $2
    join public.inventory_pools b on b.id = $3 where r.order_id = $1`,
  [mappedOrder, oldPool, newPool])).rows[0];
  assert.deepEqual(mappedState, { pool_id: oldPool, reserved_units: '1', old_units: '9', new_units: '10' });

  const updatedFirstUser = await makeUser();
  await client1.query('begin');
  await client1.query(
    'update public.inventory_pool_variants set pool_id = $1, units_per_item = 3 where variant_id = $2',
    [oldPool, mappedVariant]
  );
  const waitingReservation = begin(client2, updatedFirstUser, randomUUID(), mappedItems);
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  const updatedFirstOrder = (await waitingReservation).rows[0].request.order_id;
  assert.deepEqual((await monitor.query(`
    select pool_id, reserved_units from public.inventory_reservations where order_id = $1`,
  [updatedFirstOrder])).rows[0], { pool_id: oldPool, reserved_units: '3' });
  assert.equal((await monitor.query('select available_units from public.inventory_pools where id = $1', [oldPool])).rows[0].available_units, '6');

  const claimedRaceUser = await makeUser();
  const claimedRaceKey = randomUUID();
  const claimedRaceOrder = (await begin(monitor, claimedRaceUser, claimedRaceKey, mappedItems)).rows[0].request.order_id;
  await monitor.query("update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = $1", [claimedRaceOrder]);
  await client1.query('begin');
  assert.equal((await client1.query('select public.claim_mercado_pago_dispatch($1,$2) as claimed', [claimedRaceUser, claimedRaceKey])).rows[0].claimed, true);
  await client1.query("update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = $1", [claimedRaceOrder]);
  const flagClaimed = client2.query('select public.flag_stale_mercado_pago_checkouts()');
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  await flagClaimed;
  const adminUser = await makeUser();
  await monitor.query("update public.profiles set role = 'admin' where id = $1", [adminUser]);
  const releaseError = await monitor.query(
    'select public.release_unclaimed_checkout($1,$2)', [claimedRaceOrder, adminUser]
  ).then(() => null, caught => caught);
  assert.equal(releaseError?.message, 'Checkout cannot be safely released');
  assert.equal((await monitor.query('select status from public.inventory_reservations where order_id = $1', [claimedRaceOrder])).rows[0].status, 'reserved');

  const unclaimedRaceUser = await makeUser();
  const unclaimedRaceKey = randomUUID();
  const unclaimedRaceOrder = (await begin(monitor, unclaimedRaceUser, unclaimedRaceKey, mappedItems)).rows[0].request.order_id;
  await monitor.query("update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = $1", [unclaimedRaceOrder]);
  await client1.query('begin');
  await client1.query('select public.flag_stale_mercado_pago_checkouts()');
  const lateClaim = client2.query('select public.claim_mercado_pago_dispatch($1,$2) as claimed', [unclaimedRaceUser, unclaimedRaceKey]);
  await waitForLock(monitor, pid2);
  await client1.query('commit');
  assert.equal((await lateClaim).rows[0].claimed, false);
  assert.equal((await monitor.query('select public.release_unclaimed_checkout($1,$2) as result', [unclaimedRaceOrder, adminUser])).rows[0].result, 'released');

  await monitor.query('select public.claim_mercado_pago_dispatch($1,$2)', [firstUser, firstKey]);
  await complete(monitor, { user: firstUser, key: firstKey }, 'ORDRACE4');
  const expired = JSON.stringify({
    id: 'ORDRACE4', external_reference: firstOrder, status: 'expired', status_detail: 'expired',
    country_code: 'COL', currency: 'COP', total_amount: '100', total_paid_amount: '0'
  });
  await client1.query('begin');
  assert.equal((await client1.query(
    'select public.reconcile_mercado_pago_order($1,$2,$3) as result', [randomUUID(), 'test', expired]
  )).rows[0].result, 'cancelled');
  const duringRelease = await begin(client2, secondUser, secondKey, limitedItems).then(() => null, caught => caught);
  assert.equal(duringRelease?.message, 'Insufficient available stock');
  await client1.query('commit');
  assert.ok((await begin(client2, secondUser, secondKey, limitedItems)).rows[0].request.order_id);
  assert.equal((await monitor.query('select available_units from public.inventory_pools where id = $1', [limitedPool])).rows[0].available_units, '0');
}
