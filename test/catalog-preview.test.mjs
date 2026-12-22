import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { catalogPreview } from '../src/lib/catalogPreview.js';

test('catalog preview identifies raw and planned coffee without purchase or unverified stock', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
  try {
    const { default: ProductGrid } = await server.ssrLoadModule('/src/components/ProductGrid.jsx');
    const html = renderToStaticMarkup(React.createElement(ProductGrid, { products: catalogPreview }));
    assert.match(html, /Caturra · Pergamino seco/);
    assert.match(html, /Caturra · Verde trillado/);
    assert.equal((html.match(/En planificación · no disponible para compra/g) || []).length, 2);
    assert.equal((html.match(/Precio y disponibilidad por confirmar/g) || []).length, 2);
    assert.doesNotMatch(html, /Agregar al Carrito|\$\s*\d|200 kg|200 unidades/);
  } finally {
    await server.close();
  }
});
