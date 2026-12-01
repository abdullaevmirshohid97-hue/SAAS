import { useEffect, useRef, useState } from 'react';
import { View, Text, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from '../src/lib/supabase';
import { OAUTH_MODE_KEY, parseAuthCallback, type OAuthMode } from '../src/lib/google-auth';
import { usePatientAuth } from '../src/providers/patient-auth-provider';

// =============================================================================
// clary://auth-callback#access_token=…  — Google'dan qaytish (UX reja 6-4).
// Rejim (bemor / xodim) Google oynasi ochilishidan oldin saqlangan.
// =============================================================================

export default function AuthCallback() {
  const router = useRouter();
  const url = Linking.useURL();
  const { completeGoogle } = usePatientAuth();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('Kirilmoqda…');
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    void (async () => {
      const raw = url ?? (await Linking.getInitialURL());
      const tokens = parseAuthCallback(raw);
      if (!tokens) {
        if (raw) setError('Google javobida kirish ma’lumoti yo‘q. Qaytadan urinib ko‘ring.');
        return;
      }
      done.current = true;
      const mode = ((await AsyncStorage.getItem(OAUTH_MODE_KEY)) as OAuthMode | null) ?? 'patient';
      await AsyncStorage.removeItem(OAUTH_MODE_KEY);
      try {
        if (mode === 'staff') {
          const { error: e } = await supabase.auth.setSession(tokens);
          if (e) throw e;
          router.replace('/');
          return;
        }
        // Bemor: Supabase sessiyasi OCHILMAYDI — faqat portal tokeni.
        const r = await completeGoogle(tokens.access_token);
        setNote(
          r.claimed > 0
            ? 'Klinikadagi kartangiz ulandi'
            : 'Kirdingiz. Klinika kartasi ulanmagan bo‘lsa — qabulxonaga Gmail manzilingizni ayting.',
        );
        router.replace('/(patient)/history' as never);
      } catch (e) {
        setError((e as Error).message || 'Kirishda xato');
      }
    })();
  }, [url, completeGoogle, router]);

  return (
    <View className="flex-1 items-center justify-center bg-white px-8 dark:bg-black">
      {error ? (
        <>
          <Text className="text-center text-base text-red-600">{error}</Text>
          <TouchableOpacity
            className="mt-6 h-12 items-center justify-center rounded-lg bg-blue-600 px-6"
            onPress={() => router.replace('/')}
          >
            <Text className="font-semibold text-white">Bosh sahifaga</Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <ActivityIndicator color="#2563EB" />
          <Text className="mt-3 text-center text-gray-500">{note}</Text>
        </>
      )}
    </View>
  );
}
