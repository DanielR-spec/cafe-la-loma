import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { supabase, supabaseConfig, checkoutEnabled, paymentProviders } from '../lib/supabaseClient';
import { fetchOrderById } from '../lib/marketplace';
import { checkoutRequestStorageKey, resolveCheckoutError } from '../lib/checkoutErrors.mjs';
import './Checkout.css';

const money = value => `$ ${Math.round(value).toLocaleString('es-CO')}`;
const orderStatusMessages = {
  pending: 'El pago está pendiente de confirmación del proveedor.',
  paid: 'Pago confirmado.',
  processing: 'Pago confirmado y pedido en preparación.',
  shipped: 'El pedido fue enviado.',
  completed: 'El pedido fue entregado.',
  cancelled: 'El pedido fue cancelado.',
  refunded: 'El pago fue reembolsado.'
};

const Checkout = () => {
  const { cartItems, cartTotal } = useCart();
  const { user, loading } = useAuth();
  const [searchParams] = useSearchParams();
  const [checkoutError, setCheckoutError] = useState('');
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const idempotencyKey = useRef(null);
  const [provider, setProvider] = useState(paymentProviders.mercadoPago ? 'mercado_pago' : 'stripe');
  const [shipping, setShipping] = useState({
    recipientName: '',
    address: '',
    city: '',
    department: '',
    phone: ''
  });
  const [returnedOrder, setReturnedOrder] = useState(null);
  const [returnLoading, setReturnLoading] = useState(false);
  const [returnError, setReturnError] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
  const returnedOrderId = searchParams.get('orderId');
  const returnStatus = searchParams.get('status');

  useEffect(() => {
    const accountName = user?.user_metadata?.full_name;
    if (accountName) {
      setShipping(current => ({
        ...current,
        recipientName: current.recipientName || accountName
      }));
    }
  }, [user]);

  useEffect(() => {
    if (!returnedOrderId || !returnStatus || !user) return undefined;

    let active = true;
    setReturnLoading(true);
    setReturnError('');
    fetchOrderById(returnedOrderId)
      .then(order => {
        if (!active) return;
        if (!order) {
          setReturnError('No encontramos el pedido asociado al pago.');
          setReturnedOrder(null);
        } else {
          setReturnedOrder(order);
          const activeProvider = order.payments?.find(payment =>
            ['pending', 'in_process'].includes(payment.status)
          )?.provider;
          if (activeProvider === 'mercado_pago' || activeProvider === 'stripe') {
            setProvider(activeProvider);
          }
          setShipping(current => ({
            recipientName: order.recipient_name || current.recipientName,
            address: order.shipping_address || current.address,
            city: order.shipping_city || current.city,
            department: order.shipping_department || current.department,
            phone: order.shipping_phone || current.phone
          }));
        }
      })
      .catch(error => {
        if (active) setReturnError(error.message || 'No fue posible verificar el estado del pedido.');
      })
      .finally(() => {
        if (active) setReturnLoading(false);
      });

    return () => {
      active = false;
    };
  }, [returnedOrderId, returnStatus, refreshCount, user]);

  const startCheckout = async event => {
    event.preventDefault();
    if (!checkoutEnabled || !supabase || !user) return;
    setCheckoutError('');
    const shippingDetails = Object.fromEntries(
      Object.entries(shipping).map(([key, value]) => [key, value.trim()])
    );
    if (Object.values(shippingDetails).some(value => !value)) {
      setCheckoutError('Completa todos los datos de envío para continuar.');
      return;
    }
    if (shippingDetails.phone.replace(/\D/g, '').length < 7) {
      setCheckoutError('Ingresa un teléfono de contacto válido.');
      return;
    }
    setCheckoutLoading(true);

    const items = cartItems.map(item => ({
      variantId: item.id,
      quantity: item.quantity
    }));

    let attemptedKey;
    try {
      if (!idempotencyKey.current) {
        const savedKey = window.sessionStorage.getItem(checkoutRequestStorageKey);
        idempotencyKey.current = savedKey || crypto.randomUUID();
        window.sessionStorage.setItem(checkoutRequestStorageKey, idempotencyKey.current);
      }
      attemptedKey = idempotencyKey.current;
      const { data, error } = await supabase.functions.invoke('create-preference', {
        body: {
          items,
          provider,
          idempotencyKey: idempotencyKey.current,
          shipping: shippingDetails
        }
      });
      if (error) throw error;
      const redirectUrl = provider === 'stripe' ? data?.url : data?.init_point;
      if (!redirectUrl) throw new Error('El proveedor de pago no devolvió una URL segura.');
      window.location.assign(redirectUrl);
    } catch (error) {
      const result = await resolveCheckoutError(error, () => window.sessionStorage, attemptedKey);
      if (result.resetKey && idempotencyKey.current === attemptedKey) idempotencyKey.current = null;
      setCheckoutError(result.message);
    } finally {
      setCheckoutLoading(false);
    }
  };

  return (
    <main className="page-container checkout-container animate-fade-in">
      <div className="checkout-content glass-panel">
        <span className="eyebrow">CASI LISTO</span>
        <h1 className="checkout-title">Tu selección de la casa</h1>
        {cartItems.length ? <div className="summary-items">{cartItems.map(item => <div key={item.id} className="summary-item"><div className="summary-item-img-container">{item.img ? <img src={item.img} alt={item.nombre} className="summary-item-img" /> : <div className="summary-item-img-placeholder" aria-hidden="true" />}<span className="summary-item-quantity">{item.quantity}</span></div><div className="summary-item-info"><h2 className="summary-item-name">{item.nombre}</h2><p className="summary-item-price">{money(item.price)} c/u</p></div><strong className="summary-item-total">{money(item.price * item.quantity)}</strong></div>)}</div> : <p>Tu carrito está vacío. Explora nuestros cafés y accesorios.</p>}
        <div className="totals-section"><div className="total-row subtotal"><span>Subtotal</span><strong>{money(cartTotal)}</strong></div><div className="total-row shipping"><span>Envío</span><span>Gratis</span></div><div className="total-row grand-total"><span>Total</span><strong>{money(cartTotal)}</strong></div></div>
      </div>
      <aside className="checkout-summary glass-panel">
        <div className="checkout-notice-icon">✳</div>
        <span className="eyebrow">PAGO SEGURO</span>
        <h2 className="checkout-title">Finaliza tu pedido</h2>
        {!checkoutEnabled && (
          <p className="payment-status" role="status">
            El pago está temporalmente deshabilitado. No se realizará ningún cobro.
          </p>
        )}
        <form className="checkout-form" onSubmit={startCheckout}>
          <fieldset className="shipping-fields">
            <legend>Datos de envío</legend>
            <label>
              Nombre del destinatario
              <input className="form-input" autoComplete="name" maxLength={120} value={shipping.recipientName} onChange={event => setShipping({ ...shipping, recipientName: event.target.value })} required />
            </label>
            <label>
              Dirección
              <input className="form-input" autoComplete="street-address" maxLength={250} value={shipping.address} onChange={event => setShipping({ ...shipping, address: event.target.value })} required />
            </label>
            <label>
              Ciudad
              <input className="form-input" autoComplete="address-level2" maxLength={100} value={shipping.city} onChange={event => setShipping({ ...shipping, city: event.target.value })} required />
            </label>
            <label>
              Departamento
              <input className="form-input" autoComplete="address-level1" maxLength={100} value={shipping.department} onChange={event => setShipping({ ...shipping, department: event.target.value })} required />
            </label>
            <label>
              Teléfono de contacto
              <input className="form-input" type="tel" autoComplete="tel" maxLength={25} value={shipping.phone} onChange={event => setShipping({ ...shipping, phone: event.target.value })} required />
            </label>
          </fieldset>
          <p>Los datos se guardan al iniciar el pago. Si sales de esta página antes de pagar, tendrás que ingresarlos de nuevo.</p>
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
              {returnStatus && returnedOrderId && (
                <section className="checkout-result" aria-live="polite">
                  <h3>Estado del pedido</h3>
                  {returnLoading ? (
                    <p>Verificando el pago...</p>
                  ) : returnError ? (
                    <p role="alert">{returnError}</p>
                  ) : returnedOrder ? (
                    <>
                      <p>{orderStatusMessages[returnedOrder.status] || 'El estado del pedido está disponible.'}</p>
                      <p>Código de seguimiento: <strong>{returnedOrder.tracking_code}</strong></p>
                      {returnedOrder.status === 'pending' && (
                        <button type="button" className="category-btn" onClick={() => setRefreshCount(count => count + 1)}>
                          Consultar estado
                        </button>
                      )}
                    </>
                  ) : null}
                </section>
              )}
              {checkoutEnabled && (
                <>
                  <fieldset className="payment-provider-options">
                    <legend>Método de pago</legend>
                    <label>
                      <input type="radio" name="provider" value="mercado_pago" checked={provider === 'mercado_pago'} disabled={returnedOrder?.status === 'pending'} onChange={() => setProvider('mercado_pago')} />
                      <span><strong>Mercado Pago</strong><small>Checkout externo para pagos locales</small></span>
                    </label>
                    {paymentProviders.stripe && (
                      <label>
                        <input type="radio" name="provider" value="stripe" checked={provider === 'stripe'} disabled={returnedOrder?.status === 'pending'} onChange={() => setProvider('stripe')} />
                        <span><strong>Stripe</strong><small>Checkout seguro cuando la cuenta esté habilitada</small></span>
                      </label>
                    )}
                  </fieldset>
                  <p>El envío es gratis. Serás redirigido al proveedor seleccionado para completar el pago de forma segura.</p>
                  <p>Si interrumpes el pago, consulta el pedido o contacta a soporte antes de intentar nuevamente, incluso desde otra pestaña o dispositivo.</p>
                  <button className="checkout-btn" type="submit" disabled={!cartItems.length || checkoutLoading || returnLoading || (Boolean(returnStatus && returnedOrderId) && !returnedOrder && !returnError) || ['paid', 'processing', 'shipped', 'completed'].includes(returnedOrder?.status)}>
                    {checkoutLoading ? 'Preparando pago...' : provider === 'stripe' ? 'Pagar con Stripe' : 'Pagar con Mercado Pago'}
                  </button>
                  {checkoutError && <p className="payment-status" role="alert">{checkoutError}</p>}
                </>
              )}
            </>
          )}
        </form>
        <Link to="/" className="checkout-btn checkout-back-link">Volver a la tienda</Link>
      </aside>
    </main>
  );
};

export default Checkout;
