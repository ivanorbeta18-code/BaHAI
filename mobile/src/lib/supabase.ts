import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createClient } from '@supabase/supabase-js';

// iOS Keychain / Android Keystore on phones. SecureStore has no web version,
// so the installable web app (iPhone "Add to Home Screen") uses localStorage.
const nativeStore = {
  getItem: (k: string) => SecureStore.getItemAsync(k),
  setItem: (k: string, v: string) => SecureStore.setItemAsync(k, v),
  removeItem: (k: string) => SecureStore.deleteItemAsync(k),
};
const webStore = {
  getItem: async (k: string) => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  setItem: async (k: string, v: string) => { try { globalThis.localStorage?.setItem(k, v); } catch {} },
  removeItem: async (k: string) => { try { globalThis.localStorage?.removeItem(k); } catch {} },
};

// Anon key only. The service role key never goes in the app.
export const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL!,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!,
  {
    auth: {
      storage: Platform.OS === 'web' ? webStore : nativeStore,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);
