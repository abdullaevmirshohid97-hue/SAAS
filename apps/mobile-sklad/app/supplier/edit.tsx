import { useMutation } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage, http } from '../../src/lib/api';
import { localDay } from '../../src/lib/format';
import { useInvalidate, useStatement } from '../../src/lib/queries';
import type { Supplier } from '../../src/lib/types';
import { Button, Card, Chip, Field, SectionTitle, Spinner } from '../../src/ui/kit';
import { Header, Screen } from '../../src/ui/screen';
import { space, useTheme } from '../../src/ui/theme';
import { useToast } from '../../src/ui/toast';

// Yetkazib beruvchi ANKETASI: kim (yuridik nomi, STIR), qanday bog'lanish, bank
// rekvizitlari va shartnoma. Shartnoma nusxalari kartada (rasm yoki PDF) qo'shiladi.

const FIELDS = [
  'name',
  'legal_name',
  'tax_id',
  'vat_code',
  'contact_person',
  'phone',
  'phone2',
  'email',
  'address',
  'bank_name',
  'bank_account',
  'mfo',
  'contract_no',
  'contract_date',
  'contract_until',
  'payment_terms_days',
  'note',
] as const;
type Key = (typeof FIELDS)[number];
type Form = Record<Key, string>;

const empty = (): Form => Object.fromEntries(FIELDS.map((k) => [k, ''])) as Form;
const isDate = (v: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);

export default function SupplierEdit() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const inv = useInvalidate();
  // from=receipt — kirim oynasidan "Yangi yetkazib beruvchi": saqlangach kirimga qaytadi
  // va yangi firma o'sha kirimda darhol tanlangan bo'ladi.
  const params = useLocalSearchParams<{ id?: string; name?: string; from?: string }>();
  const editing = !!params.id;
  const today = localDay();
  // Mavjud anketa (akt-sverka javobidagi to'liq party)
  const st = useStatement(params.id, today, today);
  const [f, setF] = useState<Form>(() => ({ ...empty(), name: params.name ?? '' }));
  const set = (k: Key) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  useEffect(() => {
    const p = st.data?.party;
    if (!p) return;
    setF(
      Object.fromEntries(
        FIELDS.map((k) => {
          const v = (p as unknown as Record<string, unknown>)[k];
          return [
            k,
            v == null
              ? ''
              : String(v).slice(
                  0,
                  k.startsWith('contract_d') || k === 'contract_until' ? 10 : undefined,
                ),
          ];
        }),
      ) as Form,
    );
  }, [st.data]);

  const errors: Partial<Record<Key, string>> = {};
  if (f.bank_account && !/^\d{20}$/.test(f.bank_account)) errors.bank_account = '20 ta raqam';
  if (f.mfo && !/^\d{5}$/.test(f.mfo)) errors.mfo = '5 ta raqam';
  if (f.tax_id && !/^\d{9}$|^\d{14}$/.test(f.tax_id))
    errors.tax_id = 'STIR — 9 raqam (JSHSHIR — 14)';
  if (!isDate(f.contract_date)) errors.contract_date = 'Format: 2026-01-15';
  if (!isDate(f.contract_until)) errors.contract_until = 'Format: 2026-12-31';
  const valid = f.name.trim().length > 0 && Object.keys(errors).length === 0;

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {};
      for (const k of FIELDS) {
        const v = f[k].trim();
        if (k === 'payment_terms_days') body[k] = v ? Number(v) : null;
        else body[k] = v || (k === 'name' ? v : null);
      }
      return editing
        ? http.patch<Supplier>(`/suppliers/${params.id}`, body)
        : http.post<Supplier>('/suppliers', body);
    },
    onSuccess: (s) => {
      inv.suppliers();
      toast.show(`${s.name} saqlandi`, 'success');
      if (editing) router.back();
      else if (params.from === 'receipt')
        router.navigate({
          pathname: '/doc/new',
          params: { type: 'receipt', supplier_id: s.id, supplier_name: s.name },
        });
      else router.replace(`/supplier/${s.id}`);
    },
    onError: (e) => toast.show(errorMessage(e), 'error'),
  });

  if (editing && st.isLoading)
    return (
      <Screen>
        <Spinner />
      </Screen>
    );

  const F = (k: Key, label: string, extra: Partial<React.ComponentProps<typeof Field>> = {}) => (
    <Field label={label} value={f[k]} onChangeText={set(k)} error={errors[k] ?? null} {...extra} />
  );

  return (
    <Screen>
      <Header
        title={editing ? 'Anketani tahrirlash' : 'Yangi yetkazib beruvchi'}
        subtitle="Kim, qanday bog‘lanish, rekvizitlar va shartnoma"
        back
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 140 }}
          keyboardShouldPersistTaps="handled"
        >
          <SectionTitle title="Asosiy" />
          <Card style={{ gap: space.md }}>
            {F('name', 'Qisqa nomi *', { placeholder: 'Masalan: Oila Savdo', autoFocus: !editing })}
            {F('legal_name', 'Yuridik nomi', { placeholder: '"OILA SAVDO" MChJ' })}
            <View style={{ flexDirection: 'row', gap: space.md }}>
              {F('tax_id', 'STIR (INN)', { keyboardType: 'number-pad', style: { flex: 1 } })}
              {F('vat_code', 'QQS kodi', { style: { flex: 1 } })}
            </View>
          </Card>

          <SectionTitle title="Aloqa" />
          <Card style={{ gap: space.md }}>
            {F('contact_person', 'Mas‘ul shaxs (agent)', { placeholder: 'Ism, familiya' })}
            <View style={{ flexDirection: 'row', gap: space.md }}>
              {F('phone', 'Telefon', { keyboardType: 'phone-pad', style: { flex: 1 } })}
              {F('phone2', 'Qo‘shimcha', { keyboardType: 'phone-pad', style: { flex: 1 } })}
            </View>
            {F('email', 'Email', { keyboardType: 'email-address', autoCapitalize: 'none' })}
            {F('address', 'Manzil', { placeholder: 'Shahar, ko‘cha, uy' })}
          </Card>

          <SectionTitle title="Bank rekvizitlari" />
          <Card style={{ gap: space.md }}>
            {F('bank_name', 'Bank', { placeholder: 'Masalan: Kapitalbank' })}
            {F('bank_account', 'Hisob raqami (20 raqam)', { keyboardType: 'number-pad' })}
            {F('mfo', 'MFO (5 raqam)', { keyboardType: 'number-pad' })}
          </Card>

          <SectionTitle title="Shartnoma" />
          <Card style={{ gap: space.md }}>
            {F('contract_no', 'Shartnoma raqami', { placeholder: 'Masalan: SH-12/2026' })}
            <View style={{ flexDirection: 'row', gap: space.md }}>
              {F('contract_date', 'Sana', {
                placeholder: 'YYYY-MM-DD',
                keyboardType: 'numbers-and-punctuation',
                style: { flex: 1 },
              })}
              {F('contract_until', 'Amal qiladi', {
                placeholder: 'YYYY-MM-DD',
                keyboardType: 'numbers-and-punctuation',
                style: { flex: 1 },
              })}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Chip label="Bugun" onPress={() => set('contract_date')(today)} />
              <Chip
                label="1 yilga"
                onPress={() => {
                  const base = f.contract_date && isDate(f.contract_date) ? f.contract_date : today;
                  const d = new Date(`${base}T00:00:00Z`);
                  d.setUTCFullYear(d.getUTCFullYear() + 1);
                  d.setUTCDate(d.getUTCDate() - 1);
                  set('contract_until')(d.toISOString().slice(0, 10));
                }}
              />
            </View>
            {F('payment_terms_days', 'To‘lov muddati (kun)', {
              keyboardType: 'number-pad',
              placeholder: 'Masalan: 30',
              hint: 'Tovar kelgandan keyin necha kunda to‘lanadi',
            })}
          </Card>

          {F('note', 'Izoh', { placeholder: 'Ixtiyoriy', multiline: true })}
        </ScrollView>
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            padding: space.lg,
            paddingBottom: insets.bottom + space.md,
            backgroundColor: c.bg,
            borderTopWidth: 1,
            borderTopColor: c.border,
          }}
        >
          <Button
            title="Saqlash"
            icon="checkmark"
            loading={save.isPending}
            disabled={!valid}
            onPress={() => save.mutate()}
          />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
