// =============================================================================
// ILOVALARNI YUKLAB OLISH HAVOLALARI (UX reja 7)
// =============================================================================
// Bitta Android ilova (Clary) — xodim, hamshira va bemor uchun. QR ichida rol
// va klinika yoziladi: clary.uz/ilova sahifasi APK ni beradi va o'rnatilgan
// ilovani shu rol bilan ochadi (clary://?r=…&c=…).
// =============================================================================

export type AppRole = 'xodim' | 'hamshira' | 'bemor';

export const APP_DOWNLOAD_PAGE = 'https://clary.uz/ilova';
export const ANDROID_APK_URL = 'https://clary.uz/download/Clary.apk';

export function appDownloadUrl(role: AppRole, clinicSlug?: string): string {
  const sp = new URLSearchParams({ r: role });
  if (clinicSlug) sp.set('c', clinicSlug);
  return `${APP_DOWNLOAD_PAGE}?${sp.toString()}`;
}

export const APP_ROLE_LABEL: Record<AppRole, { title: string; desc: string }> = {
  xodim: {
    title: 'Xodimlar',
    desc: 'Shifokor, qabulxona, kassir: navbat, ish ekrani, maosh, bemorlar. Kirish — Google (klinika ro‘yxatidagi Gmail).',
  },
  hamshira: {
    title: 'Hamshiralar',
    desc: 'Statsionar topshiriqlari, bemor chaqiruvlari, smena jadvali. Kirish — Google.',
  },
  bemor: {
    title: 'Bemorlar',
    desc: 'Tashriflar, cheklar, tahlillar, retseptlar, statsionar, to‘lovlar va oldindan navbat. Kirish — Google (qabulxonada ulangan Gmail).',
  },
};
