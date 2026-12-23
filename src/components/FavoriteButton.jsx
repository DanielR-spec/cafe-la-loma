import { Link } from 'react-router-dom';
import { useFavorites } from '../contexts/FavoritesContext';
import './FavoriteButton.css';

const Heart = () => (
  <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
    <path d="M12 20.3 4.6 13a4.9 4.9 0 0 1 6.9-6.9l.5.5.5-.5a4.9 4.9 0 0 1 6.9 6.9Z" />
  </svg>
);

const FavoriteButton = ({ productId, productName, className = '' }) => {
  const { signedIn, favoriteIds, favoritesLoading, toggleFavorite } = useFavorites();

  if (!signedIn) {
    return (
      <Link
        to="/account?next=favorites"
        className={`favorite-btn ${className}`}
        aria-label={`Inicia sesión para guardar ${productName} en favoritos`}
        title="Inicia sesión para guardar favoritos"
      >
        <Heart />
      </Link>
    );
  }

  const active = favoriteIds.has(productId);
  const label = active ? 'Quitar de favoritos' : 'Guardar en favoritos';
  return (
    <button
      type="button"
      className={`favorite-btn ${active ? 'is-favorite' : ''} ${className}`}
      aria-pressed={active}
      aria-label={`${label}: ${productName}`}
      title={label}
      disabled={favoritesLoading}
      onClick={() => toggleFavorite(productId)}
    >
      <Heart />
    </button>
  );
};

export default FavoriteButton;
