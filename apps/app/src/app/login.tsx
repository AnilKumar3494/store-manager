import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { colors, radius, space } from '@/lib/theme';
import { Banner, Btn, Input, Txt, errText } from '@/lib/ui';

export default function Login() {
  const { user, login, loading } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Redirect href="/" />;

  const submit = async () => {
    setBusy(true); setError('');
    try { await login(username.trim(), password); } catch (e) { setError(errText(e)); }
    setBusy(false);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', padding: space.lg }}>
      <View style={{ backgroundColor: '#fff', borderRadius: radius + 4, padding: space.xl, width: '100%', maxWidth: 400, gap: space.lg }}>
        <View>
          <Txt size={26} bold color={colors.primary}>Oil Store</Txt>
          <Txt muted>Cold-pressed oil unit · stock management</Txt>
        </View>
        {error ? <Banner tone="bad">{error}</Banner> : null}
        <Input label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} />
        <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry onSubmitEditing={submit} />
        <Btn label="Sign in" onPress={submit} loading={busy} />
      </View>
    </KeyboardAvoidingView>
  );
}
