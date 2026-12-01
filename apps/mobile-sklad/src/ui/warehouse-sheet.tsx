import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { errorMessage, http } from '../lib/api';
import { useInvalidate } from '../lib/queries';
import type { Warehouse } from '../lib/types';
import { Button, Chip, Field, T, type IconName } from './kit';
import { Sheet } from './sheet';
import { space } from './theme';
import { useToast } from './toast';

export const WAREHOUSE_KIND: Record<string, { label: string; icon: IconName }> = {
  main: { label: 'Asosiy ombor', icon: 'business-outline' },
  store: { label: 'Do‘kon / savdo zali', icon: 'storefront-outline' },
  transit: { label: 'Tranzit (yo‘lda)', icon: 'car-outline' },
  defect: { label: 'Brak / yaroqsiz', icon: 'warning-outline' },
};

/** Polka diapazoni: "A1-A12" → A1…A12, "B01-B05" → nol bilan; diapazonsiz — bitta kod. */
export function expandRange(input: string): string[] {
  const s = input.trim().toUpperCase();
  const m = /^([A-ZЀ-ӿ]*[-./]?)(\d+)\s*[-–—]\s*\1?(\d+)$/.exec(s);
  if (!m) return s ? [s] : [];
  const prefix = m[1] ?? '';
  const from = Number(m[2]);
  const to = Number(m[3]);
  if (!(to >= from) || to - from > 499) return [];
  const width = m[2]!.length > 1 && m[2]!.startsWith('0') ? m[2]!.length : 0;
  const out: string[] = [];
  for (let n = from; n <= to; n++)
    out.push(`${prefix}${width ? String(n).padStart(width, '0') : n}`);
  return out;
}

/** Yangi ombor yoki tahrir (nomi, turi, manzili). Kod serverda nomdan yasaladi. */
export function WarehouseSheet({
  open,
  onClose,
  onSaved,
  edit,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (w: Warehouse) => void;
  edit?: Warehouse | null;
}) {
  const toast = useToast();
  const inv = useInvalidate();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('main');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(edit?.name ?? '');
    setKind(edit?.kind ?? 'main');
    setAddress(edit?.address ?? '');
  }, [open, edit]);
  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const body = { name: name.trim(), kind, address: address.trim() || null };
      const w = edit
        ? await http.patch<Warehouse>(`/warehouses/${edit.id}`, body)
        : await http.post<Warehouse>('/warehouses', body);
      inv.warehouses();
      toast.show(edit ? 'Saqlandi' : `${w.name} yaratildi — endi polkalarni qo‘shing`, 'success');
      onSaved(w);
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={edit ? 'Omborni tahrirlash' : 'Yangi ombor'}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md }}
        keyboardShouldPersistTaps="handled"
      >
        <Field
          label="Nomi *"
          value={name}
          onChangeText={setName}
          placeholder="Masalan: Asosiy ombor, Chilonzor do‘koni"
          autoFocus={!edit}
        />
        <T v="caption" muted style={{ fontWeight: '600' }}>
          Turi
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {Object.entries(WAREHOUSE_KIND).map(([k, v]) => (
            <Chip
              key={k}
              label={v.label}
              icon={v.icon}
              active={kind === k}
              onPress={() => setKind(k)}
            />
          ))}
        </View>
        <Field label="Manzil" value={address} onChangeText={setAddress} placeholder="Ixtiyoriy" />
        {!edit && (
          <T v="caption" faint>
            Kod avtomatik yasaladi (masalan, ASOSIY-OMBOR).
          </T>
        )}
        <Button
          title={edit ? 'Saqlash' : 'Yaratish'}
          icon="checkmark"
          loading={busy}
          disabled={!name.trim()}
          onPress={() => void save()}
        />
      </ScrollView>
    </Sheet>
  );
}
