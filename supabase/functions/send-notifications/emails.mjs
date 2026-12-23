const STORE = 'https://cafelaloma.co';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const money = value => `$ ${Math.round(Number(value)).toLocaleString('es-CO')}`;

const itemLines = order => (order.items ?? []).map(item =>
  `${item.quantity} × ${item.product} · ${item.variant}: ${money(item.quantity * item.unit_price)}`);

const address = order =>
  [order.shipping_address, order.shipping_city, order.shipping_department].filter(Boolean).join(', ');

const layout = (title, blocks) => ({
  text: [title, ...blocks.map(block => block.join('\n'))].join('\n\n'),
  html: `<div style="font-family:Arial,sans-serif;color:#252821;line-height:1.6;max-width:560px">
<h2 style="color:#a14e34">${escapeHtml(title)}</h2>
${blocks.map(block => `<p>${block.map(escapeHtml).join('<br>')}</p>`).join('\n')}
</div>`
});

export const buyerEmail = order => ({
  subject: `Recibimos tu pago · Pedido ${order.tracking_code}`,
  ...layout('¡Gracias por tu compra!', [
    [`Hola ${order.recipient_name}, confirmamos el pago de tu pedido en Café La Loma.`],
    [...itemLines(order), 'Envío: gratis', `Total: ${money(order.total_amount)}`],
    ['Entregaremos en:', address(order)],
    [`Código de seguimiento: ${order.tracking_code}`, `Consulta tu pedido: ${STORE}/#/track/${order.tracking_code}`]
  ])
});

export const ownerEmail = order => ({
  subject: `Nueva venta ${money(order.total_amount)} · ${order.tracking_code}`,
  ...layout('Tienes una nueva venta', [
    [...itemLines(order), `Total: ${money(order.total_amount)}`],
    [
      `Destinatario: ${order.recipient_name}`,
      `Dirección: ${address(order)}`,
      `Teléfono: ${order.shipping_phone}`,
      `Correo: ${order.contact_email ?? 'sin correo'}`
    ],
    [`Pedido: ${order.tracking_code}`]
  ])
});

export const alertEmail = alert => ({
  subject: 'Alerta de pagos · Café La Loma',
  ...layout('Revisa los pagos de la tienda', [
    ...(alert.check_stalled
      ? [['La verificación automática de pagos lleva más de 10 minutos sin ejecutarse.']]
      : []),
    ...(alert.orders.length
      ? [['Estos pedidos no se pudieron confirmar automáticamente:', ...alert.orders]]
      : []),
    ['Compara con tu actividad en Mercado Pago antes de despachar. No vuelvas a cobrar al cliente.']
  ])
});
