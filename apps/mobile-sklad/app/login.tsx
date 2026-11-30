import Ionicons from '@expo/vector-icons/Ionicons';
import * as Application from 'expo-application';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { isDefaultServer, serverConfig } from '../src/config';
import { useSession } from '../src/lib/session';
import { BrandGradient } from '../src/ui/gradient';
import { Button, Field, T } from '../src/ui/kit';
import { Screen } from '../src/ui/screen';
import { radius, space, useTheme } from '../src/ui/theme';
import { useToast } from '../src/ui/toast';

export default function Login() {
  const { c } = useTheme();
  const toast = useToast();
  const { signInWithPassword, signInWithGoogle } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'pw' | 'google' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    if (!email.trim() || !password) return setErr('Email va parolni kiriting');
    setErr(null);
    setBusy('pw');
    try {
      await signInWithPassword(email, password);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const google = async () => {
    setErr(null);
    setBusy('google');
    try {
      await signInWithGoogle();
    } catch (e) {
      toast.show((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: space.xxl, justifyContent: 'center' }}
          keyboardShouldPersistTaps="handled"
        >
          <BrandGradient
            style={{ borderRadius: radius.xl, padding: space.xxl, marginBottom: space.xxl }}
          >
            {/* Logotip — uzoq bosilsa server sozlamasi (lokal sinov / o'z serveri). */}
            <Pressable onLongPress={() => router.push('/server')} delayLongPress={900}>
              <Image
                source={require('../assets/logo-mark.png')}
                style={{ width: 64, height: 64 }}
                contentFit="contain"
              />
            </Pressable>
            <T v="display" color="#fff" style={{ marginTop: space.lg }}>
              CLARY Sklad
            </T>
            <T v="body" color="rgba(255,255,255,0.82)" style={{ marginTop: 6 }}>
              Ombor, kirim va tovar suratlari — cho‘ntagingizda. Internet bo‘lmasa ham ishlaydi.
            </T>
          </BrandGradient>

          <View style={{ gap: space.lg }}>
            <Field
              label="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="siz@kompaniya.uz"
              returnKeyType="next"
            />
            <Field
              label="Parol"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!show}
              autoComplete="password"
              placeholder="••••••••"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              error={err}
              right={
                <Pressable onPress={() => setShow((s) => !s)} hitSlop={10}>
                  <Ionicons
                    name={show ? 'eye-off-outline' : 'eye-outline'}
                    size={22}
                    color={c.textMuted}
                  />
                </Pressable>
              }
            />
            <Button
              title="Kirish"
              onPress={() => void submit()}
              loading={busy === 'pw'}
              disabled={!!busy}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
              <T v="caption" faint>
                yoki
              </T>
              <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
            </View>
            <Button
              title="Google orqali kirish"
              icon="logo-google"
              variant="secondary"
              onPress={() => void google()}
              loading={busy === 'google'}
              disabled={!!busy}
            />
          </View>

          <View style={{ marginTop: space.xxxl, alignItems: 'center', gap: 4 }}>
            {!isDefaultServer() && (
              <T v="caption" color={c.warning}>
                Server: {serverConfig().apiUrl}
              </T>
            )}
            <T v="caption" faint>
              Versiya {Application.nativeApplicationVersion ?? '1.0.0'} · CLARY
            </T>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
