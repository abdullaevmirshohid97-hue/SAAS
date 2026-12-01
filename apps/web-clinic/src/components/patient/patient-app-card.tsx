import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Clock, Smartphone, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Input } from '@clary/ui-web';

import { api } from '@/lib/api';
import { appDownloadUrl } from '@/lib/app-links';

// =============================================================================
// BEMOR ILOVASI (UX reja 6-4) — bemor kartasida.
// Qabulxonachi bemorning Gmail manzilini yozadi → bemor Clary ilovasida shu
// Gmail bilan "Google orqali kirish" qilsa, akkaunt shu kartaga bog'lanadi va u
// tashriflari, cheklari, tahlillari, retseptlari, statsionar va to'lovlarini
// ko'radi, oldindan navbat oladi. Parol yo'q — faqat Google.
// =============================================================================

const fmtAt = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('uz-UZ', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

export function PatientAppCard({
  patientId,
  defaultEmail,
}: {
  patientId: string;
  defaultEmail?: string | null;
}) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['patient-app-access', patientId],
    queryFn: () => api.patients.getAppAccess(patientId),
  });
  const [email, setEmail] = useState('');
  const [showQr, setShowQr] = useState(false);
  const row = q.data;

  const save = useMutation({
    mutationFn: () => api.patients.setAppAccess(patientId, (email || defaultEmail || '').trim()),
    onSuccess: (r) => {
      toast.success(
        r?.status === 'active'
          ? 'Ulandi — bemor ilovada o‘z tarixini ko‘radi'
          : 'Saqlandi — bemor ilovada shu Gmail bilan kirsa, ulanadi',
      );
      setEmail('');
      setShowQr(true);
      qc.invalidateQueries({ queryKey: ['patient-app-access', patientId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const revoke = useMutation({
    mutationFn: () => api.patients.revokeAppAccess(patientId),
    onSuccess: () => {
      toast.success('Ilova bog‘lanishi o‘chirildi');
      qc.invalidateQueries({ queryKey: ['patient-app-access', patientId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const downloadUrl = appDownloadUrl('bemor', row?.clinic_slug ?? undefined);

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <div className="bg-primary/10 text-primary rounded-md p-2">
            <Smartphone className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Bemor ilovasi (Google bilan kirish)</div>
            <p className="text-muted-foreground text-xs">
              Bemorning Gmail manzilini yozing. Bemor Clary ilovasida shu Gmail bilan kirsa — o‘z
              tashriflari, cheklari, tahlillari va to‘lovlarini ko‘radi.
            </p>
          </div>
        </div>

        {row ? (
          <div className="bg-muted/40 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm">
            <span className="font-medium">{row.email}</span>
            {row.status === 'active' ? (
              <Badge variant="success" className="gap-1">
                <CheckCircle2 className="h-3 w-3" /> Ulangan
              </Badge>
            ) : (
              <Badge variant="secondary" className="gap-1">
                <Clock className="h-3 w-3" /> Bemor hali kirmagan
              </Badge>
            )}
            {row.last_sign_in_at && (
              <span className="text-muted-foreground text-xs">
                oxirgi kirish {fmtAt(row.last_sign_in_at)}
              </span>
            )}
            <div className="flex-1" />
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive h-7"
              disabled={revoke.isPending}
              onClick={() => {
                if (window.confirm('Bemorning ilova bog‘lanishini o‘chirasizmi?')) revoke.mutate();
              }}
            >
              <Trash2 className="mr-1 h-3.5 w-3.5" /> O‘chirish
            </Button>
          </div>
        ) : null}

        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <label htmlFor={`pa-email-${patientId}`} className="sr-only">
            Bemorning Gmail manzili
          </label>
          <Input
            id={`pa-email-${patientId}`}
            type="email"
            inputMode="email"
            placeholder={defaultEmail || 'bemor@gmail.com'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-9 min-w-[220px] flex-1"
          />
          <Button
            type="submit"
            size="sm"
            className="h-9"
            disabled={save.isPending || !(email || defaultEmail)}
          >
            {row ? 'Gmailni almashtirish' : 'Ilovaga ulash'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9"
            onClick={() => setShowQr((v) => !v)}
          >
            Yuklab olish QR
          </Button>
        </form>

        {showQr && (
          <div className="flex flex-wrap items-center gap-4 rounded-lg border p-3">
            <div className="rounded-lg bg-white p-2">
              <QRCodeSVG value={downloadUrl} size={132} level="M" />
            </div>
            <ol className="text-muted-foreground list-decimal space-y-1 pl-4 text-xs">
              <li>Bemor telefon kamerasi bilan QR ni skanerlaydi — ilova yuklanadi.</li>
              <li>Ilovada «Men bemorman» → «Google bilan kirish».</li>
              <li>
                Yuqoridagi Gmail tanlanadi — tarix avtomatik chiqadi.
                <div className="text-foreground mt-1 break-all font-mono text-[11px]">
                  {downloadUrl}
                </div>
              </li>
            </ol>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
