import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useParams, useNavigate, Link } from 'react-router-dom';
import ProductGrid from '../components/ProductGrid';
import ProductModal from '../components/ProductModal';
import BrandArtwork from '../components/BrandArtwork';
import { fetchCatalog } from '../lib/marketplace';
import { supabaseConfig } from '../lib/supabaseClient';
import { catalogPreview } from '../lib/catalogPreview';
import { useFavorites } from '../contexts/FavoritesContext';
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
  const { signedIn, favoriteIds, favoritesLoading, favoritesError } = useFavorites();
  const showingFavorites = tab === 'favorites';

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
            img: variant?.image_url || product.image_url,
            description: product.description,
            variations: (product.product_variants || []).map(item => ({
              idAttribute: item.id,
              name: item.name,
              img: item.image_url || product.image_url || null,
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
    const matchesTab = showingFavorites
      ? favoriteIds.has(product.prodId)
      : category === 'Todo' || product.categoria === category;
    const normalizedSearch = searchText.trim().toLocaleLowerCase('es');
    const matchesSearch = !normalizedSearch
      || `${product.nombre} ${product.description || ''} ${product.notes || ''}`
        .toLocaleLowerCase('es')
        .includes(normalizedSearch);
    return matchesTab && matchesSearch;
  }), [catalog, showingFavorites, favoriteIds, category, searchText]);

  const renderProducts = () => {
    if (showingFavorites && !signedIn) {
      return (
        <div className="catalog-message" role="status">
          <Link to="/account?next=favorites">Inicia sesión</Link> para guardar y ver tus favoritos.
        </div>
      );
    }
    if (showingFavorites && favoritesLoading) {
      return <div className="catalog-message" role="status">Cargando favoritos…</div>;
    }
    if (showingFavorites && favoriteIds.size === 0) {
      return <div className="catalog-message" role="status">Aún no tienes favoritos. Toca el corazón de un café para guardarlo.</div>;
    }
    return <ProductGrid products={visibleProducts} />;
  };

  return (
    <main className="page-container home-page">
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div className="hero-copy">
          <span className="eyebrow">CAFÉ COLOMBIANO · CAFÉ LA LOMA</span>
          <h1 id="home-hero-title">La montaña<br />se vuelve <em>café.</em></h1>
          <p>Descubre Café La Loma: café colombiano en grano y molido. Explora nuestra selección y consulta las presentaciones disponibles.</p>
          <button className="hero-cta" onClick={scrollToCatalog}>
            Descubrir la selección <span aria-hidden="true">↘</span>
          </button>
          <span className="hero-index">01 <i /> PAISAJE · CAFÉ · RITUAL</span>
        </div>
        <div className="hero-visual">
          <BrandArtwork />
        </div>
      </section>

      <div className="home-rule" aria-hidden="true">
        <span>CAFÉ LA LOMA</span><span>PAISAJE · ORIGEN · RITUAL</span><span>01 — 03</span>
      </div>

      <section id="catalogo" className="catalog-section">
        <div className="section-heading">
          <div className="section-title-wrap">
            <span className="chapter-number">02</span>
            <div>
              <span className="eyebrow">LA SELECCIÓN</span>
              <h2>{showingFavorites ? 'Para volver a elegir' : 'Explora el café de La Loma'}</h2>
            </div>
          </div>
          <p>Formatos y disponibilidad se muestran<br />según la información publicada.<br />Imágenes ilustrativas.</p>
        </div>
        <div className="catalog-toolbar">
          <div className="category-filter" role="group" aria-label="Filtrar por categoría">
            {categories.map(item => (
              <button
                key={item}
                onClick={() => setSearchParams({ tab: 'categories', category: item })}
                className={`category-btn ${!showingFavorites && category === item ? 'active' : ''}`}
                aria-pressed={!showingFavorites && category === item}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="catalog-toolbar-controls">
            <input
              className="form-input"
              type="search"
              aria-label="Buscar productos"
              placeholder="Buscar en la selección"
              value={searchText}
              onChange={event => setSearchText(event.target.value)}
            />
            <button
              className={`deals-filter ${showingFavorites ? 'active' : ''}`}
              onClick={() => setSearchParams({ tab: 'favorites' })}
              aria-pressed={showingFavorites}
            >
              Favoritos <span aria-hidden="true">↗</span>
            </button>
          </div>
        </div>
        {catalogLoading ? (
          <div className="catalog-message" role="status">Cargando catálogo…</div>
        ) : (
          <>
            {catalogError && <p className="catalog-error" role="alert">{catalogError}</p>}
            {favoritesError && <p className="catalog-error" role="alert">{favoritesError}</p>}
            {renderProducts()}
          </>
        )}
      </section>

      <section className="origin-note" aria-labelledby="origin-note-title">
        <div className="origin-note-copy">
          <span className="eyebrow">03 · UN MOMENTO PARA COMPARTIR</span>
          <h2 id="origin-note-title">El café se descubre<br /><em>paso a paso.</em></h2>
          <p>Al elegirlo, al prepararlo, al compartirlo. Encuentra tu próxima taza en la selección.</p>
          <button className="origin-note-link" onClick={scrollToCatalog}>
            Volver a la selección <span aria-hidden="true">→</span>
          </button>
        </div>
        <div className="origin-note-art" aria-hidden="true">
          <svg viewBox="0 0 340 260" fill="none">
            <path d="M-24 71c82-62 180-82 286-58 111 25 197 69 321 49" />
            <path d="M-22 94C67 32 164 14 263 36c109 24 192 66 312 47" />
            <path d="M-21 119c91-60 185-77 279-57 105 23 187 65 301 47" />
            <path d="M-20 145c90-57 181-73 274-53 102 22 182 64 290 47" />
            <path d="M-15 170c84-53 171-68 259-48 97 21 172 61 275 45" />
            <path d="M-8 194c78-47 160-61 243-43 91 20 162 58 260 43" />
            <path d="M-2 217c74-43 149-55 225-38 86 19 153 55 247 40" />
          </svg>
          <span>CAFÉ LA LOMA <i /> COLOMBIA</span>
        </div>
      </section>
      {selectedProduct && <ProductModal key={selectedProduct.id} product={{ ...selectedProduct, isProcessed: true }} onClose={() => navigate('/')} />}
    </main>
  );
};

export default Home;
