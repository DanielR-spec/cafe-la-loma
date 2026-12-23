import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { createServer } from 'vite';
import { catalogPreview } from '../src/lib/catalogPreview.js';

test('catalog preview shows formats without asserting prices or availability', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { default: ProductGrid } = await server.ssrLoadModule('/src/components/ProductGrid.jsx');
    const html = renderToStaticMarkup(React.createElement(ProductGrid, { products: catalogPreview }));
    assert.match(html, /Caturra · Pergamino seco/);
    assert.match(html, /Caturra · Verde trillado/);
    assert.equal((html.match(/Precio y disponibilidad por confirmar/g) || []).length, 4);
    assert.equal((html.match(/1, 5 y 10 kg/g) || []).length, 2);
    assert.equal((html.match(/250 g y 500 g/g) || []).length, 2);
    assert.doesNotMatch(html, /Agregar al Carrito|300 kg|200 kg/);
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

test('multi-variant products show an options link and the selected variant image', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  try {
    const { default: ProductGrid } = await server.ssrLoadModule('/src/components/ProductGrid.jsx');
    const { default: ProductModal } = await server.ssrLoadModule('/src/components/ProductModal.jsx');
    const { CartProvider } = await server.ssrLoadModule('/src/contexts/CartContext.jsx');
    const product = {
      id: 'tostado',
      prodId: 'product-1',
      nombre: 'Caturra · Tostado',
      pCombo: 32000,
      img: '/default.jpg',
      isProcessed: true,
      variations: [
        { idAttribute: '250', name: '250 g', img: '/250.jpg', additional_attributes: { current_price: 32000 } },
        { idAttribute: '500', name: '500 g', img: '/500.jpg', additional_attributes: { current_price: 60000 } }
      ]
    };
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null,
      React.createElement(CartProvider, null,
        React.createElement(ProductGrid, { products: [product] }),
        React.createElement(ProductModal, { product, onClose: () => {} })
      )
    ));
    assert.match(html, /Desde \$ 32\.000/);
    assert.match(html, /href="\/product\/tostado"[^>]*>Ver opciones<\/a>/);
    assert.match(html, /src="\/250\.jpg" alt="Caturra · Tostado · 250 g"/);
    assert.match(html, />500 g<\/button>/);
    assert.match(html, /aria-label="Inicia sesión para guardar Caturra · Tostado en favoritos"/);
    assert.match(html, /href="\/account\?next=favorites"/);
  } finally {
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    await server.close();
  }
});
