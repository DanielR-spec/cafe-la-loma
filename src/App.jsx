import { HashRouter, Routes, Route, Link } from 'react-router-dom';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import Header from './components/Header';
import Cart from './components/Cart';
import Footer from './components/Footer';
import Home from './pages/Home';
import Checkout from './pages/Checkout';
import Tracking from './pages/Tracking';
import Account from './pages/Account';
import AdminOrders from './pages/AdminOrders';
import { CartProvider } from './contexts/CartContext';
import { AuthProvider } from './contexts/AuthContext';
import { FavoritesProvider } from './contexts/FavoritesContext';
import './index.css';
import './App.css';

// Supabase reports a used or expired email link in the hash, which is not a route.
if (typeof window !== 'undefined' && /^#error=.*error_code=/.test(window.location.hash)) {
  window.history.replaceState(null, '', `${window.location.pathname}#/account?link=expired`);
}

const titles = {
  '/': 'Café La Loma — Café colombiano en grano y molido',
  '/checkout': 'Tu carrito — Café La Loma',
  '/track': 'Rastrea tu pedido — Café La Loma',
  '/account': 'Mi cuenta — Café La Loma',
  '/admin': 'Pedidos — Café La Loma'
};

function DocumentMeta() {
  const { pathname } = useLocation();

  useEffect(() => {
    const title = pathname.startsWith('/track')
      ? 'Rastrea tu pedido — Café La Loma'
      : pathname.startsWith('/product/')
        ? 'Detalles del producto — Café La Loma'
        : titles[pathname] || 'Página no encontrada — Café La Loma';
    document.title = title;
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  return null;
}

function RoutedApp() {
  const { passwordRecovery } = useAuth();
  if (passwordRecovery) return <Account />;

  return (
    <HashRouter>
      <div className="app">
        <DocumentMeta />
        <Header />
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/product/:id" element={<Home />} />
          <Route path="/checkout" element={<Checkout />} />
          <Route path="/track" element={<Tracking />} />
          <Route path="/track/:trackingCode" element={<Tracking />} />
          <Route path="/account" element={<Account />} />
          <Route path="/admin" element={<AdminOrders />} />
          <Route path="*" element={
            <main className="page-container not-found-page">
              <div className="not-found-copy">
                <span className="eyebrow">ERROR 404</span>
                <h1>Página no encontrada</h1>
                <p>El enlace no corresponde a una página disponible en Café La Loma.</p>
                <Link to="/" className="checkout-btn">Volver a la tienda</Link>
              </div>
            </main>
          } />
        </Routes>
        <Footer />
        <Cart />
      </div>
    </HashRouter>
  );
}

function App() {
  return (
    <AuthProvider>
      <FavoritesProvider>
        <CartProvider>
          <RoutedApp />
        </CartProvider>
      </FavoritesProvider>
    </AuthProvider>
  );
}

export default App;
