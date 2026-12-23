import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';

test('checkout hides delivery fields until the customer signs in', async () => {
  const previousCheckoutEnabled = process.env.VITE_CHECKOUT_ENABLED;
  process.env.VITE_CHECKOUT_ENABLED = 'false';
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  globalThis.window = { location: { hash: '' } };
  globalThis.localStorage = { getItem: () => null };
  try {
    const { default: Checkout } = await server.ssrLoadModule('/src/pages/Checkout.jsx');
    const { AuthProvider } = await server.ssrLoadModule('/src/contexts/AuthContext.jsx');
    const { CartProvider } = await server.ssrLoadModule('/src/contexts/CartContext.jsx');
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null,
      React.createElement(AuthProvider, null,
        React.createElement(CartProvider, null, React.createElement(Checkout))
      )
    ));

    assert.match(html, /El pago está temporalmente deshabilitado/);
    assert.doesNotMatch(html, /Datos de envío|<input|>Pagar con (Mercado Pago|Stripe)</);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousCheckoutEnabled === undefined) delete process.env.VITE_CHECKOUT_ENABLED;
    else process.env.VITE_CHECKOUT_ENABLED = previousCheckoutEnabled;
    await server.close();
  }
});
