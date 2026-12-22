import { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useParams, useNavigate } from 'react-router-dom';
import ProductGrid from '../components/ProductGrid';
import ProductModal from '../components/ProductModal';
import { fetchCatalog } from '../lib/marketplace';
import { supabaseConfig } from '../lib/supabaseClient';
import './Home.css';

const products = [
  { id: 'loma-house', nombre: 'La Loma · Café de la casa', categoria: 'Café de origen', pAntes: 52000, pCombo: 46000, img: 'https://images.unsplash.com/photo-1447933601403-0c6688de566e?auto=format&fit=crop&w=900&q=85', description: 'Nuestro blend insignia: dulce, equilibrado y perfecto para todos los días.', notes: 'Chocolate · panela · naranja', weight: '340 g', roast: 'Tueste medio', isSuperDeal: true, isLocalCatalog: true },
  { id: 'huila', nombre: 'Huila · Finca El Mirador', categoria: 'Café de origen', pAntes: 58000, pCombo: 54000, img: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=900&q=85', description: 'Café de altura cultivado con paciencia en las montañas del Huila.', notes: 'Caramelo · frutos rojos · miel', weight: '340 g', roast: 'Tueste medio', isTrending: true },
  { id: 'nariño', nombre: 'Nariño · La montaña', categoria: 'Café de origen', pAntes: 62000, pCombo: 58000, img: 'https://images.unsplash.com/photo-1511537190424-bbbab87ac5eb?auto=format&fit=crop&w=900&q=85', description: 'Un microlote expresivo, cultivado en suelos volcánicos del sur.', notes: 'Cítricos · jazmín · panela', weight: '340 g', roast: 'Tueste claro' },
  { id: 'descafeinado', nombre: 'Descafeinado · Noche tranquila', categoria: 'Café de origen', pAntes: 56000, pCombo: 51000, img: 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?auto=format&fit=crop&w=900&q=85', description: 'Todo el sabor del café colombiano, con menos cafeína.', notes: 'Cacao · almendra · azúcar morena', weight: '340 g', roast: 'Tueste medio' },
  { id: 'dripper', nombre: 'Dripper cerámico V60', categoria: 'Preparación', pAntes: 89000, pCombo: 79000, img: 'https://images.unsplash.com/photo-1498804103079-a6351b050096?auto=format&fit=crop&w=900&q=85', description: 'Diseñado para una extracción limpia y consistente, taza tras taza.', notes: 'Cerámica · tamaño 02', weight: 'Incluye cuchara', roast: 'Preparación manual' },
  { id: 'prensa', nombre: 'Prensa francesa clásica', categoria: 'Preparación', pAntes: 129000, pCombo: 115000, img: 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?auto=format&fit=crop&w=900&q=85', description: 'Cuerpo y aroma en una preparación sencilla para compartir.', notes: 'Vidrio resistente · filtro acero', weight: '600 ml', roast: 'Preparación manual' },
  { id: 'molinillo', nombre: 'Molinillo manual de café', categoria: 'Accesorios', pAntes: 178000, pCombo: 159000, img: 'https://images.unsplash.com/photo-1517256673644-36ad11246d21?auto=format&fit=crop&w=900&q=85', description: 'Molienda fresca y uniforme para descubrir cada nota del origen.', notes: 'Muelas de cerámica', weight: 'Ajuste de molienda', roast: 'Accesorios' },
  { id: 'taza', nombre: 'Taza artesanal La Loma', categoria: 'Accesorios', pAntes: 49000, pCombo: 42000, img: 'https://images.unsplash.com/photo-1497515114629-f71d768fd07c?auto=format&fit=crop&w=900&q=85', description: 'Una taza hecha para disfrutar el ritual del café sin afán.', notes: 'Cerámica esmaltada', weight: '300 ml', roast: 'Hecha a mano' },
];

const Home = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { id: productId } = useParams();
  const navigate = useNavigate();
  const tab = searchParams.get('tab') || 'categories';
  const category = searchParams.get('category') || 'Todo';
  const [searchText, setSearchText] = useState('');
  const [catalog, setCatalog] = useState(products.map(product => ({ ...product, isLocalCatalog: true })));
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
  const selectedProduct = catalog.find(product => product.id === productId);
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
          <button className="hero-cta" onClick={() => document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' })}>Descubre nuestros cafés <span>↘</span></button>
        </div>
        <div className="hero-note"><span>DESDE LAS MONTAÑAS DE COLOMBIA</span><strong>Una buena taza<br />cambia el día.</strong></div>
      </section>

      <section id="catalogo" className="catalog-section">
        <div className="section-heading">
          <div><span className="eyebrow">SELECCIÓN DE LA CASA</span><h2>{tab === 'deals' ? 'Favoritos de temporada' : 'Un café para cada momento'}</h2></div>
          <p>Origen cuidado. Tueste fresco.<br />Momentos para recordar.</p>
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
                Mostrando la selección local: {catalogError}
              </p>
            )}
            <ProductGrid products={visibleProducts} />
          </>
        )}
      </section>

      <section className="origin-note"><span className="origin-mark">✳</span><div><span className="eyebrow">DEL CAMPO A TU TAZA</span><h2>El buen café empieza<br />con una buena historia.</h2><p>Trabajamos con caficultores colombianos que conocen cada grano por su nombre. Tostamos fresco para que esa historia llegue completa a tu mesa.</p></div><a href="#catalogo">Conoce nuestra selección <span>→</span></a></section>
      {selectedProduct && <ProductModal key={selectedProduct.id} product={{ ...selectedProduct, isProcessed: true }} onClose={() => navigate('/')} />}
    </main>
  );
};

export default Home;
