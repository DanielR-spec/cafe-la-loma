// The steps an order moves through, in order.
export const orderSteps = [
  ['pending', 'Pedido creado'],
  ['paid', 'Pago confirmado'],
  ['processing', 'En preparación'],
  ['shipped', 'Enviado'],
  ['completed', 'Entregado']
];

export const orderStatusLabels = {
  ...Object.fromEntries(orderSteps),
  pending: 'Pago pendiente',
  cancelled: 'Cancelado',
  refunded: 'Reembolsado'
};

// What an administrator can do next; the database enforces the same order.
export const nextOrderStatus = {
  paid: ['processing', 'Marcar en preparación'],
  processing: ['shipped', 'Marcar como enviado'],
  shipped: ['completed', 'Marcar como entregado']
};

export const formatDate = value =>
  new Date(value).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
