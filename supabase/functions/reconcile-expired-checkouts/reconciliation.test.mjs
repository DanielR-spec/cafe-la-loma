import assert from 'node:assert/strict';
import test from 'node:test';
import { makeReconciliationEventId, sameSecret } from './reconciliation.mjs';

test('reconciliation authorization compares full secrets', () => {
  assert.equal(sameSecret('test-secret', 'test-secret'), true);
  assert.equal(sameSecret('test-secret', 'test-secreu'), false);
  assert.equal(sameSecret('test-secret', 'short'), false);
});

test('reconciliation event IDs deduplicate the same provider state only', async () => {
  const order = {
    id: 'order-123',
    status: 'created',
    status_detail: 'waiting_transfer',
    total_paid_amount: '0.00',
    external_reference: 'local-order',
    total_amount: '15000.00',
    currency: 'COP',
    country_code: 'COL',
    checkout_url: 'https://www.mercadopago.com.co/checkout'
  };
  const first = await makeReconciliationEventId(order);
  assert.equal(first, await makeReconciliationEventId({ ...order }));
  assert.notEqual(
    first,
    await makeReconciliationEventId({ ...order, status: 'processed', total_paid_amount: '15000.00' })
  );
  for (const [field, value] of Object.entries({
    external_reference: 'other-order',
    total_amount: '1.00',
    currency: 'USD',
    country_code: 'ARG',
    checkout_url: 'https://example.test/'
  })) {
    assert.notEqual(first, await makeReconciliationEventId({ ...order, [field]: value }), field);
  }
  assert.match(first, /^reconcile:[a-f0-9]{64}$/);
});
