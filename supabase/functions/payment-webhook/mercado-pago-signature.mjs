export const verifyMercadoPagoSignature = async ({ url, signature, requestId, secret }) => {
  if (!signature || !requestId || !secret) return false;
  const dataIds = new URL(url).searchParams.getAll('data.id');
  const dataId = dataIds[0];
  if (dataIds.length !== 1 || !dataId || !/^[a-z0-9]+$/i.test(dataId)) return false;
  const entries = signature.split(',').map(part => part.trim().split('='));
  const timestamps = entries.filter(([key]) => key === 'ts');
  const signatures = entries.filter(([key]) => key === 'v1');
  if (timestamps.length !== 1 || signatures.length !== 1) return false;
  const timestamp = timestamps[0][1];
  const digest = signatures[0][1];
  if (!/^\d+$/.test(timestamp ?? '') || !/^[a-f\d]{64}$/i.test(digest ?? '')) return false;
  const bytes = new Uint8Array(digest.match(/../g).map(value => parseInt(value, 16)));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );
  return crypto.subtle.verify(
    'HMAC',
    key,
    bytes,
    encoder.encode(`id:${dataId.toLowerCase()};request-id:${requestId};ts:${timestamp};`)
  );
};
