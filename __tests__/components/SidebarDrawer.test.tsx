import React from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';
import { SidebarDrawerProvider, SIDEBAR_ID, useSidebarDrawer } from '@/components/SidebarDrawer';

// Tiroir de navigation sur téléphone (sous `md`) : ouvert par ☰, fermé par le voile, Échap,
// un lien, un changement de route ou le passage au bureau ; focus gardé dans le tiroir.

let pathname = '/';
jest.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, className, onClick }: {
    children: React.ReactNode; href: string; className?: string; onClick?: () => void;
  }) => (
    <a href={href} className={className} onClick={(e) => { e.preventDefault(); onClick?.(); }}>{children}</a>
  ),
}));
jest.mock('@/lib/hooks/useAuth', () => ({
  useAuth: () => ({ adminUser: null, signOut: jest.fn(), isAdmin: true, sessionValid: true }),
}));
jest.mock('@/lib/hooks/useRestaurants', () => ({ useRestaurants: () => ({ data: undefined }) }));
jest.mock('@/lib/hooks/usePrivatizationIncidents', () => ({ useOpenIncidentCount: () => 0 }));
jest.mock('@/lib/hooks/useOntime', () => ({ useOntimePendingCount: () => 0 }));
jest.mock('@/lib/hooks/useContentModeration', () => ({ useModerationOpenCount: () => 0 }));
jest.mock('@/lib/supabase/client', () => ({ getClientEnvironment: () => 'staging' }));
// Cloche testée à part (NotificationsMenu.test.tsx).
jest.mock('@/components/NotificationsMenu', () => ({ NotificationsMenu: () => null }));

let desktop = false;
let listeners: Array<() => void> = [];
const queries: string[] = [];
function setDesktop(value: boolean) {
  desktop = value;
  act(() => listeners.forEach((l) => l()));
}

beforeEach(() => {
  pathname = '/';
  desktop = false;
  listeners = [];
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => {
      queries.push(query);
      return {
        get matches() { return desktop; },
        media: query,
        addEventListener: (_: string, l: () => void) => listeners.push(l),
        removeEventListener: (_: string, l: () => void) => { listeners = listeners.filter((x) => x !== l); },
      };
    },
  });
});

afterEach(() => {
  // @ts-expect-error nettoyage du faux matchMedia
  delete window.matchMedia;
});

// Comme layout-client : le contenu est inerte pendant que le tiroir est ouvert.
function Main() {
  const { open } = useSidebarDrawer();
  return <main data-testid="main" inert={open}><button>Action de la page</button></main>;
}

function Shell() {
  return (
    <SidebarDrawerProvider>
      <Sidebar />
      <Header />
      <Main />
    </SidebarDrawerProvider>
  );
}

const aside = () => document.getElementById(SIDEBAR_ID)!;
const menuButton = () => document.querySelector<HTMLButtonElement>(`button[aria-controls="${SIDEBAR_ID}"]`)!;
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));

describe('Tiroir de navigation (téléphone)', () => {
  it('seuil md de Tailwind 4', () => {
    render(<Shell />);
    expect(queries).toContain('(width >= 48rem)');
  });

  it('fermé par défaut : menu hors de l’écran et inerte, page active', () => {
    render(<Shell />);
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false');
    expect(menuButton()).toHaveAttribute('aria-label', 'Ouvrir le menu');
    expect(aside()).toHaveClass('-translate-x-full');
    expect(aside()).toHaveAttribute('inert');
    expect(aside()).not.toHaveAttribute('role');
    expect(screen.getByTestId('main')).not.toHaveAttribute('inert');
    expect(document.querySelector('header')).not.toHaveAttribute('inert');
  });

  it('ouvert : boîte de dialogue modale, page et en-tête inertes, focus au premier lien', () => {
    render(<Shell />);
    open();
    expect(aside()).toHaveClass('translate-x-0');
    expect(aside()).not.toHaveAttribute('inert');
    expect(aside()).toHaveAttribute('role', 'dialog');
    expect(aside()).toHaveAttribute('aria-modal', 'true');
    expect(menuButton()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('main')).toHaveAttribute('inert');
    expect(document.querySelector('header')).toHaveAttribute('inert');
    expect(document.activeElement).toBe(aside().querySelector('nav a'));
  });

  it('Échap ferme le tiroir et rend le focus au bouton ☰', async () => {
    render(<Shell />);
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('main')).not.toHaveAttribute('inert');
    await waitFor(() => expect(document.activeElement).toBe(menuButton()));
  });

  it('la croix du tiroir le ferme', () => {
    render(<Shell />);
    open();
    // Le ☰ (inerte pendant l'ouverture) porte aussi « Fermer le menu » : on vise la croix du tiroir.
    fireEvent.click(within(aside()).getByRole('button', { name: 'Fermer le menu' }));
    expect(aside()).toHaveClass('-translate-x-full');
  });

  it('un clic sur le voile ferme le tiroir', () => {
    const { container } = render(<Shell />);
    open();
    const overlay = container.querySelector('div[aria-hidden="true"].fixed.inset-0');
    expect(overlay).not.toBeNull();
    fireEvent.click(overlay!);
    expect(aside()).toHaveClass('-translate-x-full');
  });

  it('un toucher sur le lien de la page en cours ferme le tiroir', () => {
    render(<Shell />);
    open();
    fireEvent.click(screen.getByText('Tableau de bord', { selector: 'nav a span' }));
    expect(aside()).toHaveClass('-translate-x-full');
  });

  it('un changement de route ferme le tiroir', () => {
    const { rerender } = render(<Shell />);
    open();
    pathname = '/users';
    rerender(<Shell />);
    expect(aside()).toHaveClass('-translate-x-full');
    expect(screen.getByRole('heading', { name: 'Utilisateurs' })).toBeInTheDocument();
  });

  it('passage au bureau : tiroir fermé, il ne se rouvre pas au retour sur téléphone', () => {
    render(<Shell />);
    open();
    setDesktop(true);
    expect(aside()).not.toHaveAttribute('role');
    expect(screen.getByTestId('main')).not.toHaveAttribute('inert');
    setDesktop(false);
    expect(aside()).toHaveClass('-translate-x-full');
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('bureau : barre latérale ni inerte ni modale', () => {
    desktop = true;
    render(<Shell />);
    expect(aside()).not.toHaveAttribute('inert');
    expect(aside()).not.toHaveAttribute('role');
    expect(aside()).toHaveClass('md:translate-x-0');
  });
});
