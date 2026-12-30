import { useCallback, useState } from 'react';
import { rememberModelFavourites, storedModelFavourites } from '../lib/model-favourites';

/**
 * The engine picker's starred models, and the setter the stars call, which
 * keeps them on this device.
 */
export function useModelFavourites(): [string[], (favourites: string[]) => void] {
  const [favourites, setFavourites] = useState<string[]>(storedModelFavourites);

  const star = useCallback((next: string[]) => {
    setFavourites(next);
    rememberModelFavourites(next);
  }, []);

  return [favourites, star];
}
