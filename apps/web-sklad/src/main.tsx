import React, { Suspense, lazy, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';
import type { Session } from '@supabase/supabase-js';
import {
  ArrowLeftRight,
  BarChart3,
  Bot,
  Boxes,
  Building2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingCart,
  Store,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { Button, cn } from '@clary/ui-web';

import './styles.css';
import { api, isBaseDomain, selectedTenant, selectTenant, supabase } from './lib/api';
import { CtxProvider, useApp } from './lib/ctx';
import { Loading } from './components/ui';
import { LoginPage } from './pages/login';

const DashboardPage = lazy(() => import('./pages/dashboard'));
const PosPage = lazy(() => import('./pages/pos'));
const StockPage = lazy(() => import('./pages/stock'));
const DocumentsPage = lazy(() => import('./pages/documents'));
const DocumentPage = lazy(() => import('./pages/document-view'));
const SalesPage = lazy(() => import('./pages/sales'));
const ProductsPage = lazy(() => import('./pages/products'));
const PartiesPage = lazy(() => import('./pages/parties'));
const CashPage = lazy(() => import('./pages/cash'));
const HistoryPage = lazy(() => import('./pages/history'));
const ReportsPage = lazy(() => import('./pages/reports'));
const RobotPage = lazy(() => import('./pages/robot'));
const WarehousesPage = lazy(() => import('./pages/warehouses'));
const SettingsPage = lazy(() => import('./pages/settings'));

// =============================================================================
// CLARY Sklad 2.0 — ombor, savdo va pul (Oracle uslubi: hujjat → o'tkazish →
// o'zgarmas jurnal). Menyu RBAC ruxsatlari bo'yicha ko'rinadi.
// =============================================================================

const qc = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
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

const NAV: Array<{ to: string; label: string; icon: typeof Boxes; perm?: string | string[] }> = [
  { to: '/', label: 'Bosh sahifa', icon: LayoutDashboard, perm: 'dashboard.view' },
  { to: '/pos', label: 'Kassa (POS)', icon: ShoppingCart, perm: 'pos.sell' },
  { to: '/stock', label: 'Qoldiq', icon: Boxes, perm: 'stock.view' },
  { to: '/documents', label: 'Kirim / chiqim', icon: ArrowLeftRight, perm: 'docs.view' },
  {
    to: '/sales',
    label: 'Sotuv',
    icon: Store,
    perm: ['sales.orders', 'sales.view_all', 'pos.sell'],
  },
  { to: '/products', label: 'Mahsulotlar', icon: Package, perm: 'products.view' },
  { to: '/parties', label: 'Kontragentlar', icon: Users, perm: 'parties.view' },
  { to: '/cash', label: 'Pul va kassa', icon: Wallet, perm: 'cash.view' },
  { to: '/history', label: 'Harakatlar', icon: History, perm: 'docs.view' },
  { to: '/reports', label: 'Hisobotlar', icon: BarChart3, perm: 'reports.view' },
  { to: '/robot', label: 'Robot', icon: Bot, perm: 'stock.view' },
  { to: '/warehouses', label: 'Omborlar', icon: Warehouse },
  { to: '/settings', label: 'Sozlamalar', icon: Settings },
];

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
          <p>Kompaniya egasi sizni Sozlamalar → Xodimlar bo‘limida qo‘shishi kerak.</p>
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

function Nav({ onNavigate, pickAgain }: { onNavigate?: () => void; pickAgain: () => void }) {
  const { ctx, can } = useApp();
  const items = NAV.filter(
    (n) => !n.perm || (Array.isArray(n.perm) ? n.perm.some(can) : can(n.perm)),
  );
  return (
    <>
      <div className="mb-4 px-2">
        <div className="text-primary text-lg font-bold">CLARY Sklad</div>
        <div className="text-muted-foreground truncate text-xs">
          {ctx.settings.company_name || ctx.tenant.name}
        </div>
        <div className="text-muted-foreground truncate text-[11px]">
          {ctx.user.full_name ?? ''} · {ctx.role_name}
        </div>
      </div>
      <nav className="space-y-0.5">
        {items.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                isActive ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
              )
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
    </>
  );
}

function DeviceBanner() {
  const { ctx } = useApp();
  if (!ctx.device || ctx.device.status === 'active') return null;
  if (ctx.device.status === 'blocked') {
    return (
      <div className="mb-3 rounded-md bg-rose-100 px-3 py-2 text-sm text-rose-800">
        Bu qurilma bloklangan.
      </div>
    );
  }
  return null;
}

function Shell() {
  const session = useSession();
  const client = useQueryClient();
  const [tenant, setTenant] = useState<string | null>(() => selectedTenant());
  const [menu, setMenu] = useState(false);
  const needPick = isBaseDomain() && !tenant;
  const ctx = useQuery({
    queryKey: ['ctx', tenant],
    queryFn: api.context,
    enabled: !!session && !needPick,
    staleTime: 60_000,
  });
  const pickAgain = () => {
    selectTenant(null);
    setTenant(null);
    client.clear();
  };
  if (session === undefined) return null;
  if (!session) return <Navigate to="/login" replace />;
  if (needPick) {
    return (
      <CompanyPicker
        onPicked={() => {
          client.clear();
          setTenant(selectedTenant());
        }}
      />
    );
  }
  if (ctx.isError) {
    return (
      <div className="mx-auto mt-24 max-w-md space-y-3 p-6 text-center">
        <p className="font-medium">Bu kompaniyaga kirish huquqingiz yo‘q</p>
        <p className="text-muted-foreground text-sm">{(ctx.error as Error).message}</p>
        {isBaseDomain() ? (
          <Button variant="outline" onClick={pickAgain}>
            Boshqa kompaniyani tanlash
          </Button>
        ) : (
          <Button variant="outline" onClick={() => void supabase.auth.signOut()}>
            Boshqa akkaunt bilan kirish
          </Button>
        )}
      </div>
    );
  }
  if (!ctx.data) return <Loading />;
  return (
    <CtxProvider ctx={ctx.data}>
      <div className="flex min-h-screen">
        <aside className="bg-muted/30 hidden w-56 shrink-0 border-r p-3 lg:block print:hidden">
          <div className="sticky top-3">
            <Nav pickAgain={pickAgain} />
          </div>
        </aside>
        {menu && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setMenu(false)} />
            <aside className="bg-background absolute inset-y-0 left-0 w-64 overflow-y-auto p-3 shadow-xl">
              <button
                type="button"
                className="absolute right-3 top-3"
                onClick={() => setMenu(false)}
              >
                <X className="h-5 w-5" />
              </button>
              <Nav onNavigate={() => setMenu(false)} pickAgain={pickAgain} />
            </aside>
          </div>
        )}
        <main className="min-w-0 flex-1 p-3 md:p-5">
          <div className="mb-3 flex items-center gap-2 lg:hidden print:hidden">
            <Button variant="outline" size="icon" onClick={() => setMenu(true)}>
              <Menu className="h-4 w-4" />
            </Button>
            <span className="text-primary font-bold">CLARY Sklad</span>
            <span className="text-muted-foreground truncate text-xs">{ctx.data.tenant.name}</span>
          </div>
          <DeviceBanner />
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </CtxProvider>
  );
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'pos', element: <PosPage /> },
      { path: 'stock', element: <StockPage /> },
      { path: 'documents', element: <DocumentsPage /> },
      { path: 'documents/:id', element: <DocumentPage /> },
      { path: 'sales', element: <SalesPage /> },
      { path: 'products', element: <ProductsPage /> },
      { path: 'parties', element: <PartiesPage /> },
      { path: 'cash', element: <CashPage /> },
      { path: 'history', element: <HistoryPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'robot', element: <RobotPage /> },
      { path: 'warehouses', element: <WarehousesPage /> },
      { path: 'settings', element: <SettingsPage /> },
      // Eski manzillar
      { path: 'movement', element: <Navigate to="/documents" replace /> },
      { path: 'sale', element: <Navigate to="/pos" replace /> },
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
