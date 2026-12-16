import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '../../src/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '../../components/ui';
import { LanguageToggle } from '../../components/LanguageToggle';
import { isDeletedAccountError } from '../../src/lib/tabs';

export default function SignIn() {
  const { t } = useTranslation();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit() {
    setError(null);
    if (!email.trim() || !password) return setError(t('auth.fillAll', 'Please fill in all fields.'));
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (error) {
      if (error.message.toLowerCase().includes('not confirmed')) {
        router.push({ pathname: '/verify', params: { email: email.trim() } });
        return;
      }
      // A deleted account (migration 025) is blocked by Supabase Auth as a banned user.
      if (isDeletedAccountError(error)) return setError(t('auth.deleted', 'This account was deleted, so it can no longer log in.'));
      setError(t('auth.badLogin', 'Wrong email or password.'));
    }
    // On success the root layout redirects to the home screen.
  }

  return (
    <Screen>
      <LanguageToggle />
      <Title>{t('auth.signIn', 'Log in')}</Title>
      <Body>{t('auth.signInBody', 'Welcome back to BaHAI.')}</Body>
      <Field label={t('auth.email', 'Email')} value={email} onChangeText={setEmail}
        keyboardType="email-address" autoComplete="email" />
      <Field label={t('auth.password', 'Password')} value={password} onChangeText={setPassword}
        secureTextEntry autoComplete="password" />
      <ErrorText>{error}</ErrorText>
      <Button title={t('auth.signIn', 'Log in')} onPress={onSubmit} loading={loading} />
      <Button variant="ghost" title={t('auth.noAccount', "No account yet? Sign up")}
        onPress={() => router.push('/sign-up')} />
    </Screen>
  );
}
