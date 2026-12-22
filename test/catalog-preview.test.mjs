import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { catalogPreview } from '../src/lib/catalogPreview.js';

test('catalog preview distinguishes reported raw inventory from saleable stock and planned products', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { default: ProductGrid } = await server.ssrLoadModule('/src/components/ProductGrid.jsx');
    const html = renderToStaticMarkup(React.createElement(ProductGrid, { products: catalogPreview }));
    assert.match(html, /Caturra · Pergamino seco/);
    assert.match(html, /Caturra · Verde trillado/);
    assert.equal((html.match(/En planificación · no disponible para compra/g) || []).length, 2);
    assert.equal((html.match(/Inventario de referencia: 300 kg reportados al 22\/12\/2026; puede variar y no garantiza disponibilidad/g) || []).length, 2);
    assert.match(html, /Precio orientativo: \$30\.000 COP\/kg · disponibilidad por confirmar/);
    assert.match(html, /Precio orientativo: \$45\.000 COP\/kg · disponibilidad por confirmar/);
    assert.match(html, /250 g \$32\.000 COP y 500 g \$60\.000 COP/);
    assert.match(html, /250 g \$34\.000 COP y 500 g \$62\.000 COP/);
    assert.doesNotMatch(html, /Agregar al Carrito|200 kg|200 unidades/);
  } finally {
    await server.close();
  }
});

test('raw coffee without a product photo has an honest placeholder and variant label', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  try {
    const { default: ProductGrid } = await server.ssrLoadModule('/src/components/ProductGrid.jsx');
    const { default: ProductModal } = await server.ssrLoadModule('/src/components/ProductModal.jsx');
    const { CartProvider } = await server.ssrLoadModule('/src/contexts/CartContext.jsx');
    const product = {
      id: 'pergamino',
      nombre: 'Caturra · Pergamino seco',
      description: 'Venta por kilo y entrega en costales.',
      pCombo: 30000,
      isProcessed: true,
      variations: [{ idAttribute: 'variant', name: '1 kg', additional_attributes: { current_price: 30000 } }]
    };
    const content = React.createElement(MemoryRouter, null,
      React.createElement(CartProvider, null,
        React.createElement(ProductGrid, { products: [product] }),
        React.createElement(ProductModal, { product, onClose: () => {} })
      )
    );
    const html = renderToStaticMarkup(content);
    assert.equal((html.match(/Fotografía por confirmar/g) || []).length, 2);
    assert.match(html, /Caturra · Pergamino seco · 1 kg/);
    assert.match(html, /class="product-variant">1 kg/);
    assert.doesNotMatch(html, /via\.placeholder\.com|Empacado para conservar su frescura/);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    await server.close();
  }
});
