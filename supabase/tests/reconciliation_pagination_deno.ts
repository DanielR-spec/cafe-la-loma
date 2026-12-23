const assert = (condition: unknown, message: string) => {
  if (!condition) throw new Error(message);
};

Deno.test('scheduler resumes stable pages and reports failures across interrupted scans', async () => {
  const env = {
    RECONCILIATION_SECRET: 'test-secret',
    MP_ACCESS_TOKEN: 'test-token',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role'
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, Deno.env.get(key)]));
  const originalFetch = globalThis.fetch;
  const descriptor = Object.getOwnPropertyDescriptor(Deno, 'serve');
  if (!descriptor) throw new Error('Deno.serve unavailable');
  let handler: ((request: Request) => Promise<Response>) | undefined;
  const ids = Array.from({ length: 1205 }, (_, i) =>
    `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const providerId = (id: string) => `ORD${id.replaceAll('-', '')}`;
  const orderIds = new Map(ids.map(id => [providerId(id), id]));
  const calls = new Map<string, number>();
  const failed = new Set([ids[10], ids[1004]]);
  let scan = { scan_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', cursor: null as string | null, processed: 0, failures: 0 };
  const reports: Array<{ scan_id: string; processed: number; failures: number; acknowledged: boolean }> = [];
  const unacknowledged = () => reports.filter(report => !report.acknowledged && report.failures > 0).length;
  let interrupt = true;
  let loseCompletionResponse = true;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    Object.defineProperty(Deno, 'serve', {
      configurable: true, value: (value: (request: Request) => Promise<Response>) => { handler = value; }
    });
    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.hostname === 'api.mercadopago.com') {
        const id = url.pathname.split('/').pop()!;
        const orderId = orderIds.get(id);
        if (!orderId) throw new Error('Unknown provider order');
        calls.set(orderId, (calls.get(orderId) ?? 0) + 1);
        if (failed.has(orderId)) return json({ message: 'unavailable' }, 503);
        return json({
          id, external_reference: orderId, status: 'created', total_amount: '100',
          currency: 'COP', country_code: 'COL',
          checkout_url: `https://www.mercadopago.com.co/checkout/v1/redirect?order_id=${id}`
        });
      }
      if (url.hostname !== 'supabase.test') throw new Error(`Unexpected host ${url.hostname}`);
      const body = await request.json();
      if (url.pathname.endsWith('/flag_stale_mercado_pago_checkouts')) return json(0);
      if (url.pathname.endsWith('/get_checkout_reconciliation_scan')) {
        return json({ ...scan, unacknowledged_failures: unacknowledged() });
      }
      if (url.pathname.endsWith('/list_pending_mercado_pago_checkouts')) {
        return json(ids.filter(id => body.p_after === null || id > body.p_after).slice(0, 17)
          .map(id => ({ attempt_id: id, order_id: id, provider_reference: providerId(id), can_reconcile: true })));
      }
      if (url.pathname.endsWith('/reconcile_mercado_pago_order')) return json('pending');
      if (url.pathname.endsWith('/advance_checkout_reconciliation_scan')) {
        if (interrupt && body.p_next_cursor === ids[603]) {
          interrupt = false;
          return json({ message: 'simulated checkpoint failure' }, 500);
        }
        if (body.p_scan_id !== scan.scan_id || body.p_expected_cursor !== scan.cursor) {
          return json({ message: 'stale cursor' }, 409);
        }
        assert(body.p_order_id === (body.p_finished ? null : body.p_next_cursor),
          'Checkpoints must identify both attempt and order');
        if (body.p_finished) {
          reports.push({ ...scan, acknowledged: false });
          const result = { ...scan, unresolved: 0, unacknowledged_failures: unacknowledged() };
          scan = { scan_id: crypto.randomUUID(), cursor: null, processed: 0, failures: 0 };
          if (loseCompletionResponse) {
            loseCompletionResponse = false;
            return json({ message: 'completion response lost after commit' }, 500);
          }
          return json(result);
        }
        scan = { ...scan, cursor: body.p_next_cursor, processed: scan.processed + 1,
          failures: scan.failures + Number(body.p_failed) };
        return json({ ...scan, unacknowledged_failures: unacknowledged() });
      }
      throw new Error(`Unexpected RPC ${url.pathname}`);
    };
    await import('../functions/reconcile-expired-checkouts/index.ts');
    if (!handler) throw new Error('Scheduler handler was not registered');
    const request = () => new Request('https://edge.test/scheduler', {
      method: 'POST', headers: { 'x-reconciliation-secret': env.RECONCILIATION_SECRET }
    });
    const runUntil = async (done: () => boolean) => {
      for (let invocation = 0; invocation < 12; invocation++) {
        const before = [...calls.values()].reduce((sum, count) => sum + count, 0);
        const response = await handler!(request());
        const after = [...calls.values()].reduce((sum, count) => sum + count, 0);
        assert(after - before <= 200, 'A run must not exceed the provider request cap');
        if (done()) return response;
        const incomplete = await response.json();
        assert(response.status === 502 && incomplete.incomplete && incomplete.reason === 'run_limit',
          'A capped scan must report incomplete progress');
      }
      throw new Error('Scan did not progress within the test budget');
    };
    let response = await runUntil(() => !interrupt);
    assert(response.status === 409 && scan.processed === 603 && scan.failures === 1,
      'Interrupted checkpoint must retain prior progress and failure');
    response = await runUntil(() => reports.length === 1);
    assert(response.status === 409 && reports.length === 1 && reports[0].processed === ids.length
      && reports[0].failures === 2 && !reports[0].acknowledged,
    'Lost completion response must leave a durable failure report');
    assert(ids.every(id => calls.has(id)) && calls.get(ids[603]) === 2,
      'Every row must be processed, with the uncheckpointed row retried');
    failed.clear();
    response = await runUntil(() => reports.length === 2);
    const next = await response.json();
    assert(response.status === 502 && next.processed === ids.length && next.failures === 0
      && next.unacknowledgedFailures === 1,
    'Later successful scans must report the unacknowledged failure');
    reports[0].acknowledged = true;
    response = await runUntil(() => reports.length === 3);
    const acknowledged = await response.json();
    assert(response.status === 200 && acknowledged.processed === ids.length && acknowledged.failures === 0,
      'A new scan may succeed after explicit acknowledgment');
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, 'serve', descriptor);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
