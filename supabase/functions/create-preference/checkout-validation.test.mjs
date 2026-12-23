import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeShippingDetails } from './checkout-validation.mjs';

describe('checkout shipping validation', () => {
  it('trims and normalizes complete Colombian delivery details', () => {
    assert.deepEqual(normalizeShippingDetails({
      recipientName: '  Ana Gómez ',
      address: ' Cra. 7 # 12-34 ',
      city: ' Bogotá ',
      department: ' Cundinamarca ',
      phone: '+57 300 123 4567 ',
      email: ' ana@correo.co '
    }), {
      recipient_name: 'Ana Gómez',
      address: 'Cra. 7 # 12-34',
      city: 'Bogotá',
      department: 'Cundinamarca',
      phone: '+57 300 123 4567',
      email: 'ana@correo.co'
    });
  });

  it('rejects missing, oversized, control-character, and invalid phone values', () => {
    const valid = {
      recipientName: 'Ana Gómez',
      address: 'Cra. 7 # 12-34',
      city: 'Bogotá',
      department: 'Cundinamarca',
      phone: '+57 300 123 4567',
      email: 'ana@correo.co'
    };

    assert.equal(normalizeShippingDetails(null), null);
    assert.equal(normalizeShippingDetails({ ...valid, email: 'ana@correo' }), null);
    assert.equal(normalizeShippingDetails({ ...valid, email: undefined }), null);
    assert.equal(normalizeShippingDetails({ ...valid, phone: '300 123 4567' }), null);
    assert.equal(normalizeShippingDetails({ ...valid, phone: '+57 12345' }), null);
    assert.equal(normalizeShippingDetails({ ...valid, phone: 'not-a-phone' }), null);
    assert.equal(normalizeShippingDetails({ ...valid, address: 'x'.repeat(251) }), null);
    assert.equal(normalizeShippingDetails({ ...valid, city: 'Bogotá\u0000' }), null);
    assert.equal(normalizeShippingDetails({ ...valid, department: '' }), null);
  });
});
