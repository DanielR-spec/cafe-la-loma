const assertStatus = (response: Response, expected: number, label: string) => {
  if (response.status !== expected) throw new Error(`${label}: got ${response.status}, expected ${expected}`);
};

Deno.test('handlers enforce their own authentication when called without gateway JWT checks', async () => {
  const env = {
    ALLOWED_ORIGINS: 'https://checkout.test',
    CHECKOUT_ENABLED: 'true',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_ANON_KEY: 'test-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    MP_ACCESS_TOKEN: 'test-mp-token',
    MP_WEBHOOK_SECRET: 'test-webhook-secret',
    RECONCILIATION_SECRET: 'test-scheduler-secret'
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const descriptor = Object.getOwnPropertyDescriptor(Deno, 'serve');
  if (!descriptor) throw new Error('Deno.serve is unavailable');
  const handlers: Array<(request: Request) => Promise<Response>> = [];
  const calls: string[] = [];
  let paymentResponse: unknown = { id: 123456, external_reference: '33333333-3333-4333-8333-333333333333', status: 'approved' };
  let paymentStatus = 200;
  let malformedPaymentResponse = false;
  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    Object.defineProperty(Deno, 'serve', {
      configurable: true,
      value: (handler: (request: Request) => Promise<Response>) => { handlers.push(handler); }
    });
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      calls.push(`${request.method} ${url.pathname}`);
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
      if (url.hostname === 'supabase.test' && url.pathname === '/auth/v1/user') {
        const token = request.headers.get('authorization');
        if (token !== 'Bearer buyer-jwt' && token !== 'Bearer admin-jwt') return json({ message: 'invalid token' }, 401);
        const id = token === 'Bearer admin-jwt'
          ? '22222222-2222-4222-8222-222222222222'
          : '11111111-1111-4111-8111-111111111111';
        return json({ id, email: 'buyer@example.test', aud: 'authenticated', app_metadata: {}, user_metadata: {} });
      }
      if (url.hostname === 'supabase.test' && url.pathname === '/rest/v1/profiles') {
        return json(url.searchParams.get('id')?.includes('22222222-2222') ? [{ id: '22222222-2222-4222-8222-222222222222' }] : []);
      }
      if (url.hostname === 'supabase.test' && url.pathname.endsWith('/flag_stale_mercado_pago_checkouts')) return json(0);
      if (url.hostname === 'supabase.test' && url.pathname.endsWith('/get_checkout_reconciliation_scan')) {
        return json({ scan_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cursor: null, processed: 0, failures: 0, unacknowledged_failures: 0 });
      }
      if (url.hostname === 'supabase.test' && url.pathname.endsWith('/advance_checkout_reconciliation_scan')) {
        return json({ scan_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cursor: null, processed: 0, failures: 0, unresolved: 0, unacknowledged_failures: 0 });
      }
      if (url.hostname === 'supabase.test' && url.pathname.endsWith('/list_pending_mercado_pago_checkouts')) return json([]);
      if (url.hostname === 'supabase.test' && url.pathname.endsWith('/reconcile_mercado_pago_order')) return json('pending');
      if (url.hostname === 'api.mercadopago.com' && url.pathname === '/v1/orders/ORDTEST1') {
        return json({ id: 'ORDTEST1', external_reference: '33333333-3333-4333-8333-333333333333' });
      }
      if (url.hostname === 'api.mercadopago.com' && url.pathname === '/v1/payments/123456') {
        if (malformedPaymentResponse) return new Response('invalid JSON', { status: 200 });
        return json(paymentResponse, paymentStatus);
      }
      throw new Error(`Unexpected outbound call: ${url.hostname}${url.pathname}`);
    };
    await import('../functions/create-preference/index.ts');
    await import('../functions/payment-webhook/index.ts');
    await import('../functions/reconcile-expired-checkouts/index.ts');
    await import('../functions/reconcile-manual-checkout/index.ts');
    if (handlers.length !== 4) throw new Error('Expected four handlers');
    const [checkout, webhook, scheduler, manual] = handlers;
    const checkoutRequest = (token?: string) => new Request('https://edge.test/create-preference', {
      method: 'POST',
      headers: { Origin: 'https://checkout.test', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: '{}'
    });
    assertStatus(await checkout(checkoutRequest()), 401, 'checkout missing JWT');
    assertStatus(await checkout(checkoutRequest('invalid-jwt')), 401, 'checkout invalid JWT');
    assertStatus(await checkout(checkoutRequest('sb_publishable_fake')), 401, 'checkout API key is not user JWT');
    assertStatus(await checkout(checkoutRequest('buyer-jwt')), 400, 'checkout valid user reaches validation');

    const manualRequest = (token?: string) => new Request('https://edge.test/manual', {
      method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: '{}'
    });
    assertStatus(await manual(manualRequest()), 401, 'manual missing JWT');
    assertStatus(await manual(manualRequest('invalid-jwt')), 401, 'manual invalid JWT');
    assertStatus(await manual(manualRequest('buyer-jwt')), 403, 'manual non-admin');
    assertStatus(await manual(manualRequest('admin-jwt')), 400, 'manual admin reaches validation');

    const schedulerRequest = (secret?: string) => new Request('https://edge.test/scheduler', {
      method: 'POST', headers: secret ? { 'x-reconciliation-secret': secret } : {}
    });
    const callsBeforeScheduler = calls.length;
    assertStatus(await scheduler(schedulerRequest()), 401, 'scheduler missing secret');
    assertStatus(await scheduler(schedulerRequest('wrong-secret')), 401, 'scheduler invalid secret');
    Deno.env.delete('RECONCILIATION_SECRET');
    assertStatus(await scheduler(schedulerRequest(env.RECONCILIATION_SECRET)), 401, 'scheduler missing server secret');
    Deno.env.set('RECONCILIATION_SECRET', env.RECONCILIATION_SECRET);
    if (calls.length !== callsBeforeScheduler) throw new Error('Scheduler made calls without valid secret');
    assertStatus(await scheduler(schedulerRequest(env.RECONCILIATION_SECRET)), 200, 'scheduler valid secret without JWT');

    const url = 'https://edge.test/payment-webhook?data.id=ORDTEST1';
    const beforeWebhook = calls.length;
    Deno.env.delete('MP_WEBHOOK_SECRET');
    assertStatus(await webhook(new Request(url, { method: 'POST' })), 503, 'webhook missing server secret');
    Deno.env.set('MP_WEBHOOK_SECRET', env.MP_WEBHOOK_SECRET);
    assertStatus(await webhook(new Request(url, { method: 'POST' })), 401, 'webhook missing signature');
    assertStatus(await webhook(new Request(url, {
      method: 'POST', headers: { 'x-request-id': 'test', 'x-signature': `ts=1700000000,v1=${'0'.repeat(64)}` }
    })), 401, 'webhook invalid signature');
    if (calls.length !== beforeWebhook) throw new Error('Webhook made calls without valid signature');

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', encoder.encode(env.MP_WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signed = await crypto.subtle.sign('HMAC', key, encoder.encode('id:ordtest1;request-id:test;ts:1700000000;'));
    const digest = [...new Uint8Array(signed)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    assertStatus(await webhook(new Request(url, {
      method: 'POST', headers: { 'x-request-id': 'test', 'x-signature': `ts=1700000000,v1=${digest}` },
      body: JSON.stringify({ id: 'event-1', type: 'orders', data: { id: 'ORDTEST1' } })
    })), 200, 'signed webhook without JWT');

    const paymentRequestId = 'payment-test';
    const paymentSignature = await crypto.subtle.sign('HMAC', key,
      encoder.encode(`id:123456;request-id:${paymentRequestId};ts:1700000000;`));
    const paymentDigest = [...new Uint8Array(paymentSignature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const paymentRequest = (body: unknown, signature = paymentDigest) => new Request(
      'https://edge.test/payment-webhook?data.id=123456', {
        method: 'POST',
        headers: { 'x-request-id': paymentRequestId, 'x-signature': `ts=1700000000,v1=${signature}` },
        body: JSON.stringify(body)
      }
    );
    const notification = { id: 'payment-event', type: 'payment', action: 'payment.updated', data: { id: '123456' } };
    const beforePayment = calls.length;
    assertStatus(await webhook(paymentRequest(notification, '0'.repeat(64))), 401, 'payment invalid signature');
    assertStatus(await webhook(paymentRequest({ ...notification, data: { id: '123457' } })), 400, 'payment id mismatch');
    assertStatus(await webhook(paymentRequest({ ...notification, type: 'orders' })), 400, 'numeric payment cannot be an order');
    assertStatus(await webhook(paymentRequest({ ...notification, type: 'orders_v2' })), 400, 'unconfirmed orders_v2 payload');
    assertStatus(await webhook(paymentRequest({ ...notification, type: 'unsupported' })), 400, 'unknown topic');
    assertStatus(await webhook(paymentRequest({ ...notification, type: undefined })), 400, 'missing topic');
    if (calls.length !== beforePayment) throw new Error('Rejected notifications made outbound calls');
    assertStatus(await webhook(paymentRequest(notification)), 503, 'verified payment requires a proven Order association');
    paymentResponse = { id: 123457 };
    assertStatus(await webhook(paymentRequest(notification)), 409, 'provider payment id mismatch');
    paymentResponse = { id: '123456', status: 'approved' };
    paymentStatus = 404;
    assertStatus(await webhook(paymentRequest(notification)), 502, 'provider payment lookup failure');
    paymentStatus = 200;
    malformedPaymentResponse = true;
    assertStatus(await webhook(paymentRequest(notification)), 502, 'invalid provider payment response');
    malformedPaymentResponse = false;
    paymentResponse = { id: 9007199254740992 };
    assertStatus(await webhook(paymentRequest(notification)), 409, 'unsafe numeric provider id');
    if (calls.slice(beforePayment).some(call => call.includes('/v1/orders/') || call.includes('/rest/v1/rpc/'))) {
      throw new Error('Unassociated payment was treated as an Order or reconciled');
    }
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, 'serve', descriptor);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
