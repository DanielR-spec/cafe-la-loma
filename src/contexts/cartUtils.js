export const normalizeCartItems = parsedCart => {
  if (!Array.isArray(parsedCart)) return [];

  return parsedCart
    .filter(item => item && item.id)
    .map(item => ({
      ...item,
      quantity: Math.min(20, Math.max(1, Math.floor(Number(item.quantity) || 1))),
      price: Math.max(0, Number(item.price) || 0)
    }));
};

export const addCartItem = (cartItems, product) => {
  const id = product.id || product.prodId || product.nombre || product.url;
  if (!id) return cartItems;

  const existing = cartItems.find(item => item.id === id);
  if (existing) {
    return cartItems.map(item => item.id === id
      ? { ...item, quantity: Math.min(20, item.quantity + 1) }
      : item);
  }

  const priceSource = product.pCombo || product.pAntes || '0';
  const numStr = typeof priceSource === 'string'
    ? priceSource.replace(/[^0-9]/g, '')
    : priceSource.toString();
  const price = parseInt(numStr, 10) || 0;

  return [...cartItems, { ...product, id, price, quantity: 1 }];
};
