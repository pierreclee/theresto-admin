'use client';

import { useSyncExternalStore } from 'react';

const subscribeNothing = () => () => {};

/**
 * Faux au rendu serveur et pendant l'hydratation, vrai ensuite : même rendu des
 * deux côtés au premier passage, sans setState dans un effet (React 19).
 */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}
