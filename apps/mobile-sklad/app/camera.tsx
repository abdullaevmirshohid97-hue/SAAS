import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { cameraRequest, finishCamera, type Shot } from '../src/lib/photos';
import { Button, T, Touch } from '../src/ui/kit';

/**
 * Tovar suratini olish: ketma-ket bir nechta kadr (old tomoni, qadoq, yorliq),
 * pastda kichik nusxalar, "Tayyor" — natija chaqirgan ekranga qaytadi.
 */
export default function Camera() {
  const insets = useSafeAreaInsets();
  const [perm, request] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const done = useRef(false);
  const req = cameraRequest();

  // Ekran yopilsa (orqaga) — natija bo'sh ro'yxat bilan qaytadi, kutish osilib qolmaydi.
  useEffect(
    () => () => {
      if (!done.current) finishCamera([]);
    },
    [],
  );

  const close = (result: Shot[]) => {
    done.current = true;
    finishCamera(result);
    router.back();
  };

  const snap = async () => {
    if (!cam.current || busy || shots.length >= req.max) return;
    setBusy(true);
    try {
      const p = await cam.current.takePictureAsync({
        quality: 0.9,
        exif: false,
        skipProcessing: false,
      });
      if (p) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        const next = [...shots, { uri: p.uri, width: p.width, height: p.height }];
        setShots(next);
        if (next.length >= req.max) close(next);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!perm) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!perm.granted) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#000',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          gap: 14,
        }}
      >
        <Ionicons name="camera-outline" size={48} color="#fff" />
        <T v="heading" color="#fff" center>
          Kamera ruxsati kerak
        </T>
        {perm.canAskAgain ? (
          <Button title="Ruxsat berish" onPress={() => void request()} />
        ) : (
          <Button
            title="Sozlamalarni ochish"
            variant="secondary"
            onPress={() => void Linking.openSettings()}
          />
        )}
        <Button title="Bekor qilish" variant="ghost" onPress={() => close([])} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        ref={cam}
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        mode="picture"
        onCameraReady={() => setReady(true)}
      />
      {/* Kadr chegarasi — tovarni markazga olish uchun */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
      >
        <View
          style={{
            width: '82%',
            aspectRatio: 1,
            borderRadius: 24,
            borderWidth: 2,
            borderColor: 'rgba(255,255,255,0.55)',
          }}
        />
      </View>

      <View
        style={{
          position: 'absolute',
          top: insets.top + 8,
          left: 12,
          right: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Touch onPress={() => close([])} accessibilityLabel="Yopish" style={styles.round}>
          <Ionicons name="close" size={24} color="#fff" />
        </Touch>
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.45)',
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        >
          <T v="caption" color="#fff" numberOfLines={1}>
            {req.title} · {shots.length}/{req.max}
          </T>
          {!!req.hint && (
            <T v="micro" color="rgba(255,255,255,0.85)" numberOfLines={2}>
              {req.hint}
            </T>
          )}
        </View>
        <Touch
          onPress={() => setTorch((t) => !t)}
          accessibilityLabel="Chiroq"
          style={[styles.round, torch && { backgroundColor: '#FACC15' }]}
        >
          <Ionicons
            name={torch ? 'flashlight' : 'flashlight-outline'}
            size={22}
            color={torch ? '#111' : '#fff'}
          />
        </Touch>
      </View>

      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          paddingBottom: insets.bottom + 18,
          paddingTop: 14,
          backgroundColor: 'rgba(0,0,0,0.45)',
          gap: 14,
        }}
      >
        {shots.length > 0 && (
          <ScrollView
            horizontal
            contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}
            showsHorizontalScrollIndicator={false}
          >
            {shots.map((s, i) => (
              <View key={s.uri}>
                <Image
                  source={{ uri: s.uri }}
                  style={{
                    width: 58,
                    height: 58,
                    borderRadius: 10,
                    borderWidth: 2,
                    borderColor: '#fff',
                  }}
                  contentFit="cover"
                />
                <Touch
                  onPress={() => setShots((x) => x.filter((_, j) => j !== i))}
                  accessibilityLabel="Olib tashlash"
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: '#DC2626',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="close" size={14} color="#fff" />
                </Touch>
              </View>
            ))}
          </ScrollView>
        )}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 28,
          }}
        >
          <View style={{ width: 96 }} />
          <Touch
            onPress={() => void snap()}
            disabled={!ready || busy}
            accessibilityLabel="Suratga olish"
            style={{
              width: 78,
              height: 78,
              borderRadius: 39,
              borderWidth: 5,
              borderColor: '#fff',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' }} />
            )}
          </Touch>
          <View style={{ width: 96, alignItems: 'flex-end' }}>
            {shots.length > 0 && (
              <Touch
                onPress={() => close(shots)}
                accessibilityLabel="Tayyor"
                style={{
                  backgroundColor: '#10B981',
                  borderRadius: 22,
                  paddingHorizontal: 16,
                  height: 44,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Ionicons name="checkmark" size={20} color="#fff" />
                <T v="bodyStrong" color="#fff">
                  {shots.length}
                </T>
              </Touch>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
