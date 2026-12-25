import React from 'react';
import { View, Text, TextInput, StyleSheet, TextInputProps, ViewStyle } from 'react-native';
import { useTokens } from '../theme/ThemeContext';

interface FieldProps extends TextInputProps {
  label?: string;
  // Shown after the label without upper-casing ("×10³/µL" must not become "/ML").
  unit?: string;
  containerStyle?: ViewStyle;
}

export function Field({ label, unit, containerStyle, style, ...rest }: FieldProps) {
  const t = useTokens();
  return (
    <View style={containerStyle}>
      {label ? (
        <Text style={[styles.label, { color: t.ink3 }]}>
          {label}
          {unit ? <Text style={styles.unit}> ({unit})</Text> : null}
        </Text>
      ) : null}
      <TextInput
        placeholderTextColor={t.ink4}
        style={[
          styles.input,
          {
            color: t.ink,
            backgroundColor: t.surface2,
            borderColor: t.line,
          },
          style,
        ]}
        {...rest}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  unit: {
    textTransform: 'none',
    fontWeight: '600',
    letterSpacing: 0,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    width: '100%',
  },
});
