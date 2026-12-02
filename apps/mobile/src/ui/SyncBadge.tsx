import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../state/app';
import { useSync } from '../state/sync';
import { Icon } from './icons';
import { radius, spacing } from './kit';

/** Small status pill: offline / syncing / N pending / N not accepted / all synced. Tapping opens the offline records. */
export function SyncBadge() {
  const { t, colors, orgId } = useApp();
  const { items, online, syncing } = useSync();
  const router = useRouter();
  const mine = items.filter((i) => !orgId || i.orgId === orgId);
  const pending = mine.filter((i) => i.status === 'pending' || i.status === 'sending').length;
  const rejected = mine.filter((i) => i.status === 'rejected').length;

  let label: string;
  let fg = colors.success;
  let bg = colors.successBg;
  let icon: 'check' | 'cloudOff' | 'sync' | 'alert' = 'check';
  if (rejected > 0) {
    label = t('x.sync.rejected', { count: rejected });
    fg = colors.danger;
    bg = colors.dangerBg;
    icon = 'alert';
  } else if (!online) {
    label = pending > 0 ? `${t('x.sync.offline')} · ${t('x.sync.pending', { count: pending })}` : t('x.sync.offline');
    fg = colors.warning;
    bg = colors.warningBg;
    icon = 'cloudOff';
  } else if (syncing && pending > 0) {
    label = t('x.sync.syncing');
    fg = colors.info;
    bg = colors.infoBg;
    icon = 'sync';
  } else if (pending > 0) {
    label = t('x.sync.pending', { count: pending });
    fg = colors.warning;
    bg = colors.warningBg;
    icon = 'sync';
  } else {
    label = t('x.sync.synced');
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push('/offline-records')} hitSlop={8}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing[1],
          backgroundColor: bg,
          paddingHorizontal: spacing[3],
          paddingVertical: 6,
          borderRadius: radius.full,
        }}
      >
        <Icon name={icon} size={14} color={fg} />
        <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
      </View>
    </Pressable>
  );
}
