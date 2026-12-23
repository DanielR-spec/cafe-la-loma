import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutRequestStorageKey, resolveCheckoutError } from './checkoutErrors.mjs';

const storageWith = value => {
  const entries = new Map([[checkoutRequestStorageKey, value]]);
  return {
    getItem: key => entries.get(key) ?? null,
    removeItem: key => entries.delete(key)
  };
};

test('checkout errors explain an account-level unresolved attempt without assuming a browser tab', async () => {
  const error = { context: new Response(JSON.stringify({ code: 'unresolved_checkout' })) };
  const storage = storageWith('old-key');
  const result = await resolveCheckoutError(error, () => storage, 'old-key');
  assert.match(result.message, /cuenta.*pendiente o en revisión/i);
  assert.match(result.message, /otro dispositivo/i);
  assert.equal(result.resetKey, false);
  assert.equal(storage.getItem(checkoutRequestStorageKey), 'old-key');
});

test('unknown or unreadable errors advise checking the order before retrying', async () => {
  assert.match((await resolveCheckoutError(new Error('network'))).message, /revisa el estado/i);
  assert.match((await resolveCheckoutError({ context: new Response('invalid json') })).message, /contacta a soporte/i);
});

test('only an explicit verified terminal response clears the matching key', async () => {
  const released = { context: new Response(JSON.stringify({ code: 'checkout_released_unclaimed' }), { status: 409 }) };
  const storage = storageWith('old-key');
  const result = await resolveCheckoutError(released, () => storage, 'old-key');
  assert.equal(result.resetKey, true);
  assert.equal(storage.getItem(checkoutRequestStorageKey), null);
  assert.match(result.message, /puedes intentar nuevamente/i);

  const changedStorage = storageWith('new-key');
  assert.equal((await resolveCheckoutError(released, () => changedStorage, 'old-key')).resetKey, false);
  assert.equal(changedStorage.getItem(checkoutRequestStorageKey), 'new-key');
  const wrongStatus = { context: new Response(JSON.stringify({ code: 'checkout_released_unclaimed' }), { status: 500 }) };
  assert.equal((await resolveCheckoutError(wrongStatus, () => changedStorage, 'new-key')).resetKey, false);
  assert.equal(changedStorage.getItem(checkoutRequestStorageKey), 'new-key');
  assert.equal((await resolveCheckoutError(released, () => { throw new Error('storage blocked'); }, 'old-key')).resetKey, false);

  for (const paymentStatus of ['approved', 'rejected', 'cancelled', 'refunded']) {
    const verified = { context: new Response(JSON.stringify({
      code: 'checkout_verified_terminal', paymentStatus
    }), { status: 409 }) };
    const matching = storageWith('old-key');
    const result = await resolveCheckoutError(verified, () => matching, 'old-key');
    assert.equal(result.resetKey, true);
    assert.equal(matching.getItem(checkoutRequestStorageKey), null);
    if (paymentStatus === 'approved' || paymentStatus === 'refunded') {
      assert.match(result.message, /revisa tus pedidos/i);
    }
  }
  for (const paymentStatus of ['pending', 'manual_review', '__proto__', null]) {
    const unverified = { context: new Response(JSON.stringify({
      code: 'checkout_verified_terminal', paymentStatus
    }), { status: 409 }) };
    const matching = storageWith('old-key');
    assert.equal((await resolveCheckoutError(unverified, () => matching, 'old-key')).resetKey, false);
    assert.equal(matching.getItem(checkoutRequestStorageKey), 'old-key');
  }
});
