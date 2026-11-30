'use client';

import { Providers } from '@/components/AuthProvider';
import { AdminGuard } from '@/components/AdminGuard';
import { Sidebar } from '@/components/Sidebar';
import { Header } from '@/components/Header';
import { ToastProvider } from '@/components/shared/Toaster';
import { SidebarDrawerProvider, useSidebarDrawer } from '@/components/SidebarDrawer';
import { usePathname } from 'next/navigation';

export default function RootLayoutClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // Pages de connexion : ni barre latérale ni en-tête (ils renvoient null), donc ni marge ni pt-14.
  const isAuthPage = pathname.startsWith('/auth/');

  return (
    <ToastProvider>
      <Providers>
        <AdminGuard>
          <SidebarDrawerProvider>
            <Sidebar />
            <Header />
            {isAuthPage ? (
              <main className="min-h-screen bg-gray-50">{children}</main>
            ) : (
              <AppMain>{children}</AppMain>
            )}
          </SidebarDrawerProvider>
        </AdminGuard>
      </Providers>
    </ToastProvider>
  );
}

/** Contenu des pages : inerte pendant que le tiroir de navigation est ouvert (téléphone). */
function AppMain({ children }: { children: React.ReactNode }) {
  const { open } = useSidebarDrawer();
  return (
    <main inert={open} className="md:ml-64 pt-14 min-h-screen bg-gray-50">
      <div className="p-4 md:p-6 max-w-7xl">
        {children}
      </div>
    </main>
  );
}
