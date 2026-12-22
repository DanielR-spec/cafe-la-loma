import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { supabase, supabaseConfig, paymentProviders } from '../lib/supabaseClient';
import './Checkout.css';

const money = value => `$ ${Math.round(value).toLocaleString('es-CO')}`;

const Checkout = () => {
  const { cartItems, cartTotal } = useCart();
  const { user, loading } = useAuth();
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [provider, setProvider] = useState(paymentProviders.mercadoPago ? 'mercado_pago' : 'stripe');

  const startCheckout = async () => {
    if (!supabase || !user) return;
    setCheckoutError('');
    setCheckoutLoading(true);

    const items = cartItems.map(item => ({
      variantId: item.id,
      quantity: item.quantity
    }));

    try {
      const { data, error } = await supabase.functions.invoke('create-preference', {
        body: { items, provider }
      });
      if (error) throw error;
      const redirectUrl = provider === 'stripe' ? data?.url : data?.init_point;
      if (!redirectUrl) throw new Error('El proveedor de pago no devolvió una URL segura.');
      window.location.assign(redirectUrl);
    } catch (error) {
      setCheckoutError(error.message || 'No fue posible iniciar el pago.');
    } finally {
      setCheckoutLoading(false);
    }
  };

  return (
    <main className="page-container checkout-container animate-fade-in">
      <div className="checkout-content glass-panel">
        <span className="eyebrow">CASI LISTO</span>
        <h1 className="checkout-title">Tu selección de la casa</h1>
        {cartItems.length ? <div className="summary-items">{cartItems.map(item => <div key={item.id} className="summary-item"><div className="summary-item-img-container"><img src={item.img} alt={item.nombre} className="summary-item-img" /><span className="summary-item-quantity">{item.quantity}</span></div><div className="summary-item-info"><h2 className="summary-item-name">{item.nombre}</h2><p className="summary-item-price">{money(item.price)} c/u</p></div><strong className="summary-item-total">{money(item.price * item.quantity)}</strong></div>)}</div> : <p>Tu carrito está vacío. Explora nuestros cafés y accesorios.</p>}
        <div className="totals-section"><div className="total-row subtotal"><span>Subtotal</span><strong>{money(cartTotal)}</strong></div><div className="total-row shipping"><span>Envío</span><span>Se confirma al finalizar el pedido</span></div><div className="total-row grand-total"><span>Total de productos</span><strong>{money(cartTotal)}</strong></div></div>
      </div>
      <aside className="checkout-summary glass-panel">
        <div className="checkout-notice-icon">✳</div>
        <span className="eyebrow">PAGO SEGURO</span>
        <h2 className="checkout-title">Finaliza tu pedido</h2>
        {!supabaseConfig.configured ? (
          <>
            <p>La tienda en línea todavía necesita Supabase y un proveedor de pago configurados en el servidor.</p>
            <p className="payment-status">No se ha realizado ningún cobro. Tus productos siguen guardados en este navegador.</p>
          </>
        ) : loading ? (
          <p>Verificando tu cuenta...</p>
        ) : !user ? (
          <>
            <p>Inicia sesión o crea una cuenta antes de continuar con el pago.</p>
            <Link to="/account" className="checkout-btn checkout-back-link">Iniciar sesión</Link>
          </>
        ) : (
          <>
            <fieldset className="payment-provider-options">
              <legend>Método de pago</legend>
              <label>
                <input type="radio" name="provider" value="mercado_pago" checked={provider === 'mercado_pago'} onChange={() => setProvider('mercado_pago')} />
                <span><strong>Mercado Pago</strong><small>Checkout externo para pagos locales</small></span>
              </label>
              {paymentProviders.stripe && (
                <label>
                  <input type="radio" name="provider" value="stripe" checked={provider === 'stripe'} onChange={() => setProvider('stripe')} />
                  <span><strong>Stripe</strong><small>Checkout seguro cuando la cuenta esté habilitada</small></span>
                </label>
              )}
            </fieldset>
            <p>Serás redirigido al proveedor seleccionado para completar el pago de forma segura.</p>
            <button className="checkout-btn" type="button" onClick={startCheckout} disabled={!cartItems.length || checkoutLoading}>
              {checkoutLoading ? 'Preparando pago...' : provider === 'stripe' ? 'Pagar con Stripe' : 'Pagar con Mercado Pago'}
            </button>
            {checkoutError && <p className="payment-status" role="alert">{checkoutError}</p>}
          </>
        )}
        <Link to="/" className="checkout-btn checkout-back-link">Volver a la tienda</Link>
      </aside>
    </main>
  );
};

export default Checkout;
