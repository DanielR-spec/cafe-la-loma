import React from 'react';
import { useCart } from '../contexts/CartContext';
import { Link } from 'react-router-dom';
import FavoriteButton from './FavoriteButton';
import './ProductCard.css';

const getProductName = (product) => {
  if (product.nombre) return product.nombre;
  if (!product.url) return 'Producto Desconocido';
  try {
    const parts = product.url.split('/');
    let last = parts[parts.length - 1].split('?')[0].replace('.html', '');
    last = last.replace(/^[0-9]+(?:-[0-9]+)*-/, '');
    last = last.replace(/-/g, ' ');
    return last
      .split(' ')
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  } catch {
    return 'Producto';
  }
};

const formatAndInflatePrice = (price) => {
  if (!price) return 'N/D';
  const numStr = typeof price === 'string'
    ? price.replace(/[^0-9]/g, '')
    : price.toString();

  if (!numStr) return price;

  const amount = Math.round(parseInt(numStr, 10));

  return `$ ${amount
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
};

const ProductCard = ({ product }) => {
  const name = getProductName(product);
  const { addToCart } = useCart();

  const cleanPrice = (val) => {
    if (!val) return 0;
    const cleaned = val.toString().replace(/[^0-9]/g, '');
    return parseInt(cleaned, 10) || 0;
  };

  const displayPriceAntes = cleanPrice(product.pAntes);
  const displayPriceCurrent = cleanPrice(product.pCombo || product.pAntes);
  const computedName = product.nombre || name;

  let discountPercent = 0;
  if (displayPriceAntes > 0 && displayPriceCurrent > 0 && displayPriceCurrent < displayPriceAntes) {
    discountPercent = Math.round((1 - displayPriceCurrent / displayPriceAntes) * 100);
  }

  const mergedProduct = {
    ...product,
    id: product.variantId || product.id,
    nombre: computedName,
    pAntes: displayPriceAntes,
    pCombo: displayPriceCurrent,
    price: displayPriceCurrent
  };

  return (
    <>
      <div className="product-card glass-panel">
        {product.prodId && (
          <FavoriteButton productId={product.prodId} productName={computedName} className="on-card" />
        )}
        <Link
          className="product-image-container"
          to={`/product/${product.slug || product.id}`}
          aria-label={`Ver detalles de ${computedName}`}
        >
          {product.img ? (
            <img src={product.img} alt={computedName} className="product-image" loading="lazy" />
          ) : (
            <div className="product-image-placeholder">Fotografía por confirmar</div>
          )}

          {product.isSuperDeal ? (
            <div className="badge badge-super">
              OFERTA {discountPercent > 0 ? `· ${discountPercent}%` : ''}
            </div>
          ) : product.isTrending ? (
            <div className="badge badge-trending">
              TENDENCIA
            </div>
          ) : null}
        </Link>

        <div className="product-info">
          <span className="product-category">{product.categoria || 'Café'}</span>
          <h3 className="product-name">{computedName}</h3>

          {Array.isArray(product.variations) && product.variations.length > 1 && (
            <div className="product-options">
              <span>{product.variations.length} presentaciones</span>
              {[...new Set(product.variations.map(item => item.size).filter(Boolean))].map(size => (
                <span key={size}>{size}</span>
              ))}
            </div>
          )}

          {Array.isArray(product.variations) && product.variations.some(item => item.stock) && (
            <p className="product-stock">
              {product.variations.some(item => item.stock <= 20) ? 'Disponible · stock limitado' : 'Disponible · stock estimado'}
            </p>
          )}

          <div className="product-footer">
            <div className="price-container">
              {displayPriceAntes && displayPriceAntes > displayPriceCurrent && (
                <span className="price-before">
                  {formatAndInflatePrice(displayPriceAntes)}
                </span>
              )}
              <span className="price-current">
                {product.variations?.length > 1 ? 'Desde ' : ''}{formatAndInflatePrice(displayPriceCurrent)}
              </span>
              {product.variations?.length === 1 && product.variations[0].name !== 'Default' && (
                <span className="product-variant">{product.variations[0].name}</span>
              )}
            </div>

            {product.variations?.length > 1 ? (
              <Link className="add-to-cart-btn" to={`/product/${product.slug || product.id}`}>
                Ver opciones
              </Link>
            ) : (
              <button
                className="add-to-cart-btn"
                disabled={Boolean(product.isLocalCatalog)}
                title={product.isLocalCatalog ? 'Disponible después de publicar este producto en el catálogo en línea' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  addToCart(mergedProduct);
                }}
              >
                Agregar
              </button>
            )}
          </div>
        </div>
      </div>

    </>
  );
};

export default ProductCard;
