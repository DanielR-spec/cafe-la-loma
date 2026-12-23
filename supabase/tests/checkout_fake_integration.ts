const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

Deno.test('lost provider response is recovered only by verified provider state', async () => {
  const bridge = Deno.env.get('TEST_BRIDGE');
  if (!bridge) throw new Error('Missing local test bridge');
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
  const control = async (path: string, body?: unknown) => {
    const response = await originalFetch(`${bridge}/control/${path}`, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`Test control failed: ${path}`);
    return await response.json();
  };
  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    Object.defineProperty(Deno, 'serve', {
      configurable: true,
      value: (handler: (request: Request) => Promise<Response>) => { handlers.push(handler); }
    });
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.hostname !== 'supabase.test' && url.hostname !== 'api.mercadopago.com') {
        throw new Error(`Unexpected external host: ${url.hostname}`);
      }
      const target = new URL(bridge);
      target.pathname = `${url.hostname === 'api.mercadopago.com' ? '/provider' : ''}${url.pathname}`;
      target.search = url.search;
      const body = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.arrayBuffer();
      const response = await originalFetch(target, { method: request.method, headers: request.headers, body });
      if (response.headers.get('x-test-drop-response') === 'true') throw new TypeError('Simulated lost provider response');
      return response;
    };
    await import('../functions/create-preference/index.ts');
    await import('../functions/payment-webhook/index.ts');
    await import('../functions/reconcile-manual-checkout/index.ts');
    await import('../functions/reconcile-expired-checkouts/index.ts');
    assert(handlers.length === 4, 'Expected four actual Edge Function handlers');
    const [checkout, webhook, manual, scheduler] = handlers;
    const requestBody = {
      provider: 'mercado_pago', idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      items: [{ variantId: '44444444-4444-4444-8444-444444444444', quantity: 1 }],
      shipping: { recipientName: 'Test', address: 'Street', city: 'Test', department: 'Test', phone: '+57 3001234567', email: 'buyer@test.co' }
    };
    const checkoutRequest = (body: unknown) => new Request('https://edge.test/create-preference', {
      method: 'POST', headers: { Origin: 'https://checkout.test', Authorization: 'Bearer buyer-token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const manualRequest = (orderId: string, providerOrderId: string, token: string) =>
      new Request('https://edge.test/reconcile-manual-checkout', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, providerOrderId })
      });
    const releaseRequest = (orderId: string, token: string) =>
      new Request('https://edge.test/reconcile-manual-checkout', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, action: 'release_unclaimed' })
      });
    const schedulerRequest = () => new Request('https://edge.test/reconcile-expired-checkouts', {
      method: 'POST', headers: { 'x-reconciliation-secret': env.RECONCILIATION_SECRET }
    });

    await control('lose', {});
    assert((await checkout(checkoutRequest(requestBody))).status === 502, 'Lost response must remain ambiguous');
    let snapshot = await control('snapshot');
    assert(snapshot.posts === 1 && snapshot.checkout.status === 'manual_review' &&
      snapshot.reservation.status === 'reserved' && snapshot.order.status === 'pending',
    'Ambiguous request must retain stock and remain unpaid');
    const orderId = snapshot.order.id;
    const providerOrderId = snapshot.providerOrderId;
    const ambiguous = await checkout(checkoutRequest(requestBody));
    assert(ambiguous.status === 409 && (await ambiguous.json()).code !== 'checkout_released_unclaimed',
      'An ambiguous key must not be treated as safe to replace');
    assert((await checkout(checkoutRequest({ ...requestBody, idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }))).status === 409,
      'A new key for the same account must not create another order');
    assert((await manual(manualRequest(orderId, providerOrderId, 'buyer-token'))).status === 403, 'Only administrators may reconcile');
    assert((await manual(releaseRequest(orderId, 'admin-token'))).status === 409,
      'An uncertain dispatched checkout cannot be released by an administrator');
    assert((await manual(manualRequest(orderId, 'ORDMISSING', 'admin-token'))).status === 502, 'A provider 404 must not imply no payment');
    await control('reference', { id: providerOrderId, external_reference: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' });
    assert((await manual(manualRequest(orderId, providerOrderId, 'admin-token'))).status === 409,
      'A provider order associated with another local order must be rejected');
    await control('reference', { id: providerOrderId, external_reference: orderId });
    snapshot = await control('snapshot');
    assert(snapshot.posts === 1 && snapshot.checkout.status === 'manual_review' && snapshot.reservation.status === 'reserved',
      'Failed verification must retain stock and avoid another provider POST');

    await control('checkout-url', { id: providerOrderId, checkout_url: 'https://evil.test/checkout' });
    assert((await manual(manualRequest(orderId, providerOrderId, 'admin-token'))).status === 409,
      'Pending recovery without a valid checkout URL must remain in review');
    snapshot = await control('snapshot');
    assert(snapshot.checkout.status === 'manual_review' && snapshot.reservation.status === 'reserved',
      'An unusable URL must not create a ready checkout or release stock');
    await control('checkout-url', {
      id: providerOrderId,
      checkout_url: `https://www.mercadopago.com.co/checkout/v1/redirect?order_id=${providerOrderId}`
    });
    const recovered = await manual(manualRequest(orderId, providerOrderId, 'admin-token'));
    assert(recovered.status === 200 && (await recovered.json()).status === 'pending', 'Verified pending order must remain pending');
    snapshot = await control('snapshot');
    assert(snapshot.order.status === 'pending' && snapshot.reservation.status === 'reserved' &&
      snapshot.checkout.checkout_url?.includes(providerOrderId) &&
      snapshot.events.some((event: { event_type: string; actor_id: string }) =>
        event.event_type === 'manual_reconciliation' && event.actor_id === '22222222-2222-4222-8222-222222222222'),
    'Manual recovery must be auditable and cannot mark pending as paid');

    const beforePaymentNotification = snapshot;
    const paymentRequestId = 'payment-notification';
    const paymentTimestamp = '1700000000';
    const paymentKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const paymentSignature = await crypto.subtle.sign('HMAC', paymentKey,
      new TextEncoder().encode(`id:123456;request-id:${paymentRequestId};ts:${paymentTimestamp};`));
    const paymentDigest = [...new Uint8Array(paymentSignature)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const paymentNotification = await webhook(new Request('https://edge.test/payment-webhook?data.id=123456', {
      method: 'POST', headers: { 'x-request-id': paymentRequestId, 'x-signature': `ts=${paymentTimestamp},v1=${paymentDigest}` },
      body: JSON.stringify({ id: 'payment-event', type: 'payment', action: 'payment.updated', data: { id: '123456' } })
    }));
    snapshot = await control('snapshot');
    assert(paymentNotification.status === 503 && snapshot.order.status === 'pending'
      && snapshot.payment.status === 'pending' && snapshot.reservation.status === 'reserved'
      && snapshot.pool.available_units === beforePaymentNotification.pool.available_units
      && snapshot.events.length === beforePaymentNotification.events.length && snapshot.posts === 1,
    'An approved payment without a documented Order association must not change the order or stock');

    for (let index = 0; index < 2; index++) {
      const polled = await scheduler(schedulerRequest());
      assert(polled.status === 200 && (await polled.json()).processed === 1,
        'Each scan must poll the unexpired pending Order');
    }
    snapshot = await control('snapshot');
    assert(snapshot.order.status === 'pending' && snapshot.reservation.status === 'reserved'
      && snapshot.posts === 1, 'Repeated pending polls must not charge or release stock');
    await control('multiple-attempts', { orderId, enabled: true });
    await control('approve', { id: providerOrderId });
    const beforeAmbiguousPoll = await control('snapshot');
    const ambiguousPoll = await scheduler(schedulerRequest());
    const ambiguousReport = await ambiguousPoll.json();
    snapshot = await control('snapshot');
    const failures = await control('scan-failures', { scanId: ambiguousReport.scanId });
    assert(ambiguousPoll.status === 502 && ambiguousReport.processed === 2 && ambiguousReport.failures === 2
      && snapshot.gets === beforeAmbiguousPoll.gets + 2 && snapshot.events.length === beforeAmbiguousPoll.events.length
      && snapshot.order.status === 'pending' && snapshot.reservation.status === 'reserved'
      && snapshot.pool.available_units === beforeAmbiguousPoll.pool.available_units
      && failures.length === 2 && failures.every((failure: { order_id: string }) => failure.order_id === orderId)
      && failures[0].attempt_id !== failures[1].attempt_id,
    'Ambiguous attempts must both be queried and durably reported without reconciling or changing stock');
    await control('multiple-attempts', { orderId, enabled: false });
    await control('payment-state', { id: providerOrderId, status: 'created', status_detail: 'created',
      total_paid_amount: '0', currency: 'COP' });
    const acknowledgeAmbiguous = new Request('https://edge.test/reconcile-manual-checkout', {
      method: 'POST', headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'acknowledge_scan', scanId: ambiguousReport.scanId })
    });
    assert((await manual(acknowledgeAmbiguous)).status === 200, 'An admin must acknowledge ambiguous attempts');
    await control('provider-unavailable', { value: true });
    const unavailable = await scheduler(schedulerRequest());
    const unavailableReport = await unavailable.json();
    snapshot = await control('snapshot');
    assert(unavailable.status === 502 && unavailableReport.failures === 1
      && snapshot.order.status === 'pending' && snapshot.reservation.status === 'reserved',
    'Provider outage must retain the reservation and persist a failed scan');
    await control('provider-unavailable', { value: false });
    const afterOutage = await scheduler(schedulerRequest());
    const afterOutageReport = await afterOutage.json();
    assert(afterOutage.status === 502 && afterOutageReport.unacknowledgedFailures >= 1,
      'A later successful poll must not erase the failed report');
    const acknowledgeOutage = new Request('https://edge.test/reconcile-manual-checkout', {
      method: 'POST', headers: { Authorization: 'Bearer admin-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'acknowledge_scan', scanId: unavailableReport.scanId })
    });
    assert((await manual(acknowledgeOutage)).status === 200, 'A verified admin must acknowledge the failed report');

    await control('catalog', { price: 200, active: false });
    const resumed = await checkout(checkoutRequest(requestBody));
    assert(resumed.status === 200 && (await resumed.json()).init_point.includes(providerOrderId),
      'An existing checkout must resume even if the catalog changes');
    assert((await checkout(checkoutRequest({
      ...requestBody, items: [{ ...requestBody.items[0], quantity: 2 }]
    }))).status === 409, 'Changed cart must not reuse an idempotency key');
    assert((await control('snapshot')).posts === 1, 'Resume must not send another provider POST');
    await control('catalog', { price: 100, active: true });

    await control('approve', { id: providerOrderId });
    const polledApproval = await scheduler(schedulerRequest());
    snapshot = await control('snapshot');
    assert(polledApproval.status === 200 && snapshot.order.status === 'paid'
      && snapshot.payment.status === 'approved' && snapshot.reservation.status === 'committed'
      && snapshot.posts === 1, 'Polling a verified approval must commit stock once without a new provider POST');
    const getsBeforeInvalidSignature = (await control('snapshot')).gets;
    const invalidSignature = await webhook(new Request(`https://edge.test/payment-webhook?data.id=${providerOrderId}`, {
      method: 'POST', headers: { 'x-request-id': 'invalid', 'x-signature': `ts=1700000000,v1=${'0'.repeat(64)}` },
      body: JSON.stringify({ id: 'invalid-event' })
    }));
    assert(invalidSignature.status === 401 && (await control('snapshot')).gets === getsBeforeInvalidSignature,
      'Invalid webhook signature must be rejected before provider lookup');
    for (const index of [1, 2]) {
      const requestId = `request-${index}`;
      const timestamp = '1700000000';
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_WEBHOOK_SECRET),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const signed = await crypto.subtle.sign('HMAC', key,
        new TextEncoder().encode(`id:${providerOrderId.toLowerCase()};request-id:${requestId};ts:${timestamp};`));
      const digest = [...new Uint8Array(signed)].map(byte => byte.toString(16).padStart(2, '0')).join('');
      const response = await webhook(new Request(`https://edge.test/payment-webhook?data.id=${providerOrderId}`, {
        method: 'POST', headers: { 'x-request-id': requestId, 'x-signature': `ts=${timestamp},v1=${digest}` },
        body: JSON.stringify({ id: `event-${index}`, type: 'orders', data: { id: providerOrderId }, action: 'order.updated' })
      }));
      assert(response.status === 200, 'Verified provider webhook must reconcile');
    }
    snapshot = await control('snapshot');
    assert(snapshot.posts === 1 && snapshot.order.status === 'paid' && snapshot.reservation.status === 'committed',
      'Verified repeated approvals must commit stock once without a duplicate provider order');
    const paidRetry = await checkout(checkoutRequest(requestBody));
    const paidResult = await paidRetry.json();
    assert(paidRetry.status === 409 && paidResult.code === 'checkout_verified_terminal'
      && paidResult.paymentStatus === 'approved' && (await control('snapshot')).posts === 1,
    'Paid checkout without return redirect must expose its verified outcome without another provider POST');

    await control('lose', {});
    assert((await checkout(checkoutRequest({
      ...requestBody, idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    }))).status === 502, 'Second lost response must also remain ambiguous');
    snapshot = await control('snapshot');
    const secondOrder = snapshot.order.id;
    const secondProviderOrder = snapshot.providerOrderId;
    await control('approve', { id: secondProviderOrder });
    await control('amount', { id: secondProviderOrder, total_amount: '99' });
    assert((await manual(manualRequest(secondOrder, secondProviderOrder, 'admin-token'))).status === 409,
      'A mismatched provider amount must require manual review');
    snapshot = await control('snapshot');
    assert(snapshot.order.status === 'pending' && snapshot.reservation.status === 'reserved',
      'Amount mismatch must not mark paid or release stock');
    await control('amount', { id: secondProviderOrder, total_amount: '100' });
    const approved = await manual(manualRequest(secondOrder, secondProviderOrder, 'admin-token'));
    assert(approved.status === 200 && (await approved.json()).status === 'approved',
      'Correct independently retrieved amount must permit audited recovery');
    snapshot = await control('snapshot');
    assert(snapshot.posts === 2 && snapshot.order.status === 'paid' && snapshot.reservation.status === 'committed',
      'Manual approval must commit the correct reservation without additional POSTs');
    const approvalsBeforeRepeat = snapshot.events.filter((event: { result: string }) => event.result === 'approved').length;
    await control('reopen-review', { id: secondProviderOrder });
    await control('duplicate-manual-result', {});
    assert((await manual(manualRequest(secondOrder, secondProviderOrder, 'admin-token'))).status === 409
      && (await control('snapshot')).checkout.status === 'manual_review',
    'A duplicate RPC result must never be reported as a successful resolution');
    const repeatedApproval = await manual(manualRequest(secondOrder, secondProviderOrder, 'admin-token'));
    assert(repeatedApproval.status === 200 && (await repeatedApproval.json()).status === 'approved',
      'A repeated provider state must re-evaluate the current manual review');
    snapshot = await control('snapshot');
    assert(snapshot.checkout.status === 'ready' && snapshot.reservation.status === 'committed'
      && snapshot.posts === 2
      && snapshot.events.filter((event: { result: string }) => event.result === 'approved').length === approvalsBeforeRepeat + 1,
    'Repeated manual reconciliation must resolve current state and create an audit without another charge');
    const paidStock = snapshot.pool.available_units;
    await control('payment-state', {
      id: secondProviderOrder, status: 'failed', status_detail: 'failed', total_paid_amount: '100', currency: 'COP'
    });
    assert((await control('reconcile-provider', { id: secondProviderOrder, eventId: 'approved-contradiction' })).result === 'manual_review',
      'A contradictory paid terminal state must reopen review');
    await control('payment-state', {
      id: secondProviderOrder, status: 'failed', status_detail: 'failed', total_paid_amount: '0', currency: 'COP'
    });
    const conflictingManual = await manual(manualRequest(secondOrder, secondProviderOrder, 'admin-token'));
    assert(conflictingManual.status === 409 && (await conflictingManual.json()).status === 'manual_review',
      'Failed zero-paid state must not be reported as approved or resolved');
    snapshot = await control('snapshot');
    assert(snapshot.order.status === 'paid' && snapshot.payment.status === 'approved'
      && snapshot.attempt.status === 'approved' && snapshot.attempt.manual_review
      && snapshot.checkout.status === 'manual_review' && snapshot.reservation.status === 'committed'
      && snapshot.pool.available_units === paidStock && snapshot.posts === 2
      && snapshot.conflicts.length === 2 && snapshot.conflicts.every((conflict: { resolved_at: string | null }) => !conflict.resolved_at)
      && snapshot.events.some((event: { result: string; actor_id: string }) =>
        event.result === 'manual_review' && event.actor_id === '22222222-2222-4222-8222-222222222222'),
    'Contradictory manual result must preserve paid state, stock, conflict, and audit');
    const conflictingRetry = await checkout(checkoutRequest({
      ...requestBody, idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    }));
    assert(conflictingRetry.status === 409 && (await conflictingRetry.json()).code === 'unresolved_checkout'
      && (await control('snapshot')).posts === 2,
    'A contradictory paid attempt must not expose a safe terminal retry or create another provider order');
    await control('approve', { id: secondProviderOrder });
    const consistentApproval = await manual(manualRequest(secondOrder, secondProviderOrder, 'admin-token'));
    assert(consistentApproval.status === 200 && (await consistentApproval.json()).status === 'approved',
      'A consistent manual approval must resolve the conflicts');
    snapshot = await control('snapshot');
    assert(snapshot.checkout.status === 'ready' && snapshot.reservation.status === 'committed'
      && snapshot.pool.available_units === paidStock
      && snapshot.conflicts.every((conflict: { resolved_at: string | null }) => conflict.resolved_at),
    'Consistent resolution must leave stock unchanged and preserve conflict history');

    const unclaimed = await control('create-unclaimed', {});
    assert((await manual(releaseRequest(unclaimed.orderId, 'buyer-token'))).status === 403,
      'Only administrators may release an unclaimed checkout');
    assert((await manual(releaseRequest(unclaimed.orderId, 'admin-token'))).status === 200,
      'An administrator can release a demonstrably unclaimed checkout');
    assert((await manual(releaseRequest(unclaimed.orderId, 'admin-token'))).status === 200,
      'Releasing the same unclaimed checkout twice must be idempotent');
    snapshot = await control('snapshot');
    assert(snapshot.posts === 2 && snapshot.order.status === 'cancelled' && snapshot.reservation.status === 'released',
      'Unclaimed release must not send a provider POST');
    const released = await checkout(checkoutRequest({
      ...requestBody, idempotencyKey: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    }));
    assert(released.status === 409 && (await released.json()).code === 'checkout_released_unclaimed',
      'Audited unclaimed release must return the safe terminal code');

    await control('hold', {});
    const earlyResponse = checkout(checkoutRequest({
      ...requestBody, idempotencyKey: 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    }));
    let earlyId = '';
    for (let attempt = 0; attempt < 100; attempt++) {
      const state = await control('held');
      if (state.held) {
        earlyId = state.id;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert(earlyId, 'Provider did not hold checkout response');
    const earlyRequestId = 'early-pending-request';
    const timestamp = '1700000000';
    const signingKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.MP_WEBHOOK_SECRET),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signed = await crypto.subtle.sign('HMAC', signingKey,
      new TextEncoder().encode(`id:${earlyId.toLowerCase()};request-id:${earlyRequestId};ts:${timestamp};`));
    const digest = [...new Uint8Array(signed)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const earlyWebhook = await webhook(new Request(`https://edge.test/payment-webhook?data.id=${earlyId}`, {
      method: 'POST', headers: { 'x-request-id': earlyRequestId, 'x-signature': `ts=${timestamp},v1=${digest}` },
      body: JSON.stringify({ id: 'early-event', type: 'orders', data: { id: earlyId }, action: 'order.updated' })
    }));
    assert(earlyWebhook.status === 200 && (await control('snapshot')).checkout.status === 'manual_review',
      'Early pending webhook without URL must remain in review');
    await control('release-provider-response', {});
    const lateResponse = await earlyResponse;
    assert(lateResponse.status === 200 && (await lateResponse.json()).init_point.includes(earlyId),
      'Matching provider response must restore the pending checkout');
    snapshot = await control('snapshot');
    assert(snapshot.posts === 3 && snapshot.checkout.status === 'ready' &&
      snapshot.order.status === 'pending' && snapshot.reservation.status === 'reserved',
    'New key must create one attempt and preserve pending payment and reservation');

    await control('payment-state', {
      id: earlyId, status: 'failed', status_detail: 'failed', total_paid_amount: '0', currency: 'COP'
    });
    assert((await control('reconcile-provider', { id: earlyId, eventId: 'early-rejected' })).result === 'rejected',
      'A verified zero-paid failure may close a clean pending attempt');
    snapshot = await control('snapshot');
    assert(snapshot.order.status === 'cancelled' && snapshot.reservation.status === 'released'
      && snapshot.posts === 3, 'A verified rejection must release the reservation once');

    const newCheckout = await checkout(checkoutRequest({
      ...requestBody, idempotencyKey: '99999999-9999-4999-8999-999999999999'
    }));
    assert(newCheckout.status === 200, 'A verified terminal checkout permits a new explicit attempt');
    snapshot = await control('snapshot');
    const negativeOrderId = snapshot.order.id;
    const negativeProviderId = snapshot.providerOrderId;
    await control('payment-state', {
      id: negativeProviderId, status: 'failed', status_detail: 'failed', total_paid_amount: '0', currency: 'COP'
    });
    assert((await scheduler(schedulerRequest())).status === 200,
      'The scheduler must reconcile a zero-paid failure');
    snapshot = await control('snapshot');
    assert(snapshot.payment.status === 'rejected' && snapshot.reservation.status === 'released',
      'A verified zero-paid failure must release stock once');
    snapshot = await control('snapshot');
    const negativeStock = snapshot.pool.available_units;
    await control('payment-state', {
      id: negativeProviderId, status: 'canceled', status_detail: 'canceled', total_paid_amount: '0', currency: 'COP'
    });
    assert((await control('reconcile-provider', { id: negativeProviderId, eventId: 'negative-conflict' })).result === 'manual_review',
      'Automatic equivalent terminal change must require review');
    const negativeManual = await manual(manualRequest(negativeOrderId, negativeProviderId, 'admin-token'));
    assert(negativeManual.status === 200 && (await negativeManual.json()).status === 'cancelled',
      'An administrator must resolve verified equivalent no-payment states');
    snapshot = await control('snapshot');
    assert(snapshot.order.status === 'cancelled' && snapshot.payment.status === 'cancelled'
      && snapshot.attempt.status === 'cancelled' && snapshot.checkout.status === 'closed'
      && snapshot.reservation.status === 'released' && snapshot.pool.available_units === negativeStock
      && snapshot.posts === 4 && snapshot.conflicts.every((conflict: { resolved_by: string }) =>
        conflict.resolved_by === '22222222-2222-4222-8222-222222222222')
      && snapshot.events.some((event: { result: string; actor_id: string }) =>
        event.result === 'cancelled' && event.actor_id === '22222222-2222-4222-8222-222222222222'),
    'Resolution must be audited without another provider POST or stock movement');

    const evidenceCheckout = await checkout(checkoutRequest({
      ...requestBody, idempotencyKey: '88888888-8888-4888-8888-888888888888'
    }));
    assert(evidenceCheckout.status === 200, 'A clean terminal result permits a new explicit attempt');
    snapshot = await control('snapshot');
    const evidenceOrderId = snapshot.order.id;
    const evidenceProviderId = snapshot.providerOrderId;
    await control('payment-state', {
      id: evidenceProviderId, status: 'failed', status_detail: 'failed', total_paid_amount: '0', currency: 'COP'
    });
    assert((await control('reconcile-provider', { id: evidenceProviderId, eventId: 'evidence-rejected' })).result === 'rejected',
      'The first verified state must be rejected');
    await control('payment-state', {
      id: evidenceProviderId, status: 'canceled', status_detail: 'canceled', total_paid_amount: '0', currency: 'COP'
    });
    assert((await control('reconcile-provider', { id: evidenceProviderId, eventId: 'evidence-cancelled' })).result === 'manual_review',
      'A conflicting terminal state must enter review');
    await control('approve', { id: evidenceProviderId });
    assert((await control('reconcile-provider', { id: evidenceProviderId, eventId: 'evidence-approved' })).result === 'manual_review',
      'Payment evidence received during review must remain unresolved');
    snapshot = await control('snapshot');
    const evidenceStock = snapshot.pool.available_units;
    await control('payment-state', {
      id: evidenceProviderId, status: 'failed', status_detail: 'failed', total_paid_amount: '0', currency: 'COP'
    });
    const evidenceManual = await manual(manualRequest(evidenceOrderId, evidenceProviderId, 'admin-token'));
    assert(evidenceManual.status === 409 && (await evidenceManual.json()).status === 'manual_review',
      'The original rejected state must not conceal later approval evidence');
    snapshot = await control('snapshot');
    assert(snapshot.checkout.status === 'manual_review' && snapshot.attempt.status === 'rejected'
      && snapshot.payment.status === 'rejected' && snapshot.order.status === 'cancelled'
      && snapshot.reservation.status === 'released' && snapshot.pool.available_units === evidenceStock
      && snapshot.posts === 5 && snapshot.conflicts.some((conflict: { kind: string; resolved_at: string | null }) =>
        conflict.kind === 'unverified_observation' && !conflict.resolved_at)
      && snapshot.events.some((event: { result: string; actor_id: string }) =>
        event.result === 'manual_review' && event.actor_id === '22222222-2222-4222-8222-222222222222'),
    'Approval evidence, review audit, stock, and original payment state must be preserved');
    const blockedRetry = await checkout(checkoutRequest({
      ...requestBody, idempotencyKey: '77777777-7777-4777-8777-777777777777'
    }));
    assert(blockedRetry.status === 409 && (await control('snapshot')).posts === 5,
      'An unresolved attempt must block another provider POST for the account');

    const report = await control('create-report', {});
    const acknowledgeRequest = (token: string) => new Request('https://edge.test/reconcile-manual-checkout', {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'acknowledge_scan', scanId: report.scanId })
    });
    assert((await manual(acknowledgeRequest('buyer-token'))).status === 403,
      'A buyer cannot acknowledge a reconciliation report');
    assert((await manual(acknowledgeRequest('admin-token'))).status === 200,
      'An administrator must be able to acknowledge a specific report');
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, 'serve', descriptor);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
