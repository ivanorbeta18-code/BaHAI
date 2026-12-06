import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './ui';

export function Card({ children, onPress }: { children: ReactNode; onPress?: () => void }) {
  if (onPress) return <Pressable accessibilityRole="button" onPress={onPress} style={s.card}>{children}</Pressable>;
  return <View style={s.card}>{children}</View>;
}
export function CardTitle({ children }: { children: ReactNode }) { return <Text style={s.title}>{children}</Text>; }
export function Muted({ children }: { children: ReactNode }) { return <Text style={s.muted}>{children}</Text>; }
export function Chip({ label, tone = 'ok' }: { label: string; tone?: 'ok' | 'warn' | 'bad' | 'plain' }) {
  return <Text style={[s.chip, tones[tone]]}>{label}</Text>;
}
export function SmallButton({ title, onPress, tone = 'accent', disabled }:
  { title: string; onPress: () => void; tone?: 'accent' | 'bad'; disabled?: boolean }) {
  const c = tone === 'bad' ? colors.bad : colors.accent;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} hitSlop={6}
      style={({ pressed }) => [s.small, { borderColor: c }, (pressed || disabled) && { opacity: 0.6 }]}>
      <Text style={[s.smallT, { color: c }]}>{title}</Text>
    </Pressable>
  );
}
export function Row({ children }: { children: ReactNode }) { return <View style={s.row}>{children}</View>; }

const tones = StyleSheet.create({
  ok: { color: colors.accent, backgroundColor: '#E6F0ED' },
  warn: { color: '#A8660D', backgroundColor: '#FBF0DD' },
  bad: { color: colors.bad, backgroundColor: '#FBE9E7' },
  plain: { color: colors.muted, backgroundColor: colors.surface },
});
const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 14, gap: 6 },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink },
  muted: { fontSize: 13, color: colors.muted },
  chip: { alignSelf: 'flex-start', fontSize: 12, fontWeight: '600', paddingHorizontal: 10, paddingVertical: 2, borderRadius: 99, overflow: 'hidden' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  small: { minHeight: 40, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, justifyContent: 'center' },
  smallT: { fontSize: 15, fontWeight: '600' },
});
