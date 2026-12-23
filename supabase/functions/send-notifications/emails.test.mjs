import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertEmail, buyerEmail, deliveredEmail, ownerEmail, shippedEmail } from './emails.mjs';

const order = {
  tracking_code: 'ORD-1',
  total_amount: '62000.00',
  recipient_name: '<a href="https://evil.example">Ana</a>',
  shipping_address: 'Calle 1',
  shipping_city: 'Pasto',
  shipping_department: 'Nariño',
  shipping_phone: '+57 3000000000',
  contact_email: 'ana@correo.co',
  items: [{ product: 'Café', variant: '250 g', quantity: 2, unit_price: '31000.00' }]
};

test('order emails show the purchase and escape what the customer typed', () => {
  for (const email of [buyerEmail(order), shippedEmail(order), deliveredEmail(order), ownerEmail(order)]) {
    assert.match(email.text, /2 × Café · 250 g: \$ 62\.000/);
    assert.match(email.html, /ORD-1/);
    assert.doesNotMatch(email.html, /<a href="https:\/\/evil/);
  }
  assert.match(ownerEmail(order).text, /\+57 3000000000/);
  assert.match(buyerEmail(order).html, /href="https:\/\/cafelaloma\.co\/#\/track\/ORD-1"/);
});

test('the payment alert names affected orders or a stopped check', () => {
  assert.match(alertEmail({ orders: ['ORD-1'], check_stalled: false }).text, /ORD-1/);
  assert.match(alertEmail({ orders: [], check_stalled: true }).text, /sin ejecutarse/);
});
