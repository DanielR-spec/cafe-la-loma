import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentMatchesOrder, toMinorUnits } from '../supabase/functions/payment-webhook/payment-validation.mjs';

test('converts valid decimal amounts to integer minor units', () => {
  assert.equal(toMinorUnits('123.4'), 12340);
  assert.equal(toMinorUnits(0), 0);
  assert.equal(toMinorUnits('1.234'), null);
  assert.equal(toMinorUnits('-1.00'), null);
  assert.equal(toMinorUnits('1e3'), null);
});

test('requires payment currency and amount to match the order', () => {
  const order = { currency: 'COP', total_amount: '12500.00' };

  assert.equal(paymentMatchesOrder({ currency_id: 'COP', transaction_amount: 12500 }, order), true);
  assert.equal(paymentMatchesOrder({ currency_id: 'USD', transaction_amount: 12500 }, order), false);
  assert.equal(paymentMatchesOrder({ currency_id: 'COP', transaction_amount: 12499.99 }, order), false);
  assert.equal(paymentMatchesOrder({ currency_id: 'COP', transaction_amount: 'invalid' }, order), false);
});
