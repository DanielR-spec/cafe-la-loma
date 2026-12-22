import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getVerifiedOrderStatus,
  getVerifiedPaymentStatus,
  paymentMatchesOrder,
  toMinorUnits
} from './payment-validation.mjs';

describe('Mercado Pago payment validation', () => {
  it('converts integer and decimal COP amounts safely', () => {
    assert.equal(toMinorUnits('12000'), 1200000);
    assert.equal(toMinorUnits('12000.50'), 1200050);
    assert.equal(toMinorUnits('12.999'), null);
  });

  it('requires exact amount and currency', () => {
    const order = { total_amount: 12000, currency: 'COP' };
    assert.equal(paymentMatchesOrder({
      transaction_amount: 12000,
      currency_id: 'COP'
    }, order), true);
    assert.equal(paymentMatchesOrder({
      transaction_amount: 11999,
      currency_id: 'COP'
    }, order), false);
    assert.equal(paymentMatchesOrder({
      transaction_amount: 12000,
      currency_id: 'USD'
    }, order), false);
  });

  it('does not downgrade paid orders and maps terminal statuses', () => {
    assert.equal(getVerifiedOrderStatus('paid', 'rejected'), 'paid');
    assert.equal(getVerifiedOrderStatus('pending', 'approved'), 'paid');
    assert.equal(getVerifiedOrderStatus('paid', 'refunded'), 'refunded');
    assert.equal(getVerifiedOrderStatus('refunded', 'approved'), 'refunded');
    assert.equal(getVerifiedOrderStatus('shipped', 'pending'), 'shipped');
    assert.equal(getVerifiedOrderStatus('pending', 'cancelled'), 'cancelled');
    assert.equal(getVerifiedOrderStatus('pending', 'pending'), 'pending');
  });

  it('keeps payment statuses monotonic for pending and refund webhook retries', () => {
    assert.equal(getVerifiedPaymentStatus('approved', 'pending'), 'approved');
    assert.equal(getVerifiedPaymentStatus('refunded', 'approved'), 'refunded');
    assert.equal(getVerifiedPaymentStatus('pending', 'approved'), 'approved');
  });
});
