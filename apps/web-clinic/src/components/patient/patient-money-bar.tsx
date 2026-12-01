import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Coins, UserPlus } from 'lucide-react';
import { Button, Card, CardContent, cn } from '@clary/ui-web';

import { api } from '@/lib/api';
import { DebtPaymentDialog } from '@/pages/cashier-debtors';
import { RefundDialog } from '@/pages/cashier';

// =============================================================================
// BEMOR KARTASI — PUL (UX reja 6-2): bemor qidirib topilgach, shu yerning
// o'zida qarzni to'lash yoki pulni qaytarish. Raqamlar Bemorlar daftari
// bilan bir manbadan (patients/:id/stats → patient_balance).
// =============================================================================

const fmt = (n: number) => Math.round(Number(n ?? 0)).toLocaleString('uz-UZ');

export function PatientMoneyBar({
  patientId,
  patientName,
}: {
  patientId: string;
  patientName: string;
}) {
  const navigate = useNavigate();
  const [payOpen, setPayOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const { data: st } = useQuery({
    queryKey: ['patient-stats', patientId],
    queryFn: () => api.patients.stats(patientId),
  });
  const { data: me } = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => api.get<{ clinic?: { name?: string } }>('/api/v1/auth/me'),
    staleTime: 5 * 60_000,
  });
  const debt = st?.debt_uzs ?? 0;

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
          <div>
            <div className="text-muted-foreground text-xs">Qarzi</div>
            <div
              className={cn(
                'text-2xl font-bold tabular-nums',
                debt > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400',
              )}
            >
              {debt > 0 ? fmt(debt) : 'Qarz yo‘q'}
              {debt > 0 && (
                <span className="text-muted-foreground ml-1 text-sm font-medium">so‘m</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs">Jami to‘lagan</div>
            <div className="text-lg font-semibold tabular-nums">{fmt(st?.paid_uzs ?? 0)}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs">Tashriflar</div>
            <div className="text-lg font-semibold tabular-nums">{st?.visits ?? 0}</div>
          </div>
          {st?.in_stay && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              Hozir statsionarda
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={debt <= 0} onClick={() => setPayOpen(true)}>
            <Coins className="mr-1 h-4 w-4" /> Qarzni to‘lash
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRefundOpen(true)}>
            <ArrowUpRight className="mr-1 h-4 w-4 rotate-180" /> Pul qaytarish
          </Button>
          <Button size="sm" variant="outline" onClick={() => navigate('/reception')}>
            <UserPlus className="mr-1 h-4 w-4" /> Qabulga
          </Button>
        </div>
      </CardContent>
      {payOpen && (
        <DebtPaymentDialog
          debtor={{ patient_id: patientId, full_name: patientName, debt_uzs: debt }}
          clinicName={me?.clinic?.name ?? 'Klinika'}
          onClose={() => setPayOpen(false)}
        />
      )}
      <RefundDialog
        open={refundOpen}
        onOpenChange={setRefundOpen}
        initialPatient={{ id: patientId, full_name: patientName }}
      />
    </Card>
  );
}
