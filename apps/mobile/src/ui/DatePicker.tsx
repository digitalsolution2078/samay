/**
 * BS/AD date picker: a simple month grid built from @samay/core's calendar tables (src/calendar/grid.ts).
 * Defaults to the user's calendar; a toggle switches between Bikram Sambat and Gregorian.
 */
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { type CalendarSystem, type DateKey, formatDigits } from '@samay/core';
import { type MonthRef, isProvisionalMonth, isSupportedMonth, monthGrid, monthOf, shiftMonth } from '../calendar/grid';
import { fmtDateKey, monthTitle, numeralsFor, otherCalendar, shortWeekday } from '../lib/format';
import { useApp } from '../state/app';
import { Icon } from './icons';
import { Button, Txt, radius, spacing } from './kit';

export function DatePicker({
  visible,
  value,
  onSelect,
  onClose,
  minDate,
  maxDate,
  title,
}: {
  visible: boolean;
  value: DateKey;
  onSelect: (d: DateKey) => void;
  onClose: () => void;
  minDate?: DateKey;
  maxDate?: DateKey;
  title?: string;
}) {
  const { t, prefs, colors } = useApp();
  const [calendar, setCalendar] = useState<CalendarSystem>(prefs.calendar);
  const [month, setMonth] = useState<MonthRef>(() => monthOf(value, prefs.calendar));
  useEffect(() => {
    if (visible) setMonth(monthOf(value, calendar));
  }, [visible, value, calendar]);

  const numerals = numeralsFor(prefs);
  const weeks = isSupportedMonth(month) ? monthGrid(month) : [];
  const canGo = (d: number) => isSupportedMonth(shiftMonth(month, d));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: spacing[4] }} onPress={onClose}>
        <Pressable style={{ backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing[4], gap: spacing[3] }} onPress={() => undefined}>
          {title ? <Txt variant="h2">{title}</Txt> : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('x.att.prev')}
              disabled={!canGo(-1)}
              onPress={() => setMonth(shiftMonth(month, -1))}
              style={{ padding: spacing[3], transform: [{ rotate: '180deg' }] }}
            >
              <Icon name="chevron" color={colors.text} />
            </Pressable>
            <Txt variant="h2">{monthTitle(month, prefs)}</Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('x.att.next')}
              disabled={!canGo(1)}
              onPress={() => setMonth(shiftMonth(month, 1))}
              style={{ padding: spacing[3] }}
            >
              <Icon name="chevron" color={colors.text} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {[0, 1, 2, 3, 4, 5, 6].map((w) => (
              <Text key={w} style={{ flex: 1, textAlign: 'center', color: w === 6 ? colors.danger : colors.textMuted, fontSize: 12, fontWeight: '600' }}>
                {shortWeekday(w, prefs)}
              </Text>
            ))}
          </View>
          {weeks.map((week, wi) => (
            <View key={wi} style={{ flexDirection: 'row' }}>
              {week.map((cell, ci) => {
                if (!cell) return <View key={ci} style={{ flex: 1, height: 44 }} />;
                const disabled = (minDate !== undefined && cell.dateKey < minDate) || (maxDate !== undefined && cell.dateKey > maxDate);
                const selected = cell.dateKey === value;
                return (
                  <Pressable
                    key={ci}
                    accessibilityRole="button"
                    accessibilityLabel={fmtDateKey(cell.dateKey, prefs, month.calendar)}
                    accessibilityState={{ selected, disabled }}
                    disabled={disabled}
                    onPress={() => {
                      onSelect(cell.dateKey);
                      onClose();
                    }}
                    style={{
                      flex: 1,
                      height: 44,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: radius.full,
                      backgroundColor: selected ? colors.primary : 'transparent',
                      opacity: disabled ? 0.3 : 1,
                    }}
                  >
                    <Text
                      style={{ color: selected ? colors.primaryText : cell.weekday === 6 ? colors.danger : colors.text, fontWeight: selected ? '700' : '500' }}
                    >
                      {formatDigits(cell.day, numerals)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          {isProvisionalMonth(month) ? <Txt variant="small">{t('x.cal.provisional')}</Txt> : null}
          <View style={{ flexDirection: 'row', gap: spacing[2] }}>
            <Button
              style={{ flex: 1 }}
              variant="secondary"
              label={t('x.cal.show', { calendar: otherCalendar(calendar) })}
              onPress={() => setCalendar(otherCalendar(calendar))}
            />
            <Button style={{ flex: 1 }} variant="ghost" label={t('common.cancel')} onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** A field-like button that opens the picker and shows the date in the preferred + secondary calendar. */
export function DateField({
  label,
  value,
  onChange,
  minDate,
  maxDate,
}: {
  label: string;
  value: DateKey;
  onChange: (d: DateKey) => void;
  minDate?: DateKey;
  maxDate?: DateKey;
}) {
  const { prefs, colors } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: spacing[1] }}>
      <Txt variant="label">{label}</Txt>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${fmtDateKey(value, prefs)}`}
        onPress={() => setOpen(true)}
        style={{
          minHeight: 48,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.md,
          paddingHorizontal: spacing[3],
          justifyContent: 'center',
          backgroundColor: colors.surface,
        }}
      >
        <Txt>{fmtDateKey(value, prefs)}</Txt>
        <Txt variant="small">{fmtDateKey(value, prefs, otherCalendar(prefs.calendar))}</Txt>
      </Pressable>
      <DatePicker visible={open} value={value} onSelect={onChange} onClose={() => setOpen(false)} minDate={minDate} maxDate={maxDate} title={label} />
    </View>
  );
}
