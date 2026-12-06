import { useState } from 'react';
import { Text, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../src/lib/supabase';
import { PRIVACY_CONTACT, PRIVACY_VERSION, markPrivacyAccepted, privacySections } from '../src/lib/privacy';
import { colors } from '../src/theme';
import { Body, Button, ErrorText, Screen, Title } from '../components/ui';
import { LanguageToggle } from '../components/LanguageToggle';

// Privacy notice. Opened from sign-up to read it, or with ?accept=1 when a signed-in user
// has not agreed to the current version yet (the root layout sends them here).
export default function Privacy() {
  const { accept } = useLocalSearchParams<{ accept?: string }>();
  const asking = accept === '1';
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onAgree() {
    setError(null);
    setLoading(true);
    const { error } = await supabase.rpc('accept_privacy', { p_version: PRIVACY_VERSION });
    setLoading(false);
    if (error) return setError(t('privacy.fail', 'Could not save. Check your connection and try again.'));
    markPrivacyAccepted();
    router.replace('/');
  }

  return (
    <Screen>
      <LanguageToggle />
      <Title>{t('privacy.title', 'Privacy notice')}</Title>
      {asking ? (
        <Body>{t('privacy.askBody', 'Please read how BaHAI uses your personal data. You need to agree to keep using the app.')}</Body>
      ) : null}
      {privacySections(i18n.language).map(sec => (
        <Text key={sec.h} style={s.block}>
          <Text style={s.h}>{sec.h}{'\n'}</Text>
          <Text style={s.p}>{sec.p}</Text>
        </Text>
      ))}
      {PRIVACY_CONTACT ? (
        <Body>{t('privacy.contact', 'Contact about your data')}: {PRIVACY_CONTACT}</Body>
      ) : null}
      <Text style={s.version}>{t('privacy.version', 'Version')} {PRIVACY_VERSION}</Text>
      <ErrorText>{error}</ErrorText>
      {asking ? (
        <>
          <Button title={t('privacy.agree', 'I agree')} onPress={onAgree} loading={loading} />
          <Button variant="ghost" title={t('privacy.decline', "I don't agree, log out")}
            onPress={async () => { await supabase.auth.signOut(); router.replace('/sign-in'); }} />
        </>
      ) : (
        <Button variant="ghost" title={t('auth.back', 'Back')} onPress={() => router.back()} />
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  block: { lineHeight: 22 },
  h: { fontSize: 16, fontWeight: '700', color: colors.ink },
  p: { fontSize: 15, color: colors.ink },
  version: { fontSize: 12, color: colors.muted },
});
