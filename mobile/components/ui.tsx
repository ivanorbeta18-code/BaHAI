import { ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, TextInputProps, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// BaHAI tokens (light). Swap for your theme import if you prefer.
export const colors = {
  paper: '#FFFFFF', surface: '#F5F6F7', ink: '#1F2933', muted: '#66717D',
  accent: '#2F6F5E', bad: '#B3392F', line: '#DDE1E5',
};

export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.screen} keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={s.title}>{children}</Text>;
}
export function Body({ children }: { children: ReactNode }) {
  return <Text style={s.body}>{children}</Text>;
}
export function ErrorText({ children }: { children?: string | null }) {
  return children ? <Text style={s.error}>{children}</Text> : null;
}

export function Field({ label, style, ...props }: { label: string } & TextInputProps) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        accessibilityLabel={label}
        {...props}
        style={[s.input, style]}
      />
    </View>
  );
}

export function Button({
  title, onPress, loading, variant = 'primary', disabled,
}: {
  title: string; onPress: () => void; loading?: boolean;
  variant?: 'primary' | 'ghost'; disabled?: boolean;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={loading || disabled}
      style={({ pressed }) => [
        s.button,
        primary ? { backgroundColor: colors.accent } : { backgroundColor: 'transparent' },
        (pressed || disabled) && { opacity: 0.7 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={primary ? '#fff' : colors.accent} />
      ) : (
        <Text style={[s.buttonText, { color: primary ? '#fff' : colors.accent }]}>{title}</Text>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  screen: { flexGrow: 1, padding: 24, gap: 16, justifyContent: 'center' },
  title: { fontSize: 28, fontWeight: '700', color: colors.ink },
  body: { fontSize: 16, color: colors.muted, lineHeight: 22 },
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  error: { fontSize: 14, color: colors.bad },
  input: {
    height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.line,
    paddingHorizontal: 14, fontSize: 16, color: colors.ink, backgroundColor: colors.surface,
  },
  button: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
});
