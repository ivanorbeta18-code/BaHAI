import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../../components/ui';
import { HousePicker } from '../../components/HousePicker';

export default function SignUp() {
  const { t } = useTranslation();
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [wants, setWants] = useState<'boarder' | 'landlord'>('boarder');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit() {
    setError(null);
    if (!fullName.trim() || !email.trim() || !password)
      return setError(t('auth.fillAll', 'Please fill in all fields.'));
    if (password.length < 8)
      return setError(t('auth.pwShort', 'Password must be at least 8 characters.'));
    setLoading(true);
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim(), wants_role: wants } },
    });
    setLoading(false);
    if (error) return setError(error.message);
    router.push({ pathname: '/verify', params: { email: email.trim() } });
  }

  return (
    <Screen>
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
      <ErrorText>{error}</ErrorText>
      <Button title={t('auth.signUp', 'Create account')} onPress={onSubmit} loading={loading} />
      <Button variant="ghost" title={t('auth.haveAccount', 'Already have an account? Log in')}
        onPress={() => router.replace('/sign-in')} />
    </Screen>
  );
}
