import test from 'node:test';
import assert from 'node:assert/strict';
import { isCheckoutProviderEnabled } from './provider-policy.mjs';

test('only Mercado Pago can be enabled for checkout, regardless of Stripe credentials', () => {
  assert.equal(isCheckoutProviderEnabled('mercado_pago'), true);
  assert.equal(isCheckoutProviderEnabled('stripe'), false);
  assert.equal(isCheckoutProviderEnabled('other'), false);
});
