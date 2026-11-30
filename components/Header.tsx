'use client';

import { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { Bell, Menu, Server } from 'lucide-react';
import { SIDEBAR_ID, useSidebarDrawer } from '@/components/SidebarDrawer';
import { getClientEnvironment } from '@/lib/supabase/client';
import type { AppEnvironment } from '@/lib/supabase/config';

// Mêmes libellés que la barre latérale (components/Sidebar.tsx).
const pageTitles: Record<string, string> = {
  '/': 'Tableau de bord',
  '/approvals': 'Approbations',
  '/restaurants': 'Restaurants',
  '/access-requests': 'Demandes d’espace',
  '/users': 'Utilisateurs',
  '/ontime': 'OnTime',
  '/incidents': 'Incidents de paiement',
  '/disputes': 'Litiges',
  '/links': 'Liens & QR',
  '/monitoring': 'Monitoring',
  '/config': 'Configuration',
};

export function getPageTitle(pathname: string): string {
  if (pageTitles[pathname]) return pageTitles[pathname];
  if (pathname.startsWith('/restaurants/')) return 'Détail restaurant';
  if (pathname.startsWith('/links/')) return 'Détail du lien';
  return 'Administration';
}

// Rien à écouter : le cookie est relu à chaque rendu (changement de page compris).
const subscribeNothing = () => () => {};

export function Header() {
  const pathname = usePathname();
  const { open, toggle, menuButtonRef } = useSidebarDrawer();
  // Cookie lu côté client ; 'staging' au rendu serveur et à l'hydratation (pas d'écart).
  const env = useSyncExternalStore(subscribeNothing, getClientEnvironment, (): AppEnvironment => 'staging');

  if (pathname.startsWith('/auth/')) return null;

  const title = getPageTitle(pathname);
  const date = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    // Tiroir ouvert : l'en-tête est inerte (focus gardé dans le tiroir).
    <header inert={open} className="fixed top-0 left-0 md:left-64 right-0 h-14 bg-white border-b border-gray-100 flex items-center justify-between gap-3 px-4 md:px-6 z-30">
      <div className="flex items-center gap-3 min-w-0">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={toggle}
          aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={open}
          aria-controls={SIDEBAR_ID}
          className="md:hidden -ml-1 w-9 h-9 rounded-lg flex items-center justify-center text-gray-600 hover:bg-gray-100 flex-shrink-0"
        >
          <Menu size={20} />
        </button>
        <div className="min-w-0">
          <h1 className="text-sm font-semibold text-gray-900 truncate">{title}</h1>
          <p className="hidden sm:block text-xs text-gray-400 capitalize">{date}</p>
        </div>
      </div>

      <div className="flex items-center gap-3 md:gap-4 flex-shrink-0">
        {/* Environment Badge */}
        <div className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
          env === 'production' 
            ? 'bg-red-50 text-red-600 border border-red-100' 
            : 'bg-green-50 text-green-600 border border-green-100'
        }`}>
          <Server size={14} />
          <span className="uppercase tracking-wider">
            {env === 'production' ? 'PROD' : 'STAGING'}
          </span>
        </div>

        <div className="h-4 w-px bg-gray-200"></div>

        <button
          title="Notifications"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 hover:text-gray-600 transition-colors relative"
        >
          <Bell size={16} />
        </button>
      </div>
    </header>
  );
}
