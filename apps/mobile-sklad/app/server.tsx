import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { DEFAULTS, saveServerConfig, serverConfig } from '../src/config';
import { reconfigureNet } from '../src/lib/net';
import { useSession } from '../src/lib/session';
import { Button, Card, Field, T } from '../src/ui/kit';
import { Header, Screen } from '../src/ui/screen';
import { space } from '../src/ui/theme';
import { useToast } from '../src/ui/toast';

/**
 * Server sozlamasi (yashirin: kirish ekranidagi logotipni uzoq bosish yoki Ko'proq → Server).
 * Lokal sinov: emulyatorda http://10.0.2.2:4100 (API va Auth bitta dev serverda).
 */
export default function ServerSettings() {
  const toast = useToast();
  const { signOut } = useSession();
  const cur = serverConfig();
  const [api, setApi] = useState(cur.apiUrl);
  const [auth, setAuth] = useState(cur.authUrl);
  const valid = (u: string) => /^https?:\/\/[^\s/]+/i.test(u.trim());

  const save = async (reset: boolean) => {
    if (!reset && (!valid(api) || !valid(auth)))
      return toast.show('Manzil http(s):// bilan boshlansin', 'error');
    await signOut();
    await saveServerConfig(reset ? null : { apiUrl: api, authUrl: auth });
    reconfigureNet();
    toast.show(reset ? 'Standart server tiklandi' : 'Server saqlandi — qayta kiring', 'success');
  };

  return (
    <Screen>
      <Header title="Server" subtitle="Faqat administrator yoki sinov uchun" back />
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <Card style={{ gap: space.lg }}>
          <Field
            label="Sklad API manzili"
            value={api}
            onChangeText={setApi}
            autoCapitalize="none"
            keyboardType="url"
            hint={`Standart: ${DEFAULTS.apiUrl}`}
          />
          <Field
            label="Kirish (Auth) manzili"
            value={auth}
            onChangeText={setAuth}
            autoCapitalize="none"
            keyboardType="url"
            hint="CLARY Supabase manzili"
          />
        </Card>
        <T v="caption" muted>
          Server almashtirilsa hisobdan chiqiladi. Yuborilmagan navbat (surat/kirim) telefonda
          saqlanib qoladi va o‘sha kompaniyaga qayta kirilganda yuboriladi.
        </T>
        <View style={{ gap: space.md }}>
          <Button title="Saqlash" icon="save-outline" onPress={() => void save(false)} />
          <Button
            title="Standartga qaytarish"
            variant="secondary"
            onPress={() => void save(true)}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}
