import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMercadoPagoOrder, validateMercadoPagoOrderResponse, withPaidAmount } from './mercado-pago-orders.mjs';

const checkout = {
  orderId: 'aa3aa350-cf70-4e16-86f3-f3495f0cf775',
  email: 'buyer@example.com',
  items: [{ id: 'coffee', title: 'Coffee', quantity: 2, unitPrice: 12500 }],
  returnUrls: {
    success: 'https://example.com/#/checkout?status=success',
    failure: 'https://example.com/#/checkout?status=failure',
    pending: 'https://example.com/#/checkout?status=pending'
  }
};

describe('Checkout Pro Orders', () => {
  it('creates the documented COP order request and hosted return URLs', () => {
    const body = buildMercadoPagoOrder(checkout);
    assert.equal(body.type, 'online');
    assert.equal(body.processing_mode, 'manual');
    assert.equal(body.capture_mode, 'automatic_async');
    assert.equal(body.expiration_time, 'P1D');
    assert.equal(body.total_amount, '25000');
    assert.equal(body.items[0].unit_price, '12500');
    // Mercado Pago rejects item codes over 30 characters, and variant ids are 36.
    const uuidItem = { ...checkout.items[0], id: checkout.orderId };
    assert.ok((buildMercadoPagoOrder({ ...checkout, items: [uuidItem] }).items[0].external_code ?? '').length <= 30);
    assert.equal(body.external_reference, checkout.orderId);
    assert.deepEqual(body.payer, { email: checkout.email });
    assert.equal(body.config.online.success_url, checkout.returnUrls.success);
    assert.equal(body.config.online.failure_url, checkout.returnUrls.failure);
    assert.equal(body.config.online.pending_url, checkout.returnUrls.pending);
  });

  it('rejects invalid quantities, fractional prices, zero totals and missing email', () => {
    for (const override of [
      { email: '' },
      { items: [{ ...checkout.items[0], quantity: 0 }] },
      { items: [{ ...checkout.items[0], unitPrice: 1.5 }] },
      { items: [{ ...checkout.items[0], unitPrice: 0 }] },
      { items: [{ ...checkout.items[0], quantity: Number.MAX_SAFE_INTEGER }] }
    ]) assert.throws(() => buildMercadoPagoOrder({ ...checkout, ...override }));
  });

  it('fills the paid amount that unpaid orders omit without inventing payments', () => {
    assert.equal(withPaidAmount({ status: 'created' }).total_paid_amount, '0');
    assert.equal(withPaidAmount({
      status: 'processed', transactions: { payments: [{ paid_amount: '30000.00' }] }
    }).total_paid_amount, '30000');
    assert.equal(withPaidAmount({ status: 'processed', total_paid_amount: '10.00' }).total_paid_amount, '10.00');
  });

  it('validates provider reference, amount, country, currency, and redirect domain', () => {
    const expected = buildMercadoPagoOrder(checkout);
    const response = {
      id: 'ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',
      external_reference: checkout.orderId,
      currency: 'COP',
      country_code: 'COL',
      total_amount: '25000.00',
      checkout_url: 'https://www.mercadopago.com.co/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9'
    };
    assert.equal(validateMercadoPagoOrderResponse(response, expected).id, response.id);
    for (const override of [
      { id: '123' }, { external_reference: 'another' }, { currency: 'USD' },
      { country_code: 'ARG' }, { total_amount: '25001' },
      { checkout_url: 'https://www.mercadopago.com.co.evil.example/' },
      { checkout_url: 'http://www.mercadopago.com.co/' },
      { checkout_url: 'https://www.mercadopago.com.co/checkout/v1/redirect?order_id=ORDTST999' }
    ]) assert.throws(() => validateMercadoPagoOrderResponse({ ...response, ...override }, expected));
  });
});
