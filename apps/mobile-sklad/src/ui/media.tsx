import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ActivityIndicator, View, type StyleProp, type ViewStyle } from 'react-native';

import { useMediaUri } from '../lib/media-store';
import type { MediaRef } from '../lib/types';
import { Touch } from './kit';
import { useTheme } from './theme';

// =============================================================================
// Suratlar: ro'yxatdagi kichik rasm (telefon xotirasidan — oflayn ham), to'liq
// ekranda ko'rish, hali yuborilmagan (navbatdagi) lokal surat.
// =============================================================================

export type ViewerItem = { ref?: MediaRef | null; local?: string | null; note?: string | null };
let viewerState: { items: ViewerItem[]; index: number; title?: string } = { items: [], index: 0 };

export function openViewer(items: ViewerItem[], index = 0, title?: string) {
  viewerState = { items, index, title };
  router.push('/viewer');
}
export const viewerData = () => viewerState;

export function ProductImage({
  image,
  size = 56,
  r = 12,
  onPress,
  style,
  which = 'thumb',
  local,
}: {
  image?: MediaRef | null;
  size?: number | 'fill';
  r?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  which?: 'thumb' | 'full';
  /** Navbatdagi (hali serverga ketmagan) surat — lokal fayl. */
  local?: string | null;
}) {
  const { c } = useTheme();
  const { uri, loading } = useMediaUri(local ? null : image, which);
  const src = local ?? uri;
  const box: ViewStyle =
    size === 'fill'
      ? { width: '100%', height: '100%', borderRadius: r }
      : { width: size, height: size, borderRadius: r };
  const iconSize = size === 'fill' ? 48 : Math.max(18, size * 0.42);
  const content = (
    <View
      style={[
        box,
        {
          overflow: 'hidden',
          backgroundColor: c.surfaceAlt,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      {src ? (
        <Image
          source={{ uri: src }}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
          transition={160}
          recyclingKey={src}
        />
      ) : loading ? (
        <ActivityIndicator size="small" color={c.textFaint} />
      ) : (
        <Ionicons name="cube-outline" size={iconSize} color={c.textFaint} />
      )}
    </View>
  );
  if (!onPress) return content;
  return (
    <Touch onPress={onPress} accessibilityLabel="Suratni kattalashtirish">
      {content}
    </Touch>
  );
}

/** Katta ko'rinish: avval kichik nusxa (darhol, keshdan), so'ng asosiy surat. */
export function FullImage({ item }: { item: ViewerItem }) {
  const { c } = useTheme();
  const thumb = useMediaUri(item.local ? null : item.ref, 'thumb');
  const full = useMediaUri(item.local ? null : item.ref, 'full');
  const src = item.local ?? full.uri ?? thumb.uri;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      {src ? (
        <Image
          source={{ uri: src }}
          style={{ width: '100%', height: '100%' }}
          contentFit="contain"
          transition={120}
        />
      ) : (
        <ActivityIndicator color={c.onPrimary} size="large" />
      )}
      {!item.local && !full.uri && full.loading && thumb.uri && (
        <View
          style={{
            position: 'absolute',
            bottom: 24,
            flexDirection: 'row',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <ActivityIndicator color="#fff" size="small" />
        </View>
      )}
    </View>
  );
}
