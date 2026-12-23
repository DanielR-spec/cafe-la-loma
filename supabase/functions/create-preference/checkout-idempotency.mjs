export const isUuid = value =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

export const createCheckoutRequestHash = async ({ provider, items, shipping }) => {
  if (!['mercado_pago', 'stripe'].includes(provider) || !Array.isArray(items) || !shipping) {
    throw new TypeError('Invalid checkout request to hash');
  }
  const stableItems = items
    .map(item => ({
      variant_id: item.variant_id ?? item.variantId,
      quantity: item.quantity
    }))
    .sort((left, right) => left.variant_id.localeCompare(right.variant_id));
  const body = JSON.stringify({
    provider,
    items: stableItems,
    shipping: {
      recipient_name: shipping.recipient_name,
      address: shipping.address,
      city: shipping.city,
      department: shipping.department,
      phone: shipping.phone,
      email: shipping.email
    }
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
};
