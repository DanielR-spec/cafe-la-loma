const ORDER_ID = /^ORD[A-Z0-9]+$/i;

const isCheckoutUrl = (value, orderId) => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      url.hostname === 'www.mercadopago.com.co' &&
      url.pathname === '/checkout/v1/redirect' &&
      url.searchParams.getAll('order_id').length === 1 &&
      url.searchParams.get('order_id') === orderId &&
      !url.username && !url.password;
  } catch {
    return false;
  }
};

export const buildMercadoPagoOrder = ({ orderId, email, items, returnUrls }) => {
  if (
    typeof orderId !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(orderId) ||
    typeof email !== 'string' || !email.trim() ||
    !Array.isArray(items) || items.length === 0 ||
    !returnUrls?.success || !returnUrls?.failure || !returnUrls?.pending
  ) throw new TypeError('Invalid Mercado Pago order');

  let total = 0;
  const orderItems = items.map(item => {
    if (
      typeof item.title !== 'string' || !item.title.trim() ||
      !Number.isSafeInteger(item.quantity) || item.quantity < 1 ||
      !Number.isSafeInteger(item.unitPrice) || item.unitPrice < 0
    ) throw new TypeError('Invalid Mercado Pago item');
    total += item.quantity * item.unitPrice;
    return {
      title: item.title,
      quantity: item.quantity,
      unit_price: String(item.unitPrice)
    };
  });
  if (!Number.isSafeInteger(total) || total <= 0) throw new TypeError('Invalid Mercado Pago total');

  return {
    type: 'online',
    processing_mode: 'manual',
    capture_mode: 'automatic_async',
    expiration_time: 'P1D',
    total_amount: String(total),
    external_reference: orderId,
    payer: { email: email.trim() },
    items: orderItems,
    config: {
      online: {
        success_url: returnUrls.success,
        failure_url: returnUrls.failure,
        pending_url: returnUrls.pending,
        auto_return: 'approved'
      }
    }
  };
};

// Orders without a payment yet omit total_paid_amount; derive it from their transactions.
export const withPaidAmount = order => {
  if (!order || order.total_paid_amount != null) return order;
  const paid = (order.transactions?.payments ?? [])
    .reduce((sum, payment) => sum + Number(payment.paid_amount ?? 0), 0);
  return { ...order, total_paid_amount: String(paid) };
};

export const validateMercadoPagoOrderResponse = (response, expected) => {
  if (
    typeof response?.id !== 'string' || !ORDER_ID.test(response.id) ||
    response.external_reference !== expected.external_reference ||
    response.currency !== 'COP' || response.country_code !== 'COL' ||
    !/^\d+(?:\.0{1,2})?$/.test(String(response.total_amount)) ||
    Number(response.total_amount) !== Number(expected.total_amount) ||
    !isCheckoutUrl(response.checkout_url, response.id)
  ) throw new Error('Invalid Mercado Pago order response');
  return { id: response.id, checkoutUrl: response.checkout_url };
};

export const getRecoverableCheckoutUrl = response => {
  if (!['created', 'processing', 'action_required'].includes(response?.status)) return null;
  try {
    return validateMercadoPagoOrderResponse(response, {
      external_reference: response.external_reference,
      total_amount: response.total_amount
    }).checkoutUrl;
  } catch {
    console.warn('Mercado Pago pending order has no valid checkout URL');
    return null;
  }
};
