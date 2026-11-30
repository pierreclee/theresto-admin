import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';
import { SidebarDrawerProvider, SIDEBAR_ID } from '@/components/SidebarDrawer';

// Tiroir de navigation sur téléphone (sous `md`) : ouvert par ☰, fermé par le voile, Échap
// ou un changement de route.

let pathname = '/';
jest.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ push: jest.fn() }) }));
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
jest.mock('@/lib/hooks/useAuth', () => ({
  useAuth: () => ({ adminUser: null, signOut: jest.fn(), isAdmin: true, sessionValid: true }),
}));
jest.mock('@/lib/hooks/useRestaurants', () => ({ useRestaurants: () => ({ data: undefined }) }));
jest.mock('@/lib/hooks/usePrivatizationIncidents', () => ({ useOpenIncidentCount: () => 0 }));
jest.mock('@/lib/hooks/useOntime', () => ({ useOntimePendingCount: () => 0 }));
jest.mock('@/lib/supabase/client', () => ({ getClientEnvironment: () => 'staging' }));

let desktop = false;
beforeEach(() => {
  pathname = '/';
  desktop = false;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: desktop,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }),
  });
});

afterEach(() => {
  // @ts-expect-error nettoyage du faux matchMedia
  delete window.matchMedia;
});

function Shell() {
  return (
    <SidebarDrawerProvider>
      <Sidebar />
      <Header />
    </SidebarDrawerProvider>
  );
}

const aside = () => document.getElementById(SIDEBAR_ID)!;

describe('Tiroir de navigation (téléphone)', () => {
  it('fermé par défaut : menu hors de l’écran et inerte', () => {
    render(<Shell />);
    const button = screen.getByRole('button', { name: 'Ouvrir le menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', SIDEBAR_ID);
    expect(aside()).toHaveClass('-translate-x-full');
    expect(aside()).toHaveAttribute('inert');
  });

  it('☰ ouvre le tiroir, le focus va au premier lien, Échap le ferme', () => {
    render(<Shell />);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(screen.getByRole('button', { name: 'Fermer le menu', expanded: true })).toBeInTheDocument();
    expect(aside()).toHaveClass('translate-x-0');
    expect(aside()).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(aside().querySelector('nav a'));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Ouvrir le menu' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('un clic sur le voile ferme le tiroir', () => {
    const { container } = render(<Shell />);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    const overlay = container.querySelector('div[aria-hidden="true"].fixed.inset-0');
    expect(overlay).not.toBeNull();
    fireEvent.click(overlay!);
    expect(aside()).toHaveClass('-translate-x-full');
  });

  it('un changement de route ferme le tiroir', () => {
    const { rerender } = render(<Shell />);
    fireEvent.click(screen.getByRole('button', { name: 'Ouvrir le menu' }));
    expect(aside()).toHaveClass('translate-x-0');
    pathname = '/users';
    rerender(<Shell />);
    expect(aside()).toHaveClass('-translate-x-full');
    expect(screen.getByRole('heading', { name: 'Utilisateurs' })).toBeInTheDocument();
  });

  it('bureau : barre latérale ni inerte ni voilée', () => {
    desktop = true;
    render(<Shell />);
    expect(aside()).not.toHaveAttribute('inert');
    expect(aside()).toHaveClass('md:translate-x-0');
  });
});
