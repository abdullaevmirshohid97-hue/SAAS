import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Maximize2, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@clary/ui-web';

import { api } from '@/lib/api';
import { APP_ROLE_LABEL, appDownloadUrl, type AppRole } from '@/lib/app-links';
import { DesktopAppCard } from './desktop-app-card';

// =============================================================================
// SOZLAMALAR → ILOVALAR (UX reja 7-1 / 7-2)
// =============================================================================
// Windows desktop ilova va Android ilova bir joyda. Android uchun 3 ta QR:
// xodimlar, hamshiralar, bemorlar. Qabulxonachi "Katta ko'rsatish" bilan QR ni
// ekranga chiqaradi — bemor telefon kamerasi bilan skanerlaydi, ilova yuklanadi
// va kerakli kirish oynasi bilan ochiladi. Kirish — Google.
// =============================================================================

const ROLES: AppRole[] = ['xodim', 'hamshira', 'bemor'];
const TONE: Record<AppRole, string> = {
  xodim: 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  hamshira: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  bemor: 'bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-300',
};

export function SettingsAppsPage() {
  const [big, setBig] = useState<AppRole | null>(null);
  const { data: me } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.get<{ clinic?: { slug?: string; name?: string } }>('/api/v1/auth/me'),
    staleTime: 5 * 60_000,
  });
  const slug = me?.clinic?.slug;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Havola nusxalandi');
    } catch {
      toast.error('Nusxalab bo‘lmadi — havolani qo‘lda belgilang');
    }
  };

  return (
    <div className="max-w-5xl space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Ilovalar</h1>
        <p className="text-muted-foreground text-sm">
          Kompyuter uchun Windows ilovasi va telefon uchun Android ilovasi. Telefonda QR kodni
          kamera bilan skanerlang.
        </p>
      </div>

      <DesktopAppCard />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Smartphone className="h-4 w-4" /> Android ilova — kim uchun?
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            {ROLES.map((r) => {
              const url = appDownloadUrl(r, slug);
              return (
                <div
                  key={r}
                  className="flex flex-col items-center gap-2 rounded-xl border p-4 text-center"
                >
                  <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${TONE[r]}`}>
                    {APP_ROLE_LABEL[r].title}
                  </span>
                  <div className="rounded-lg bg-white p-2">
                    <QRCodeSVG value={url} size={150} level="M" />
                  </div>
                  <p className="text-muted-foreground text-xs">{APP_ROLE_LABEL[r].desc}</p>
                  <code className="text-muted-foreground break-all text-[11px]">{url}</code>
                  <div className="mt-auto flex flex-wrap justify-center gap-1.5">
                    <Button size="sm" variant="outline" className="h-8" onClick={() => setBig(r)}>
                      <Maximize2 className="mr-1 h-3.5 w-3.5" /> Katta ko‘rsatish
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8"
                      onClick={() => void copy(url)}
                    >
                      <Copy className="mr-1 h-3.5 w-3.5" /> Havola
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-muted-foreground text-xs">
            Bitta ilova — QR ichida rol va klinika yozilgan. Bemor ilovada «Google bilan kirish»
            qiladi; uning tarixi chiqishi uchun qabulxonachi bemor kartasida («Bemorlar daftari» →
            bemor → «Bemor ilovasi») uning Gmail manzilini yozib qo‘yadi.
          </p>
        </CardContent>
      </Card>

      <Dialog open={!!big} onOpenChange={(o) => !o && setBig(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{big ? APP_ROLE_LABEL[big].title : ''} — Clary ilovasi</DialogTitle>
            <DialogDescription>Telefon kamerasini QR kodga qarating</DialogDescription>
          </DialogHeader>
          {big && (
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="rounded-xl bg-white p-4">
                <QRCodeSVG value={appDownloadUrl(big, slug)} size={320} level="M" />
              </div>
              <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
                <li>Skanerlang va «Yuklab olish» ni bosing.</li>
                <li>«Noma’lum manbalardan o‘rnatish»ga ruxsat bering, ilovani o‘rnating.</li>
                <li>Ilovani oching → «Google bilan kirish».</li>
              </ol>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
