export const normalizeCartItems = parsedCart => {
  if (!Array.isArray(parsedCart)) return [];

  return parsedCart
    .filter(item => item && item.id)
    .map(item => ({
      ...item,
      quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)),
      price: Math.max(0, Number(item.price) || 0)
    }));
};
