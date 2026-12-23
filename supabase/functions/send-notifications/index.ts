import { alertEmail, buyerEmail, deliveredEmail, ownerEmail, shippedEmail } from './emails.mjs';
import { sameSecret } from '../reconcile-expired-checkouts/reconciliation.mjs';

const FROM = 'Café La Loma <pedidos@cafelaloma.co>';

const SAMPLE_ORDER = {
  tracking_code: 'ORD-PRUEBA', total_amount: 30000, recipient_name: 'Cliente de prueba',
  shipping_address: 'Calle de prueba 1', shipping_city: 'Pasto', shipping_department: 'Nariño',
  shipping_phone: '+57 3000000000', contact_email: 'cliente@example.com', shipping_reference: 'Guía de ejemplo 12345',
  items: [{
    product: 'Caturra · Pergamino seco', variant: '1 kg', quantity: 1, unit_price: 30000,
    image: 'https://cafelaloma.co/images/catalog/caturra-pergamino.jpg'
  }]
};

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const secret = Deno.env.get('RECONCILIATION_SECRET');
  const provided = request.headers.get('x-reconciliation-secret');
  if (!secret || !provided || !sameSecret(secret, provided)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const apiKey = Deno.env.get('RESEND_API_KEY');
  const alertAddress = Deno.env.get('ALERT_EMAIL');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!apiKey || !alertAddress || !supabaseUrl || !serviceRoleKey) {
    return new Response('Notifications are not configured', { status: 503 });
  }

  const database = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
      method: 'POST',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        'Content-Type': 'application/json',
        ...headers
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) throw new Error(`Database request ${path} failed with ${response.status}`);
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  };

  const send = async (to: string, email: { subject: string; html: string; text: string }, key: string) => {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': key
      },
      body: JSON.stringify({ from: FROM, to: [to], ...email }),
      signal: AbortSignal.timeout(10_000)
    });
    if (!response.ok) {
      const detail = (await response.text()).replace(/[^\s"@]+@[^\s"@]+/g, '[email]').slice(0, 300);
      throw new Error(`Resend rejected the email with ${response.status}: ${detail}`);
    }
  };

  let sent = 0;
  let failures = 0;
  // A key is recorded only after Resend accepts the email, so failures are retried.
  const deliver = async (to: string, email: { subject: string; html: string; text: string }, key: string) => {
    try {
      await send(to, email, key);
      sent += 1;
      await database('email_notifications', { key }, { Prefer: 'resolution=ignore-duplicates' });
    } catch (error) {
      failures += 1;
      console.error('Unable to deliver notification', key, error instanceof Error ? error.message : '');
    }
  };

  const body = await request.json().catch(() => ({}));
  if (body?.test === true) {
    // Sample messages to the owner only; nothing is read from or written to orders.
    const stamp = Date.now();
    const samples = [
      buyerEmail(SAMPLE_ORDER),
      shippedEmail(SAMPLE_ORDER),
      ownerEmail(SAMPLE_ORDER)
    ];
    for (const [index, sample] of samples.entries()) {
      try {
        await send(alertAddress, { ...sample, subject: `[PRUEBA] ${sample.subject}` }, `test:${stamp}:${index}`);
        sent += 1;
      } catch (error) {
        failures += 1;
        console.error('Unable to deliver test notification', error instanceof Error ? error.message : '');
      }
    }
  } else {
    try {
      for (const order of await database('rpc/pending_order_emails', {})) {
        const customerEmails = [
          ['buyer', order.needs_buyer, buyerEmail],
          ['shipped', order.needs_shipped, shippedEmail],
          ['completed', order.needs_completed, deliveredEmail]
        ] as const;
        for (const [kind, needed, build] of customerEmails) {
          if (!needed) continue;
          const key = `${kind}:${order.id}`;
          if (order.contact_email) await deliver(order.contact_email, build(order), key);
          else await database('email_notifications', { key }, { Prefer: 'resolution=ignore-duplicates' });
        }
        if (order.needs_owner) await deliver(alertAddress, ownerEmail(order), `owner:${order.id}`);
      }
      const alert = await database('rpc/pending_payment_alert', {});
      if (alert) await deliver(alertAddress, alertEmail(alert), alert.key);
    } catch (error) {
      failures += 1;
      console.error('Unable to check notifications', error instanceof Error ? error.message : '');
    }
  }

  return new Response(JSON.stringify({ sent, failures }), {
    status: failures ? 502 : 200,
    headers: { 'Content-Type': 'application/json' }
  });
});
