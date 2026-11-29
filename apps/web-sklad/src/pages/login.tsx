import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, Card, CardContent, Input } from '@clary/ui-web';

import { supabase } from '../lib/api';
import { isTauri, tauriInvoke } from '../lib/device';

/**
 * CLARY akkaunti bilan kirish (email + parol yoki Google).
 * Desktop ilovada Google tizim brauzerida ochiladi (Google ichki oynada kirishni
 * bloklaydi) → /desktop-auth.html → clary-sklad:// → ilova shu sahifaga
 * #access_token bilan qaytadi va supabase sessiyani o'zi o'rnatadi.
 */
export function LoginPage() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_e, s) => {
      if (s) nav('/', { replace: true });
    });
    void supabase.auth.getSession().then(({ data: d }) => {
      if (d.session) nav('/', { replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [nav]);

  async function login(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) {
      toast.error('Email yoki parol noto‘g‘ri');
      return;
    }
    nav('/', { replace: true });
  }

  async function google() {
    if (isTauri()) {
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/desktop-auth.html`,
          skipBrowserRedirect: true,
        },
      });
      if (error || !data.url) {
        toast.error('Google kirishi boshlanmadi');
        return;
      }
      try {
        await tauriInvoke('open_external', { url: data.url });
        setWaiting(true);
      } catch (e) {
        toast.error(`Brauzer ochilmadi: ${(e as Error).message ?? e}`);
      }
      return;
    }
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardContent className="space-y-4 p-6">
          <div>
            <h1 className="text-primary text-2xl font-bold">CLARY Sklad</h1>
            <p className="text-muted-foreground text-sm">Ombor, savdo va kassa tizimiga kirish</p>
          </div>
          <form className="space-y-3" onSubmit={(e) => void login(e)}>
            <Input
              type="email"
              placeholder="Email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Input
              type="password"
              placeholder="Parol"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Button type="submit" className="w-full" disabled={busy || !email || !password}>
              {busy ? 'Kirilmoqda…' : 'Kirish'}
            </Button>
          </form>
          <Button variant="outline" className="w-full" onClick={() => void google()}>
            Google orqali kirish
          </Button>
          {waiting && (
            <p className="text-muted-foreground text-center text-xs">
              Brauzerda Google bilan kiring — tugagach ilova o‘zi ochiladi.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
