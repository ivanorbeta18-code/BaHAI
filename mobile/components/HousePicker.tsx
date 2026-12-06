import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { HouseRow } from '../src/lib/houses';
import { colors } from './ui';

// Shown only when a landlord owns more than one boarding house.
export function HousePicker({ houses, value, onChange, label }:
  { houses: HouseRow[]; value: string | null; onChange: (id: string) => void; label?: string }) {
  const { t } = useTranslation();
  if (houses.length < (label ? 1 : 2)) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label ?? t('house.pick', 'Boarding house')}</Text>
      <View style={s.row}>
        {houses.map(h => {
          const on = h.id === value;
          return (
            <Pressable key={h.id} accessibilityRole="button" accessibilityState={{ selected: on }}
              onPress={() => onChange(h.id)} style={[s.chip, on && s.on]}>
              <Text style={[s.text, on && { color: '#fff' }]}>{h.name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', color: colors.ink },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: colors.accent, justifyContent: 'center' },
  on: { backgroundColor: colors.accent },
  text: { fontSize: 15, fontWeight: '500', color: colors.accent },
});
