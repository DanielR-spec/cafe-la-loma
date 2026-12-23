import React, { useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useCart } from '../contexts/CartContext';
import BrandMark from './BrandMark';
import './Header.css';

const Header = () => {
  const { itemCount, isCartOpen, toggleCart } = useCart();
  const location = useLocation();
  const [menuState, setMenuState] = useState({ locationKey: location.key, open: false });
  const menuOpen = menuState.locationKey === location.key && menuState.open;
  const menuToggleRef = useRef(null);
  const closeMenu = () => setMenuState({ locationKey: location.key, open: false });
  const { pathname, search } = location;
  const currentTab = new URLSearchParams(search).get('tab') || 'categories';
  const isStoreActive = pathname === '/' && currentTab !== 'favorites';
  const isFavoritesActive = pathname === '/' && currentTab === 'favorites';

  return (
    <header className="header">
      <div className="header-container page-container">
        <Link to="/" className="logo-link" onClick={closeMenu}>
          <BrandMark className="logo-mark" />
          <span className="logo-lockup"><strong className="logo-text">Café La Loma</strong><small>CAFÉ COLOMBIANO · DE ORIGEN</small></span>
        </Link>
        <nav
          className={`nav-links ${menuOpen ? 'is-open' : ''}`}
          aria-label="Navegación principal"
          onKeyDown={event => {
            if (event.key === 'Escape' && menuOpen) {
              setMenuState({ locationKey: location.key, open: false });
              menuToggleRef.current?.focus();
            }
          }}
        >
          <div className="nav-menu">
            <Link to="/?tab=categories" className="nav-item" aria-current={isStoreActive ? 'page' : undefined} onClick={closeMenu}>La tienda</Link>
            <Link to="/?tab=favorites" className="nav-item" aria-current={isFavoritesActive ? 'page' : undefined} onClick={closeMenu}>Favoritos</Link>
            <NavLink to="/track" className="nav-item" onClick={closeMenu}>Mis pedidos</NavLink>
            <NavLink to="/account" className="nav-item" onClick={closeMenu}>Mi cuenta</NavLink>
          </div>
          <button
            type="button"
            className="mobile-menu-toggle"
            ref={menuToggleRef}
            aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={menuOpen}
            onClick={() => setMenuState({ locationKey: location.key, open: !menuOpen })}
          >
            <span />
            <span />
          </button>
          <button
            type="button"
            className="cart-toggle-btn"
            onClick={toggleCart}
            aria-label={`Ver carrito${itemCount ? `, ${itemCount} ${itemCount === 1 ? 'producto' : 'productos'}` : ''}`}
            aria-expanded={isCartOpen}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/>
              <path d="M3 6h18"/>
              <path d="M16 10a4 4 0 0 1-8 0"/>
            </svg>
            <span className="cart-toggle-label">Carrito</span>
            {itemCount > 0 && (
              <span className="cart-badge">
                {itemCount}
              </span>
            )}
          </button>
        </nav>
      </div>
    </header>
  );
};

export default Header;
