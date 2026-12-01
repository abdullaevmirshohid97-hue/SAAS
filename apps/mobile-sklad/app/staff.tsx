import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, Switch, View } from 'react-native';

import { errorMessage, http } from '../src/lib/api';
import { useInvalidate, useRoles, useStaff, useWarehouses } from '../src/lib/queries';
import { useSession } from '../src/lib/session';
import type { Role, StaffUser } from '../src/lib/types';
import { Badge, Button, Card, Chip, Empty, Field, ListSkeleton, T } from '../src/ui/kit';
import { Header, Screen } from '../src/ui/screen';
import { Sheet } from '../src/ui/sheet';
import { space, useTheme } from '../src/ui/theme';
import { useToast } from '../src/ui/toast';

// Xodimlar va rollar. Asosiy tartib: EGA → ADMIN → KASSIR → OMBOR XODIMI; qolgan
// tizim rollari (menejer, buxgalter, kuzatuvchi) va kompaniyaning o'z rollari keyin.
// Ombor xodimi faqat o'z omborlarida ishlaydi (omborlar tanlansa).

const ORDER = ['admin', 'cashier', 'storekeeper', 'manager', 'operator', 'accountant', 'viewer'];
const HINT: Record<string, string> = {
  admin: 'Hamma narsa: xodimlar, sozlamalar, hisobotlar, narxlar',
  cashier: 'Kassa: sotuv, qaytarish, smena',
  storekeeper: 'Ombor: kirim, chiqim, ko‘chirish, inventarizatsiya, suratlar',
};

function sortRoles(list: Role[]) {
  return list
    .filter((r) => r.code !== 'owner')
    .sort((a, b) => {
      const ia = ORDER.indexOf(a.code);
      const ib = ORDER.indexOf(b.code);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
    });
}

export default function Staff() {
  const { c } = useTheme();
  const { can } = useSession();
  const manage = can('users.manage');
  const staff = useStaff(manage);
  const roles = useRoles(manage);
  const whs = useWarehouses();
  const [edit, setEdit] = useState<StaffUser | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const whName = useMemo(
    () => new Map((whs.data ?? []).map((w) => [w.id, w.name] as const)),
    [whs.data],
  );

  if (!manage)
    return (
      <Screen>
        <Header title="Xodimlar" back />
        <Empty
          icon="lock-closed-outline"
          title="Ruxsat yo‘q"
          text="Xodimlarni ega yoki admin boshqaradi."
        />
      </Screen>
    );

  const list = staff.data ?? [];
  return (
    <Screen>
      <Header title="Xodimlar va rollar" subtitle="Ega → Admin → Kassir → Ombor xodimi" back />
      {staff.isLoading ? (
        <ListSkeleton rows={5} thumb={44} />
      ) : (
        <FlatList
          data={list}
          keyExtractor={(u) => u.user_id}
          contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: 120 }}
          refreshControl={
            <RefreshControl
              refreshing={staff.isRefetching}
              onRefresh={() => void staff.refetch()}
            />
          }
          renderItem={({ item: u }) => {
            const initials = (u.full_name ?? u.email ?? '?')
              .split(/\s+/)
              .map((w) => w[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();
            return (
              <Card
                onPress={u.is_owner ? undefined : () => setEdit(u)}
                style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    backgroundColor: u.is_owner ? c.primary : c.surfaceAlt,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <T v="bodyStrong" color={u.is_owner ? '#fff' : c.text}>
                    {initials}
                  </T>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="bodyStrong" numberOfLines={1}>
                    {u.full_name ?? u.email}
                  </T>
                  <T v="caption" muted numberOfLines={1}>
                    {u.email}
                    {u.phone ? ` · ${u.phone}` : ''}
                  </T>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 2, flexWrap: 'wrap' }}>
                    <Badge label={u.is_owner ? 'Ega' : u.role_name} tone="primary" />
                    <Badge
                      label={
                        u.warehouse_ids?.length
                          ? u.warehouse_ids.map((id) => whName.get(id) ?? '…').join(', ')
                          : 'Barcha omborlar'
                      }
                      icon="business-outline"
                    />
                    {!u.is_active && <Badge label="faol emas" tone="danger" />}
                  </View>
                </View>
                {!u.is_owner && <Ionicons name="chevron-forward" size={18} color={c.textFaint} />}
              </Card>
            );
          }}
        />
      )}
      <View style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: space.xl }}>
        <Button
          title="Xodim qo‘shish"
          icon="person-add-outline"
          onPress={() => setInviteOpen(true)}
        />
      </View>
      <MemberSheet
        open={inviteOpen || !!edit}
        user={edit}
        roles={sortRoles(roles.data ?? [])}
        onClose={() => {
          setInviteOpen(false);
          setEdit(null);
        }}
      />
    </Screen>
  );
}

function MemberSheet({
  open,
  user,
  roles,
  onClose,
}: {
  open: boolean;
  user: StaffUser | null;
  roles: Role[];
  onClose: () => void;
}) {
  const { c } = useTheme();
  const toast = useToast();
  const inv = useInvalidate();
  const whs = useWarehouses();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [roleId, setRoleId] = useState<string | null>(null);
  const [allWh, setAllWh] = useState(true);
  const [whIds, setWhIds] = useState<string[]>([]);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmail(user?.email ?? '');
    setName(user?.full_name ?? '');
    setPhone(user?.phone ?? '');
    setPassword('');
    setRoleId(
      user?.role_id ?? roles.find((r) => r.code === 'storekeeper')?.id ?? roles[0]?.id ?? null,
    );
    setAllWh(!user?.warehouse_ids?.length);
    setWhIds(user?.warehouse_ids ?? []);
    setActive(user?.is_active ?? true);
  }, [open, user, roles]);

  const save = async () => {
    if (!roleId) return;
    setBusy(true);
    try {
      const warehouse_ids = allWh || !whIds.length ? null : whIds;
      if (user) {
        await http.patch(`/users/${user.user_id}`, {
          role_id: roleId,
          warehouse_ids,
          is_active: active,
          full_name: name.trim() || null,
          phone: phone.trim() || null,
        });
        toast.show('Saqlandi', 'success');
      } else {
        await http.post('/users', {
          email: email.trim().toLowerCase(),
          full_name: name.trim() || null,
          phone: phone.trim() || null,
          ...(password ? { password } : {}),
          role_id: roleId,
          warehouse_ids,
        });
        toast.show(`${email.trim()} qo‘shildi`, 'success');
      }
      inv.staff();
      onClose();
    } catch (e) {
      toast.show(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const valid =
    !!roleId &&
    (user ? true : /\S+@\S+\.\S+/.test(email.trim())) &&
    (!password || password.length >= 8);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={user ? (user.full_name ?? user.email ?? 'Xodim') : 'Yangi xodim'}
      full
    >
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
      >
        {!user && (
          <>
            <Field
              label="Email *"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="xodim@gmail.com"
              autoFocus
            />
            <Field
              label="Parol (akkaunti bo‘lmasa)"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="kamida 8 belgi"
              hint="Xodim shu email va parol bilan kiradi (Google bilan ham kirishi mumkin)"
              error={password && password.length < 8 ? 'Kamida 8 belgi' : null}
            />
          </>
        )}
        <Field label="Ismi" value={name} onChangeText={setName} placeholder="Ism Familiya" />
        <Field label="Telefon" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />

        <T v="caption" muted style={{ fontWeight: '600' }}>
          Rol
        </T>
        <View style={{ gap: 8 }}>
          {roles.map((r) => (
            <Card
              key={r.id}
              onPress={() => setRoleId(r.id)}
              style={{
                gap: 2,
                borderWidth: 1.5,
                borderColor: roleId === r.id ? c.primary : c.border,
                backgroundColor: roleId === r.id ? c.primarySoft : c.surface,
              }}
            >
              <T v="bodyStrong">{r.name}</T>
              {!!(HINT[r.code] ?? r.description) && (
                <T v="caption" muted>
                  {HINT[r.code] ?? r.description}
                </T>
              )}
            </Card>
          ))}
        </View>

        <T v="caption" muted style={{ fontWeight: '600' }}>
          Omborlar
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip label="Barcha omborlar" active={allWh} onPress={() => setAllWh(true)} />
          {(whs.data ?? []).map((w) => (
            <Chip
              key={w.id}
              label={w.name}
              icon="business-outline"
              active={!allWh && whIds.includes(w.id)}
              onPress={() => {
                setAllWh(false);
                setWhIds((x) => (x.includes(w.id) ? x.filter((y) => y !== w.id) : [...x, w.id]));
              }}
            />
          ))}
        </View>

        {user && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <T v="bodyStrong">Faol</T>
              <T v="caption" muted>
                O‘chirilsa — ilovaga kira olmaydi (tarix saqlanadi)
              </T>
            </View>
            <Switch
              value={active}
              onValueChange={setActive}
              trackColor={{ true: c.success, false: c.borderStrong }}
            />
          </View>
        )}
        <Button
          title={user ? 'Saqlash' : 'Qo‘shish'}
          icon="checkmark"
          loading={busy}
          disabled={!valid}
          onPress={() => void save()}
        />
      </ScrollView>
    </Sheet>
  );
}
