import { HashRouter, Routes, Route } from 'react-router-dom';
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
import { CartProvider } from './contexts/CartContext';
import { AuthProvider } from './contexts/AuthContext';
import './index.css';
import './App.css';

const titles = {
  '/': 'Café La Loma — Café colombiano de origen',
  '/checkout': 'Tu carrito — Café La Loma',
  '/track': 'Rastrea tu pedido — Café La Loma',
  '/account': 'Mi cuenta — Café La Loma'
};

function DocumentMeta() {
  const { pathname } = useLocation();

  useEffect(() => {
    const title = pathname.startsWith('/track')
      ? 'Rastrea tu pedido — Café La Loma'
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
          <Route path="*" element={
            <main className="page-container" style={{ minHeight: '50vh', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
              <div className="glass-panel" style={{ padding: '3rem', maxWidth: '560px' }}>
                <span className="eyebrow">ERROR 404</span>
                <h1>Página no encontrada</h1>
                <p>El enlace no corresponde a una página disponible en Café La Loma.</p>
                <a className="checkout-btn" href="#/">Volver a la tienda</a>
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
      <CartProvider>
        <RoutedApp />
      </CartProvider>
    </AuthProvider>
  );
}

export default App;
