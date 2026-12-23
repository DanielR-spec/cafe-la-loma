import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCheckoutRequestHash, isUuid } from './checkout-idempotency.mjs';

const shipping = {
  recipient_name: 'Coffee Buyer',
  address: 'Calle 1',
  city: 'Bogotá',
  department: 'Cundinamarca',
  phone: '+57 300 1234567'
};
const itemA = {
  product_id: 'product-a',
  variant_id: 'variant-a',
  quantity: 1,
  unit_price: 30000
};
const itemB = {
  product_id: 'product-b',
  variant_id: 'variant-b',
  quantity: 2,
  unit_price: 45000
};

describe('checkout request idempotency', () => {
  it('accepts UUID keys and rejects missing or malformed keys', () => {
    assert.equal(isUuid('d1e2c3b4-a5f6-4789-8abc-1234567890ab'), true);
    assert.equal(isUuid('not-a-uuid'), false);
    assert.equal(isUuid(null), false);
  });

  it('hashes canonical cart ordering and binds provider, shipping and quantity', async () => {
    const request = { provider: 'mercado_pago', items: [itemA, itemB], shipping };
    const expected = await createCheckoutRequestHash(request);
    assert.equal(await createCheckoutRequestHash({ ...request, items: [itemB, itemA] }), expected);
    assert.notEqual(await createCheckoutRequestHash({ ...request, provider: 'stripe' }), expected);
    assert.notEqual(await createCheckoutRequestHash({
      ...request,
      shipping: { ...shipping, city: 'Medellín' }
    }), expected);
    assert.equal(await createCheckoutRequestHash({
      ...request,
      items: [{ ...itemA, unit_price: 30001 }, itemB]
    }), expected);
    assert.notEqual(await createCheckoutRequestHash({
      ...request,
      items: [{ ...itemA, quantity: 2 }, itemB]
    }), expected);
  });
});
