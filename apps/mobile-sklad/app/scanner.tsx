import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '../src/lib/api';
import { emitScan, lookupCode } from '../src/lib/lookup';
import { useSession } from '../src/lib/session';
import { Button, T, Touch } from '../src/ui/kit';
import { Scanner } from '../src/ui/scanner';
import { radius, useTheme } from '../src/ui/theme';
import { useToast } from '../src/ui/toast';

/**
 * Modal skaner. mode=return — kodni chaqirgan ekranga qaytaradi (masalan, mahsulot
 * shtrix-kodi maydoni); mode=search — mahsulotni topib, uning sahifasini ochadi.
 */
export default function ScannerModal() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { can } = useSession();
  const { mode = 'return' } = useLocalSearchParams<{ mode?: string }>();
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<string | null>(null);

  const onCode = async (code: string) => {
    if (mode === 'return') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      emitScan(code);
      router.back();
      return;
    }
    setBusy(true);
    try {
      const f = await lookupCode(code);
      if (f) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        router.replace(`/product/${f.product.id}`);
      } else {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setMissing(code);
      }
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <Scanner
        onCode={(x) => void onCode(x)}
        paused={busy || !!missing}
        hint={mode === 'return' ? 'Mahsulot shtrix-kodini skanerlang' : 'Qidirish uchun skanerlang'}
      />
      <Touch
        onPress={() => router.back()}
        accessibilityLabel="Yopish"
        style={{
          position: 'absolute',
          top: insets.top + 8,
          left: 12,
          width: 44,
          height: 44,
          borderRadius: 22,
          backgroundColor: 'rgba(0,0,0,0.45)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="close" size={24} color="#fff" />
      </Touch>
      {missing && (
        <View
          style={{
            position: 'absolute',
            left: 12,
            right: 12,
            bottom: insets.bottom + 12,
            backgroundColor: c.elevated,
            borderRadius: radius.xl,
            padding: 18,
            gap: 12,
          }}
        >
          <T v="heading">Topilmadi</T>
          <T muted selectable>
            {missing}
          </T>
          {can('products.manage') && (
            <Button
              title="Yangi mahsulot (shu kod bilan)"
              icon="add-circle-outline"
              onPress={() =>
                router.replace({ pathname: '/product/edit', params: { barcode: missing } })
              }
            />
          )}
          <Button title="Qayta skanerlash" variant="secondary" onPress={() => setMissing(null)} />
        </View>
      )}
    </View>
  );
}
