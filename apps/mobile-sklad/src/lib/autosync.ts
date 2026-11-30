import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import { catalogInfo, loadCatalog, syncCatalog, type SyncProgress } from './catalog';

// Oflayn katalogni avtomatik yangilash: faqat Wi-Fi'da, 12 soatda bir marta,
// kichik suratlar bilan (mobil internet trafigini yemaslik uchun).

const KEY = 'clary.sklad.autosync';
const STALE = 12 * 3600_000;

export type AutoSyncMode = 'off' | 'wifi';
export type PhotoMode = 'none' | 'thumb' | 'full';

export async function getAutoSync(): Promise<{ mode: AutoSyncMode; photos: PhotoMode }> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as {
      mode?: AutoSyncMode;
      photos?: PhotoMode;
    };
    return { mode: v.mode ?? 'wifi', photos: v.photos ?? 'thumb' };
  } catch {
    return { mode: 'wifi', photos: 'thumb' };
  }
}

export async function setAutoSync(v: { mode: AutoSyncMode; photos: PhotoMode }) {
  await AsyncStorage.setItem(KEY, JSON.stringify(v));
}

let running: Promise<unknown> | null = null;
const listeners = new Set<(p: SyncProgress | null) => void>();
export function onSyncProgress(fn: (p: SyncProgress | null) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const emit = (p: SyncProgress | null) => listeners.forEach((l) => l(p));
let stopFlag = false;
export const stopSync = () => void (stopFlag = true);
export const isSyncing = () => !!running;

export function runSync(tenant: string, opts: { canSuppliers: boolean; photos: PhotoMode }) {
  if (running) return running as Promise<Awaited<ReturnType<typeof syncCatalog>>>;
  stopFlag = false;
  const p = syncCatalog(tenant, { ...opts, onProgress: emit, shouldStop: () => stopFlag }).finally(
    () => {
      running = null;
      emit(null);
    },
  );
  running = p;
  return p;
}

/** Ilova ochilganda/fonga qaytganda: Wi-Fi + eskirgan bo'lsa — jim yangilash. */
export async function maybeAutoSync(tenant: string, canSuppliers: boolean) {
  const cfg = await getAutoSync();
  if (cfg.mode === 'off' || running) return;
  const net = await NetInfo.fetch();
  if (net.type !== 'wifi' || !net.isConnected || net.isInternetReachable === false) return;
  await loadCatalog(tenant);
  const info = catalogInfo();
  if (info && Date.now() - info.at < STALE) return;
  await runSync(tenant, { canSuppliers, photos: cfg.photos }).catch(() => undefined);
}
