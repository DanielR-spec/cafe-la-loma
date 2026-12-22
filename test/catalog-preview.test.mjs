import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
