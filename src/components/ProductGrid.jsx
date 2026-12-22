import React from 'react';
import ProductCard from './ProductCard';

const ProductGrid = ({ products }) => {
  if (!products || products.length === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-tertiary)' }}>
        <p>No se encontraron productos.</p>
      </div>
    );
  }

  return (
    <div style={{ 
      display: 'grid', 
      gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', 
      gap: '2rem',
      padding: '2rem 0'
    }}>
      {products.map(product => (
        product.isPreview ? (
          <article className="catalog-preview glass-panel" key={product.id}>
            <span className="eyebrow">{product.categoria}</span>
            <h3>{product.nombre}</h3>
            <p>{product.description}</p>
            <p className="catalog-preview-status">{product.previewStatus}</p>
          </article>
        ) : <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
};

export default ProductGrid;
