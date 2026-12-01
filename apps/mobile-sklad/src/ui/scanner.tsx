import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, AppState, Linking, StyleSheet, View } from 'react-native';

import { Button, Field, T, Touch } from './kit';
import { Sheet } from './sheet';
import { radius, useTheme } from './theme';

// =============================================================================
// Kamera skaneri: EAN/UPC/Code128/ITF/QR/DataMatrix (GS1, markirovka).
// Bir kod ketma-ket o'qilsa 1.5 s ichida takrorlanmaydi; ekran fokusda
// bo'lmasa yoki ilova fonda bo'lsa kamera o'chadi (batareya).
// =============================================================================

const TYPES = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
  'code93',
  'itf14',
  'codabar',
  'qr',
  'datamatrix',
  'pdf417',
] as const;

export function Scanner({
  onCode,
  paused,
  height,
  hint = 'Shtrix-kodni ramkaga to‘g‘rilang',
}: {
  onCode: (code: string) => void;
  paused?: boolean;
  /** Berilmasa — butun joyni egallaydi. */
  height?: number;
  hint?: string;
}) {
  const { c } = useTheme();
  const [perm, request] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  // Kod o'qilmasa (yirtilgan yorliq) yoki skaner-qurolsiz — qo'lda kiritish/joylash.
  const [manual, setManual] = useState(false);
  const [typed, setTyped] = useState('');
  const [appActive, setAppActive] = useState(true);
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  const last = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const flash = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const s = AppState.addEventListener('change', (st) => setAppActive(st === 'active'));
    return () => s.remove();
  }, []);

  const onScan = (r: BarcodeScanningResult) => {
    const code = (r.data ?? '').trim();
    if (!code || paused || manual) return;
    const now = Date.now();
    if (code === last.current.code && now - last.current.at < 1500) return;
    last.current = { code, at: now };
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 380, useNativeDriver: true }).start();
    onCode(code);
  };

  const box = height ? { height } : { flex: 1 };
  if (!perm) return <View style={[box, { backgroundColor: '#000' }]} />;
  if (!perm.granted) {
    return (
      <View
        style={[
          box,
          {
            backgroundColor: c.surfaceAlt,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            gap: 12,
          },
        ]}
      >
        <Ionicons name="camera-outline" size={40} color={c.textMuted} />
        <T v="bodyStrong" center>
          Kamera ruxsati kerak
        </T>
        <T v="caption" muted center>
          Shtrix-kod o‘qish va tovarni suratga olish uchun
        </T>
        {perm.canAskAgain ? (
          <Button title="Ruxsat berish" size="md" onPress={() => void request()} />
        ) : (
          <Button
            title="Sozlamalarni ochish"
            size="md"
            variant="secondary"
            onPress={() => void Linking.openSettings()}
          />
        )}
      </View>
    );
  }
  const live = focused && appActive;
  return (
    <View style={[box, { backgroundColor: '#000', overflow: 'hidden' }]}>
      {live && (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: [...TYPES] }}
          onBarcodeScanned={paused || manual ? undefined : onScan}
        />
      )}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
      >
        <View
          style={{
            width: '74%',
            height: height ? Math.min(height * 0.55, 150) : 190,
            borderRadius: radius.lg,
            borderWidth: 2.5,
            borderColor: 'rgba(255,255,255,0.9)',
          }}
        />
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: c.accent,
              opacity: flash.interpolate({ inputRange: [0, 1], outputRange: [0, 0.28] }),
            },
          ]}
        />
      </View>
      <View
        style={{
          position: 'absolute',
          left: 12,
          right: 12,
          bottom: 10,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            borderRadius: 10,
            paddingHorizontal: 10,
            paddingVertical: 6,
            marginRight: 10,
          }}
        >
          <T v="caption" color="#fff" numberOfLines={1}>
            {paused ? 'Pauza' : hint}
          </T>
        </View>
        <Touch
          haptic
          onPress={() => setManual(true)}
          accessibilityLabel="Kodni qo‘lda kiritish"
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.45)',
            marginRight: 8,
          }}
        >
          <Ionicons name="keypad-outline" size={19} color="#fff" />
        </Touch>
        <Touch
          haptic
          onPress={() => setTorch((t) => !t)}
          accessibilityLabel="Chiroq"
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: torch ? '#FACC15' : 'rgba(0,0,0,0.45)',
          }}
        >
          <Ionicons
            name={torch ? 'flashlight' : 'flashlight-outline'}
            size={20}
            color={torch ? '#111' : '#fff'}
          />
        </Touch>
      </View>
      <Sheet open={manual} onClose={() => setManual(false)} title="Kodni kiritish">
        <View style={{ padding: 16, gap: 12 }}>
          <Field
            value={typed}
            onChangeText={setTyped}
            placeholder="Shtrix-kod, SKU yoki markirovka kodi"
            autoCapitalize="characters"
            autoFocus
            onSubmitEditing={() => {
              if (typed.trim()) onCode(typed.trim());
              setTyped('');
              setManual(false);
            }}
          />
          <Button
            title="Qo‘shish"
            icon="checkmark"
            disabled={!typed.trim()}
            onPress={() => {
              onCode(typed.trim());
              setTyped('');
              setManual(false);
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}
