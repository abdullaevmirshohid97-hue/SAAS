import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, Card, CardContent, Input } from '@clary/ui-web';

import { supabase } from '../lib/api';

/** CLARY akkaunti bilan kirish (email + parol yoki Google). */
export function LoginPage() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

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
            <p className="text-muted-foreground text-sm">
              Ombor tizimiga kirish ({window.location.hostname})
            </p>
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
        </CardContent>
      </Card>
    </div>
  );
}
