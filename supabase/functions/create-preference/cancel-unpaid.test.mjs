import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelUnpaidCheckouts } from './cancel-unpaid.mjs';

const run = async initialStatus => {
  let status = initialStatus;
  const calls = { cancelled: 0, reconciled: 0 };
  const query = {
    select: () => query,
    eq: () => query,
    in: () => query,
    not: async () => ({ data: [{ order_id: 'order-1', provider_reference: 'ORD1' }] })
  };
  const released = await cancelUnpaidCheckouts({
    admin: {
      from: () => query,
      rpc: async () => {
        calls.reconciled += 1;
        return { data: 'cancelled' };
      }
    },
    userId: 'user-1',
    accessToken: 'token',
    fetcher: async url => {
      if (url.endsWith('/cancel')) {
        calls.cancelled += 1;
        status = 'canceled';
      }
      return { ok: true, json: async () => ({ id: 'ORD1', external_reference: 'order-1', status }) };
    }
  });
  return { released, ...calls };
};

test('cancels an unpaid order and releases its reservation', async () => {
  assert.deepEqual(await run('created'), { released: true, cancelled: 1, reconciled: 1 });
});

test('never cancels an order that is paid or being processed', async () => {
  for (const status of ['processed', 'processing', 'action_required']) {
    assert.deepEqual(await run(status), { released: false, cancelled: 0, reconciled: 0 });
  }
});
