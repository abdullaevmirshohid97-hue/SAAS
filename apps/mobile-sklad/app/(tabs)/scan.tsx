import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { errorMessage } from '../../src/lib/api';
import { money, qty, unit } from '../../src/lib/format';
import { handoff, lookupCode, type Found } from '../../src/lib/lookup';
import { useSession } from '../../src/lib/session';
import { Badge, Button, Field, T, Touch } from '../../src/ui/kit';
import { openViewer, ProductImage } from '../../src/ui/media';
import { Scanner } from '../../src/ui/scanner';
import { Header, Screen } from '../../src/ui/screen';
import { Sheet } from '../../src/ui/sheet';
import { radius, shadow, space, useTheme } from '../../src/ui/theme';

type Result = { code: string; found: Found | null; error?: string };

/** Skaner: kod → tovar kartasi (katta surat, qoldiq, narx) → kirim / surat / ochish. */
export default function Scan() {
  const { c } = useTheme();
  const { can } = useSession();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [manual, setManual] = useState(false);
  const [code, setCode] = useState('');

  const handle = async (raw: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const found = await lookupCode(raw);
      void Haptics.notificationAsync(
        found ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
      );
      setRes({ code: raw, found });
    } catch (e) {
      setRes({ code: raw, found: null, error: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const f = res?.found;
  const p = f?.product;
  const avail = Number(p?.available ?? p?.stock ?? 0);

  return (
    <Screen>
      <Header
        title="Skaner"
        subtitle="Shtrix-kod, QR yoki DataMatrix"
        right={
          <Touch
            onPress={() => setManual(true)}
            style={{ padding: 10 }}
            accessibilityLabel="Kodni qo‘lda kiritish"
          >
            <Ionicons name="keypad-outline" size={24} color={c.text} />
          </Touch>
        }
      />
      <View
        style={{
          flex: 1,
          marginHorizontal: space.lg,
          marginBottom: space.lg,
          borderRadius: radius.xl,
          overflow: 'hidden',
        }}
      >
        <Scanner onCode={(x) => void handle(x)} paused={busy || !!res} />
      </View>

      {res && (
        <View
          style={{
            position: 'absolute',
            left: space.md,
            right: space.md,
            bottom: space.md,
            backgroundColor: c.elevated,
            borderRadius: radius.xl,
            padding: space.lg,
            gap: space.md,
            ...shadow(c, 3),
          }}
        >
          {p ? (
            <>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <ProductImage
                  image={p.image}
                  size={112}
                  r={16}
                  onPress={p.image ? () => openViewer([{ ref: p.image }], 0, p.name) : undefined}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <T v="heading" numberOfLines={3}>
                    {p.name}
                  </T>
                  <T v="caption" muted>
                    {res.code}
                    {f?.unit
                      ? ` · ${f.unit.name} (${qty(f.unit.factor)} ${unit(p.base_unit)})`
                      : ''}
                  </T>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    <Badge
                      label={`${qty(avail)} ${unit(p.base_unit)}`}
                      tone={avail > 0 ? 'success' : 'danger'}
                      icon="layers-outline"
                    />
                    <Badge label={`${money(p.sale_price)} so‘m`} tone="neutral" />
                    {f?.offline && (
                      <Badge label="oflayn" tone="warning" icon="cloud-offline-outline" />
                    )}
                  </View>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                {can('docs.receipt') && (
                  <Button
                    title="Kirimga"
                    icon="arrow-down-circle-outline"
                    variant="success"
                    size="md"
                    style={{ flex: 1 }}
                    onPress={() => {
                      handoff(f!);
                      setRes(null);
                      router.push({ pathname: '/doc/new', params: { type: 'receipt' } });
                    }}
                  />
                )}
                <Button
                  title="Ochish"
                  variant="secondary"
                  size="md"
                  style={{ flex: 1 }}
                  onPress={() => router.push(`/product/${p.id}`)}
                />
              </View>
              {!p.image && can('products.photo') && (
                <Button
                  title="Surat qo‘shish"
                  icon="camera-outline"
                  variant="ghost"
                  size="md"
                  onPress={() =>
                    router.push({ pathname: `/product/${p.id}`, params: { photo: '1' } })
                  }
                />
              )}
            </>
          ) : (
            <View style={{ gap: space.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    backgroundColor: c.warningSoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="help" size={26} color={c.warning} />
                </View>
                <View style={{ flex: 1 }}>
                  <T v="heading">{res.error ? 'Xato' : 'Topilmadi'}</T>
                  <T v="caption" muted selectable>
                    {res.error ?? res.code}
                  </T>
                </View>
              </View>
              {!res.error && can('products.manage') && (
                <Button
                  title="Yangi mahsulot (shu kod bilan)"
                  icon="add-circle-outline"
                  size="md"
                  onPress={() =>
                    router.push({ pathname: '/product/edit', params: { barcode: res.code } })
                  }
                />
              )}
            </View>
          )}
          <Button
            title="Keyingisini skanerlash"
            icon="scan-outline"
            variant="ghost"
            size="md"
            onPress={() => setRes(null)}
          />
        </View>
      )}

      <Sheet open={manual} onClose={() => setManual(false)} title="Kodni kiritish">
        <View style={{ padding: space.lg, gap: space.lg }}>
          <Field
            value={code}
            onChangeText={setCode}
            placeholder="Shtrix-kod yoki SKU"
            autoFocus
            autoCapitalize="characters"
            keyboardType="default"
            returnKeyType="search"
            onSubmitEditing={() => code.trim() && (setManual(false), void handle(code.trim()))}
          />
          <Button
            title="Qidirish"
            disabled={!code.trim()}
            onPress={() => {
              setManual(false);
              void handle(code.trim());
            }}
          />
        </View>
      </Sheet>
    </Screen>
  );
}
