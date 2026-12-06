import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../../components/ui';
import { LanguageToggle } from '../../components/LanguageToggle';
import { HousePicker } from '../../components/HousePicker';
import { PRIVACY_VERSION } from '../../src/lib/privacy';
import { colors } from '../../src/theme';

export default function SignUp() {
  const { t } = useTranslation();
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [wants, setWants] = useState<'boarder' | 'landlord'>('boarder');
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit() {
    setError(null);
    if (!fullName.trim() || !email.trim() || !password)
      return setError(t('auth.fillAll', 'Please fill in all fields.'));
    if (password.length < 8)
      return setError(t('auth.pwShort', 'Password must be at least 8 characters.'));
    if (!agreed)
      return setError(t('privacy.mustAgree', 'Please agree to the privacy notice to create an account.'));
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim(), wants_role: wants, privacy_version: PRIVACY_VERSION } },
    });
    setLoading(false);
    if (error) return setError(error.message);
    router.push({ pathname: '/verify', params: { email: email.trim() } });
  }

  return (
    <Screen>
      <LanguageToggle />
      <Title>{t('auth.signUp', 'Create account')}</Title>
      <Body>{t('auth.signUpBody', "We'll email you a 6-digit code to confirm your address.")}</Body>
      <Field label={t('auth.fullName', 'Full name')} value={fullName} onChangeText={setFullName}
        autoCapitalize="words" autoComplete="name" />
      <Field label={t('auth.email', 'Email')} value={email} onChangeText={setEmail}
        keyboardType="email-address" autoComplete="email" />
      <Field label={t('auth.password', 'Password')} value={password} onChangeText={setPassword}
        secureTextEntry autoComplete="new-password" />
      <HousePicker label={t('auth.iam', 'I am a')} value={wants} onChange={v => setWants(v as 'boarder' | 'landlord')}
        houses={[{ id: 'boarder', name: t('role.boarder', 'Boarder') }, { id: 'landlord', name: t('auth.landlordOpt', 'Landlord / landlady') }]} />
      {wants === 'landlord' ? <Body>{t('auth.landlordNote', 'The admin checks landlord accounts and sets up your boarding house.')}</Body> : null}
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: agreed }}
        onPress={() => setAgreed(a => !a)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 48 }}>
        <Text style={{ fontSize: 22, color: colors.accent }}>{agreed ? '☑' : '☐'}</Text>
        <Text style={{ flex: 1, fontSize: 15, color: colors.ink }}>
          {t('privacy.agreeLine', 'I have read and agree to the privacy notice.')}
        </Text>
      </Pressable>
      <Button variant="ghost" title={t('privacy.read', 'Read the privacy notice')} onPress={() => router.push('/privacy')} />
      <ErrorText>{error}</ErrorText>
      <Button title={t('auth.signUp', 'Create account')} onPress={onSubmit} loading={loading} />
      <Button variant="ghost" title={t('auth.haveAccount', 'Already have an account? Log in')}
        onPress={() => router.replace('/sign-in')} />
    </Screen>
  );
}
