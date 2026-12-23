import React from 'react';
import ProductCard from './ProductCard';

const ProductGrid = ({ products }) => {
  if (!products || products.length === 0) {
    return (
      <div className="product-grid-empty">
        <p role="status">No se encontraron productos.</p>
      </div>
    );
  }

  return (
    <div className="product-grid">
      {products.map((product, index) => (
        product.isPreview ? (
          <article className="catalog-preview glass-panel" key={product.id}>
            <span className="product-preview-index">{String(index + 1).padStart(2, '0')}</span>
            <span className="eyebrow">{product.categoria}</span>
            <h3>{product.nombre}</h3>
            <p>{product.description}</p>
            <p className="catalog-preview-status">{product.previewStatus}</p>
          </article>
        ) : <ProductCard key={product.variantId || product.id || product.slug} product={product} />
      ))}
    </div>
  );
};

export default ProductGrid;
