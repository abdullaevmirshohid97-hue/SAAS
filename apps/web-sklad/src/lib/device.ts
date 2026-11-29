// =============================================================================
// Qurilma kaliti — har brauzer/desktop o'zi yaratadi (localStorage). Server uni
// qurilmalar ro'yxatida saqlaydi: printer sozlamalari, ombor, tasdiq holati.
// =============================================================================

const KEY = 'clary.sklad.device';

function randomKey(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

let cached: string | null = null;

export function deviceKey(): string {
  if (cached) return cached;
  try {
    let k = localStorage.getItem(KEY);
    if (!k || !/^[A-Za-z0-9_-]{16,80}$/.test(k)) {
      k = `${isTauri() ? 'dsk' : 'web'}_${randomKey()}`;
      localStorage.setItem(KEY, k);
    }
    cached = k;
  } catch {
    cached = `tmp_${randomKey()}`;
  }
  return cached;
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

type TauriInternals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };

/** Desktop (Tauri) buyrug'i — @tauri-apps/api'siz (interfeys serverdan yuklanadi). */
export async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const t = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__;
  if (!t) throw new Error('Desktop ilova emas');
  return (await t.invoke(cmd, args)) as T;
}

export function guessDeviceName(): string {
  const ua = navigator.userAgent;
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac/.test(ua)
          ? 'Mac'
          : 'Kompyuter';
  return `${isTauri() ? 'Desktop' : 'Brauzer'} — ${os}`;
}

export function guessDeviceKind(): 'pos' | 'desktop' | 'tablet' | 'phone' {
  if (isTauri()) return 'desktop';
  const ua = navigator.userAgent;
  if (/iPad|Tablet/.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone/.test(ua)) return 'phone';
  return 'pos';
}
