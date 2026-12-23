import React, { useEffect, useState } from 'react';
import { useCart } from '../contexts/CartContext';
import FavoriteButton from './FavoriteButton';
import './ProductModal.css';

const formatAndInflatePrice = (price) => {
  if (price === null || price === undefined) return null;
  const numStr = typeof price === 'string' ? price.replace(/[^0-9]/g, '') : price.toString();
  if (!numStr) return null;

  const amount = Math.round(parseInt(numStr, 10));

  return `$ ${amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
};

const ProductModal = ({ product, onClose }) => {
  const { addToCart } = useCart();

  const [selectedVariation, setSelectedVariation] = useState(product?.variations?.[0] || null);

  useEffect(() => {
    const handleEscape = event => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  if (!product) return null;

  const displayPriceAntes = selectedVariation?.additional_attributes?.original_price
    || parseFloat(product.pAntes || 0);
  const displayPriceCurrent = selectedVariation?.additional_attributes?.current_price
    || parseFloat(product.pCombo || product.pAntes || 0);

  // Use the selected format when a product offers variations.
  let variationLabel = '';
  if (selectedVariation) {
    if (selectedVariation.size && selectedVariation.name) {
      variationLabel = `${selectedVariation.name} - ${selectedVariation.size}`;
    } else if (selectedVariation.name) {
      variationLabel = selectedVariation.name;
    }
  }
  const displayName = [product.nombre || 'Producto', variationLabel].filter(Boolean).join(' · ');
  const displayImage = selectedVariation && Object.hasOwn(selectedVariation, 'img')
    ? selectedVariation.img
    : product.img;

  const priceCurrent = formatAndInflatePrice(displayPriceCurrent);
  const isPriceLoading = !product?.isProcessed;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content glass-panel animate-fade-in"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={product.nombre}
      >
        <button className="modal-close-btn" onClick={onClose} aria-label="Cerrar detalles del producto">&times;</button>
        <div className="modal-layout">
          <div className="modal-image-container">
            {displayImage ? (
              <img src={displayImage} alt={displayName} className="modal-image" />
            ) : (
              <div className="modal-image-placeholder">Fotografía por confirmar</div>
            )}
          </div>
          <div className="modal-info">
            <span className="eyebrow">LA SELECCIÓN</span>
            <h2 className="modal-title">{displayName}</h2>
            {product.prodId && (
              <FavoriteButton productId={product.prodId} productName={product.nombre} />
            )}
            {isPriceLoading ? (
              <div className="price-loading" style={{ color: 'var(--text-secondary)', marginBottom: '1rem', fontStyle: 'italic', fontSize: '1.2rem' }}>Cargando precio...</div>
            ) : (
              <>
                {displayPriceAntes && displayPriceAntes > displayPriceCurrent && (
                  <p className="modal-price-before">Antes: {formatAndInflatePrice(displayPriceAntes)}</p>
                )}
                {priceCurrent && <p className="modal-price-current">{priceCurrent}</p>}
              </>
            )}

            <div className="modal-description">
              <h3>Detalles</h3>
              <p>{product.description || 'Seleccionado cuidadosamente para acompañar tu ritual del café.'}</p>
              {(product.notes || product.weight || product.roast) && (
                <ul>
                  {[product.notes, product.weight, product.roast].filter(Boolean).map(detail => <li key={detail}>{detail}</li>)}
                </ul>
              )}
            </div>

            {product.variations && product.variations.length > 1 && (
              <div className="product-variations">
                <h3>Selecciona una presentación:</h3>
                <div className="variation-options">
                  {product.variations.map((v, idx) => {
                    const label = v.size
                      ? `${v.name || 'Presentación'} · ${v.size}`
                      : v.name || `Opción ${idx + 1}`;
                    const isSelected = selectedVariation === v;
                    return (
                      <button
                        key={idx}
                        onClick={() => setSelectedVariation(v)}
                        className={`variation-option ${isSelected ? 'active' : ''}`}
                        aria-pressed={isSelected}
                        type="button"
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
                {selectedVariation?.stock && (
                  <p className="variation-stock">Disponibilidad estimada: {selectedVariation.stock} unidades</p>
                )}
              </div>
            )}

            <button
              className="modal-add-btn"
              disabled={isPriceLoading || Boolean(product.isLocalCatalog)}
              onClick={() => {
                if (isPriceLoading) return;
                addToCart({
                  ...product,
                  id: selectedVariation
                    ? (selectedVariation.idAttribute || selectedVariation._id || product.prodId || product.id)
                    : (product.prodId || product.id),
                  nombre: displayName,
                  img: displayImage,
                  pAntes: displayPriceAntes,
                  pCombo: displayPriceCurrent,
                  price: displayPriceCurrent,
                  selectedVariation
                });
                onClose();
              }}
            >
              {isPriceLoading ? 'Cargando...' : 'Agregar al Carrito'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductModal;
