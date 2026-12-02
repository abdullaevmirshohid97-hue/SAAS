import { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Menu as MenuIcon, Search, LogOut, Plug } from 'lucide-react';

import { useAuth } from '@/providers/auth-provider';

import {
  Button,
  CommandPalette,
  NotificationCenter,
  Kbd,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@clary/ui-web';

import { Sidebar } from './sidebar';
import { BranchSwitcher } from './branch-switcher';
import { ModuleGate } from './module-gate';
import { MobileBottomNav } from './mobile-bottom-nav';
import { RobotLauncher } from './robot/robot-panel';
import { EmergencyListener } from './emergency-listener';
import { PwaInstallPrompt } from './pwa-install-prompt';
import { DemoBanner } from './demo-banner';
import { AppUpdateBar } from './app-update-banner';
import { SoftphoneButton, SoftphoneRoot } from './softphone/softphone';
import { useCommandPalette } from '@/hooks/use-command-palette';
import { useThemeSync } from '@/hooks/use-theme-sync';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { toast } from 'sonner';

// Global bildirishnoma markazi — header qo'ng'irog'i. notifications_inapp
// feed'iga TanStack Query bilan ulanadi.
function ShellNotifications() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data: count } = useQuery({
    queryKey: ['notif-feed-count'],
    queryFn: () => api.notifications.feedCount(),
    refetchInterval: 60_000,
  });
  const { data: list } = useQuery({
    queryKey: ['notif-feed-list'],
    queryFn: () => api.notifications.feed(false),
    enabled: open,
  });

  const markMut = useMutation({
    mutationFn: (id: string | 'all') => api.notifications.markRead(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notif-feed-count'] });
      qc.invalidateQueries({ queryKey: ['notif-feed-list'] });
    },
  });

  return (
    <NotificationCenter
      notifications={list ?? []}
      unreadCount={count?.unread ?? 0}
      onOpenChange={setOpen}
      onMarkRead={(id) => markMut.mutate(id)}
      onMarkAll={() => markMut.mutate('all')}
    />
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const { workspace } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { open, setOpen, items } = useCommandPalette();
  // Ko'rinish (rejim + mavzu) akkauntdan — boshqa kompyuterda ham shu (UX 8-3).
  useThemeSync();
  const [initials, setInitials] = useState('U');
  const [email, setEmail] = useState('');
  const [platformMac, setPlatformMac] = useState(false);

  async function handleSignOut() {
    await supabase.auth.signOut();
    navigate('/login', { replace: true });
  }

  // Klinika super-admin tomonidan arxivlangan/o'chirilgan bo'lsa — sessiyani
  // darhol yopamiz (demo o'chirilgach brauzerda ham ishlamay qoladi).
  const { data: clinicStatus } = useQuery({
    queryKey: ['shell-clinic-status'],
    queryFn: () => api.get<{ clinic?: { deleted_at?: string | null } }>('/api/v1/auth/me'),
    refetchInterval: 30_000,
  });
  useEffect(() => {
    if (clinicStatus?.clinic?.deleted_at) {
      void supabase.auth.signOut().then(() => {
        toast.error("Klinika o'chirilgan");
        navigate('/login', { replace: true });
      });
    }
  }, [clinicStatus, navigate]);

  useEffect(() => {
    setPlatformMac(/Mac|iPhone|iPod|iPad/.test(navigator.platform));
    supabase.auth.getUser().then(({ data }) => {
      const userEmail = data.user?.email;
      if (userEmail) {
        setInitials(userEmail.slice(0, 2).toUpperCase());
        setEmail(userEmail);
      }
    });
  }, []);

  return (
    <div className="bg-background text-foreground flex h-screen overflow-hidden">
      <Sidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Serverga yangi versiya joylansa — qizil "Yangilash" chizig'i */}
        <AppUpdateBar />
        <DemoBanner />
        <header className="bg-background/80 flex h-14 items-center gap-3 border-b px-4 backdrop-blur-md">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <MenuIcon className="h-5 w-5" />
          </Button>
          {/* Filial tarmog'i: 2+ filialga kira oladiganlarga almashtirgich */}
          {workspace === 'clinic' && <BranchSwitcher />}
          <Button
            variant="outline"
            className="text-muted-foreground flex max-w-md flex-1 items-center justify-between gap-2"
            onClick={() => setOpen(true)}
          >
            <span className="flex items-center gap-2">
              <Search className="h-4 w-4" />
              Qidirish yoki buyruq…
            </span>
            <span className="hidden items-center gap-1 sm:flex">
              <Kbd>{platformMac ? '⌘' : 'Ctrl'}</Kbd>
              <Kbd>K</Kbd>
            </span>
          </Button>
          <div className="flex-1" />
          <SoftphoneButton />
          <ShellNotifications />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="bg-primary/15 text-primary ring-primary/20 hover:bg-primary/25 flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ring-1 ring-inset"
                aria-label="Foydalanuvchi menyusi"
              >
                {initials}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-[12rem]">
              <DropdownMenuLabel className="truncate normal-case">
                {email || 'Foydalanuvchi'}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={handleSignOut}>
                <LogOut className="h-4 w-4" />
                Chiqish
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="flex-1 overflow-y-auto p-4 pb-24 sm:p-6 lg:pb-6">
          <ModuleGate>
            <Outlet />
          </ModuleGate>
        </main>
      </div>
      <MobileBottomNav />
      <CommandPalette open={open} onOpenChange={setOpen} items={items} />
      <RobotLauncher />
      {/* Bulutli ATS softfoni — faqat ATS yoqilgan klinikada, ichki raqami bor xodimga */}
      {workspace === 'clinic' && <SoftphoneRoot />}
      <EmergencyListener />
      <PwaInstallPrompt />
      <AnnouncementModal />
      <DmedInvitationBanner />
    </div>
  );
}

// Super-admin bloklovchi e'loni — X bosilmaguncha turadi (per-user ack).
// Qabulxona + admin + barcha sahifalarda ko'rinadi (AppShell global).
function AnnouncementModal() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['announcements-active'],
    queryFn: () => api.announcements.active(),
    refetchInterval: 60_000,
  });
  const ackMut = useMutation({
    mutationFn: (id: string) => api.announcements.ack(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['announcements-active'] }),
  });
  const a = (data ?? [])[0];
  if (!a) return null;
  const fmt = (n: number) => Number(n ?? 0).toLocaleString('uz-UZ');
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="bg-card w-full max-w-md rounded-2xl border p-6 shadow-2xl">
        <div className="mb-2 flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold">{a.title}</h2>
          <button
            aria-label="Yopish"
            className="text-muted-foreground hover:bg-accent rounded-md p-1 disabled:opacity-50"
            disabled={ackMut.isPending}
            onClick={() => ackMut.mutate(a.id)}
          >
            ✕
          </button>
        </div>
        {a.body && <p className="text-muted-foreground whitespace-pre-line text-sm">{a.body}</p>}
        <div className="bg-muted/30 mt-3 space-y-1 rounded-lg border p-3 text-sm">
          {a.plan_snapshot && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Tarif</span>
              <span className="font-medium">{a.plan_snapshot}</span>
            </div>
          )}
          {a.amount_uzs != null && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">To'lov summasi</span>
              <span className="font-semibold">{fmt(a.amount_uzs)} so'm</span>
            </div>
          )}
          {a.pay_date && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">To'lov sanasi</span>
              <span className="font-medium">{a.pay_date}</span>
            </div>
          )}
          {a.contact_phone && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Aloqa</span>
              <a href={`tel:${a.contact_phone}`} className="text-primary font-semibold">
                {a.contact_phone}
              </a>
            </div>
          )}
        </div>
        <Button
          className="mt-4 w-full"
          disabled={ackMut.isPending}
          onClick={() => ackMut.mutate(a.id)}
        >
          Tushundim
        </Button>
      </div>
    </div>
  );
}

// DMED integratsiya taklif banneri — faqat clinic_admin / clinic_owner ko'radi.
// 60s poll; status=invited bo'lsa muassasa ma'lumoti + Qo'shilish / Rad etish.
function DmedInvitationBanner() {
  const { can } = useAuth();
  const qc = useQueryClient();
  // Faqat admin/owner uchun so'rov yuboramiz
  const isAdmin = can('settings.manage_integrations');

  const { data } = useQuery({
    queryKey: ['dmed-invitation'],
    queryFn: () => api.dmed.invitation.active(),
    refetchInterval: 60_000,
    enabled: isAdmin,
  });

  const acceptMut = useMutation({
    mutationFn: () => api.dmed.invitation.accept(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dmed-invitation'] }),
  });
  const declineMut = useMutation({
    mutationFn: () => api.dmed.invitation.decline(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dmed-invitation'] }),
  });

  if (!isAdmin || !data) return null;

  return (
    <div className="fixed inset-0 z-[199] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="bg-card w-full max-w-sm rounded-2xl border p-6 shadow-2xl">
        <div className="mb-3 flex items-center gap-2">
          <Plug className="text-primary h-5 w-5" />
          <h2 className="text-lg font-semibold">DMED integratsiya taklifi</h2>
        </div>
        <p className="text-muted-foreground mb-3 text-sm">
          Sizning klinikangizni O'zbekiston milliy tibbiyot platformasi <b>DMED</b> bilan ulash
          taklif qilindi. Qo'shilsangiz, ma'lumotlar avtomatik almashadi.
        </p>
        {(data.fhir_base_url || data.facility_code) && (
          <div className="bg-muted/30 mb-3 space-y-1 rounded-md border p-3 text-xs">
            {data.facility_code && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Muassasa kodi</span>
                <span className="font-medium">{data.facility_code}</span>
              </div>
            )}
            {data.fhir_base_url && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">FHIR serveri</span>
                <span className="max-w-[180px] truncate font-medium">{data.fhir_base_url}</span>
              </div>
            )}
            {data.invited_at && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Taklif sanasi</span>
                <span className="font-medium">
                  {new Date(data.invited_at).toLocaleDateString('uz-UZ')}
                </span>
              </div>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <Button
            className="flex-1"
            disabled={acceptMut.isPending}
            onClick={() => acceptMut.mutate()}
          >
            Qo'shilish
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            disabled={declineMut.isPending}
            onClick={() => declineMut.mutate()}
          >
            Rad etish
          </Button>
        </div>
      </div>
    </div>
  );
}
