import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { router, Stack, useRootNavigationState, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { APP_SCHEME } from '../src/config';
import { isNetworkError } from '../src/lib/api';
import { patchLocalProduct } from '../src/lib/catalog';
import { setOutboxHooks } from '../src/lib/outbox';
import { SessionProvider, useSession } from '../src/lib/session';
import { ThemeProvider, useTheme } from '../src/ui/theme';
import { ToastProvider, useToast } from '../src/ui/toast';

void SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (n, e) => !isNetworkError(e) && n < 1,
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <ToastProvider>
              <Gate />
            </ToastProvider>
          </SessionProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const AUTH_CB = `${APP_SCHEME}://auth-callback`;

function Gate() {
  const { status, completeOAuth } = useSession();
  const { c, dark } = useTheme();
  const toast = useToast();
  const segments = useSegments() as string[];
  const navReady = !!useRootNavigationState()?.key;

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(c.bg);
  }, [c.bg]);

  useEffect(() => {
    if (status !== 'booting') void SplashScreen.hideAsync();
  }, [status]);

  // Google kirishi: brauzer → sklad.clary.uz/desktop-auth.html → clary-sklad://auth-callback#tokenlar
  useEffect(() => {
    const handle = (url: string | null) => {
      if (url?.startsWith(AUTH_CB)) void completeOAuth(url);
    };
    void Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, [completeOAuth]);

  // Navbat natijalari: surat/hujjat serverga yetib bordi → ro'yxatlar yangilanadi.
  useEffect(() => {
    setOutboxHooks({
      onPhotoSynced: (job, media) => {
        if (job.target.type === 'product') {
          void queryClient.invalidateQueries({ queryKey: ['product'] });
          void queryClient.invalidateQueries({ queryKey: ['products'] });
          void queryClient.invalidateQueries({ queryKey: ['stock'] });
          if (media?.is_primary) patchLocalProduct(job.target.id, { image: media });
        } else void queryClient.invalidateQueries({ queryKey: ['doc'] });
      },
      onDocSynced: (job, doc) => {
        toast.show(
          `${doc.number} ${doc.status === 'posted' ? 'o‘tkazildi' : 'saqlandi'} (navbatdan)`,
          'success',
        );
        for (const k of ['docs', 'doc', 'dashboard', 'stock', 'products'])
          void queryClient.invalidateQueries({ queryKey: [k] });
      },
      onFailed: (job) => toast.show(`Yuborilmadi: ${job.error ?? 'xato'}`, 'error'),
    });
  }, [toast]);

  // Holatga qarab yo'naltirish (faqat noto'g'ri joyda turgan bo'lsa).
  useEffect(() => {
    if (!navReady) return; // navigator hali o'rnatilmagan — keyingi renderda
    const first = segments[0];
    if (status === 'booting' || status === 'loading' || status === 'error') {
      if (first !== undefined && first !== 'server') router.replace('/');
      return;
    }
    if (status === 'signedOut') {
      if (first !== 'login' && first !== 'server') router.replace('/login');
      return;
    }
    if (status === 'noTenant') {
      if (first !== 'companies') router.replace('/companies');
      return;
    }
    if (first === undefined || first === 'login' || first === 'companies')
      router.replace('/(tabs)');
  }, [status, segments, navReady]);

  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.bg },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ animation: 'fade' }} />
        <Stack.Screen name="login" options={{ animation: 'fade' }} />
        <Stack.Screen name="companies" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen
          name="camera"
          options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
        />
        <Stack.Screen
          name="viewer"
          options={{ presentation: 'fullScreenModal', animation: 'fade' }}
        />
        <Stack.Screen
          name="scanner"
          options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
        />
      </Stack>
    </>
  );
}
