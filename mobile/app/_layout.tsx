import { useEffect, useState } from 'react';
import { Platform, View, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../src/lib/supabase';
import '../src/i18n';
import { registerPush } from '../src/lib/push';
import { initLang, syncProfileLang } from '../src/lib/lang';
import { needsPrivacyConsent, onPrivacyAccepted } from '../src/lib/privacy';
import { colors } from '../src/theme';

// Keep the green splash up until we know whether the user is signed in.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [needsConsent, setNeedsConsent] = useState(false);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    // Load the saved language first so the first screen already shows in English or Tagalog.
    initLang().finally(() => supabase.auth.getSession().then(({ data }) => setSession(data.session)));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (session === undefined) return; // still loading
    SplashScreen.hideAsync().catch(() => {});
    const inAuth = segments[0] === '(auth)';
    const onPrivacy = segments[0] === 'privacy';
    if (!session && !inAuth && !onPrivacy) router.replace('/sign-in');
    else if (session && needsConsent && !onPrivacy) router.replace({ pathname: '/privacy', params: { accept: '1' } });
    else if (session && inAuth) router.replace('/');
  }, [session, segments, needsConsent]);

  // Data Privacy Act: a signed-in user who has not agreed to the current notice is asked first (not the admin).
  useEffect(() => {
    if (!session) { setNeedsConsent(false); return; }
    let live = true;
    supabase.from('profiles').select('role, privacy_version').eq('id', session.user.id).single()
      .then(({ data, error }) => { if (live && !error) setNeedsConsent(needsPrivacyConsent(data)); });
    return () => { live = false; };
  }, [session?.user.id]);
  useEffect(() => onPrivacyAccepted(() => setNeedsConsent(false)), []);

  // Tapping a chat alert opens that chat; tapping a payment alert opens its receipt
  // (phones only; the web app has no push).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener(r => {
      const d = r.notification.request.content.data as
        { houseId?: string; membershipId?: string | null; paymentId?: string } | undefined;
      if (d?.paymentId) router.push({ pathname: '/receipt', params: { id: d.paymentId } });
      else if (d?.houseId) router.push({ pathname: '/chat', params: {
        house: d.houseId, ...(d.membershipId ? { membership: d.membershipId } : {}) } });
    });
    return () => sub.remove();
  }, [router]);

  // Save this phone's push token once the user is signed in.
  useEffect(() => { if (session) { registerPush(); syncProfileLang().catch(() => {}); } }, [session]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {/* On a computer browser the app sits in a centered phone-width column. */}
      <View style={s.page}>
      <View style={s.column}>
      {session === undefined ? null : (
        // Native stack: iOS swipe-back gesture and Android back button work on every screen.
        <Stack screenOptions={{
          headerShown: false,
          gestureEnabled: true,
          contentStyle: { backgroundColor: colors.paper },
          animation: Platform.OS === 'ios' ? 'default' : 'fade_from_bottom',
        }}>
          <Stack.Screen name="index" options={{ gestureEnabled: false }} />
          <Stack.Screen name="(auth)" options={{ gestureEnabled: false }} />
        </Stack>
      )}
      </View>
      </View>
    </SafeAreaProvider>
  );
}

const web = Platform.OS === 'web';
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: web ? colors.surface : colors.paper },
  column: web
    ? { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: colors.paper,
        borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.line }
    : { flex: 1 },
});
