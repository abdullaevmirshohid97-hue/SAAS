import { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';

import { patientApi } from '../../src/lib/api';

// =============================================================================
// "MENING KLINIKAM" (UX reja 6-6): qabulxona Gmail bilan ulagan karta(lar):
// tashrif kunlari, qaysi xizmat va shifokor, cheklar (QR chek havolasi),
// to'lovlar va qarz/depozit, statsionar. Tahlil va retseptlar — "Sog'lig'im".
// =============================================================================

type History = {
  patients: Array<{
    id: string;
    full_name: string;
    linked: boolean;
    clinic: { name: string; slug: string; phone: string | null; address: string | null } | null;
    balance_uzs: number;
    summary: {
      visits: number;
      services: number;
      paid_uzs: number;
      refunded_uzs: number;
      stays: number;
      last_visit_at: string | null;
    };
    visits: Array<{
      id: string;
      at: string;
      status: string;
      service: string | null;
      doctor: string | null;
    }>;
    payments: Array<{
      id: string;
      at: string;
      kind: string;
      amount_uzs: number;
      method: string | null;
      doctor: string | null;
      services: string[];
      receipt_url: string | null;
    }>;
    stays: Array<{
      id: string;
      admitted_at: string;
      discharged_at: string | null;
      status: string;
      room: string | null;
    }>;
  }>;
};

const fmt = (n: number) => Math.round(n).toLocaleString('uz-UZ');
const fmtDay = (s: string | null) => {
  if (!s) return '—';
  try {
    return new Date(s).toLocaleDateString('uz-UZ', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return s.slice(0, 10);
  }
};
const METHOD: Record<string, string> = {
  cash: 'Naqd',
  card: 'Plastik',
  transfer: 'O‘tkazma',
  click: 'Click',
  payme: 'Payme',
  debt: 'Qarzga',
  mixed: 'Aralash',
};

type Section = 'visits' | 'payments' | 'stays';

export default function MyClinicScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [section, setSection] = useState<Section>('visits');
  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['patient', 'my-history'],
    queryFn: () => patientApi.get<History>('/api/v1/patient/my-history'),
  });

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-white dark:bg-black">
        <ActivityIndicator color="#2563EB" />
      </View>
    );
  }

  const list = data?.patients ?? [];

  return (
    <ScrollView
      className="flex-1 bg-gray-50 dark:bg-black"
      contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
    >
      <Text className="px-4 text-2xl font-bold dark:text-white">Mening klinikam</Text>
      <Text className="mt-1 px-4 text-sm text-gray-500">
        Tashriflar, cheklar va to‘lovlaringiz — klinika ma’lumoti bilan bir xil.
      </Text>

      {error ? (
        <Text className="mt-6 px-4 text-red-600">{(error as Error).message}</Text>
      ) : list.length === 0 ? (
        <View className="mx-4 mt-6 rounded-2xl bg-white p-5 dark:bg-gray-900">
          <Feather name="link" size={22} color="#2563EB" />
          <Text className="mt-2 font-semibold dark:text-white">Klinika kartasi hali ulanmagan</Text>
          <Text className="mt-1 text-sm text-gray-500">
            Klinika qabulxonasiga Gmail manzilingizni ayting — ular kartangizga yozib qo‘yadi. Shu
            Gmail bilan kirsangiz, tarixingiz shu yerda chiqadi.
          </Text>
        </View>
      ) : (
        list.map((p) => (
          <View key={p.id} className="mx-4 mt-4 rounded-2xl bg-white p-4 dark:bg-gray-900">
            <Text className="text-lg font-bold dark:text-white">{p.clinic?.name ?? 'Klinika'}</Text>
            <Text className="text-sm text-gray-500">
              {p.full_name}
              {p.summary.last_visit_at
                ? ` · oxirgi tashrif ${fmtDay(p.summary.last_visit_at)}`
                : ''}
            </Text>

            <View className="mt-3 flex-row flex-wrap gap-2">
              <View
                className={`rounded-xl px-3 py-2 ${p.balance_uzs < 0 ? 'bg-red-50' : 'bg-green-50'}`}
              >
                <Text className="text-xs text-gray-500">
                  {p.balance_uzs < 0 ? 'Qarzingiz' : 'Balans'}
                </Text>
                <Text
                  className={`text-base font-bold ${p.balance_uzs < 0 ? 'text-red-700' : 'text-green-700'}`}
                >
                  {fmt(Math.abs(p.balance_uzs))} so‘m
                </Text>
              </View>
              <View className="rounded-xl bg-gray-100 px-3 py-2 dark:bg-gray-800">
                <Text className="text-xs text-gray-500">Tashrif kunlari</Text>
                <Text className="text-base font-bold dark:text-white">{p.summary.visits}</Text>
              </View>
              <View className="rounded-xl bg-gray-100 px-3 py-2 dark:bg-gray-800">
                <Text className="text-xs text-gray-500">Xizmatlar</Text>
                <Text className="text-base font-bold dark:text-white">{p.summary.services}</Text>
              </View>
              <View className="rounded-xl bg-gray-100 px-3 py-2 dark:bg-gray-800">
                <Text className="text-xs text-gray-500">To‘langan</Text>
                <Text className="text-base font-bold dark:text-white">
                  {fmt(p.summary.paid_uzs)}
                </Text>
              </View>
            </View>

            <View className="mt-4 flex-row rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
              {(
                [
                  ['visits', 'Tashriflar'],
                  ['payments', 'Cheklar'],
                  ['stays', 'Statsionar'],
                ] as const
              ).map(([k, l]) => (
                <TouchableOpacity
                  key={k}
                  onPress={() => setSection(k)}
                  className={`flex-1 items-center rounded-md py-2 ${section === k ? 'bg-white dark:bg-gray-700' : ''}`}
                >
                  <Text
                    className={`text-sm font-medium ${section === k ? 'text-blue-600' : 'text-gray-500'}`}
                  >
                    {l}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {section === 'visits' &&
              (p.visits.length === 0 ? (
                <Text className="mt-3 text-sm text-gray-500">Tashrif yo‘q</Text>
              ) : (
                p.visits.slice(0, 40).map((v) => (
                  <View
                    key={v.id}
                    className="mt-3 border-b border-gray-100 pb-2 dark:border-gray-800"
                  >
                    <Text className="font-medium dark:text-white">{v.service ?? 'Qabul'}</Text>
                    <Text className="text-xs text-gray-500">
                      {fmtDay(v.at)}
                      {v.doctor ? ` · Dr. ${v.doctor}` : ''}
                    </Text>
                  </View>
                ))
              ))}

            {section === 'payments' &&
              (p.payments.length === 0 ? (
                <Text className="mt-3 text-sm text-gray-500">Chek yo‘q</Text>
              ) : (
                p.payments.slice(0, 40).map((t) => (
                  <View
                    key={t.id}
                    className="mt-3 flex-row items-start justify-between border-b border-gray-100 pb-2 dark:border-gray-800"
                  >
                    <View className="flex-1 pr-3">
                      <Text className="font-medium dark:text-white" numberOfLines={2}>
                        {t.kind === 'refund' ? 'Qaytarildi' : t.services.join(', ') || 'To‘lov'}
                      </Text>
                      <Text className="text-xs text-gray-500">
                        {fmtDay(t.at)} · {METHOD[t.method ?? ''] ?? t.method ?? ''}
                        {t.doctor ? ` · Dr. ${t.doctor}` : ''}
                      </Text>
                      {t.receipt_url && (
                        <TouchableOpacity onPress={() => void Linking.openURL(t.receipt_url!)}>
                          <Text className="mt-1 text-xs font-medium text-blue-600">
                            Chekni ochish
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    <Text
                      className={`font-semibold ${t.kind === 'refund' ? 'text-red-600' : 'dark:text-white'}`}
                    >
                      {t.kind === 'refund' ? '−' : ''}
                      {fmt(Math.abs(t.amount_uzs))}
                    </Text>
                  </View>
                ))
              ))}

            {section === 'stays' &&
              (p.stays.length === 0 ? (
                <Text className="mt-3 text-sm text-gray-500">Statsionarda yotmagansiz</Text>
              ) : (
                p.stays.map((s) => (
                  <View
                    key={s.id}
                    className="mt-3 border-b border-gray-100 pb-2 dark:border-gray-800"
                  >
                    <Text className="font-medium dark:text-white">
                      {s.room ? `Xona ${s.room}` : 'Statsionar'}
                    </Text>
                    <Text className="text-xs text-gray-500">
                      {fmtDay(s.admitted_at)} —{' '}
                      {s.discharged_at ? fmtDay(s.discharged_at) : 'hozir davolanmoqda'}
                    </Text>
                  </View>
                ))
              ))}

            <View className="mt-4 flex-row gap-2">
              <TouchableOpacity
                className="flex-1 items-center rounded-lg border border-gray-200 py-2.5 dark:border-gray-700"
                onPress={() => router.push('/(patient)/health')}
              >
                <Text className="text-sm font-medium text-blue-600">Tahlil va retseptlar</Text>
              </TouchableOpacity>
              {p.clinic?.slug ? (
                <TouchableOpacity
                  className="flex-1 items-center rounded-lg bg-blue-600 py-2.5"
                  onPress={() => router.push(`/(patient)/clinic/${p.clinic!.slug}`)}
                >
                  <Text className="text-sm font-semibold text-white">Navbat olish</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}
