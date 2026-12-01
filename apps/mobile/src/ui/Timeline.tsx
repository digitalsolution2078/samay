import React from 'react';
import { Pressable, View } from 'react-native';
import type { TimelineItem } from '../attendance/today';
import { describeError } from '../attendance/errors';
import { fmtTime } from '../lib/format';
import { useApp } from '../state/app';
import { Icon } from './icons';
import { StatusChip, Txt, spacing } from './kit';

export function eventLabelKey(type: TimelineItem['type']) {
  return `x.event.${type}` as const;
}

export function Timeline({ items, tz, onCorrection }: { items: TimelineItem[]; tz: string; onCorrection?: (item: TimelineItem) => void }) {
  const { t, prefs, colors } = useApp();
  return (
    <View style={{ gap: spacing[2] }}>
      {items.map((i) => {
        const type = i.type === 'manual_adjustment' && i.adjustmentOf ? i.adjustmentOf : i.type;
        return (
          <View key={i.id} style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'flex-start' }}>
            <View
              style={{
                width: 4,
                alignSelf: 'stretch',
                borderRadius: 2,
                backgroundColor: i.status === 'verified' ? colors.success : i.status === 'rejected' ? colors.danger : colors.warning,
              }}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2] }}>
                <Txt style={{ fontWeight: '600', flexShrink: 1 }}>
                  {t(eventLabelKey(type))} · {fmtTime(i.at, tz, prefs)}
                </Txt>
                <StatusChip status={i.status} />
              </View>
              {i.isOffline ? (
                <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
                  <Icon name="cloudOff" size={14} color={colors.textMuted} />
                  <Txt variant="small">{t('x.att.offline')}</Txt>
                </View>
              ) : null}
              {i.reviewNote ? <Txt variant="small">{t('x.att.reviewNote', { note: i.reviewNote })}</Txt> : null}
              {i.status === 'rejected' && i.rejectCode ? (
                <Txt variant="small" color={colors.danger}>
                  {(() => {
                    const info = describeError(i.rejectCode);
                    return t(info.key, info.vars);
                  })()}
                </Txt>
              ) : null}
              {i.status === 'rejected' && onCorrection ? (
                <Pressable
                  accessibilityRole="link"
                  onPress={() => onCorrection(i)}
                  style={{ minHeight: 40, justifyContent: 'center', alignSelf: 'flex-start' }}
                >
                  <Txt variant="small" color={colors.primary} style={{ textDecorationLine: 'underline', fontWeight: '700' }}>
                    {t('x.checkin.requestCorrection')}
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
