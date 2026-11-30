import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import { useEffect, useState } from 'react';

import { ApiError, currentTenantSlug, http, isNetworkError } from './api';
import { adoptLocalFile } from './media-store';
import { isOnline, onOnlineChange } from './net';
import { deleteFiles, OUTBOX_DIR, readBase64 } from './photos';
import type { MediaView } from './types';

// =============================================================================
// YUBORISH NAVBATI (oflayn-birinchi). Surat va kirim hujjatlari avval telefonda
// saqlanadi, internet bo'lganda o'zi serverga ketadi.
//   • Hujjat idempotency_key bilan — javob yo'qolib qayta yuborilsa ham server
//     ikkinchi hujjat YARATMAYDI (o'sha hujjat qaytadi).
//   • Surat server tomonda sha256 bo'yicha takrorlanmaydi.
//   • Tarmoq xatosi → kutadi; 5xx → orqaga chekinib qayta; 4xx → "xato" (foydalanuvchi
//     tuzatadi yoki o'chiradi) — abadiy aylanib qolmaydi.
// =============================================================================

export type PhotoJob = {
  id: string;
  kind: 'photo';
  tenant: string;
  target: { type: 'product' | 'document'; id: string; label: string };
  main: string;
  thumb: string;
  primary?: boolean;
  note?: string | null;
  createdAt: number;
  attempts: number;
  status: 'pending' | 'failed';
  error?: string;
  errorCode?: string;
  nextAt?: number;
};

export type DocJob = {
  id: string;
  kind: 'document';
  tenant: string;
  payload: Record<string, unknown> & { idempotency_key: string };
  summary: {
    doc_type: string;
    title: string;
    lines: number;
    total: number;
    warehouse: string;
    supplier?: string | null;
  };
  photos: Array<{ main: string; thumb: string }>;
  createdAt: number;
  attempts: number;
  status: 'pending' | 'failed';
  error?: string;
  errorCode?: string;
  nextAt?: number;
};

export type Job = PhotoJob | DocJob;

type Hooks = {
  onPhotoSynced?: (job: PhotoJob, media: MediaView | null) => void;
  onDocSynced?: (job: DocJob, doc: { id: string; number: string; status: string }) => void;
  onFailed?: (job: Job) => void;
};

const FILE = `${OUTBOX_DIR}queue.json`;
let jobs: Job[] = [];
let loaded: Promise<void> | null = null;
let running = false;
let hooks: Hooks = {};
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(j: Job[]) => void>();

export function loadOutbox(): Promise<void> {
  loaded ??= (async () => {
    await FileSystem.makeDirectoryAsync(OUTBOX_DIR, { intermediates: true }).catch(() => undefined);
    try {
      jobs = JSON.parse(await FileSystem.readAsStringAsync(FILE)) as Job[];
    } catch {
      jobs = [];
    }
    emit();
    onOnlineChange((v) => v && kickOutbox());
  })();
  return loaded;
}

function emit() {
  const snap = [...jobs];
  for (const l of listeners) l(snap);
}

async function persist() {
  await FileSystem.writeAsStringAsync(FILE, JSON.stringify(jobs)).catch(() => undefined);
  emit();
}

export function setOutboxHooks(h: Hooks) {
  hooks = h;
}

export function useOutbox(): Job[] {
  const [v, setV] = useState<Job[]>(jobs);
  useEffect(() => {
    listeners.add(setV);
    setV([...jobs]);
    return () => void listeners.delete(setV);
  }, []);
  return v;
}

export async function enqueuePhoto(
  j: Omit<PhotoJob, 'id' | 'kind' | 'createdAt' | 'attempts' | 'status' | 'tenant'>,
) {
  await loadOutbox();
  const tenant = currentTenantSlug();
  if (!tenant) throw new Error('Kompaniya tanlanmagan');
  jobs.push({
    ...j,
    id: Crypto.randomUUID(),
    kind: 'photo',
    tenant,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  });
  await persist();
  kickOutbox();
}

export async function enqueueDocument(
  j: Omit<DocJob, 'id' | 'kind' | 'createdAt' | 'attempts' | 'status' | 'tenant'>,
): Promise<string> {
  await loadOutbox();
  const tenant = currentTenantSlug();
  if (!tenant) throw new Error('Kompaniya tanlanmagan');
  const id = Crypto.randomUUID();
  jobs.push({
    ...j,
    id,
    kind: 'document',
    tenant,
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  });
  await persist();
  kickOutbox();
  return id;
}

export async function removeJob(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  jobs = jobs.filter((x) => x.id !== id);
  if (j.kind === 'photo') await deleteFiles(j.main, j.thumb);
  else for (const p of j.photos) await deleteFiles(p.main, p.thumb);
  await persist();
}

export async function retryJob(id: string, patch?: Record<string, unknown>) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  j.status = 'pending';
  j.error = undefined;
  j.errorCode = undefined;
  j.nextAt = undefined;
  if (patch && j.kind === 'document') j.payload = { ...j.payload, ...patch };
  await persist();
  kickOutbox();
}

/** Navbatni ishga tushirish (bir zumda emas — ketma-ket bosishlar birlashadi). */
export function kickOutbox(delay = 300) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void run();
  }, delay);
}

export const pendingCount = (list: Job[], tenant: string | null) =>
  list.filter((j) => j.tenant === tenant).length;

async function run() {
  if (running || !isOnline()) return;
  const tenant = currentTenantSlug();
  if (!tenant) return;
  running = true;
  let soonest: number | null = null;
  try {
    for (const j of [...jobs]) {
      if (j.tenant !== tenant || j.status !== 'pending') continue;
      if (j.nextAt && j.nextAt > Date.now()) {
        soonest = Math.min(soonest ?? j.nextAt, j.nextAt);
        continue;
      }
      try {
        if (j.kind === 'photo') await sendPhoto(j);
        else await sendDocument(j);
      } catch (e) {
        if (isNetworkError(e)) break; // internet ketdi — qaytganda davom etadi
        const api = e instanceof ApiError ? e : null;
        if (api?.status === 401) break; // sessiya yangilanmoqda — keyinroq
        // Vaqtinchalik: server xatosi, cheklov, parallel yaratish (DUPLICATE → qayta
        // yuborilganda idempotency_key o'sha hujjatni qaytaradi), qulf/deadlock.
        const transient =
          !!api &&
          (api.status >= 500 ||
            api.status === 429 ||
            (api.status === 409 &&
              ['DUPLICATE', 'RETRY', 'DOCUMENT_LOCKED'].includes(api.code ?? '')));
        const msg = e instanceof Error ? e.message : String(e);
        if (transient) {
          j.attempts++;
          j.nextAt = Date.now() + Math.min(30 * 60_000, 15_000 * 2 ** Math.min(j.attempts, 7));
          j.error = msg;
          soonest = Math.min(soonest ?? j.nextAt, j.nextAt);
        } else {
          j.status = 'failed';
          j.error = msg;
          j.errorCode = api?.code;
          hooks.onFailed?.(j);
        }
        await persist();
      }
    }
  } finally {
    running = false;
  }
  if (soonest) kickOutbox(Math.max(1000, soonest - Date.now()));
}

async function sendPhoto(j: PhotoJob) {
  const body = {
    data: await readBase64(j.main),
    thumb: await readBase64(j.thumb),
    note: j.note ?? null,
    ...(j.target.type === 'product' && j.primary ? { primary: true } : {}),
  };
  const path =
    j.target.type === 'product'
      ? `/products/${j.target.id}/images`
      : `/documents/${j.target.id}/attachments`;
  const r = await http.post<{ media: MediaView | null }>(path, body, 90_000);
  if (r.media) {
    await adoptLocalFile(r.media.sha, j.main);
    await adoptLocalFile(r.media.thumb_sha, j.thumb);
  }
  jobs = jobs.filter((x) => x.id !== j.id);
  await deleteFiles(j.main, j.thumb);
  await persist();
  hooks.onPhotoSynced?.(j, r.media);
}

async function sendDocument(j: DocJob) {
  const r = await http.post<{ id: string; number: string; status: string }>(
    '/documents',
    j.payload,
    60_000,
  );
  // Ilova suratlari endi yangi hujjatga biriktiriladi (alohida navbat elementlari).
  const photoJobs: PhotoJob[] = j.photos.map((p) => ({
    id: Crypto.randomUUID(),
    kind: 'photo',
    tenant: j.tenant,
    target: { type: 'document', id: r.id, label: r.number },
    main: p.main,
    thumb: p.thumb,
    note: 'Nakladnoy',
    createdAt: Date.now(),
    attempts: 0,
    status: 'pending',
  }));
  jobs = [...jobs.filter((x) => x.id !== j.id), ...photoJobs];
  await persist();
  hooks.onDocSynced?.(j, r);
  if (photoJobs.length) kickOutbox(100);
}
