import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';

import { http, isNetworkError } from './api';
import { localSuppliers, localWarehouses, searchLocal } from './catalog';
import { useSession } from './session';
import type {
  Dashboard,
  Doc,
  DocListItem,
  Location,
  MediaView,
  Paged,
  Party,
  Product,
  ProductFull,
  Role,
  StaffUser,
  Statement,
  StockRow,
  Supplier,
  Warehouse,
} from './types';

// So'rovlar: kompaniya (tenant) kalitga kiradi — kompaniya almashsa kesh aralashmaydi.
// Tarmoq bo'lmasa ro'yxatlar oflayn katalogdan (telefon xotirasi) olinadi.

export type ProductFilter = 'all' | 'low' | 'zero' | 'nophoto';
const PAGE = 40;

export function useProducts(q: string, filter: ProductFilter) {
  const { tenant } = useSession();
  return useInfiniteQuery({
    queryKey: ['products', tenant?.slug, q, filter],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      try {
        const r = await http.get<Paged<Product>>('/products', {
          q: q || undefined,
          filter: filter === 'low' ? 'low' : filter === 'zero' ? 'zero' : undefined,
          limit: PAGE,
          offset: pageParam,
        });
        const items = filter === 'nophoto' ? r.items.filter((p) => !p.image) : r.items;
        return { items, total: r.total, next: pageParam + r.items.length, offline: false };
      } catch (e) {
        if (!isNetworkError(e) || pageParam > 0) throw e;
        const items = searchLocal(q, filter);
        return { items, total: items.length, next: items.length, offline: true };
      }
    },
    getNextPageParam: (last) => (!last.offline && last.next < last.total ? last.next : undefined),
    enabled: !!tenant,
  });
}

export function useProduct(id: string | undefined) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['product', tenant?.slug, id],
    queryFn: () => http.get<ProductFull>(`/products/${id}`),
    enabled: !!tenant && !!id,
  });
}

export function useDashboard(enabled: boolean) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['dashboard', tenant?.slug],
    queryFn: () => http.get<Dashboard>('/dashboard'),
    enabled: !!tenant && enabled,
    staleTime: 30_000,
  });
}

export type DocFilter = 'all' | 'receipt' | 'issue' | 'transfer' | 'count';

export function useDocs(filter: DocFilter, q = '') {
  const { tenant } = useSession();
  return useInfiniteQuery({
    queryKey: ['docs', tenant?.slug, filter, q],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const r = await http.get<Paged<DocListItem>>('/documents', {
        types: filter === 'all' ? 'receipt,issue,transfer,count,return_out,opening' : filter,
        q: q || undefined,
        limit: 30,
        offset: pageParam,
      });
      return { ...r, next: pageParam + r.items.length };
    },
    getNextPageParam: (last) => (last.next < last.total ? last.next : undefined),
    enabled: !!tenant,
  });
}

export function useDoc(id: string | undefined) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['doc', tenant?.slug, id],
    queryFn: () => http.get<Doc>(`/documents/${id}`),
    enabled: !!tenant && !!id,
  });
}

export type StockFilter = 'all' | 'low' | 'out' | 'expiring';

export function useStock(q: string, filter: StockFilter, warehouseId: string | null) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['stock', tenant?.slug, q, filter, warehouseId],
    queryFn: () =>
      http.get<{ items: StockRow[]; totals: { qty: number; value?: number; lines: number } }>(
        '/stock',
        {
          q: q || undefined,
          filter,
          warehouse_id: warehouseId ?? undefined,
          limit: 500,
        },
      ),
    enabled: !!tenant,
  });
}

export function useWarehouses() {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['warehouses', tenant?.slug],
    queryFn: async () => {
      try {
        return (await http.get<Warehouse[]>('/warehouses')).filter((w) => w.is_active);
      } catch (e) {
        if (isNetworkError(e)) return localWarehouses().filter((w) => w.is_active);
        throw e;
      }
    },
    enabled: !!tenant,
    staleTime: 5 * 60_000,
  });
}

export function useSuppliers(q: string, enabled = true) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['suppliers', tenant?.slug, q],
    queryFn: async () => {
      try {
        return (await http.get<Paged<Party>>('/suppliers', { q: q || undefined, limit: 50 })).items;
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        const n = q.trim().toLowerCase();
        return localSuppliers().filter((s) => !n || s.name.toLowerCase().includes(n));
      }
    },
    enabled: !!tenant && enabled,
    staleTime: 60_000,
  });
}

/** Barcha omborlar (arxivdagilar ham) — boshqaruv ekrani uchun. */
export function useAllWarehouses() {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['warehouses-all', tenant?.slug],
    queryFn: () => http.get<Warehouse[]>('/warehouses'),
    enabled: !!tenant,
  });
}

/** Omborning joylari (polka/yacheyka). */
export function useLocations(warehouseId: string | null | undefined) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['locations', tenant?.slug, warehouseId],
    queryFn: () => http.get<Location[]>(`/warehouses/${warehouseId}/locations`),
    enabled: !!tenant && !!warehouseId,
    staleTime: 60_000,
  });
}

export function useSupplierList(q: string) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['supplier-list', tenant?.slug, q],
    queryFn: () => http.get<Paged<Supplier>>('/suppliers', { q: q || undefined, limit: 200 }),
    enabled: !!tenant,
  });
}

export function useStatement(id: string | undefined, from: string, to: string) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['statement', tenant?.slug, id, from, to],
    queryFn: () => http.get<Statement>(`/suppliers/${id}/statement`, { from, to }),
    enabled: !!tenant && !!id,
  });
}

export function useSupplierFiles(id: string | undefined) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['supplier-files', tenant?.slug, id],
    queryFn: () => http.get<MediaView[]>(`/suppliers/${id}/files`),
    enabled: !!tenant && !!id,
  });
}

export function useStaff(enabled: boolean) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['staff', tenant?.slug],
    queryFn: () => http.get<StaffUser[]>('/users'),
    enabled: !!tenant && enabled,
  });
}

export function useRoles(enabled: boolean) {
  const { tenant } = useSession();
  return useQuery({
    queryKey: ['roles', tenant?.slug],
    queryFn: () => http.get<Role[]>('/roles'),
    enabled: !!tenant && enabled,
    staleTime: 5 * 60_000,
  });
}

/** Surat/hujjat o'zgargach tegishli ro'yxatlarni yangilash. */
export function useInvalidate() {
  const qc = useQueryClient();
  return {
    product: (id?: string) => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['stock'] });
      if (id) void qc.invalidateQueries({ queryKey: ['product'] });
    },
    warehouses: () => {
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      void qc.invalidateQueries({ queryKey: ['warehouses-all'] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
    },
    suppliers: () => {
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
      void qc.invalidateQueries({ queryKey: ['supplier-list'] });
      void qc.invalidateQueries({ queryKey: ['statement'] });
      void qc.invalidateQueries({ queryKey: ['supplier-files'] });
    },
    staff: () => void qc.invalidateQueries({ queryKey: ['staff'] }),
    docs: () => {
      void qc.invalidateQueries({ queryKey: ['docs'] });
      void qc.invalidateQueries({ queryKey: ['doc'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
  };
}
