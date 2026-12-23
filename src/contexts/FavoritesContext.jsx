import { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';
import { fetchFavoriteIds, setFavorite } from '../lib/marketplace';

const FavoritesContext = createContext({
  signedIn: false,
  favoriteIds: new Set(),
  favoritesLoading: false,
  favoritesError: '',
  toggleFavorite: () => {}
});

// eslint-disable-next-line react-refresh/only-export-components
export const useFavorites = () => useContext(FavoritesContext);

export const FavoritesProvider = ({ children }) => {
  const userId = useAuth().user?.id;
  const [saved, setSaved] = useState({ userId: null, ids: new Set(), error: '' });
  const loaded = Boolean(userId) && saved.userId === userId;
  const favoriteIds = loaded ? saved.ids : new Set();

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    fetchFavoriteIds(userId)
      .then(ids => {
        if (active) setSaved({ userId, ids: new Set(ids), error: '' });
      })
      .catch(() => {
        if (active) setSaved({ userId, ids: new Set(), error: 'No fue posible cargar tus favoritos.' });
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const toggleFavorite = async productId => {
    if (!loaded) return;
    const add = !saved.ids.has(productId);
    const apply = (include, error) => setSaved(current => {
      if (current.userId !== userId) return current;
      const ids = new Set(current.ids);
      if (include) ids.add(productId);
      else ids.delete(productId);
      return { userId, ids, error };
    });
    apply(add, '');
    try {
      await setFavorite(userId, productId, add);
    } catch {
      apply(!add, 'No fue posible guardar el favorito. Intenta de nuevo.');
    }
  };

  return (
    <FavoritesContext.Provider value={{
      signedIn: Boolean(userId),
      favoriteIds,
      favoritesLoading: Boolean(userId) && !loaded,
      favoritesError: loaded ? saved.error : '',
      toggleFavorite
    }}>
      {children}
    </FavoritesContext.Provider>
  );
};
