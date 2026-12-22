export const toMinorUnits = value => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;

  const match = String(value).match(/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/);
  if (!match) return null;

  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(amount) ? amount : null;
};

export const paymentMatchesOrder = (payment, order) => {
  if (typeof payment?.currency_id !== 'string' || payment.currency_id !== order?.currency) return false;

  const paymentAmount = toMinorUnits(payment?.transaction_amount);
  const orderAmount = toMinorUnits(order?.total_amount);
  return paymentAmount !== null && paymentAmount === orderAmount;
};

export const getVerifiedOrderStatus = (currentStatus, paymentStatus) => {
  if (currentStatus === 'refunded' || paymentStatus === 'refunded') return 'refunded';
  if (paymentStatus === 'approved') {
    return ['processing', 'shipped', 'completed'].includes(currentStatus) ? currentStatus : 'paid';
  }
  if (['paid', 'processing', 'shipped', 'completed', 'cancelled'].includes(currentStatus)) {
    return currentStatus;
  }
  if (paymentStatus === 'rejected' || paymentStatus === 'cancelled') return 'cancelled';
  return 'pending';
};

export const getVerifiedPaymentStatus = (currentStatus, paymentStatus) => {
  if (currentStatus === 'refunded' || paymentStatus === 'refunded') return 'refunded';
  if (currentStatus === 'approved' && paymentStatus !== 'refunded') return 'approved';
  return paymentStatus;
};
