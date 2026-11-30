'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, AlertTriangle, Bell, Info, RefreshCw, X } from 'lucide-react';
import { useMarkNotificationsSeen, useNotifications } from '@/lib/hooks/useNotifications';
import { useIsDesktop } from '@/components/SidebarDrawer';
import { badgeText, bellLabel, notificationKey, notificationTitle, relativeTime } from '@/lib/utils/notifications';
import type { NotificationFeed, NotificationItem } from '@/lib/types/notifications';

// Cloche de l'en-tête : ce qui reste « à traiter » (contrat docs/features/admin-notifications.md
// du dépôt theresto_app). Pastille = éléments arrivés après la dernière ouverture. À l'ouverture,
// la liste affichée est figée (les points « nouveau » restent visibles) et le repère « vu
// jusqu'à » est posé à son computedAt, jamais à l'heure locale.

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

const SEVERITY_STYLES: Record<string, { icon: React.ElementType; className: string; label: string }> = {
  critical: { icon: AlertOctagon, className: 'bg-red-50 text-red-600', label: 'Critique' },
  warning: { icon: AlertTriangle, className: 'bg-amber-50 text-amber-600', label: 'Attention' },
  info: { icon: Info, className: 'bg-blue-50 text-blue-600', label: 'Information' },
};

function NotificationRow({ item, onNavigate }: { item: NotificationItem; onNavigate: () => void }) {
  const style = SEVERITY_STYLES[item.severity] ?? SEVERITY_STYLES.info;
  const Icon = style.icon;
  const when = relativeTime(item.occurredAt);
  return (
    <li>
      <Link
        href={item.href}
        onClick={onNavigate}
        className="flex items-start gap-3 px-4 py-3 hover:bg-gray-50 focus-visible:bg-gray-50 focus-visible:outline-none"
      >
        <span className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${style.className}`}>
          <Icon size={16} aria-hidden="true" />
          <span className="sr-only">{style.label}</span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium text-gray-900">{notificationTitle(item)}</span>
          {(item.restaurantName || when) && (
            <span className="block text-xs text-gray-500 truncate">
              {[item.restaurantName, when].filter(Boolean).join(' · ')}
            </span>
          )}
        </span>
        {item.unseen && (
          <span className="mt-2 flex-shrink-0" data-testid="unseen-dot">
            <span aria-hidden="true" className="block w-2 h-2 rounded-full bg-[#FF6B35]" />
            <span className="sr-only">Nouveau</span>
          </span>
        )}
      </Link>
    </li>
  );
}

export function NotificationsMenu() {
  const { data, isError, isFetching, refetch } = useNotifications();
  const markSeen = useMarkNotificationsSeen();
  const [open, setOpen] = useState(false);
  // Liste affichée pendant l'ouverture (figée : le repère posé ne doit pas l'effacer sous les yeux).
  const [openedFeed, setOpenedFeed] = useState<NotificationFeed | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Téléphone : feuille plein écran modale (focus gardé dedans) ; bureau : panneau déroulant
  // refermé dès que le focus en sort.
  const isDesktop = useIsDesktop();
  const panelId = useId();
  const titleId = useId();

  // Liste arrivée pendant que le panneau est ouvert (première lecture, nouvel essai) : figée à son tour.
  if (open && !openedFeed && data) setOpenedFeed(data);

  // Repère posé une fois par liste figée : son computedAt et les clés des éléments affichés.
  const { mutate: markSeenMutate } = markSeen;
  useEffect(() => {
    if (openedFeed) markSeenMutate({ seenAt: openedFeed.computedAt, keys: openedFeed.items.map(notificationKey) });
  }, [openedFeed, markSeenMutate]);

  const close = (restoreFocus: boolean) => {
    setOpen(false);
    setOpenedFeed(null);
    if (restoreFocus) buttonRef.current?.focus();
  };

  // Focus dans le panneau à l'ouverture.
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        setOpenedFeed(null);
        buttonRef.current?.focus();
        return;
      }
      // Piège de focus de la feuille du téléphone : Tab boucle sur ses éléments.
      if (e.key === 'Tab' && !isDesktop && panelRef.current) {
        const panel = panelRef.current;
        const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
        if (focusables.length === 0) {
          e.preventDefault();
          panel.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setOpenedFeed(null);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
    };
  }, [open, isDesktop]);

  // Bureau : focus parti hors de la cloche et du panneau (Tab, autre champ) : panneau refermé.
  const onBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (open && isDesktop && next && !containerRef.current?.contains(next)) close(false);
  };

  const toggle = () => {
    if (open) close(false);
    else {
      setOpen(true);
      if (data) setOpenedFeed(data);
    }
  };

  const shown = openedFeed ?? data;
  const badge = badgeText(data?.unseenCount ?? 0);
  const label = bellLabel(data);

  return (
    <div ref={containerRef} className="relative" onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors relative ${
          open ? 'bg-gray-100 text-gray-700' : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
        }`}
      >
        <Bell size={16} aria-hidden="true" />
        {badge && (
          <span
            aria-hidden="true"
            data-testid="notifications-badge"
            className="absolute -top-1 -right-1 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-[1.125rem] text-center"
          >
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-labelledby={titleId}
          aria-modal={isDesktop ? undefined : true}
          tabIndex={-1}
          // Téléphone : feuille pleine largeur sous l'en-tête ; bureau : panneau déroulant.
          className="fixed inset-x-0 top-14 bottom-0 z-40 flex flex-col bg-white border-t border-gray-100 md:absolute md:inset-auto md:right-0 md:top-10 md:w-96 md:max-h-[70vh] md:rounded-xl md:border md:border-gray-100 md:shadow-xl focus:outline-none"
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-gray-100">
            <h2 id={titleId} className="text-sm font-semibold text-gray-900">À traiter</h2>
            <button
              type="button"
              onClick={() => close(true)}
              aria-label="Fermer les notifications"
              className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto">
            {shown ? (
              shown.items.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-gray-500">Rien à traiter</p>
              ) : (
                <ul className="divide-y divide-gray-50">
                  {shown.items.map((item) => (
                    <NotificationRow key={notificationKey(item)} item={item} onNavigate={() => close(false)} />
                  ))}
                </ul>
              )
            ) : isError ? (
              <div role="alert" className="px-4 py-10 text-center">
                <p className="text-sm text-gray-700">Notifications indisponibles</p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  disabled={isFetching}
                  className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-[#FF6B35] hover:bg-orange-50 disabled:opacity-50"
                >
                  <RefreshCw size={14} aria-hidden="true" className={isFetching ? 'animate-spin' : ''} />
                  Réessayer
                </button>
              </div>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-gray-500">Chargement…</p>
            )}
          </div>

          {shown && (shown.degraded.length > 0 || shown.alertsTruncated) && (
            <p className="px-4 py-2 border-t border-gray-100 text-xs text-gray-400">
              Certaines sources sont indisponibles
            </p>
          )}
        </div>
      )}
    </div>
  );
}
