import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { http, type Ctx, type DeviceSettings, type Row } from './api';
import { deviceKey, guessDeviceKind, guessDeviceName, isTauri } from './device';
import { scannerHub } from './scanner/scanner';

// =============================================================================
// Ilova konteksti: kompaniya, xodim, ruxsatlar (RBAC), sozlamalar, shu qurilma.
// =============================================================================

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  receipt: {
    target: 'browser',
    printer_name: '',
    width_mm: 80,
    auto_print: true,
    copies: 1,
    cut: true,
    open_drawer: false,
    font_scale: 1,
  },
  label: {
    target: 'browser',
    printer_name: '',
    protocol: 'tspl',
    width_mm: 58,
    height_mm: 40,
    gap_mm: 2,
    dpi: 203,
    show_price: true,
    barcode: 'code128',
  },
  a4: { target: 'browser', printer_name: '' },
  scanner: { enabled: true, camera: false, max_gap_ms: 35, min_length: 4 },
  default_cash_account_id: null,
};

export function mergeDeviceSettings(s: Partial<DeviceSettings> | null | undefined): DeviceSettings {
  const d = DEFAULT_DEVICE_SETTINGS;
  return {
    receipt: { ...d.receipt, ...(s?.receipt ?? {}) },
    label: { ...d.label, ...(s?.label ?? {}) },
    a4: { ...d.a4, ...(s?.a4 ?? {}) },
    scanner: { ...d.scanner, ...(s?.scanner ?? {}) },
    default_cash_account_id: s?.default_cash_account_id ?? null,
  };
}

type Value = {
  ctx: Ctx;
  can: (perm: string) => boolean;
  device: DeviceSettings;
  refresh: () => void;
};

const C = createContext<Value | null>(null);

export function CtxProvider({ ctx, children }: { ctx: Ctx; children: ReactNode }) {
  const qc = useQueryClient();
  const registered = useRef(false);
  const perms = useMemo(() => new Set(ctx.permissions), [ctx.permissions]);
  const device = useMemo(() => mergeDeviceSettings(ctx.device?.settings), [ctx.device]);

  // Qurilma birinchi marta — ro'yxatga olinadi (admin keyin tasdiqlaydi/sozlaydi).
  useEffect(() => {
    if (ctx.device || registered.current) return;
    registered.current = true;
    void http
      .post<Row>('/devices/register', {
        device_key: deviceKey(),
        name: guessDeviceName(),
        kind: guessDeviceKind(),
        platform: `${isTauri() ? 'desktop' : 'web'} ${navigator.platform ?? ''}`.trim(),
      })
      .then(() => qc.invalidateQueries({ queryKey: ['ctx'] }))
      .catch(() => undefined);
  }, [ctx.device, qc]);

  // Skaner sozlamasi qurilmadan.
  useEffect(() => {
    scannerHub.setConfig({
      enabled: device.scanner.enabled,
      maxGapMs: device.scanner.max_gap_ms,
      minLength: device.scanner.min_length,
      suffix: 'auto',
    });
  }, [device.scanner]);

  const value = useMemo<Value>(
    () => ({
      ctx,
      can: (p: string) => perms.has(p),
      device,
      refresh: () => void qc.invalidateQueries({ queryKey: ['ctx'] }),
    }),
    [ctx, perms, device, qc],
  );
  return <C.Provider value={value}>{children}</C.Provider>;
}

export function useApp(): Value {
  const v = useContext(C);
  if (!v) throw new Error('CtxProvider yo‘q');
  return v;
}

export function useWarehouses(all = false) {
  const q = useQuery({ queryKey: ['warehouses'], queryFn: () => http.get<Row[]>('/warehouses') });
  const list = (q.data ?? []).filter((w) => all || w.is_active);
  return { ...q, list };
}

export function useAccounts() {
  const q = useQuery({ queryKey: ['accounts'], queryFn: () => http.get<Row[]>('/cash/accounts') });
  return { ...q, list: (q.data ?? []).filter((a) => a.is_active) };
}

/** Standart ombor: qurilmaniki → sozlamadagi → birinchi ruxsat etilgani. */
export function useDefaultWarehouse(): string {
  const { ctx } = useApp();
  const { list } = useWarehouses();
  const prefer = [ctx.device?.warehouse_id, ctx.settings.default_warehouse_id].filter(
    Boolean,
  ) as string[];
  for (const p of prefer) if (list.some((w) => w.id === p)) return p;
  return (list[0]?.id as string | undefined) ?? '';
}
