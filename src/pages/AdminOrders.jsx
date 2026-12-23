import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { fetchIsAdmin, fetchPaidOrders, setOrderStatus } from '../lib/marketplace';
import { formatDate, nextOrderStatus, orderStatusLabels } from '../lib/orderStatus';
import './AdminOrders.css';

const money = value => `$ ${Math.round(Number(value)).toLocaleString('es-CO')}`;

const OrderCard = ({ order, onChanged }) => {
  const [reference, setReference] = useState(order.shipping_reference || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const next = nextOrderStatus[order.status];

  const advance = async () => {
    setSaving(true);
    setError('');
    try {
      await setOrderStatus(order.id, next[0], reference.trim());
      await onChanged();
    } catch {
      setError('No fue posible cambiar el estado. Actualiza la página e intenta de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="admin-order">
      <header>
        <strong>{orderStatusLabels[order.status]}</strong>
        <span>{formatDate(order.created_at)}</span>
        <Link to={`/track/${order.tracking_code}`}>{order.tracking_code}</Link>
      </header>
      <ul>
        {order.order_items.map(item => (
          <li key={item.id}>{item.quantity} × {item.products?.name} · {item.product_variants?.name}</li>
        ))}
      </ul>
      <p><strong>{money(order.total_amount)}</strong></p>
      <p>
        {order.recipient_name} · {order.shipping_phone} · {order.contact_email}<br />
        {[order.shipping_address, order.shipping_city, order.shipping_department].filter(Boolean).join(', ')}
      </p>
      {order.status === 'processing' ? (
        <label>
          Transportadora y guía (opcional)
          <input className="form-input" maxLength={120} value={reference} onChange={event => setReference(event.target.value)} />
        </label>
      ) : order.shipping_reference && <p>Envío: {order.shipping_reference}</p>}
      {next && (
        <button type="button" className="button-primary" disabled={saving} onClick={advance}>
          {saving ? 'Guardando…' : next[1]}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
};

const loadOrders = async userId => {
  try {
    if (!await fetchIsAdmin(userId)) return { userId, orders: null, error: 'Esta página es solo para administradores.' };
    return { userId, orders: await fetchPaidOrders(), error: '' };
  } catch {
    return { userId, orders: null, error: 'No fue posible cargar los pedidos.' };
  }
};

const AdminOrders = () => {
  const { user, loading } = useAuth();
  const [state, setState] = useState({ userId: null, orders: null, error: '' });
  const [version, setVersion] = useState(0);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    loadOrders(userId).then(result => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [userId, version]);

  const ready = Boolean(userId) && state.userId === userId;

  return (
    <main className="page-container admin-page">
      <span className="eyebrow">ADMINISTRACIÓN</span>
      <h1>Pedidos pagados</h1>
      {loading || (userId && !ready) ? (
        <p role="status">Cargando pedidos…</p>
      ) : !userId ? (
        <p><Link to="/account">Inicia sesión</Link> con la cuenta administradora.</p>
      ) : state.error ? (
        <p role="alert">{state.error}</p>
      ) : state.orders.length === 0 ? (
        <p role="status">Aún no hay pedidos pagados.</p>
      ) : (
        state.orders.map(order => <OrderCard key={`${order.id}-${order.status}`} order={order} onChanged={() => setVersion(value => value + 1)} />)
      )}
    </main>
  );
};

export default AdminOrders;
