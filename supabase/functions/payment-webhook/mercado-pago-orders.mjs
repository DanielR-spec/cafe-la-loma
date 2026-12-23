import { toMinorUnits } from './payment-validation.mjs';

// Ambiguous states require manual reconciliation instead of marking an order paid or refunded.
export const reconcileMercadoPagoOrder = (providerOrder, attempt) => {
  const amount = toMinorUnits(providerOrder?.total_amount);
  const expectedAmount = toMinorUnits(attempt?.amount);
  if (
    !providerOrder || !attempt ||
    providerOrder.id !== attempt.provider_reference ||
    providerOrder.external_reference !== attempt.order_id ||
    providerOrder.currency !== attempt.currency ||
    providerOrder.currency !== 'COP' ||
    amount === null || amount <= 0 || amount !== expectedAmount
  ) throw new Error('Mercado Pago order does not match the payment attempt');

  switch (providerOrder.status) {
    case 'created':
    case 'processing':
    case 'action_required':
      return 'pending';
    case 'processed':
      if (providerOrder.status_detail === 'partially_refunded') return 'review';
      if (
        providerOrder.status_detail !== 'accredited' ||
        toMinorUnits(providerOrder.total_paid_amount) !== expectedAmount
      ) return 'review';
      return 'approved';
    case 'failed':
      return toMinorUnits(providerOrder.total_paid_amount) === 0 ? 'rejected' : 'review';
    case 'canceled':
    case 'expired':
      return toMinorUnits(providerOrder.total_paid_amount) === 0 ? 'cancelled' : 'review';
    case 'refunded':
      return providerOrder.status_detail === 'refunded' ? 'refunded' : 'review';
    case 'charged_back':
    default:
      return 'review';
  }
};
