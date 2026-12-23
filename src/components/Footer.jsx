import React from 'react';
import { Link } from 'react-router-dom';
import BrandMark from './BrandMark';
import './Footer.css';

const whatsappNumber = import.meta.env.VITE_WHATSAPP_NUMBER?.replace(/\D/g, '');

const Footer = () => {
  return (
    <footer className="footer">
      <div className="page-container footer-container">
        <div className="footer-brand">
          <BrandMark className="footer-mark" />
          <div><h2 className="footer-logo">Café La Loma</h2><p>CAFÉ COLOMBIANO · DE ORIGEN</p></div>
        </div>

        <div className="footer-contact">
          <p>Una buena taza también se comparte.</p>
          <Link to="/track" className="footer-email">Consulta el estado de tu pedido</Link>
          {whatsappNumber && (
            <p><a href={`https://wa.me/${whatsappNumber}`} className="footer-email" target="_blank" rel="noreferrer">Escríbenos por WhatsApp</a></p>
          )}
        </div>

        <div className="footer-copyright">
          <span>&copy; {new Date().getFullYear()} Café La Loma</span>
          <span>Colombia</span>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
