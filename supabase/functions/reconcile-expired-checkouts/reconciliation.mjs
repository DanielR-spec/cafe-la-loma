const textEncoder = new TextEncoder();

export const sameSecret = (expected, actual) => {
  if (expected.length !== actual.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ actual.charCodeAt(index);
  }
  return difference === 0;
};

export const makeReconciliationEventId = async providerOrder => {
  const state = JSON.stringify([
    providerOrder.id,
    providerOrder.external_reference,
    providerOrder.status,
    providerOrder.status_detail,
    providerOrder.total_amount,
    providerOrder.total_paid_amount,
    providerOrder.currency,
    providerOrder.country_code,
    providerOrder.checkout_url
  ]);
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(state));
  const suffix = [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
  return `reconcile:${suffix}`;
};
