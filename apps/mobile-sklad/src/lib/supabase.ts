import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

import { DEFAULTS, serverConfig } from '../config';

// Identifikatsiya CLARY bilan umumiy (Supabase Auth). Mijoz server sozlamasi
// o'zgarsa qayta yaratiladi (lokal sinov serveri / kompaniyaning o'z serveri).

let client: SupabaseClient | null = null;
let clientUrl = '';

export function supabase(): SupabaseClient {
  const url = serverConfig().authUrl;
  if (!client || clientUrl !== url) {
    client = createClient(url, DEFAULTS.anonKey, {
      auth: {
        storage: AsyncStorage,
        storageKey: 'clary.sklad.auth',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'implicit',
      },
    });
    clientUrl = url;
  }
  return client;
}
