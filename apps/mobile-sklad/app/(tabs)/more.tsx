import * as Application from 'expo-application';
import { router } from 'expo-router';
import { Alert, ScrollView, View } from 'react-native';

import { isDefaultServer, serverConfig } from '../../src/config';
import { pendingCount, useOutbox } from '../../src/lib/outbox';
import { useSession } from '../../src/lib/session';
import { Badge, Card, Chip, Divider, Row, SectionTitle, T } from '../../src/ui/kit';
import { Header, Screen } from '../../src/ui/screen';
import { radius, space, useTheme, type ThemeMode } from '../../src/ui/theme';

export default function More() {
  const { c, mode, setMode } = useTheme();
  const { ctx, tenant, email, can, switchTenant, signOut, offline } = useSession();
  const jobs = useOutbox();
  const n = pendingCount(jobs, tenant?.slug ?? null);
  const initials = (ctx?.user.full_name ?? email ?? '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <Screen>
      <Header title="Ko‘proq" large />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingTop: 0, paddingBottom: 40 }}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View
            style={{
              width: 54,
              height: 54,
              borderRadius: 27,
              backgroundColor: c.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <T v="title" color="#fff">
              {initials}
            </T>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="heading" numberOfLines={1}>
              {ctx?.user.full_name ?? email}
            </T>
            <T v="caption" muted numberOfLines={1}>
              {email}
            </T>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
              <Badge label={ctx?.role_name ?? '—'} tone="primary" />
              {ctx?.device && (
                <Badge
                  label={
                    ctx.device.status === 'active' ? 'Qurilma tasdiqlangan' : 'Qurilma kutilmoqda'
                  }
                  tone={ctx.device.status === 'active' ? 'success' : 'warning'}
                />
              )}
              {offline && <Badge label="oflayn" tone="warning" />}
            </View>
          </View>
        </Card>

        <SectionTitle title="Ombor" />
        <Card padded={false}>
          {can('stock.view') && (
            <>
              <Row
                icon="layers-outline"
                title="Qoldiq"
                subtitle="Omborlar bo‘yicha tovarlar"
                onPress={() => router.push('/stock')}
              />
              <Divider inset={62} />
            </>
          )}
          <Row
            icon="cloud-download-outline"
            title="Oflayn va xotira"
            subtitle="Katalog va suratlarni telefonga yuklash"
            onPress={() => router.push('/storage')}
          />
          <Divider inset={62} />
          <Row
            icon="cloud-upload-outline"
            title="Yuborish navbati"
            subtitle={n ? `${n} ta element kutmoqda` : 'Hammasi yuborilgan'}
            right={n ? <Badge label={String(n)} tone="warning" /> : undefined}
            onPress={() => router.push('/outbox')}
          />
        </Card>

        <SectionTitle title="Boshqaruv" />
        <Card padded={false}>
          <Row
            icon="business-outline"
            title="Omborlar va polkalar"
            subtitle="Ombor qo‘shish, polkalar (A1, A2 …)"
            onPress={() => router.push('/warehouses')}
          />
          {can('parties.view') && (
            <>
              <Divider inset={62} />
              <Row
                icon="storefront-outline"
                title="Yetkazib beruvchilar"
                subtitle="Anketa, shartnoma, oldi-berdi"
                onPress={() => router.push('/suppliers')}
              />
            </>
          )}
          {can('users.manage') && (
            <>
              <Divider inset={62} />
              <Row
                icon="people-outline"
                title="Xodimlar va rollar"
                subtitle="Ega, admin, kassir, ombor xodimi"
                onPress={() => router.push('/staff')}
              />
            </>
          )}
        </Card>

        <SectionTitle title="Ko‘rinish" />
        <Card style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {(
            [
              ['system', 'Tizim'],
              ['light', 'Kunduzgi'],
              ['dark', 'Tungi'],
            ] as Array<[ThemeMode, string]>
          ).map(([k, label]) => (
            <Chip
              key={k}
              label={label}
              active={mode === k}
              onPress={() => setMode(k)}
              icon={
                k === 'dark'
                  ? 'moon-outline'
                  : k === 'light'
                    ? 'sunny-outline'
                    : 'phone-portrait-outline'
              }
            />
          ))}
        </Card>

        <SectionTitle title="Hisob" />
        <Card padded={false}>
          <Row
            icon="business-outline"
            title="Kompaniyani almashtirish"
            subtitle={tenant?.name}
            onPress={() => void switchTenant()}
          />
          <Divider inset={62} />
          <Row
            icon="server-outline"
            title="Server"
            subtitle={isDefaultServer() ? 'Standart (sklad.clary.uz)' : serverConfig().apiUrl}
            onPress={() => router.push('/server')}
          />
          <Divider inset={62} />
          <Row
            icon="log-out-outline"
            title="Chiqish"
            danger
            chevron={false}
            onPress={() =>
              Alert.alert(
                'Chiqish',
                n
                  ? `${n} ta element hali yuborilmagan. Ular telefonda qoladi va qayta kirganda yuboriladi.`
                  : 'Hisobdan chiqasizmi?',
                [
                  { text: 'Bekor', style: 'cancel' },
                  { text: 'Chiqish', style: 'destructive', onPress: () => void signOut() },
                ],
              )
            }
          />
        </Card>

        <View style={{ alignItems: 'center', marginTop: space.xxl, gap: 4 }}>
          <View
            style={{
              backgroundColor: c.surfaceAlt,
              borderRadius: radius.pill,
              paddingHorizontal: 12,
              paddingVertical: 4,
            }}
          >
            <T v="caption" muted>
              CLARY Sklad {Application.nativeApplicationVersion ?? '1.0.0'} (
              {Application.nativeBuildVersion ?? '1'})
            </T>
          </View>
          <T v="caption" faint>
            Baza sxemasi {ctx?.schema_version ?? '—'}
          </T>
        </View>
      </ScrollView>
    </Screen>
  );
}
