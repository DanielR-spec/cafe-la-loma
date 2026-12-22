import React, { createContext, useContext, useState, useEffect } from 'react';

const CartContext = createContext();

// eslint-disable-next-line react-refresh/only-export-components
export const useCart = () => useContext(CartContext);

export const CartProvider = ({ children }) => {
  const [cartItems, setCartItems] = useState(() => {
    try {
      const savedCart = localStorage.getItem('cafe-la-loma-cart');
      if (!savedCart) return [];

      const parsedCart = JSON.parse(savedCart);
      if (!Array.isArray(parsedCart)) return [];

      return parsedCart
        .filter(item => item && item.id)
        .map(item => ({
          ...item,
          quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
          price: Math.max(0, Number(item.price) || 0)
        }));
    } catch (error) {
      console.error('Failed to parse cart from local storage', error);
      return [];
    }
  });
  const [isCartOpen, setIsCartOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('cafe-la-loma-cart', JSON.stringify(cartItems));
    } catch (error) {
      console.error('Failed to save cart to local storage', error);
    }
  }, [cartItems]);

  const addToCart = (product) => {
    setCartItems(prev => {
      const id = product.id || product.prodId || product.nombre || product.url;
      if (!id) return prev;
      const existing = prev.find(item => item.id === id);

      if (existing) {
        return prev.map(item =>
          item.id === id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }

      // Compute the price using the same logic as ProductCard
      const priceSource = product.pCombo || product.pAntes || '0';
      const numStr = typeof priceSource === 'string' ? priceSource.replace(/[^0-9]/g, '') : priceSource.toString();
      const basePrice = parseInt(numStr, 10) || 0;
      const price = basePrice;

      return [...prev, { ...product, id, price, quantity: 1 }];
    });
    setIsCartOpen(true);
  };

  const removeFromCart = (id) => {
    setCartItems(prev => prev.filter(item => item.id !== id));
  };

  const updateQuantity = (id, quantity) => {
    const nextQuantity = Math.floor(Number(quantity));
    if (!Number.isFinite(nextQuantity) || nextQuantity <= 0) {
      removeFromCart(id);
      return;
    }
    setCartItems(prev => prev.map(item => item.id === id ? { ...item, quantity: nextQuantity } : item));
  };

  const toggleCart = () => setIsCartOpen(!isCartOpen);

  const clearCart = () => setCartItems([]);

  const cartTotal = cartItems.reduce((total, item) => total + (item.price * item.quantity), 0);
  const itemCount = cartItems.reduce((total, item) => total + item.quantity, 0);

  return (
    <CartContext.Provider value={{
      cartItems,
      isCartOpen,
      addToCart,
      removeFromCart,
      updateQuantity,
      toggleCart,
      clearCart,
      cartTotal,
      itemCount
    }}>
      {children}
    </CartContext.Provider>
  );
};
