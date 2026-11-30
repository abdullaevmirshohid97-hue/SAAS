import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { money, qty, unit } from '../lib/format';
import type { Product } from '../lib/types';
import { Badge, T, Touch } from './kit';
import { ProductImage } from './media';
import { radius, space, useTheme } from './theme';

export function ProductRow({
  p,
  onPress,
  right,
}: {
  p: Product;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const { c } = useTheme();
  const avail = Number(p.available ?? p.stock ?? 0);
  const low = p.min_qty != null && avail <= Number(p.min_qty);
  return (
    <Touch
      onPress={onPress ?? (() => router.push(`/product/${p.id}`))}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        padding: 10,
        borderWidth: 1,
        borderColor: c.border,
        opacity: p.is_active ? 1 : 0.55,
      }}
    >
      <ProductImage image={p.image} size={64} />
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong" numberOfLines={2}>
          {p.name}
        </T>
        <T v="caption" muted numberOfLines={1}>
          {p.barcode ?? p.sku}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
          <T v="num" color={c.text}>
            {money(p.sale_price)}
          </T>
          {!p.image && <Badge label="suratsiz" icon="camera-outline" />}
        </View>
      </View>
      {right ?? (
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <T v="title" color={avail <= 0 ? c.danger : low ? c.warning : c.text}>
            {qty(avail)}
          </T>
          <T v="caption" muted>
            {unit(p.base_unit)}
          </T>
        </View>
      )}
    </Touch>
  );
}
