import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useParams, useNavigate } from 'react-router-dom';
import ProductGrid from '../components/ProductGrid';
import ProductModal from '../components/ProductModal';
import { fetchCatalog } from '../lib/marketplace';
import { supabaseConfig } from '../lib/supabaseClient';
import { catalogPreview } from '../lib/catalogPreview';
import './Home.css';

const Home = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { id: productId } = useParams();
  const navigate = useNavigate();
  const tab = searchParams.get('tab') || 'categories';
  const category = searchParams.get('category') || 'Todo';
  const [searchText, setSearchText] = useState('');
  const [catalog, setCatalog] = useState(catalogPreview);
  const [catalogLoading, setCatalogLoading] = useState(supabaseConfig.configured);
  const [catalogError, setCatalogError] = useState('');

  useEffect(() => {
    if (!supabaseConfig.configured) return undefined;

    let active = true;
    fetchCatalog()
      .then(remoteProducts => {
        if (!active) return;
        const mapped = remoteProducts.map(product => {
          const variant = product.product_variants?.[0];
          return {
            id: product.slug,
            slug: product.slug,
            prodId: product.id,
            variantId: variant?.id,
            nombre: product.name,
            categoria: product.categories?.name || 'Café',
            pAntes: variant?.price,
            pCombo: variant?.price,
            img: product.image_url,
            description: product.description,
            variations: (product.product_variants || []).map(item => ({
              idAttribute: item.id,
              name: item.name,
              additional_attributes: { current_price: item.price }
            }))
          };
        });
        if (mapped.length) {
          setCatalog(mapped);
        } else {
          setCatalogError('Aún no hay productos publicados en el catálogo en línea.');
        }
      })
      .catch(error => setCatalogError(error.message || 'No fue posible cargar el catálogo.'))
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const categories = ['Todo', ...new Set(catalog.map(product => product.categoria))];
  const selectedProduct = catalog.find(product => !product.isPreview && product.id === productId);
  const scrollToCatalog = () => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('catalogo')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
  };
  const visibleProducts = useMemo(() => catalog.filter(product => {
    const matchesTab = tab === 'deals'
      ? product.isSuperDeal || product.isTrending
      : category === 'Todo' || product.categoria === category;
    const normalizedSearch = searchText.trim().toLocaleLowerCase('es');
    const matchesSearch = !normalizedSearch
      || `${product.nombre} ${product.description || ''} ${product.notes || ''}`
        .toLocaleLowerCase('es')
        .includes(normalizedSearch);
    return matchesTab && matchesSearch;
  }), [catalog, tab, category, searchText]);

  return (
    <main className="page-container home-page">
      <section className="hero-banner">
        <div className="hero-copy">
          <span className="eyebrow">CAFÉ COLOMBIANO · HECHO CON ORIGEN</span>
          <h2>Hay lugares que<br /><em>se sienten como casa.</em></h2>
          <p>Café de nuestras montañas, listo para acompañar tus mejores momentos.</p>
          <button className="hero-cta" onClick={scrollToCatalog}>Descubre nuestros cafés <span>↘</span></button>
        </div>
        <div className="hero-note"><span>DESDE LAS MONTAÑAS DE COLOMBIA</span><strong>Una buena taza<br />cambia el día.</strong></div>
      </section>

      <section id="catalogo" className="catalog-section">
        <div className="section-heading">
          <div><span className="eyebrow">SELECCIÓN DE LA CASA</span><h2>{tab === 'deals' ? 'Favoritos de temporada' : 'Un café para cada momento'}</h2></div>
          <p>Café de nuestra finca.<br />Presentaciones por confirmar.</p>
        </div>
        <div className="catalog-toolbar">
          <div className="category-filter" aria-label="Filtrar por categoría">
            {categories.map(item => <button key={item} onClick={() => setSearchParams({ tab: 'categories', category: item })} className={`category-btn ${tab !== 'deals' && category === item ? 'active' : ''}`}>{item}</button>)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <input
              className="form-input"
              type="search"
              aria-label="Buscar productos"
              placeholder="Buscar..."
              value={searchText}
              onChange={event => setSearchText(event.target.value)}
              style={{ minWidth: '180px', padding: '9px 12px' }}
            />
            <button className={`deals-filter ${tab === 'deals' ? 'active' : ''}`} onClick={() => setSearchParams({ tab: 'deals' })}>Ver favoritos <span>↗</span></button>
          </div>
        </div>
        {catalogLoading ? (
          <div style={{ textAlign: 'center', padding: '4rem', color: 'var(--text-tertiary)' }}>Cargando catálogo...</div>
        ) : (
          <>
            {catalogError && (
              <p style={{ marginTop: '1rem', color: 'var(--text-secondary)', fontSize: '.85rem' }}>
                {catalogError}
              </p>
            )}
            <ProductGrid products={visibleProducts} />
          </>
        )}
      </section>

      <section className="origin-note"><span className="origin-mark">✳</span><div><span className="eyebrow">DEL CAMPO A TU TAZA</span><h2>El buen café empieza<br />con una buena historia.</h2><p>Desde nuestra finca compartimos el trabajo y el cuidado que hay detrás de cada grano.</p></div><a href="#catalogo">Conoce nuestra selección <span>→</span></a></section>
      {selectedProduct && <ProductModal key={selectedProduct.id} product={{ ...selectedProduct, isProcessed: true }} onClose={() => navigate('/')} />}
    </main>
  );
};

export default Home;
