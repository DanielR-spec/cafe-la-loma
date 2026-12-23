import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import './Cart.css';

const formatPrice = (price) => {
  return `$ ${price.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
};

const getProductName = (product) => {
  if (product.nombre) return product.nombre;
  if (!product.url) return 'Producto';
  try {
    const parts = product.url.split('/');
    let last = parts[parts.length - 1].split('?')[0].replace('.html', '');
    last = last.replace(/^[0-9]+(?:-[0-9]+)*-/, '');
    last = last.replace(/-/g, ' ');
    return last.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
          } catch {
    return 'Product';
  }
};

const Cart = () => {
  const { cartItems, isCartOpen, toggleCart, removeFromCart, updateQuantity, cartTotal } = useCart();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isCartOpen) return undefined;

    const handleEscape = event => {
      if (event.key === 'Escape') toggleCart();
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isCartOpen, toggleCart]);

  return (
    <>
      {isCartOpen && <div className="cart-overlay" onClick={toggleCart}></div>}
      <aside
        className={`cart-sidebar ${isCartOpen ? 'open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Carrito de compras"
        aria-hidden={!isCartOpen}
      >
        <div className="cart-header">
          <h2>Tu Carrito</h2>
          <button type="button" onClick={toggleCart} className="close-btn" aria-label="Cerrar carrito">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        
        <div className="cart-content">
          {cartItems.length === 0 ? (
            <div className="empty-cart">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="64"
                height="64"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/>
                <path d="M3 6h18"/>
                <path d="M16 10a4 4 0 0 1-8 0"/>
              </svg>
              <p>Tu carrito está vacío</p>
              <span>Explora la selección para encontrar tu próxima taza.</span>
            </div>
          ) : (
            <ul className="cart-items">
              {cartItems.map(item => (
                <li key={item.id} className="cart-item">
                  {item.img
                    ? <img src={item.img} alt={getProductName(item)} className="cart-item-img" />
                    : <div className="cart-item-img-placeholder" aria-hidden="true" />}
                  <div className="cart-item-details">
                    <h4 className="cart-item-name">{getProductName(item)}</h4>
                    <span className="cart-item-price">{formatPrice(item.price)}</span>
                    <div className="quantity-controls">
                      <button type="button" className="quantity-btn" onClick={() => updateQuantity(item.id, item.quantity - 1)} aria-label={`Reducir cantidad de ${getProductName(item)}`}>-</button>
                      <span className="quantity-value">{item.quantity}</span>
                      <button type="button" className="quantity-btn" onClick={() => updateQuantity(item.id, item.quantity + 1)} aria-label={`Aumentar cantidad de ${getProductName(item)}`}>+</button>
                    </div>
                  </div>
                  <button type="button" onClick={() => removeFromCart(item.id)} className="remove-btn" aria-label={`Quitar ${getProductName(item)} del carrito`}>
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        
        {cartItems.length > 0 && (
          <div className="cart-footer">
            <div className="cart-total-row">
              <span className="cart-total-label">Total estimado</span>
              <span className="cart-total-value text-gradient">{formatPrice(cartTotal)}</span>
            </div>
            <button className="checkout-btn" onClick={() => { toggleCart(); navigate('/checkout'); }}>Ir a Pagar</button>
          </div>
        )}
      </aside>
    </>
  );
};

export default Cart;
