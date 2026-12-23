Deno.test('Stripe is rejected before reservation or provider calls, even with credentials', async () => {
  const env = {
    ALLOWED_ORIGINS: 'https://checkout.test',
    CHECKOUT_ENABLED: 'true',
    SUPABASE_URL: 'https://supabase.test',
    SUPABASE_ANON_KEY: 'test-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role',
    STRIPE_SECRET_KEY: 'test-stripe-key'
  };
  const previous = Object.fromEntries(Object.keys(env).map(key => [key, Deno.env.get(key)]));
  const serveDescriptor = Object.getOwnPropertyDescriptor(Deno, 'serve');
  if (!serveDescriptor) throw new Error('Deno.serve is unavailable');
  const originalFetch = globalThis.fetch;
  const captured: { handler?: (request: Request) => Promise<Response> } = {};
  const requests: string[] = [];

  try {
    for (const [key, value] of Object.entries(env)) Deno.env.set(key, value);
    Object.defineProperty(Deno, 'serve', {
      configurable: true,
      value: (handler: (request: Request) => Promise<Response>) => { captured.handler = handler; }
    });
    globalThis.fetch = (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : String(input);
      requests.push(url);
      if (url !== 'https://supabase.test/auth/v1/user') {
        return Promise.reject(new Error(`Unexpected outbound request: ${url}`));
      }
      return Promise.resolve(new Response(JSON.stringify({
        id: '11111111-1111-4111-8111-111111111111',
        email: 'buyer@example.test',
        aud: 'authenticated',
        app_metadata: {},
        user_metadata: {}
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    };
    await import('../functions/create-preference/index.ts');
    if (!captured.handler) throw new Error('Checkout handler was not registered');
    for (const configured of [true, false]) {
      if (!configured) Deno.env.delete('STRIPE_SECRET_KEY');
      const response = await captured.handler(new Request('https://edge.test/create-preference', {
        method: 'POST',
        headers: {
          Origin: 'https://checkout.test',
          Authorization: 'Bearer test-token',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          provider: 'stripe',
          idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          items: [{ variantId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', quantity: 1 }],
          shipping: { recipientName: 'Test', address: 'Street', city: 'Test', department: 'Test', phone: '+57 3001234567', email: 'buyer@test.co' }
        })
      }));
      const body = await response.json();
      if (response.status !== 503 || body.code !== 'provider_disabled') {
        throw new Error(`Stripe was not explicitly disabled: ${response.status}`);
      }
    }
    if (requests.length !== 2) throw new Error('Unexpected request before Stripe rejection');
  } finally {
    globalThis.fetch = originalFetch;
    Object.defineProperty(Deno, 'serve', serveDescriptor);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});
