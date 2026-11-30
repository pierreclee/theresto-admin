'use client';

import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import { usePathname } from 'next/navigation';

// Tiroir de navigation sous `md` (téléphone) : la barre latérale est cachée hors de l'écran
// et s'ouvre par le bouton ☰ de l'en-tête. À partir de `md`, elle reste toujours visible.

export const SIDEBAR_ID = 'admin-sidebar';

type SidebarDrawerState = {
  /** Tiroir ouvert (toujours faux à partir de `md`). */
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Bouton ☰ de l'en-tête : le focus y revient à la fermeture (document.activeElement n'est pas fiable sur iOS). */
  menuButtonRef: RefObject<HTMLButtonElement | null>;
};

// Valeur par défaut : tiroir fermé, sans effet, pour qu'un <Sidebar /> ou un <Header /> rendu
// seul (tests) fonctionne sans fournisseur.
const SidebarDrawerContext = createContext<SidebarDrawerState>({
  open: false,
  setOpen: () => {},
  toggle: () => {},
  menuButtonRef: { current: null },
});

export function SidebarDrawerProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDesktop = useIsDesktop();
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  // Le tiroir est ouvert « pour une page » : il se referme de lui-même au changement de route
  // (lien du menu, retour du navigateur), sans effet ni état à remettre à zéro.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  // Passage au bureau (rotation, fenêtre élargie) : tiroir fermé, il ne se rouvre pas au retour.
  if (isDesktop && openedAt !== null) setOpenedAt(null);
  const open = !isDesktop && openedAt !== null && openedAt === pathname;
  const setOpen = useCallback((next: boolean) => setOpenedAt(next ? pathname : null), [pathname]);
  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);
  const value = useMemo(() => ({ open, setOpen, toggle, menuButtonRef }), [open, setOpen, toggle]);
  return <SidebarDrawerContext.Provider value={value}>{children}</SidebarDrawerContext.Provider>;
}

export function useSidebarDrawer() {
  return useContext(SidebarDrawerContext);
}

// Seuil `md` de Tailwind 4 (48rem).
const DESKTOP_QUERY = '(width >= 48rem)';

function subscribeDesktop(onChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mql = window.matchMedia(DESKTOP_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

// Vrai à partir de `md` (barre latérale fixe). Côté serveur et sans matchMedia (jsdom) : vrai,
// c'est-à-dire le rendu du bureau, inchangé.
export function useIsDesktop() {
  return useSyncExternalStore(
    subscribeDesktop,
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(DESKTOP_QUERY).matches : true),
    () => true,
  );
}
