import { Link } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import './Checkout.css';

const money = value => `$ ${Math.round(value).toLocaleString('es-CO')}`;

const Checkout = () => {
  const { cartItems, cartTotal } = useCart();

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
        <h2 className="checkout-title">Estamos preparando nuestra tienda en línea.</h2>
        <p>El pago con tarjeta estará disponible cuando conectemos Mercado Pago a un servidor seguro. Así protegemos los datos de pago y confirmamos cada pedido correctamente.</p>
        <p className="payment-status">No se ha realizado ningún cobro. Tus productos siguen guardados en este navegador.</p>
        <Link to="/" className="checkout-btn checkout-back-link">Volver a la tienda</Link>
      </aside>
    </main>
  );
};

export default Checkout;
