import Ionicons from '@expo/vector-icons/Ionicons';
import { Alert, FlatList, View } from 'react-native';

import { ago, DOC, money } from '../src/lib/format';
import { useOnline } from '../src/lib/net';
import { kickOutbox, removeJob, retryJob, useOutbox, type Job } from '../src/lib/outbox';
import { useSession } from '../src/lib/session';
import type { DocType } from '../src/lib/types';
import { Badge, Button, Empty, T, Touch } from '../src/ui/kit';
import { ProductImage } from '../src/ui/media';
import { Header, Screen } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';

/** Yuborish navbati: telefonda saqlangan, serverga hali yetmagan surat va hujjatlar. */
export default function Outbox() {
  const { c } = useTheme();
  const online = useOnline();
  const { tenant } = useSession();
  const jobs = useOutbox();
  const mine = jobs.filter((j) => j.tenant === tenant?.slug);
  const other = jobs.length - mine.length;

  return (
    <Screen>
      <Header
        title="Yuborish navbati"
        subtitle={
          online
            ? mine.length
              ? 'Internet bor — yuborilmoqda'
              : 'Hammasi yuborilgan'
            : 'Oflayn — internet kelganda yuboriladi'
        }
        back
        right={
          mine.length && online ? (
            <Button
              title="Hozir"
              size="md"
              variant="ghost"
              icon="refresh"
              onPress={() => kickOutbox(0)}
            />
          ) : undefined
        }
      />
      <FlatList
        data={mine}
        keyExtractor={(j) => j.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: 40 }}
        ListEmptyComponent={
          <Empty
            icon="checkmark-done-circle-outline"
            title="Navbat bo‘sh"
            text="Barcha surat va hujjatlar serverga yetib borgan."
          />
        }
        ListFooterComponent={
          other > 0 ? (
            <T v="caption" muted center style={{ marginTop: space.lg }}>
              Boshqa kompaniyalarda yana {other} ta element bor — o‘sha kompaniyaga kirganda
              yuboriladi.
            </T>
          ) : null
        }
        renderItem={({ item }) => <JobRow j={item} />}
      />
    </Screen>
  );
}

function JobRow({ j }: { j: Job }) {
  const { c } = useTheme();
  const failed = j.status === 'failed';
  const title =
    j.kind === 'document'
      ? j.summary.title
      : j.target.type === 'product'
        ? `Surat · ${j.target.label}`
        : `Ilova · ${j.target.label}`;
  const sub =
    j.kind === 'document'
      ? `${j.summary.lines} qator · ${money(j.summary.total)} so‘m · ${ago(j.createdAt)}`
      : `${ago(j.createdAt)}${j.attempts ? ` · ${j.attempts} urinish` : ''}`;
  return (
    <View
      style={{
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        borderWidth: 1.5,
        borderColor: failed ? c.danger : c.border,
        padding: space.md,
        gap: space.sm,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        {j.kind === 'photo' ? (
          <ProductImage local={j.thumb} size={52} r={10} />
        ) : (
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: 10,
              backgroundColor: c.primarySoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons
              name={DOC[j.summary.doc_type as DocType]?.icon ?? 'document'}
              size={26}
              color={c.primary}
            />
          </View>
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong" numberOfLines={1}>
            {title}
          </T>
          <T v="caption" muted numberOfLines={1}>
            {sub}
          </T>
          {j.kind === 'document' && j.photos.length > 0 && (
            <Badge label={`${j.photos.length} ta ilova`} icon="attach" />
          )}
        </View>
        <Badge label={failed ? 'Xato' : 'Kutmoqda'} tone={failed ? 'danger' : 'warning'} />
      </View>
      {!!j.error && (
        <T v="caption" color={failed ? c.danger : c.textMuted}>
          {j.error}
        </T>
      )}
      {failed && (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button
            title="O‘chirish"
            variant="danger"
            size="md"
            style={{ flex: 1 }}
            onPress={() =>
              Alert.alert(
                'Navbatdan o‘chirish',
                'Bu element serverga yuborilmaydi va telefondan o‘chadi.',
                [
                  { text: 'Bekor', style: 'cancel' },
                  { text: 'O‘chirish', style: 'destructive', onPress: () => void removeJob(j.id) },
                ],
              )
            }
          />
          {j.kind === 'document' && j.errorCode === 'DUPLICATE_INVOICE' ? (
            <Button
              title="Baribir yuborish"
              size="md"
              style={{ flex: 1.3 }}
              onPress={() => void retryJob(j.id, { confirm_duplicate: true })}
            />
          ) : (
            <Button
              title="Qayta urinish"
              size="md"
              style={{ flex: 1.3 }}
              onPress={() => void retryJob(j.id)}
            />
          )}
        </View>
      )}
      {!failed && (
        <Touch onPress={() => kickOutbox(0)} style={{ alignSelf: 'flex-start' }}>
          <T v="caption" color={c.primary}>
            Hozir yuborishga urinish
          </T>
        </Touch>
      )}
    </View>
  );
}
