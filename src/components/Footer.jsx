import React from 'react';
import { Link } from 'react-router-dom';
import './Footer.css';

const Footer = () => {
  return (
    <footer className="footer animate-fade-in">
      <div className="page-container footer-container">
        <div className="footer-brand"><span className="logo-seal">LL</span><h2 className="footer-logo">Café La Loma</h2></div>
        
        <div className="footer-contact">
          <p>Café colombiano, momentos para compartir.</p>
          <Link to="/track" className="footer-email">Consulta el estado de tu pedido</Link>
        </div>

        <div className="footer-copyright">
          &copy; {new Date().getFullYear()} Café La Loma. Cultivado con cariño en Colombia.
        </div>
      </div>
    </footer>
  );
};

export default Footer;
