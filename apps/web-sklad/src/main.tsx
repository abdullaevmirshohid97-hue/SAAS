import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowLeftRight,
  Boxes,
  Building2,
  History,
  LogOut,
  Package,
  ShoppingCart,
  Warehouse,
} from 'lucide-react';
import { Button } from '@clary/ui-web';

import './styles.css';
import { api, isBaseDomain, selectedTenant, selectTenant, supabase } from './lib/api';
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

/**
 * sklad.clary.uz (asosiy domen) — foydalanuvchi a'zo bo'lgan kompaniyalardan
 * birini tanlaydi. Bitta bo'lsa — avtomatik.
 */
function CompanyPicker({ onPicked }: { onPicked: () => void }) {
  const list = useQuery({ queryKey: ['companies'], queryFn: api.companies });
  const active = (list.data ?? []).filter((c) => c.status === 'ACTIVE');
  useEffect(() => {
    if (active.length === 1 && (list.data ?? []).length === 1) {
      selectTenant(active[0]!.slug);
      onPicked();
    }
  }, [active, list.data, onPicked]);

  return (
    <div className="mx-auto mt-20 max-w-md space-y-4 p-6">
      <div className="text-center">
        <div className="text-primary text-2xl font-bold">CLARY Sklad</div>
        <p className="text-muted-foreground text-sm">Kompaniyani tanlang</p>
      </div>
      {list.isLoading ? (
        <p className="text-muted-foreground text-center text-sm">Yuklanmoqda…</p>
      ) : list.isError ? (
        <p className="text-center text-sm text-rose-600">{(list.error as Error).message}</p>
      ) : (list.data ?? []).length === 0 ? (
        <div className="text-muted-foreground space-y-2 text-center text-sm">
          <p>Sizga hali birorta kompaniya biriktirilmagan.</p>
          <p>
            Kompaniya CLARY Super Admin orqali ochiladi va egasi sifatida shu akkaunt ko‘rsatiladi.
          </p>
        </div>
      ) : (
        <div className="divide-y rounded-lg border">
          {(list.data ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={c.status !== 'ACTIVE'}
              onClick={() => {
                selectTenant(c.slug);
                onPicked();
              }}
              className="hover:bg-muted flex w-full items-center justify-between gap-3 px-4 py-3 text-left disabled:opacity-60"
            >
              <span className="flex items-center gap-2">
                <Building2 className="text-primary h-4 w-4" />
                <span className="font-medium">{c.name}</span>
              </span>
              <span className="text-muted-foreground text-xs">
                {c.status === 'ACTIVE' ? c.role.replace('warehouse_', '') : 'tayyorlanmoqda…'}
              </span>
            </button>
          ))}
        </div>
      )}
      <Button variant="outline" className="w-full" onClick={() => void supabase.auth.signOut()}>
        Chiqish
      </Button>
    </div>
  );
}

function Shell() {
  const session = useSession();
  const qc = useQueryClient();
  // Asosiy domenda kompaniya tanlanmagan bo'lsa — avval tanlash ekrani.
  const [tenant, setTenant] = useState<string | null>(() => selectedTenant());
  const needPick = isBaseDomain() && !tenant;
  const ctx = useQuery({
    queryKey: ['ctx', tenant],
    queryFn: api.context,
    enabled: !!session && !needPick,
  });
  const pickAgain = () => {
    selectTenant(null);
    setTenant(null);
    qc.clear();
  };
  if (session === undefined) return null;
  if (!session) return <Navigate to="/login" replace />;
  if (needPick) {
    return (
      <CompanyPicker
        onPicked={() => {
          qc.clear();
          setTenant(selectedTenant());
        }}
      />
    );
  }
  if (ctx.isError) {
    // Asosiy domen: tanlangan kompaniyaga kirish yo'q — boshqasini tanlash.
    if (isBaseDomain()) {
      return (
        <div className="mx-auto mt-24 max-w-md space-y-3 p-6 text-center">
          <p className="font-medium">Bu kompaniyaga kirish huquqingiz yo‘q</p>
          <p className="text-muted-foreground text-sm">{(ctx.error as Error).message}</p>
          <Button variant="outline" onClick={pickAgain}>
            Boshqa kompaniyani tanlash
          </Button>
        </div>
      );
    }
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
        {isBaseDomain() && (
          <button
            type="button"
            onClick={pickAgain}
            className="text-muted-foreground hover:text-foreground mt-6 flex items-center gap-2 px-2 text-sm"
          >
            <Building2 className="h-4 w-4" /> Kompaniyani almashtirish
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            selectTenant(null);
            void supabase.auth.signOut();
          }}
          className="text-muted-foreground hover:text-foreground mt-2 flex items-center gap-2 px-2 text-sm"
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
