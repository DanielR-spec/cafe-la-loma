import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createHandler, describeCatalog, toClaudeMessages } from './handler.mjs';

const ENV = {
  WHATSAPP_VERIFY_TOKEN: 'verify-me', WHATSAPP_APP_SECRET: 'app-secret', WHATSAPP_ACCESS_TOKEN: 'token',
  WHATSAPP_PHONE_NUMBER_ID: '999', ANTHROPIC_API_KEY: 'key', RESEND_API_KEY: 'resend', ALERT_EMAIL: 'owner@example.com',
  SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_ROLE_KEY: 'service'
};

// An in-memory stand-in for the database, WhatsApp, Claude and Resend.
const setup = (claudeReplies = [], env = ENV) => {
  const world = { messages: [], keys: new Set(), sent: [], emails: [], claude: [], pending: [] };
  const fetch = async (address, options) => {
    const url = new URL(address);
    const body = options.body && JSON.parse(options.body);
    const json = value => new Response(JSON.stringify(value));
    if (url.host === 'graph.facebook.com') {
      if (body.type === 'text') world.sent.push(body);
      return json({});
    }
    if (url.host === 'api.anthropic.com') {
      world.claude.push(body);
      const next = claudeReplies.shift();
      return next ? json(next) : new Response('overloaded', { status: 529 });
    }
    if (url.host === 'api.resend.com') {
      world.emails.push(body);
      return json({});
    }
    const table = url.pathname.replace('/rest/v1/', '');
    if (table === 'email_notifications') {
      if (body) world.keys.add(body.key);
      return json(world.keys.has(url.searchParams.get('key')?.slice(3)) ? [{}] : []);
    }
    if (table === 'rpc/lookup_order_by_tracking_code') {
      return json([{ id: 'internal', tracking_code: body.p_tracking_code, status: 'shipped', total_amount: 30000 }]);
    }
    if (table === 'product_variants') return json([]);
    if (body) {
      if (world.messages.some(message => message.id === body.id)) return json([]);
      world.messages.push(body);
      return json([body]);
    }
    const phone = url.searchParams.get('phone')?.slice(3);
    let rows = world.messages.filter(message => !phone || message.phone === phone);
    if (url.searchParams.get('direction')) rows = rows.filter(message => message.direction === 'in');
    else rows = [...rows].reverse();
    return json(rows.slice(0, Number(url.searchParams.get('limit'))));
  };
  const handler = createHandler({
    env: name => env[name], fetch, waitUntil: promise => world.pending.push(promise), wait: async () => {}
  });
  world.receive = async (message, signature) => {
    const rawBody = JSON.stringify({ entry: [{ changes: [{ value: {
      metadata: { phone_number_id: '999' },
      contacts: [{ wa_id: '573001112233', profile: { name: 'Ana' } }],
      messages: [{ from: '573001112233', type: 'text', ...message }]
    } }] }] });
    const response = await handler(new Request('https://fn.example', {
      method: 'POST',
      headers: { 'x-hub-signature-256': signature ?? `sha256=${createHmac('sha256', 'app-secret').update(rawBody).digest('hex')}` },
      body: rawBody
    }));
    await Promise.all(world.pending);
    return response;
  };
  world.handler = handler;
  return world;
};

const text = value => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: value }] });
const tool = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name, input }] });

test('verifies the webhook only with the right token', async () => {
  const { handler } = setup();
  const verify = token => handler(new Request(`https://fn.example?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=123`));
  const accepted = await verify('verify-me');
  assert.equal(await accepted.text(), '123');
  assert.equal((await verify('wrong')).status, 403);
});

test('rejects unsigned messages and stays off until configured', async () => {
  const forged = setup([text('hola')]);
  assert.equal((await forged.receive({ id: 'm1', text: { body: 'hola' } }, 'sha256=00')).status, 401);
  assert.equal(forged.messages.length, 0);
  const unconfigured = setup([], { ...ENV, ANTHROPIC_API_KEY: '' });
  assert.equal((await unconfigured.receive({ id: 'm1', text: { body: 'hola' } })).status, 503);
});

test('answers with order data once, even when Meta retries', async () => {
  const world = setup([tool('lookup_order', { tracking_code: 'ORD-ABC' }), text('¡Tu café va en camino!')]);
  const message = { id: 'm1', text: { body: '¿Dónde va ORD-ABC?' } };
  await world.receive(message);
  await world.receive(message);

  assert.deepEqual(world.sent.map(sent => [sent.to, sent.text.body]), [['573001112233', '¡Tu café va en camino!']]);
  const result = world.claude[1].messages.at(-1).content[0];
  assert.equal(JSON.parse(result.content).status, 'shipped');
  assert.ok(!result.content.includes('internal'));
});

test('emails the owner once when a person is needed or the model fails', async () => {
  const world = setup([tool('request_human', { reason: 'Quiere una devolución' }), text('Ya avisé.')]);
  await world.receive({ id: 'm1', text: { body: 'Quiero una devolución' } });
  await world.receive({ id: 'm2', text: { body: 'hola?' } });

  assert.equal(world.emails.length, 1);
  assert.match(world.emails[0].html, /https:\/\/wa\.me\/573001112233/);
  assert.match(world.sent.at(-1).text.body, /No puedo responder/);
});

test('does not call the model for attachments or beyond the hourly limit', async () => {
  const world = setup();
  await world.receive({ id: 'audio', type: 'audio' });
  assert.match(world.sent[0].text.body, /solo puedo leer/);
  for (let index = 0; index < 31; index += 1) {
    world.messages.push({ id: `old${index}`, phone: '573001112233', direction: 'in', body: 'x' });
  }
  await world.receive({ id: 'm1', text: { body: 'hola' } });
  assert.equal(world.sent.length, 1);
  assert.equal(world.claude.length, 0);
});

test('builds an alternating conversation that starts with the customer', () => {
  assert.deepEqual(toClaudeMessages([
    { direction: 'out', body: 'antiguo' },
    { direction: 'in', body: 'hola' },
    { direction: 'in', body: 'precio?' },
    { direction: 'out', body: 'claro' }
  ]), [{ role: 'user', content: 'hola\nprecio?' }, { role: 'assistant', content: 'claro' }]);
});

test('marks a presentation as sold out when its stock pool cannot cover one unit', () => {
  const variant = units => ({
    name: '5 kg', price: 100, products: { name: 'Caturra', slug: 'c', is_published: true },
    inventory_pool_variants: { units_per_item: 5000, is_active: true, inventory_pools: { available_units: units, is_active: true } }
  });
  assert.match(describeCatalog([variant(5000)]), /, disponible/);
  assert.match(describeCatalog([variant(4999)]), /, agotado/);
});
