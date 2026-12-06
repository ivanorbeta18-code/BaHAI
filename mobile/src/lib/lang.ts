import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import i18n from '../i18n';
import { supabase } from './supabase';

export type Lang = 'en' | 'tl';
const KEY = 'bahai.lang';

async function read(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(KEY) ?? null;
    return await SecureStore.getItemAsync(KEY);
  } catch { return null; }
}
async function write(v: Lang) {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, v);
    else await SecureStore.setItemAsync(KEY, v);
  } catch { /* the choice just won't be remembered */ }
}

// Copy the app language to the user's profile so reminders and correction alerts come in the same language.
export async function syncProfileLang() {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid) return;
  await supabase.from('profiles').update({ lang: i18n.language === 'tl' ? 'tl' : 'en' }).eq('id', uid);
}

// Restore the language picked last time on this phone or browser (falls back to the phone's language).
export async function initLang() {
  const saved = await read();
  if (saved === 'en' || saved === 'tl') await i18n.changeLanguage(saved);
}

export async function setLang(l: Lang) {
  await i18n.changeLanguage(l);
  await write(l);
  syncProfileLang().catch(() => {});
}
