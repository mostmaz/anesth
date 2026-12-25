import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTokens } from '../theme/ThemeContext';

interface ChipsProps<T extends string | number> {
  options: Array<{ value: T; label: string }>;
  value: T | null | undefined;
  onChange: (v: T | null) => void;
  disabled?: boolean;
  // Tapping the selected chip again clears the choice (default: yes).
  allowClear?: boolean;
  // 'crit' tints the selected chip red (used for warnings).
  tone?: 'accent' | 'crit';
}

// A row of selectable chips — the app's replacement for a dropdown.
export function Chips<T extends string | number>({ options, value, onChange, disabled, allowClear = true, tone = 'accent' }: ChipsProps<T>) {
  const t = useTokens();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, opacity: disabled ? 0.45 : 1 }}>
      {options.map(o => {
        const on = value === o.value;
        const border = on ? (tone === 'crit' ? t.critLine : t.accent) : t.line2;
        const bg = on ? (tone === 'crit' ? t.critBg : t.accentSoft) : t.surface;
        const fg = on ? (tone === 'crit' ? t.critFg : t.accentInk) : t.ink2;
        return (
          <Pressable
            key={String(o.value)}
            disabled={disabled}
            onPress={() => onChange(on && allowClear ? null : o.value)}
            style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: border, backgroundColor: bg }}
          >
            <Text style={{ fontSize: 12, fontWeight: on ? '700' : '500', color: fg }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Small upper-case label used above a group of chips or fields.
export function GroupLabel({ children }: { children: React.ReactNode }) {
  const t = useTokens();
  return (
    <Text style={{ fontSize: 11, fontWeight: '700', color: t.ink3, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 }}>
      {children}
    </Text>
  );
}
