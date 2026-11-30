import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

import { serverConfig } from '../config';

// Tarmoq holati: ilova bo'ylab bitta manba. "Ulangan, lekin internet yo'q"
// (isInternetReachable === false) ham oflayn hisoblanadi.

let online = true;
const listeners = new Set<(v: boolean) => void>();

function apply(s: NetInfoState) {
  setOnline(!!s.isConnected && s.isInternetReachable !== false);
}

let started = false;

function setOnline(v: boolean) {
  if (v !== online) {
    online = v;
    for (const l of listeners) l(v);
  }
}

/**
 * API so'rovi natijasi — eng ishonchli signal: server javob berdi → onlayn,
 * tarmoq xatosi → oflayn (NetInfo keyinroq qayta tekshiradi).
 */
export function reportApiResult(ok: boolean) {
  setOnline(ok);
  if (!ok) void NetInfo.refresh().then(apply);
}

/** Server manzili o'zgarganda tekshiruv manzilini yangilash. */
export function reconfigureNet() {
  configure();
  void NetInfo.refresh().then(apply);
}

function configure() {
  // "Internet bormi" = O'Z serverimiz javob beradimi (Google emas: korporativ tarmoq
  // uni to'sishi mumkin, shunda ilova behuda oflayn rejimga o'tardi).
  NetInfo.configure({
    reachabilityUrl: `${serverConfig().apiUrl}/api/v1/health`,
    reachabilityTest: async (res) => res.status === 200,
    reachabilityShortTimeout: 15_000,
    reachabilityLongTimeout: 60_000,
    reachabilityRequestTimeout: 8_000,
  });
}

export function startNetWatcher() {
  if (started) return;
  started = true;
  configure();
  NetInfo.addEventListener(apply);
  void NetInfo.fetch().then(apply);
}

export const isOnline = () => online;

export function onOnlineChange(fn: (v: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useOnline(): boolean {
  const [v, setV] = useState(online);
  useEffect(() => onOnlineChange(setV), []);
  return v;
}
