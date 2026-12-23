const STORE = 'https://cafelaloma.co';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const money = value => `$ ${Math.round(Number(value)).toLocaleString('es-CO')}`;

const address = order =>
  [order.shipping_address, order.shipping_city, order.shipping_department].filter(Boolean).join(', ');

const trackingUrl = order => `${STORE}/#/track/${encodeURIComponent(order.tracking_code)}`;

const SERIF = "Fraunces, Georgia, 'Times New Roman', serif";
const SANS = "'DM Sans', Helvetica, Arial, sans-serif";
const STEPS = ['Pago confirmado', 'En preparación', 'Enviado', 'Entregado'];

const paragraph = text =>
  `<p style="margin:0 0 14px;font:15px/1.65 ${SANS};color:#575a51">${escapeHtml(text)}</p>`;

const heading = text =>
  `<p style="margin:28px 0 10px;font:700 11px ${SANS};letter-spacing:2px;text-transform:uppercase;color:#a14e34">${escapeHtml(text)}</p>`;

const progress = current => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 4px"><tr>
${STEPS.map((step, index) => `<td width="25%" valign="top" style="padding:0 3px;text-align:center">
<div style="height:5px;background:${index <= current ? '#a14e34' : '#d8cebd'}"></div>
<div style="margin-top:8px;font:${index === current ? '700' : '400'} 11px/1.3 ${SANS};color:${index <= current ? '#252821' : '#8a8c83'}">${step}</div>
</td>`).join('')}
</tr></table>`;

const trackingBox = order => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0;background:#29312a"><tr><td style="padding:22px;text-align:center">
<div style="font:700 11px ${SANS};letter-spacing:2px;text-transform:uppercase;color:#e0ab69">Código de seguimiento</div>
<div style="margin:10px 0 16px;font:700 17px/1.4 Menlo,Consolas,monospace;color:#f8f5ee;word-break:break-all">${escapeHtml(order.tracking_code)}</div>
<a href="${escapeHtml(trackingUrl(order))}" style="display:inline-block;padding:13px 26px;background:#e8b451;color:#252821;font:700 14px ${SANS};text-decoration:none">Seguir mi pedido →</a>
</td></tr></table>`;

const itemsTable = order => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #ddd5c6">
${(order.items ?? []).map(item => `<tr>
<td width="64" style="padding:12px 12px 12px 0;border-bottom:1px solid #ddd5c6">${item.image
    ? `<img src="${escapeHtml(item.image)}" width="64" height="64" alt="" style="display:block;object-fit:cover;background:#e4ddcf">`
    : ''}</td>
<td style="padding:12px 0;border-bottom:1px solid #ddd5c6;font:14px/1.45 ${SANS};color:#252821"><strong>${escapeHtml(item.product)}</strong><br><span style="color:#575a51">${escapeHtml(item.variant)} · Cantidad ${escapeHtml(item.quantity)}</span></td>
<td align="right" style="padding:12px 0 12px 10px;border-bottom:1px solid #ddd5c6;font:14px ${SANS};color:#252821;white-space:nowrap">${money(item.quantity * item.unit_price)}</td>
</tr>`).join('')}
<tr><td colspan="2" style="padding:12px 0 0;font:13px ${SANS};color:#575a51">Envío</td><td align="right" style="padding:12px 0 0;font:700 13px ${SANS};color:#3d6047">Gratis</td></tr>
<tr><td colspan="2" style="padding:8px 0;font:500 20px ${SERIF};color:#252821">Total</td><td align="right" style="padding:8px 0;font:500 20px ${SERIF};color:#252821;white-space:nowrap">${money(order.total_amount)}</td></tr>
</table>`;

const itemsText = order => [
  ...(order.items ?? []).map(item =>
    `${item.quantity} × ${item.product} · ${item.variant}: ${money(item.quantity * item.unit_price)}`),
  'Envío: gratis',
  `Total: ${money(order.total_amount)}`
].join('\n');

const layout = (title, body) => `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&family=Fraunces:wght@500&display=swap');</style></head>
<body style="margin:0;padding:0;background:#eee9df">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eee9df"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#f8f5ee">
<tr><td style="padding:26px 32px;background:#29312a;text-align:center">
<div style="font:500 27px ${SERIF};color:#f8f5ee">Café La Loma</div>
<div style="margin-top:5px;font:700 10px ${SANS};letter-spacing:3px;color:#e0ab69">CAFÉ COLOMBIANO · DE ORIGEN</div>
</td></tr>
<tr><td style="padding:34px 32px 30px">
<h1 style="margin:0 0 16px;font:500 30px/1.2 ${SERIF};color:#252821">${escapeHtml(title)}</h1>
${body}
</td></tr>
<tr><td style="padding:18px 32px 24px;border-top:1px solid #ddd5c6;text-align:center;font:12px/1.6 ${SANS};color:#606259">
Café La Loma · Colombia<br><a href="${STORE}" style="color:#a14e34">cafelaloma.co</a>
</td></tr>
</table></td></tr></table>
</body></html>`;

const statusEmail = (order, { subject, title, message, step }) => ({
  subject: `${subject} · Pedido ${order.tracking_code}`,
  text: [
    title,
    `Hola ${order.recipient_name}. ${message}`,
    ...(order.shipping_reference && step >= 2 ? [`Envío: ${order.shipping_reference}`] : []),
    itemsText(order),
    `Entrega en: ${address(order)}`,
    `Código de seguimiento: ${order.tracking_code}\nSigue tu pedido: ${trackingUrl(order)}`
  ].join('\n\n'),
  html: layout(title, [
    paragraph(`Hola ${order.recipient_name}. ${message}`),
    progress(step),
    order.shipping_reference && step >= 2
      ? `${heading('Transportadora y guía')}${paragraph(order.shipping_reference)}`
      : '',
    trackingBox(order),
    heading('Tu pedido'),
    itemsTable(order),
    heading('Dirección de entrega'),
    paragraph(address(order))
  ].join(''))
});

export const buyerEmail = order => statusEmail(order, {
  subject: 'Recibimos tu pago',
  title: '¡Gracias por tu compra!',
  message: 'Confirmamos tu pago y vamos a preparar tu café.',
  step: 0
});

export const shippedEmail = order => statusEmail(order, {
  subject: 'Tu pedido va en camino',
  title: 'Tu café va en camino',
  message: 'Ya enviamos tu pedido.',
  step: 2
});

export const deliveredEmail = order => statusEmail(order, {
  subject: 'Pedido entregado',
  title: 'Que lo disfrutes',
  message: 'Tu pedido figura como entregado. Gracias por elegir Café La Loma.',
  step: 3
});

export const ownerEmail = order => {
  const details = [
    ['Destinatario', order.recipient_name],
    ['Dirección', address(order)],
    ['Teléfono', order.shipping_phone],
    ['Correo', order.contact_email ?? 'sin correo'],
    ['Pedido', order.tracking_code]
  ];
  return {
    subject: `Nueva venta ${money(order.total_amount)} · ${order.tracking_code}`,
    text: ['Tienes una nueva venta', itemsText(order), details.map(([label, value]) => `${label}: ${value}`).join('\n'),
      `Administra el pedido: ${STORE}/#/admin`].join('\n\n'),
    html: layout('Tienes una nueva venta', [
      itemsTable(order),
      heading('Datos de envío'),
      ...details.map(([label, value]) => paragraph(`${label}: ${value}`)),
      `<p style="margin:22px 0 0"><a href="${STORE}/#/admin" style="display:inline-block;padding:13px 26px;background:#252821;color:#f8f5ee;font:700 14px ${SANS};text-decoration:none">Administrar pedido →</a></p>`
    ].join(''))
  };
};

export const handoffEmail = ({ name, phone, reason, lastMessage }) => {
  const chat = `https://wa.me/${String(phone).replace(/\D/g, '')}`;
  const details = [
    ['Cliente', name || 'sin nombre'],
    ['WhatsApp', `+${phone}`],
    ['Qué necesita', reason],
    ['Último mensaje', lastMessage]
  ];
  return {
    subject: `Un cliente te necesita en WhatsApp · +${phone}`,
    text: [...details.map(([label, value]) => `${label}: ${value}`), `Responder: ${chat}`].join('\n'),
    html: layout('Un cliente te necesita', [
      ...details.map(([label, value]) => paragraph(`${label}: ${value}`)),
      `<p style="margin:22px 0 0"><a href="${chat}" style="display:inline-block;padding:13px 26px;background:#252821;color:#f8f5ee;font:700 14px ${SANS};text-decoration:none">Responder por WhatsApp →</a></p>`
    ].join(''))
  };
};

export const alertEmail = alert => {
  const lines = [
    ...(alert.check_stalled ? ['La verificación automática de pagos lleva más de 10 minutos sin ejecutarse.'] : []),
    ...(alert.orders.length ? ['Estos pedidos no se pudieron confirmar automáticamente:', ...alert.orders] : []),
    'Compara con tu actividad en Mercado Pago antes de despachar. No vuelvas a cobrar al cliente.'
  ];
  return {
    subject: 'Alerta de pagos · Café La Loma',
    text: ['Revisa los pagos de la tienda', ...lines].join('\n'),
    html: layout('Revisa los pagos de la tienda', lines.map(paragraph).join(''))
  };
};
