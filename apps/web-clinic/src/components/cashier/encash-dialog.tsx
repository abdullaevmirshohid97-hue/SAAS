import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banknote } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clary/ui-web';

import { api } from '@/lib/api';
import { WhatHappens } from './what-happens';

function fmt(n: number) {
  return Number(n ?? 0).toLocaleString('uz-UZ');
}

// Hisobda inkasatsiya har doim SEYF qoldig'iga tushadi (finance_balances_asof —
// izohdagi 'inkasatsiya'). Shu sababli standart — Seyf; boshqa manzil tanlansa
// "nima bo'ladi" oynasi buni ochiq aytadi.
const DESTINATIONS = ['Seyf', 'Inkassator', 'Bank', 'Boshqa'];

export function EncashDialog({
  onClose,
  defaultAmount,
  defaultDestination,
  register,
  availableCash,
  balances,
}: {
  onClose: () => void;
  defaultAmount?: number;
  defaultDestination?: string;
  register?: string;
  /** Seyfga o'tmagan naqd — ortig'iga ogohlantirish (server qattiq bloklaydi). */
  availableCash?: number;
  /** Hozirgi qoldiqlar — "nima bo'ladi" oynasi uchun (Kassa overview'dan). */
  balances?: { cash: number; safe: number };
}) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState(
    defaultAmount && defaultAmount > 0 ? String(defaultAmount) : '',
  );
  const [destination, setDestination] = useState(defaultDestination ?? 'Seyf');
  const [notes, setNotes] = useState('');
  const [pin, setPin] = useState('');

  const mut = useMutation({
    // Inkassatsiya — naqd pul kassadan chiqadi; avval navbatchi PIN tasdiqlanadi
    // (vozvrat bilan bir xil himoya — ruxsatsiz pul chiqarilmasin).
    mutationFn: async () => {
      await api.shifts.verifyActivePin(pin);
      return api.cashier.encash({
        amount_uzs: Number.parseInt(amount, 10) || 0,
        destination,
        notes: notes || undefined,
        register,
      });
    },
    onSuccess: (data) => {
      toast.success(`${fmt(data.amount_uzs)} so'm ${data.destination}'ga o'tkazildi`);
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'cashier' });
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'journal' });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message || "Noto'g'ri PIN"),
  });

  const amountNum = Number.parseInt(amount, 10) || 0;
  const canSubmit = amountNum > 0 && destination.trim().length > 0 && pin.length >= 4;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-amber-600" />
            Naqdni seyfga o'tkazish (inkasatsiya)
          </DialogTitle>
          <DialogDescription>
            Pul klinikadan chiqmaydi — faqat joyi o'zgaradi: kassadan seyfga. Smena yopilganda
            kutilgan kassa qoldig'i shuncha kamayadi.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label className="text-muted-foreground text-xs font-medium">Summa (so'm)</label>
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="500 000"
              className="font-mono text-lg"
            />
            {amountNum > 0 && (
              <div className="text-muted-foreground text-xs">{fmt(amountNum)} so'm</div>
            )}
            {typeof availableCash === 'number' && (
              <div
                className={
                  'text-xs ' +
                  (amountNum > availableCash
                    ? 'font-medium text-rose-600'
                    : 'text-muted-foreground')
                }
              >
                Seyfga o'tmagan naqd: {fmt(availableCash)} so'm
                {amountNum > availableCash &&
                  " — bundan ko'p (smena boshlang'ich puli bo'lmasa server rad etadi)"}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-muted-foreground text-xs font-medium">Qaerga</label>
            <Select value={destination} onValueChange={setDestination}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DESTINATIONS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-muted-foreground text-xs font-medium">Izoh (ixtiyoriy)</label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Masalan: Inkassator №123 oldi"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-muted-foreground text-xs font-medium">Navbatchi PIN *</label>
            <Input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="••••"
              className="text-center font-mono tracking-[0.3em]"
            />
          </div>
        </div>

        <WhatHappens
          changes={
            balances && amountNum > 0
              ? [
                  {
                    label: 'Kassada (naqd)',
                    before: balances.cash,
                    after: balances.cash - amountNum,
                  },
                  { label: 'Seyfda', before: balances.safe, after: balances.safe + amountNum },
                ]
              : []
          }
          notes={[
            <>
              Tushum va foyda <b>o'zgarmaydi</b> — bu xarajat emas, pul joyi o'zgaradi.
            </>,
            <>
              Jurnalga «Inkasatsiya: {destination}» yozuvi tushadi, smena Z-hisobotida ko'rinadi.
            </>,
            ...(destination !== 'Seyf'
              ? [
                  <>
                    Diqqat: manzil «{destination}» bo'lsa ham hisobda bu pul <b>Seyfda</b> turadi.
                    Bankka topshirilganini seyfdan chiqim qilib yozing.
                  </>,
                ]
              : []),
            <>Xato bo'lsa — Jurnaldan sabab yozib bekor qilinadi (Savatchaga tushadi).</>,
          ]}
        />

        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Bekor qilish
          </Button>
          <Button onClick={() => mut.mutate()} disabled={!canSubmit || mut.isPending}>
            {amountNum > 0 ? `${fmt(amountNum)} ni o'tkazish` : "O'tkazish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
