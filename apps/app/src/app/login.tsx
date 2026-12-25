// The sign-in screen (dev-logins): the first thing anyone sees on a device that is not signed in.
// No sign-up and no "forgot password" e-mail: an admin makes the logins and resets passwords (Users screen).
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { colors, font, styles } from '@/lib/theme';
import { Banner, Btn, Card, Input, Txt, errText } from '@/lib/ui';

export default function Login() {
  const { user, loading, signIn, notice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!loading && user) return <Redirect href="/" />;

  const go = async () => {
    if (busy) return;
    setError(''); setBusy(true);
    try { await signIn(username.trim(), password); } catch (e) { setError(errText(e)); setPassword(''); } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.loginPage}>
        <Card style={styles.loginCard}>
          <Txt size={font.xl} bold color={colors.primary}>Oil Store</Txt>
          <Txt muted>Sign in to continue.</Txt>
          {notice && !error ? <Banner tone="warn">{notice}</Banner> : null}
          {error ? <Banner tone="bad">{error}</Banner> : null}
          {/* in a formGrid row: a field's flex-basis is a width there, not a height */}
          <View style={styles.formGrid}>
          <Input label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false}
            autoComplete="username" textContentType="username" returnKeyType="next" />
          <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
            autoComplete="current-password" textContentType="password" returnKeyType="go" onSubmitEditing={go} />
          </View>
          <Btn label="Sign In" onPress={go} loading={busy} />
          <Txt muted size={font.sm}>Forgot your password? Ask your admin to reset it.</Txt>
        </Card>
      </View>
    </KeyboardAvoidingView>
  );
}
