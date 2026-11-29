import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowLeftRight,
  Boxes,
  History,
  LogOut,
  Package,
  ShoppingCart,
  Warehouse,
} from 'lucide-react';
import { Button } from '@clary/ui-web';

import './styles.css';
import { api, supabase } from './lib/api';
import { LoginPage } from './pages/login';
import { StockPage } from './pages/stock';
import { ProductsPage } from './pages/products';
import { MovementPage } from './pages/movement';
import { SalePage } from './pages/sale';
import { HistoryPage } from './pages/history';
import { WarehousesPage } from './pages/warehouses';

// =============================================================================
// CLARY Sklad — ombor ilovasi (MVP): qoldiq, mahsulotlar, kirim/chiqim/ko'chirish,
// sotuv, harakatlar tarixi, omborlar. Kompaniya — subdomen (<slug>.sklad.clary.uz).
// =============================================================================

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

const NAV = [
  { to: '/', label: 'Qoldiq', icon: Boxes },
  { to: '/movement', label: 'Kirim / chiqim', icon: ArrowLeftRight },
  { to: '/sale', label: 'Sotuv', icon: ShoppingCart },
  { to: '/products', label: 'Mahsulotlar', icon: Package },
  { to: '/history', label: 'Harakatlar', icon: History },
  { to: '/warehouses', label: 'Omborlar', icon: Warehouse },
];

function Shell() {
  const session = useSession();
  const ctx = useQuery({ queryKey: ['ctx'], queryFn: api.context, enabled: !!session });
  if (session === undefined) return null;
  if (!session) return <Navigate to="/login" replace />;
  if (ctx.isError) {
    return (
      <div className="mx-auto mt-24 max-w-md space-y-3 p-6 text-center">
        <p className="font-medium">Bu kompaniyaga kirish huquqingiz yo‘q</p>
        <p className="text-muted-foreground text-sm">{(ctx.error as Error).message}</p>
        <Button variant="outline" onClick={() => void supabase.auth.signOut()}>
          Boshqa akkaunt bilan kirish
        </Button>
      </div>
    );
  }
  return (
    <div className="flex min-h-screen">
      <aside className="bg-muted/30 hidden w-56 shrink-0 border-r p-3 md:block">
        <div className="mb-4 px-2">
          <div className="text-primary text-lg font-bold">CLARY Sklad</div>
          <div className="text-muted-foreground truncate text-xs">
            {ctx.data?.tenant.name ?? '…'}
          </div>
        </div>
        <nav className="space-y-1">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${isActive ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
              }
            >
              <n.icon className="h-4 w-4" /> {n.label}
            </NavLink>
          ))}
        </nav>
        <button
          type="button"
          onClick={() => void supabase.auth.signOut()}
          className="text-muted-foreground hover:text-foreground mt-6 flex items-center gap-2 px-2 text-sm"
        >
          <LogOut className="h-4 w-4" /> Chiqish
        </button>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6">
        {/* Mobil menyu */}
        <div className="mb-4 flex gap-1 overflow-x-auto md:hidden">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) =>
                `whitespace-nowrap rounded-md px-2 py-1 text-xs ${isActive ? 'bg-primary text-primary-foreground' : 'bg-muted'}`
              }
            >
              {n.label}
            </NavLink>
          ))}
        </div>
        <Outlet context={{ role: ctx.data?.role }} />
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <StockPage /> },
      { path: 'movement', element: <MovementPage /> },
      { path: 'sale', element: <SalePage /> },
      { path: 'products', element: <ProductsPage /> },
      { path: 'history', element: <HistoryPage /> },
      { path: 'warehouses', element: <WarehousesPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  </React.StrictMode>,
);
