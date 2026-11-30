import { Image } from 'expo-image';
import { ActivityIndicator, View } from 'react-native';

import { useSession } from '../src/lib/session';
import { Button, T } from '../src/ui/kit';
import { Screen } from '../src/ui/screen';
import { space, useTheme } from '../src/ui/theme';

/** Ishga tushish / kompaniya konteksti yuklanmoqda / xato (qayta urinish). */
export default function Boot() {
  const { c } = useTheme();
  const { status, error, reload, switchTenant, signOut, tenant } = useSession();
  return (
    <Screen edges={['top', 'bottom']}>
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: space.xxl,
          gap: space.lg,
        }}
      >
        <Image
          source={require('../assets/logo-mark.png')}
          style={{ width: 88, height: 88 }}
          contentFit="contain"
        />
        <T v="title">CLARY Sklad</T>
        {status === 'error' ? (
          <>
            <T muted center>
              {tenant ? `${tenant.name}: ` : ''}
              {error ?? 'Ma’lumot olinmadi'}
            </T>
            <View style={{ alignSelf: 'stretch', gap: space.md, marginTop: space.md }}>
              <Button title="Qayta urinish" icon="refresh" onPress={() => void reload()} />
              <Button
                title="Boshqa kompaniya"
                variant="secondary"
                onPress={() => void switchTenant()}
              />
              <Button title="Chiqish" variant="ghost" onPress={() => void signOut()} />
            </View>
          </>
        ) : (
          <>
            <ActivityIndicator color={c.primary} />
            <T v="caption" muted>
              {status === 'loading' && tenant ? `${tenant.name} ochilmoqda…` : 'Yuklanmoqda…'}
            </T>
          </>
        )}
      </View>
    </Screen>
  );
}
