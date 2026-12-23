import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyMercadoPagoSignature } from './mercado-pago-signature.mjs';

it('verifies the signed query ID and rejects tampering and malformed headers', async () => {
  const secret = 'test-secret';
  const requestId = 'request-1';
  const timestamp = '1704908010';
  const digest = createHmac('sha256', secret)
    .update(`id:ordtst123;request-id:${requestId};ts:${timestamp};`)
    .digest('hex');
  const input = {
    url: 'https://example.com/webhook?data.id=ORDTST123',
    signature: `ts=${timestamp},v1=${digest}`,
    requestId,
    secret
  };
  assert.equal(await verifyMercadoPagoSignature(input), true);
  assert.equal(await verifyMercadoPagoSignature({ ...input, url: 'https://example.com/?data.id=ORDTST999' }), false);
  assert.equal(await verifyMercadoPagoSignature({ ...input, requestId: 'other' }), false);
  assert.equal(await verifyMercadoPagoSignature({ ...input, signature: `ts=${timestamp},v1=${digest},v1=${digest}` }), false);
  assert.equal(await verifyMercadoPagoSignature({ ...input, url: `${input.url}&data.id=ORDTST123` }), false);
  assert.equal(await verifyMercadoPagoSignature({ ...input, url: 'https://example.com/' }), false);
});
