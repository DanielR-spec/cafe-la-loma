import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { fetchOrderByTrackingCode } from '../lib/marketplace';
import { supabaseConfig } from '../lib/supabaseClient';
import './Tracking.css';

const formatPrice = (price) => {
  return `$ ${price.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
};

const statusMap = {
  'pending': 'PENDIENTE',
  'paid': 'PAGADO',
  'processing': 'EN PROCESO',
  'shipped': 'ENVIADO',
  'completed': 'ENTREGADO',
  'cancelled': 'CANCELADO',
  'refunded': 'REEMBOLSADO',
  'PENDING': 'PENDIENTE',
  'PAID': 'PAGADO',
  'SHIPED': 'ENVIADO',
  'SHIPPED': 'ENVIADO',
  'REFUNDED': 'REEMBOLSADO',
  'CANCELLED': 'CANCELADO',
  "ON IT'S WAY": 'EN CAMINO',
  'DELIVERED': 'ENTREGADO'
};

const Tracking = () => {
  const { trackingCode } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(!!trackingCode);
  const [error, setError] = useState(null);
  const [searchId, setSearchId] = useState('');

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchId.trim()) {
      navigate(`/track/${searchId.trim()}`);
    }
  };

  useEffect(() => {
    const fetchOrder = async () => {
      setLoading(true);
      setError(null);
      if (!supabaseConfig.configured) {
        setError('El seguimiento estará disponible cuando Café La Loma conecte su sistema de pedidos.');
        setLoading(false);
        return;
      }
      try {
        const result = await fetchOrderByTrackingCode(trackingCode);
        if (!result) {
          setError('No encontramos un pedido con ese código.');
          setOrder(null);
        } else {
          setOrder(result);
        }
      } catch (fetchError) {
        setError(fetchError.message || 'No fue posible consultar el pedido.');
      }
      setLoading(false);
    };

    if (trackingCode) {
      fetchOrder();
    }
  }, [trackingCode]);

  if (!trackingCode) {
    return (
      <main className="page-container tracking-container">
        <section className="tracking-search">
          <span className="eyebrow">SEGUIMIENTO</span>
          <h1 className="tracking-title">Sigue el recorrido<br /><em>de tu pedido.</em></h1>
          <p>
            Ingresa el código de seguimiento que aparece en la confirmación de tu pedido.
          </p>
          <form onSubmit={handleSearch} className="tracking-search-form">
            <input
              type="text"
              className="form-input"
              aria-label="Código de seguimiento"
              placeholder="Código de seguimiento"
              value={searchId}
              onChange={(e) => setSearchId(e.target.value)}
              required
            />
            <button type="submit" className="checkout-btn">
              Consultar pedido <span aria-hidden="true">→</span>
            </button>
          </form>
        </section>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="page-container tracking-container tracking-loading">
        <div className="loader"></div>
        <p>Buscando detalles de tu pedido...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="page-container tracking-container tracking-error">
        <section className="error-card">
          <span className="eyebrow">SEGUIMIENTO</span>
          <h1 className="error-title">No fue posible consultar el pedido</h1>
          <p role="alert">{error}</p>
          <Link to="/track" className="back-btn">Intentar con otro código</Link>
        </section>
      </main>
    );
  }

  if (!order) return null;

  const items = Array.isArray(order.items)
    ? order.items
    : JSON.parse(order.items_json || '[]');

  return (
    <main className="page-container tracking-container">
      <section className="tracking-content">
        <div className="tracking-header">
          <div className="status-badge" data-status={order.status} role="status">
            {statusMap[order.status] || order.status}
          </div>
          <h1 className="tracking-title">Pedido #{order.id?.slice(0, 8).toUpperCase()}</h1>
          <p className="tracking-date">Realizado el {new Date(order.created_at).toLocaleDateString()}</p>
        </div>

        <div className="tracking-grid">
          <div className="tracking-main">
            <h2 className="section-subtitle">Productos</h2>
            <div className="tracking-items">
              {items.map((item, idx) => (
                <div key={idx} className="tracking-item">
                  <div className="item-info">
                    <span className="item-name">{item.name}</span>
                    <span className="item-qty">x {item.quantity}</span>
                  </div>
                  <span className="item-price">{formatPrice(item.price * item.quantity)}</span>
                </div>
              ))}
            </div>
 
            <div className="tracking-total">
              <div className="total-row">
                <span>Subtotal</span>
                <span>{formatPrice(order.total_amount)}</span>
              </div>
              <div className="total-row">
                <span>Envío</span>
                <span className="free">Gratis</span>
              </div>
              <div className="total-row grand-total">
                <span>Total</span>
                <span className="text-gradient">{formatPrice(order.total_amount)}</span>
              </div>
            </div>
          </div>

          <div className="tracking-sidebar">
            <div className="info-block">
              <h2 className="section-subtitle">Código de seguimiento</h2>
              <code className="tracking-code-display">{order.tracking_code}</code>
            </div>
          </div>
        </div>
        
        <div className="tracking-footer">
          <Link to="/" className="back-btn">Continuar comprando</Link>
        </div>
      </section>
    </main>
  );
};

export default Tracking;
