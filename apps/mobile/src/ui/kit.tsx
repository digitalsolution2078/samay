/**
 * Small UI kit on top of the shared design tokens (@samay/core/design/tokens, PROVISIONAL brand colours).
 * Touch targets ≥ 48dp, system fonts (which render Devanagari on Android and iOS), light + dark themes.
 */
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type VerificationStatus, tokens } from '@samay/core';
import { useApp } from '../state/app';
import { Icon, type IconName } from './icons';

const { spacing, radius, fontSize, minTouchTarget } = tokens;

export function Screen({
  children,
  scroll = true,
  refreshing,
  onRefresh,
  edges = ['top', 'left', 'right'],
  contentStyle,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  edges?: Array<'top' | 'bottom' | 'left' | 'right'>;
  contentStyle?: ViewStyle;
}) {
  const { colors } = useApp();
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.background }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[{ padding: spacing[4], gap: spacing[3], paddingBottom: spacing[10] }, contentStyle]}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1, padding: spacing[4], gap: spacing[3] }, contentStyle]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

type Variant = 'display' | 'title' | 'h2' | 'body' | 'muted' | 'small' | 'label';

export function Txt({
  children,
  variant = 'body',
  color,
  style,
  center,
  numberOfLines,
  accessibilityRole,
}: {
  children: React.ReactNode;
  variant?: Variant;
  color?: string;
  style?: TextStyle;
  center?: boolean;
  numberOfLines?: number;
  accessibilityRole?: 'header' | 'text' | 'alert';
}) {
  const { colors } = useApp();
  const v: Record<Variant, TextStyle> = {
    display: { fontSize: fontSize.clock, fontWeight: '700', fontVariant: ['tabular-nums'] },
    title: { fontSize: fontSize.xl, fontWeight: '700' },
    h2: { fontSize: fontSize.lg, fontWeight: '600' },
    body: { fontSize: fontSize.md },
    muted: { fontSize: fontSize.sm, color: colors.textMuted },
    small: { fontSize: fontSize.xs, color: colors.textMuted },
    label: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textMuted },
  };
  return (
    <Text
      accessibilityRole={accessibilityRole ?? (variant === 'title' || variant === 'h2' ? 'header' : undefined)}
      numberOfLines={numberOfLines}
      style={[{ color: colors.text, lineHeight: undefined }, v[variant], color ? { color } : null, center ? { textAlign: 'center' } : null, style]}
    >
      {children}
    </Text>
  );
}

export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { colors } = useApp();
  const s: ViewStyle = {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing[4],
    gap: spacing[2],
  };
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [s, pressed ? { opacity: 0.8 } : null, style]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[s, style]}>{children}</View>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled,
  loading,
  icon,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  size?: 'md' | 'lg' | 'xl';
  disabled?: boolean;
  loading?: boolean;
  icon?: IconName;
  accessibilityHint?: string;
  style?: ViewStyle;
}) {
  const { colors } = useApp();
  const bg = { primary: colors.primary, secondary: colors.surfaceAlt, danger: colors.danger, ghost: 'transparent', success: colors.success }[variant];
  const fg = variant === 'secondary' || variant === 'ghost' ? colors.text : variant === 'primary' ? colors.primaryText : '#FFFFFF';
  const h = size === 'xl' ? 72 : size === 'lg' ? 56 : minTouchTarget;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      accessibilityHint={accessibilityHint}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: h,
          borderRadius: size === 'xl' ? radius.xl : radius.md,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: spacing[2],
          paddingHorizontal: spacing[4],
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
          borderWidth: variant === 'ghost' ? StyleSheet.hairlineWidth : 0,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} color={fg} size={size === 'xl' ? 28 : 20} /> : null}
      <Text style={{ color: fg, fontSize: size === 'xl' ? fontSize.xl : fontSize.md, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export function Chip({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const { colors } = useApp();
  const map: Record<Tone, [string, string]> = {
    success: [colors.successBg, colors.success],
    warning: [colors.warningBg, colors.warning],
    danger: [colors.dangerBg, colors.danger],
    info: [colors.infoBg, colors.info],
    neutral: [colors.surfaceAlt, colors.textMuted],
  };
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: radius.full, paddingHorizontal: spacing[3], paddingVertical: 4, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: fontSize.xs, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export const verificationTone = (s: VerificationStatus): Tone =>
  s === 'verified' ? 'success' : s === 'corrected' ? 'info' : s === 'rejected' ? 'danger' : 'warning';

export function StatusChip({ status }: { status: VerificationStatus }) {
  const { t } = useApp();
  return <Chip label={t(`verification.${status}`)} tone={verificationTone(status)} />;
}

export function Field({ label, error, hint, style, ...rest }: TextInputProps & { label: string; error?: string | null; hint?: string }) {
  const { colors } = useApp();
  return (
    <View style={{ gap: spacing[1] }}>
      <Txt variant="label">{label}</Txt>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textMuted}
        style={[
          {
            minHeight: minTouchTarget,
            borderWidth: 1,
            borderColor: error ? colors.danger : colors.border,
            borderRadius: radius.md,
            paddingHorizontal: spacing[3],
            color: colors.text,
            backgroundColor: colors.surface,
            fontSize: fontSize.md,
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <Txt variant="small" color={colors.danger}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="small">{hint}</Txt>
      ) : null}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  label?: string;
}) {
  const { colors } = useApp();
  return (
    <View style={{ gap: spacing[1] }}>
      {label ? <Txt variant="label">{label}</Txt> : null}
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: radius.md, padding: 4, gap: 4 }}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(o.value)}
              style={{
                flex: 1,
                minHeight: 44,
                borderRadius: radius.sm,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? colors.surface : 'transparent',
                paddingHorizontal: spacing[2],
              }}
            >
              <Text style={{ color: active ? colors.primary : colors.text, fontWeight: active ? '700' : '500', fontSize: fontSize.sm, textAlign: 'center' }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function KeyValue({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing[3], alignItems: 'center' }}>
      <Txt variant="muted">{label}</Txt>
      {typeof value === 'string' || typeof value === 'number' ? <Txt style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Txt> : value}
    </View>
  );
}

export function ListItem({
  title,
  subtitle,
  onPress,
  icon,
  right,
  danger,
}: {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  icon?: IconName;
  right?: React.ReactNode;
  danger?: boolean;
}) {
  const { colors } = useApp();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        paddingVertical: spacing[2],
        opacity: pressed ? 0.7 : 1,
      })}
    >
      {icon ? <Icon name={icon} color={danger ? colors.danger : colors.primary} /> : null}
      <View style={{ flex: 1 }}>
        <Txt color={danger ? colors.danger : undefined}>{title}</Txt>
        {subtitle ? <Txt variant="small">{subtitle}</Txt> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron" size={18} color={colors.textMuted} /> : null)}
    </Pressable>
  );
}

export function Banner({
  tone,
  text,
  actionLabel,
  onAction,
  icon,
}: {
  tone: Tone;
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: IconName;
}) {
  const { colors } = useApp();
  const map: Record<Tone, [string, string]> = {
    success: [colors.successBg, colors.success],
    warning: [colors.warningBg, colors.warning],
    danger: [colors.dangerBg, colors.danger],
    info: [colors.infoBg, colors.info],
    neutral: [colors.surfaceAlt, colors.text],
  };
  const [bg, fg] = map[tone];
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: bg, borderRadius: radius.md, padding: spacing[3], gap: spacing[2] }}>
      <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'flex-start' }}>
        {icon ? <Icon name={icon} color={fg} size={20} /> : null}
        <Text style={{ color: fg, flex: 1, fontSize: fontSize.sm, lineHeight: 20 }}>{text}</Text>
      </View>
      {actionLabel && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction} style={{ minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' }}>
          <Text style={{ color: fg, fontWeight: '700', textDecorationLine: 'underline' }}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function ToggleRow({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const { colors } = useApp();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: minTouchTarget }}>
      <View style={{ flex: 1 }}>
        <Txt>{label}</Txt>
        {hint ? <Txt variant="small">{hint}</Txt> : null}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.border }} />
    </View>
  );
}

export function Loading() {
  const { colors } = useApp();
  return (
    <View style={{ padding: spacing[8], alignItems: 'center' }}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function Divider() {
  const { colors } = useApp();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

export { spacing, radius, fontSize };
