import { withPaidAmount } from './mercado-pago-orders.mjs';

// Frees the account for a new checkout by cancelling earlier Orders nobody has paid.
// Mercado Pago decides: paid or in-progress Orders are left untouched.
export const cancelUnpaidCheckouts = async ({ admin, userId, accessToken, fetcher = fetch }) => {
  const { data: checkouts, error } = await admin.from('checkout_requests')
    .select('order_id, provider_reference')
    .eq('user_id', userId)
    .eq('provider', 'mercado_pago')
    .in('status', ['ready', 'manual_review'])
    .not('provider_reference', 'is', null);
  if (error) return false;

  let released = false;
  for (const checkout of checkouts) {
    const url = `https://api.mercadopago.com/v1/orders/${encodeURIComponent(checkout.provider_reference)}`;
    const headers = { Authorization: `Bearer ${accessToken}` };
    const read = async () => {
      const response = await fetcher(url, { headers, signal: AbortSignal.timeout(10_000) });
      return response.ok ? response.json() : null;
    };
    try {
      let order = await read();
      if (order?.status === 'created') {
        const response = await fetcher(`${url}/cancel`, {
          method: 'POST',
          headers: { ...headers, 'X-Idempotency-Key': `cancel-${checkout.order_id}` },
          signal: AbortSignal.timeout(10_000)
        });
        if (!response.ok) {
          console.error('Unable to cancel unpaid order', checkout.order_id, response.status);
          continue;
        }
        order = await read();
      }
      if (order?.id !== checkout.provider_reference || order.external_reference !== checkout.order_id ||
        !['canceled', 'expired'].includes(order.status)) continue;

      const { data: result, error: reconcileError } = await admin.rpc('reconcile_mercado_pago_order', {
        p_event_id: `replaced:${checkout.provider_reference}`,
        p_event_type: 'replaced_checkout',
        p_provider_order: withPaidAmount(order),
        p_checkout_url: null
      });
      if (!reconcileError && result === 'cancelled') released = true;
    } catch {
      console.error('Unable to release unpaid order', checkout.order_id);
    }
  }
  return released;
};
