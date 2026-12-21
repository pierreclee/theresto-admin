'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SIDEBAR_ID, useIsDesktop, useSidebarDrawer } from '@/components/SidebarDrawer';
import { useRestaurants } from '@/lib/hooks/useRestaurants';
import { TO_REVIEW_STATUSES } from '@/lib/constants/approval';
import { useOpenIncidentCount } from '@/lib/hooks/usePrivatizationIncidents';
import { useOntimePendingCount } from '@/lib/hooks/useOntime';
import { useModerationOpenCount } from '@/lib/hooks/useContentModeration';
import { useAdminBadgesEnabled } from '@/lib/hooks/useNotifications';
import {
  LayoutDashboard,
  Store,
  Users,
  Activity,
  Settings,
  LogOut,
  ChevronRight,
  Clock,
  AlertTriangle,
  QrCode,
  Timer,
  Scale,
  Inbox,
  Ban,
  ShieldAlert,
  MapPinned,
  X,
} from 'lucide-react';

const routes: { href: string; label: string; icon: React.ElementType; exact?: boolean; badge?: boolean }[] = [
  { href: '/', label: 'Tableau de bord', icon: LayoutDashboard, exact: true },
  { href: '/approvals', label: 'Approbations', icon: Clock, badge: true },
  { href: '/restaurants', label: 'Restaurants', icon: Store },
  { href: '/listings', label: 'Fiches non partenaires', icon: MapPinned },
  { href: '/access-requests', label: 'Demandes d’espace', icon: Inbox },
  { href: '/users', label: 'Utilisateurs', icon: Users },
  { href: '/blocked-customers', label: 'Clients bloqués', icon: Ban },
  { href: '/moderation', label: 'Modération', icon: ShieldAlert },
  { href: '/ontime', label: 'OnTime', icon: Timer },
  { href: '/incidents', label: 'Incidents de paiement', icon: AlertTriangle },
  { href: '/disputes', label: 'Litiges', icon: Scale },
  { href: '/links', label: 'Liens & QR', icon: QrCode },
  { href: '/monitoring', label: 'Monitoring', icon: Activity },
  { href: '/config', label: 'Configuration', icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const { adminUser, signOut } = useAuth();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Badges : aucune requête sur les pages de connexion ni hors session admin valide
  // (même condition que la cloche de l'en-tête).
  const badgesEnabled = useAdminBadgesEnabled();
  const { data: pendingData } = useRestaurants({ status: TO_REVIEW_STATUSES }, { enabled: badgesEnabled });
  const openIncidentCount = useOpenIncidentCount(badgesEnabled);
  const ontimePendingCount = useOntimePendingCount(badgesEnabled);
  const moderationOpenCount = useModerationOpenCount(badgesEnabled);

  // Tiroir (téléphone) : fermé par le voile, Échap, un lien ou un changement de route.
  const { open, setOpen, menuButtonRef } = useSidebarDrawer();
  const isDesktop = useIsDesktop();
  const drawerOpen = open && !isDesktop;
  const asideRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    // Focus sur le premier lien du menu à l'ouverture, retour au bouton ☰ à la fermeture.
    asideRef.current?.querySelector<HTMLElement>('nav a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const menuButton = menuButtonRef.current;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
      // Après le rendu qui retire `inert` de l'en-tête.
      requestAnimationFrame(() => menuButton?.focus());
    };
  }, [drawerOpen, setOpen, menuButtonRef]);

  if (pathname.startsWith('/auth/')) return null;

  const handleLogout = async () => {
    setOpen(false);
    setIsLoggingOut(true);
    try {
      await signOut();
      router.push('/auth/login');
    } catch {
      setIsLoggingOut(false);
    }
  };

  const isActive = (route: { href: string; exact?: boolean }) =>
    route.exact ? pathname === route.href : pathname.startsWith(route.href);

  return (
    <>
    {/* Voile du tiroir (téléphone seulement) */}
    {drawerOpen && (
      <div
        aria-hidden="true"
        onClick={() => setOpen(false)}
        className="fixed inset-0 z-40 bg-black/50 md:hidden"
      />
    )}
    <aside
      id={SIDEBAR_ID}
      ref={asideRef}
      aria-label="Navigation principale"
      // Tiroir ouvert sur téléphone : boîte de dialogue modale (main et en-tête sont inertes).
      role={drawerOpen ? 'dialog' : undefined}
      aria-modal={drawerOpen ? true : undefined}
      // Hors de l'écran sous `md` quand le tiroir est fermé : ni focus ni lecteur d'écran.
      inert={!isDesktop && !open}
      className={`w-64 bg-[#0F1629] text-white h-dvh fixed left-0 top-0 flex flex-col z-50 md:z-40 transition-transform duration-200 ease-out md:translate-x-0 ${
        open ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      {/* Logo */}
      <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#FF6B35] flex items-center justify-center flex-shrink-0">
            <span className="text-white font-black text-sm">TR</span>
          </div>
          <div>
            <p className="font-bold text-white text-sm leading-tight">TheResto</p>
            <p className="text-[10px] text-white/40 uppercase tracking-widest">Administration</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Fermer le menu"
          className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-white/60 hover:bg-white/10 hover:text-white"
        >
          <X size={18} />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        <p className="px-3 mb-2 text-[10px] font-semibold text-white/30 uppercase tracking-widest">Menu</p>
        {routes.map((route) => {
          const active = isActive(route);
          const Icon = route.icon;
          const pendingCount =
            route.href === '/approvals'
              ? (pendingData?.total ?? 0)
              : route.href === '/incidents'
                ? openIncidentCount
                : route.href === '/ontime'
                  ? ontimePendingCount
                  : route.href === '/moderation'
                    ? moderationOpenCount
                    : 0;

          return (
            <Link
              key={route.href}
              href={route.href}
              // Le lien de la page en cours ne change pas de route : on ferme quand même.
              onClick={() => setOpen(false)}
              className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 ${
                active
                  ? 'bg-[#FF6B35] text-white shadow-lg shadow-[#FF6B35]/20'
                  : 'text-white/60 hover:bg-white/8 hover:text-white'
              }`}
            >
              <Icon
                size={17}
                className={`flex-shrink-0 transition-transform duration-150 ${active ? '' : 'group-hover:scale-110'}`}
              />
              <span className="flex-1">{route.label}</span>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 text-xs font-bold bg-red-500 text-white rounded-full flex-shrink-0">
                  {pendingCount > 99 ? '99+' : pendingCount}
                </span>
              )}
              {active && !pendingCount && <ChevronRight size={14} className="opacity-70" />}
            </Link>
          );
        })}
      </nav>

      {/* User profile + logout */}
      <div className="px-3 py-4 border-t border-white/10">
        <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-white/5">
          <div className="w-7 h-7 rounded-full bg-[#FF6B35]/20 border border-[#FF6B35]/40 flex items-center justify-center flex-shrink-0">
            <span className="text-[#FF6B35] text-xs font-bold">
              {(adminUser?.displayName || adminUser?.email || 'A')[0].toUpperCase()}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {adminUser?.displayName || 'Admin'}
            </p>
            <p className="text-[10px] text-white/40 truncate">{adminUser?.email}</p>
          </div>
          <button
            onClick={handleLogout}
            disabled={isLoggingOut}
            title="Déconnexion"
            className="text-white/40 hover:text-red-400 transition-colors disabled:opacity-50 flex-shrink-0"
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </aside>
    </>
  );
}
