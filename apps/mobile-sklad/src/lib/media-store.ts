import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { useEffect, useState } from 'react';

import { absUrl } from './api';
import type { MediaRef } from './types';

// =============================================================================
// TELEFON XOTIRASIDAGI SURAT OMBORI (server bilan birga ikkinchi nusxa)
// =============================================================================
// • Fayl nomi = sha256 (server bergan). Mazmun hech qachon o'zgarmaydi → keshni
//   "yangilash" degan narsa yo'q: bir marta yuklandi — internet bo'lmasa ham ko'rinadi.
// • documentDirectory — Android uni o'zicha tozalamaydi (cacheDirectory'dan farqli).
// • Hajm chegarasi (standart 1 GB): oshsa eng uzoq ishlatilmaganlari (LRU) o'chadi.
// • Bir xil suratni bir vaqtda ikki marta yuklamaydi (in-flight), parallel ≤ 4.
// • Kamerada olingan surat serverga yuklangach — shu yerga ko'chiriladi
//   (qayta yuklab olish shart emas).
// =============================================================================

const DIR = `${FileSystem.documentDirectory}media/`;
const INDEX = `${DIR}index.json`;
const LIMIT_KEY = 'clary.sklad.media.limit';
export const LIMIT_OPTIONS = [250, 500, 1024, 2048, 5120].map((mb) => mb * 1024 * 1024);
const DEFAULT_LIMIT = 1024 * 1024 * 1024;

type Entry = { s: number; t: number };
let index: Record<string, Entry> = {};
let ready: Promise<void> | null = null;
let limit = DEFAULT_LIMIT;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const inflight = new Map<string, Promise<string | null>>();
const subs = new Map<string, Set<(uri: string) => void>>();
let active = 0;
const waiting: Array<() => void> = [];

const SHA = /^[0-9a-f]{64}$/;
export const localUri = (sha: string) => `${DIR}${sha}.img`;

export function initMediaStore(): Promise<void> {
  ready ??= (async () => {
    await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
    try {
      const raw = await FileSystem.readAsStringAsync(INDEX);
      index = JSON.parse(raw) as Record<string, Entry>;
    } catch {
      index = {};
    }
    const l = Number(await AsyncStorage.getItem(LIMIT_KEY));
    if (l > 0) limit = l;
  })();
  return ready;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void FileSystem.writeAsStringAsync(INDEX, JSON.stringify(index)).catch(() => undefined);
  }, 1500);
}

/** Keshda bormi (sinxron — ro'yxatlar miltillamasin). */
export function isCached(sha: string | null | undefined): boolean {
  return !!sha && !!index[sha];
}

function touch(sha: string) {
  const e = index[sha];
  if (e && Date.now() - e.t > 60_000) {
    e.t = Date.now();
    scheduleSave();
  }
}

async function slot(): Promise<() => void> {
  if (active >= 4) await new Promise<void>((r) => waiting.push(r));
  active++;
  return () => {
    active--;
    waiting.shift()?.();
  };
}

function notify(sha: string, uri: string) {
  const s = subs.get(sha);
  if (s) for (const f of s) f(uri);
}

/** Lokal fayl manzili; yo'q bo'lsa — serverdan yuklab, saqlab qaytaradi. Xato → null. */
export async function ensureMedia(sha: string, url: string): Promise<string | null> {
  if (!SHA.test(sha)) return null;
  await initMediaStore();
  if (index[sha]) {
    touch(sha);
    return localUri(sha);
  }
  let p = inflight.get(sha);
  if (!p) {
    p = (async () => {
      const release = await slot();
      const tmp = `${DIR}${sha}.part`;
      const uri = localUri(sha);
      // Fayl diskda bor-u, indeks yo'qolgan (yoki parallel kamera nusxasi) — qayta yuklamaymiz.
      const adopt = async () => {
        const have = await FileSystem.getInfoAsync(uri);
        if (!have.exists) return null;
        index[sha] = { s: have.size ?? 0, t: Date.now() };
        scheduleSave();
        notify(sha, uri);
        return uri;
      };
      try {
        const already = await adopt();
        if (already) return already;
        const r = await FileSystem.downloadAsync(absUrl(url), tmp);
        if (r.status !== 200) {
          await FileSystem.deleteAsync(tmp, { idempotent: true });
          return null;
        }
        const info = await FileSystem.getInfoAsync(tmp);
        await FileSystem.moveAsync({ from: tmp, to: uri });
        index[sha] = { s: info.exists ? info.size : 0, t: Date.now() };
        scheduleSave();
        void evict();
        notify(sha, uri);
        return uri;
      } catch {
        await FileSystem.deleteAsync(tmp, { idempotent: true }).catch(() => undefined);
        return adopt().catch(() => null);
      } finally {
        release();
        inflight.delete(sha);
      }
    })();
    inflight.set(sha, p);
  }
  return p;
}

/** Lokal faylni (kamera natijasi) omborga qo'shish — yuklagandan keyin qayta yuklab olmaslik uchun. */
export async function adoptLocalFile(sha: string, from: string): Promise<void> {
  if (!SHA.test(sha)) return;
  await initMediaStore();
  if (index[sha]) return;
  try {
    await FileSystem.copyAsync({ from, to: localUri(sha) });
    const info = await FileSystem.getInfoAsync(localUri(sha));
    index[sha] = { s: info.exists ? info.size : 0, t: Date.now() };
    scheduleSave();
    notify(sha, localUri(sha));
  } catch {
    /* keyingi safar serverdan olinadi */
  }
}

async function evict() {
  let total = 0;
  for (const e of Object.values(index)) total += e.s;
  if (total <= limit) return;
  const target = limit * 0.9;
  const byAge = Object.entries(index).sort((a, b) => a[1].t - b[1].t);
  for (const [sha, e] of byAge) {
    if (total <= target) break;
    if (inflight.has(sha)) continue;
    await FileSystem.deleteAsync(localUri(sha), { idempotent: true }).catch(() => undefined);
    delete index[sha];
    total -= e.s;
  }
  scheduleSave();
}

export async function mediaUsage(): Promise<{ bytes: number; count: number; limit: number }> {
  await initMediaStore();
  let bytes = 0;
  const vals = Object.values(index);
  for (const e of vals) bytes += e.s;
  return { bytes, count: vals.length, limit };
}

export async function setMediaLimit(bytes: number) {
  limit = bytes;
  await AsyncStorage.setItem(LIMIT_KEY, String(bytes));
  await evict();
}

export async function clearMedia() {
  await initMediaStore();
  await FileSystem.deleteAsync(DIR, { idempotent: true });
  index = {};
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => undefined);
  await FileSystem.writeAsStringAsync(INDEX, '{}').catch(() => undefined);
}

/** Oflayn tayyorlash: ko'p suratni oldindan yuklab olish (progress bilan). */
export async function prefetchMedia(
  items: Array<{ sha: string; url: string }>,
  onProgress?: (done: number, total: number) => void,
  shouldStop?: () => boolean,
): Promise<{ downloaded: number; failed: number }> {
  await initMediaStore();
  const seen = new Set<string>();
  const todo = items.filter((x) => !index[x.sha] && !seen.has(x.sha) && seen.add(x.sha));
  let next = 0;
  let done = 0;
  let downloaded = 0;
  let failed = 0;
  onProgress?.(0, todo.length);
  // 4 ta ishchi navbatdan oladi — to'xtatilsa yangi yuklash boshlanmaydi.
  const worker = async () => {
    while (next < todo.length && !shouldStop?.()) {
      const x = todo[next++]!;
      const r = await ensureMedia(x.sha, x.url);
      if (r) downloaded++;
      else failed++;
      onProgress?.(++done, todo.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return { downloaded, failed };
}

/**
 * Surat manzili: keshda bo'lsa darhol lokal fayl, aks holda yuklanib bo'lgach.
 * `which` — 'thumb' (ro'yxatlar) yoki 'full' (katta ko'rinish).
 */
export function useMediaUri(ref: MediaRef | null | undefined, which: 'thumb' | 'full' = 'thumb') {
  const sha = ref ? (which === 'thumb' ? ref.thumb_sha : ref.sha) : null;
  const url = ref ? (which === 'thumb' ? ref.thumb_url : ref.url) : null;
  const [uri, setUri] = useState<string | null>(() => (sha && index[sha] ? localUri(sha) : null));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!sha || !url) {
      setUri(null);
      return;
    }
    let alive = true;
    setFailed(false);
    if (index[sha]) {
      setUri(localUri(sha));
      touch(sha);
      return;
    }
    setUri(null);
    const set = subs.get(sha) ?? new Set();
    const cb = (u: string) => alive && setUri(u);
    set.add(cb);
    subs.set(sha, set);
    void ensureMedia(sha, url).then((u) => {
      if (!alive) return;
      if (u) setUri(u);
      else setFailed(true);
    });
    return () => {
      alive = false;
      set.delete(cb);
    };
  }, [sha, url]);
  return { uri, failed, loading: !!sha && !uri && !failed };
}
