import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

const userId = '11111111-1111-4111-8111-111111111111';
const adminId = '22222222-2222-4222-8222-222222222222';
const productId = '33333333-3333-4333-8333-333333333333';
const variantId = '44444444-4444-4444-8444-444444444444';
const poolId = '55555555-5555-4555-8555-555555555555';

export async function runFakeProviderIntegration({ db, deno, denoDir, testFile }) {
  await db.query("insert into auth.users (id, raw_user_meta_data) values ($1,'{}'),($2,'{}')", [userId, adminId]);
  await db.query("update public.profiles set role = 'admin' where id = $1", [adminId]);
  await db.query('insert into public.products (id, slug, name, is_published) values ($1,$2,$3,true)', [productId, productId, 'Test']);
  await db.query('insert into public.product_variants (id, product_id, name, price) values ($1,$2,$3,100)', [variantId, productId, 'Test']);
  await db.query('insert into public.inventory_pools (id, name, unit_label, available_units) values ($1,$2,$3,10)', [poolId, 'Test', 'unit']);
  await db.query('insert into public.inventory_pool_variants (variant_id, pool_id, units_per_item) values ($1,$2,1)', [variantId, poolId]);

  const providerOrders = new Map();
  let loseNextResponse = false;
  let holdNextResponse = false;
  let heldResponse;
  let duplicateNextManualResult = false;
  let providerUnavailable = false;
  let posts = 0;
  let gets = 0;
  const rpc = {
    get_checkout_request: {
      sql: 'select public.get_checkout_request($1,$2,$3,$4) as result',
      args: p => [p.p_user_id, p.p_request_key, p.p_request_hash, p.p_provider]
    },
    begin_checkout_reservation: {
      sql: 'select public.begin_checkout_reservation($1,$2,$3,$4,$5,$6,$7) as result',
      args: p => [p.p_user_id, p.p_request_key, p.p_request_hash, p.p_provider, p.p_total_amount, JSON.stringify(p.p_items), JSON.stringify(p.p_shipping)]
    },
    claim_mercado_pago_dispatch: {
      sql: 'select public.claim_mercado_pago_dispatch($1,$2) as result',
      args: p => [p.p_user_id, p.p_request_key]
    },
    mark_mercado_pago_dispatch_ambiguous: {
      sql: 'select public.mark_mercado_pago_dispatch_ambiguous($1,$2,$3) as result',
      args: p => [p.p_user_id, p.p_request_key, p.p_reason]
    },
    complete_checkout_attempt: {
      sql: 'select public.complete_checkout_attempt($1,$2,$3,$4) as result',
      args: p => [p.p_user_id, p.p_request_key, p.p_provider_reference, p.p_checkout_url]
    },
    reconcile_mercado_pago_order: {
      sql: 'select public.reconcile_mercado_pago_order($1,$2,$3,$4,$5) as result',
      args: p => [p.p_event_id, p.p_event_type, JSON.stringify(p.p_provider_order), p.p_actor_id ?? null, p.p_checkout_url ?? null]
    },
    flag_stale_mercado_pago_checkouts: {
      sql: 'select public.flag_stale_mercado_pago_checkouts() as result', args: () => []
    },
    get_checkout_reconciliation_scan: {
      sql: 'select public.get_checkout_reconciliation_scan() as result', args: () => []
    },
    advance_checkout_reconciliation_scan: {
      sql: 'select public.advance_checkout_reconciliation_scan($1,$2,$3,$4,$5,$6) as result',
      args: p => [p.p_scan_id, p.p_expected_cursor, p.p_next_cursor, p.p_failed, p.p_finished, p.p_order_id]
    },
    release_unclaimed_checkout: {
      sql: 'select public.release_unclaimed_checkout($1,$2) as result',
      args: p => [p.p_order_id, p.p_actor_id]
    },
    acknowledge_checkout_reconciliation_report: {
      sql: 'select public.acknowledge_checkout_reconciliation_report($1,$2) as result',
      args: p => [p.p_scan_id, p.p_actor_id]
    }
  };
  const server = createServer(async (req, res) => {
    const send = (status, data, extra = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...extra });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      if (url.pathname === '/auth/v1/user') {
        const id = req.headers.authorization === 'Bearer admin-token' ? adminId : userId;
        return send(200, { id, email: 'buyer@example.test', aud: 'authenticated', app_metadata: {}, user_metadata: {} });
      }
      if (url.pathname === '/rest/v1/product_variants') {
        const { rows } = await db.query(`
          select v.id, v.product_id, v.name, v.price, v.currency,
                 json_build_object('name', p.name, 'is_published', p.is_published) as products
          from public.product_variants v join public.products p on p.id = v.product_id
          where v.id = $1 and v.is_active and p.is_published`, [variantId]);
        return send(200, rows);
      }
      if (url.pathname === '/rest/v1/profiles') {
        const id = url.searchParams.get('id')?.replace(/^eq\./, '');
        return send(200, (await db.query("select id from public.profiles where id = $1 and role = 'admin'", [id])).rows);
      }
      if (url.pathname === '/rest/v1/checkout_requests') {
        const id = url.searchParams.get('order_id')?.replace(/^eq\./, '');
        return send(200, (await db.query(
          "select order_id, status, provider_reference from public.checkout_requests where order_id = $1 and provider = 'mercado_pago'", [id]
        )).rows);
      }
      if (url.pathname.startsWith('/rest/v1/rpc/')) {
        if (url.pathname.endsWith('/list_pending_mercado_pago_checkouts')) {
          const { rows } = await db.query('select * from public.list_pending_mercado_pago_checkouts($1,$2)',
            [body.p_after, body.p_limit]);
          return send(200, rows);
        }
        if (url.pathname.endsWith('/reconcile_mercado_pago_order')
          && body.p_event_type === 'manual_reconciliation' && duplicateNextManualResult) {
          duplicateNextManualResult = false;
          return send(200, 'duplicate');
        }
        const operation = rpc[url.pathname.split('/').pop()];
        if (!operation) return send(404, { message: 'Unexpected RPC' });
        const { rows } = await db.query(operation.sql, operation.args(body));
        return send(200, rows[0].result);
      }
      if (url.pathname === '/provider/v1/orders' && req.method === 'POST') {
        posts += 1;
        const id = `ORDTEST${posts}`;
        const order = {
          id, external_reference: body.external_reference, currency: 'COP', country_code: 'COL',
          total_amount: body.total_amount, total_paid_amount: '0',
          status: 'created', status_detail: 'created',
          checkout_url: `https://www.mercadopago.com.co/checkout/v1/redirect?order_id=${id}`
        };
        providerOrders.set(id, order);
        if (holdNextResponse) {
          holdNextResponse = false;
          providerOrders.set(id, { ...order, checkout_url: null });
          heldResponse = () => {
            providerOrders.set(id, order);
            send(201, order);
          };
          return;
        }
        const drop = loseNextResponse;
        loseNextResponse = false;
        return send(201, order, drop ? { 'x-test-drop-response': 'true' } : {});
      }
      if (url.pathname.startsWith('/provider/v1/orders/') && req.method === 'GET') {
        gets += 1;
        if (providerUnavailable) return send(503, { error: 'unavailable' });
        const order = providerOrders.get(url.pathname.split('/').pop());
        return order ? send(200, order) : send(404, { error: 'not found' });
      }
      if (url.pathname === '/provider/v1/payments/123456' && req.method === 'GET') {
        const order = [...providerOrders.values()].at(-1);
        return send(200, { id: 123456, external_reference: order?.external_reference,
          status: 'approved', currency_id: 'COP', transaction_amount: '100' });
      }
      if (url.pathname === '/control/lose') {
        loseNextResponse = true;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/provider-unavailable') {
        providerUnavailable = body.value;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/multiple-attempts') {
        if (body.enabled) {
          await db.query(`insert into public.payment_attempts
            (order_id, provider, provider_reference, status, amount, currency, idempotency_key)
            select order_id, provider, provider_reference, 'pending', amount, currency, 'test-extra-attempt'
            from public.payment_attempts where order_id = $1 limit 1`, [body.orderId]);
        } else {
          await db.query("delete from public.payment_attempts where order_id = $1 and idempotency_key = 'test-extra-attempt'", [body.orderId]);
        }
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/scan-failures') {
        const { rows } = await db.query(
          'select attempt_id, order_id from public.checkout_reconciliation_failures where scan_id = $1', [body.scanId]
        );
        return send(200, rows);
      }
      if (url.pathname === '/control/duplicate-manual-result') {
        duplicateNextManualResult = true;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/create-report') {
        const scan = (await db.query('select public.get_checkout_reconciliation_scan() as result')).rows[0].result;
        await db.query('select public.advance_checkout_reconciliation_scan($1,null,null,false,true)', [scan.scan_id]);
        return send(200, { scanId: scan.scan_id });
      }
      if (url.pathname === '/control/hold') {
        holdNextResponse = true;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/held') {
        return send(200, { held: Boolean(heldResponse), id: [...providerOrders.keys()].at(-1) });
      }
      if (url.pathname === '/control/release-provider-response') {
        if (!heldResponse) return send(409, { error: 'no response held' });
        heldResponse();
        heldResponse = undefined;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/approve') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        Object.assign(order, { status: 'processed', status_detail: 'accredited', total_paid_amount: order.total_amount });
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/amount') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        order.total_amount = body.total_amount;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/payment-state') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        Object.assign(order, {
          status: body.status, status_detail: body.status_detail,
          total_paid_amount: body.total_paid_amount, currency: body.currency
        });
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/reconcile-provider') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        const { rows } = await db.query(
          "select public.reconcile_mercado_pago_order($1,'test',$2) as result",
          [body.eventId, JSON.stringify(order)]
        );
        return send(200, { result: rows[0].result });
      }
      if (url.pathname === '/control/reopen-review') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        const { rows } = await db.query(
          "select public.reconcile_mercado_pago_order($1,'test',$2) as result",
          [`reopen-${body.id}`, JSON.stringify({ ...order, total_amount: '99' })]
        );
        if (rows[0].result !== 'manual_review') return send(409, { error: 'review not opened' });
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/catalog') {
        await db.query('update public.product_variants set price = $1, is_active = $2 where id = $3',
          [body.price, body.active, variantId]);
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/create-unclaimed') {
        const { rows } = await db.query(
          'select public.begin_checkout_reservation($1,$2,$3,$4,$5,$6,$7) as result',
          [userId, 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'e'.repeat(64), 'mercado_pago', 100,
            JSON.stringify([{ product_id: productId, variant_id: variantId, quantity: 1, unit_price: 100 }]),
            JSON.stringify({ recipient_name: 'Test', address: 'Street', city: 'Test', department: 'Test', phone: '1234567890' })]
        );
        const orderId = rows[0].result.order_id;
        await db.query("update public.checkout_requests set updated_at = now() - interval '16 minutes' where order_id = $1", [orderId]);
        await db.query('select public.flag_stale_mercado_pago_checkouts()');
        return send(200, { orderId });
      }
      if (url.pathname === '/control/checkout-url') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        order.checkout_url = body.checkout_url;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/reference') {
        const order = providerOrders.get(body.id);
        if (!order) return send(404, { error: 'not found' });
        order.external_reference = body.external_reference;
        return send(200, { ok: true });
      }
      if (url.pathname === '/control/snapshot') {
        const checkout = (await db.query(
          'select * from public.checkout_requests where user_id = $1 order by created_at desc limit 1', [userId]
        )).rows[0];
        const order = checkout && (await db.query('select * from public.orders where id = $1', [checkout.order_id])).rows[0];
        const reservation = checkout && (await db.query('select * from public.inventory_reservations where order_id = $1', [checkout.order_id])).rows[0];
        const payment = checkout && (await db.query('select * from public.payments where order_id = $1', [checkout.order_id])).rows[0];
        const attempt = checkout && (await db.query('select * from public.payment_attempts where order_id = $1', [checkout.order_id])).rows[0];
        const pool = (await db.query('select available_units from public.inventory_pools where id = $1', [poolId])).rows[0];
        const events = (await db.query(`
          select event.event_type, audit.actor_id, audit.result, event.process_status
          from public.payment_webhook_events event
          left join public.payment_manual_reconciliations audit on audit.event_id = event.id
          where event.provider = 'mercado_pago' order by event.created_at`
        )).rows;
        const conflicts = checkout && (await db.query(
          'select * from public.checkout_terminal_conflicts where order_id = $1', [checkout.order_id]
        )).rows;
        return send(200, { checkout, order, reservation, payment, attempt, pool, events, conflicts, posts, gets, providerOrderId: [...providerOrders.keys()].at(-1) });
      }
      return send(404, { message: `Unexpected test path ${url.pathname}` });
    } catch (error) {
      return send(400, { message: error.message, code: error.code ?? 'test_error' });
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(deno, [
        'test', '--config', new URL('../functions/create-preference/deno.json', import.meta.url).pathname,
        '--allow-env', '--allow-net=127.0.0.1', testFile
      ], {
        stdio: 'inherit',
        env: { PATH: process.env.PATH, HOME: process.env.HOME, DENO_DIR: denoDir, TEST_BRIDGE: `http://127.0.0.1:${port}` }
      });
      child.on('error', reject);
      child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Deno integration exited ${code}`)));
    });
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}
