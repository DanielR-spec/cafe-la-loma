import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { addCartItem, normalizeCartItems } from './cartUtils.js';

describe('normalizeCartItems', () => {
  it('returns an empty cart when persisted data is not an array', () => {
    assert.deepEqual(normalizeCartItems({ id: 'coffee' }), []);
    assert.deepEqual(normalizeCartItems(null), []);
  });

  it('drops invalid entries and clamps stale quantities and prices', () => {
    const items = normalizeCartItems([
      null,
      { name: 'Missing id' },
      { id: 'coffee', quantity: 2.8, price: 12000 },
      { id: 'tea', quantity: 0, price: -500 },
      { id: 'sugar', quantity: 'invalid', price: 'invalid' }
    ]);

    assert.deepEqual(items, [
      { id: 'coffee', quantity: 2, price: 12000 },
      { id: 'tea', quantity: 1, price: 0 },
      { id: 'sugar', quantity: 1, price: 0 }
    ]);
  });

  it('caps additions to an existing cart item at the checkout limit', () => {
    const items = [{ id: 'coffee', quantity: 20, price: 12000 }];

    assert.deepEqual(addCartItem(items, { id: 'coffee', pCombo: 12000 }), items);
    assert.deepEqual(addCartItem([{ ...items[0], quantity: 19 }], { id: 'coffee' }), items);
    assert.equal(addCartItem([], {}).length, 0);
  });
});
