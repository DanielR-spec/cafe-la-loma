import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileMercadoPagoOrder } from './mercado-pago-orders.mjs';

const attempt = {
  provider_reference: 'ORDTST123',
  order_id: 'order-123',
  currency: 'COP',
  amount: '25000.00'
};
const order = {
  id: attempt.provider_reference,
  external_reference: attempt.order_id,
  currency: 'COP',
  total_amount: '25000.00',
  total_paid_amount: '25000.00',
  status: 'processed',
  status_detail: 'accredited'
};

describe('Mercado Pago Orders reconciliation', () => {
  it('approves only accredited orders paid in full', () => {
    assert.equal(reconcileMercadoPagoOrder(order, attempt), 'approved');
    assert.equal(reconcileMercadoPagoOrder({ ...order, total_paid_amount: '1' }, attempt), 'review');
    assert.equal(reconcileMercadoPagoOrder({ ...order, status_detail: 'partially_refunded' }, attempt), 'review');
    assert.equal(reconcileMercadoPagoOrder({ ...order, status_detail: 'unknown' }, attempt), 'review');
  });

  it('rejects mismatched attempt, reference, amount or currency', () => {
    for (const override of [
      { id: 'ORDTST999' }, { external_reference: 'other' },
      { total_amount: '25001' }, { currency: 'USD' }
    ]) assert.throws(() => reconcileMercadoPagoOrder({ ...order, ...override }, attempt));
  });

  it('keeps waiting states pending and distinguishes terminal and ambiguous states', () => {
    for (const status of ['created', 'processing', 'action_required']) {
      assert.equal(reconcileMercadoPagoOrder({ ...order, status }, attempt), 'pending');
    }
    assert.equal(reconcileMercadoPagoOrder({ ...order, status: 'failed', total_paid_amount: '0' }, attempt), 'rejected');
    assert.equal(reconcileMercadoPagoOrder({ ...order, status: 'canceled', total_paid_amount: '0' }, attempt), 'cancelled');
    for (const status of ['failed', 'canceled', 'expired']) {
      assert.equal(reconcileMercadoPagoOrder({ ...order, status }, attempt), 'review');
    }
    assert.equal(reconcileMercadoPagoOrder({ ...order, status: 'refunded', status_detail: 'refunded' }, attempt), 'refunded');
    assert.equal(reconcileMercadoPagoOrder({ ...order, status: 'charged_back' }, attempt), 'review');
    assert.equal(reconcileMercadoPagoOrder({ ...order, status: 'new_status' }, attempt), 'review');
  });
});
