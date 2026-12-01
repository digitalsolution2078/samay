import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { DEFAULT_TIMEZONE, localDateKey } from '@samay/core';
import { correctionKindFor, describeError } from '../src/attendance/errors';
import { fmtInstantDate, fmtTime } from '../src/lib/format';
import { displayStatus } from '../src/offline/queue';
import { useApp } from '../src/state/app';
import { useSync } from '../src/state/sync';
import { Banner, Button, Card, Screen, StatusChip, Txt, spacing } from '../src/ui/kit';

/** Everything queued on this phone: pending sync, synced (with server status) and rejected (with correction link). */
export default function OfflineRecords() {
  const { t, prefs, me, colors } = useApp();
  const { items, online, syncing, flush, dismiss, persistent } = useSync();
  const router = useRouter();
  const tzFor = (orgId: string) => me?.organizations.find((o) => o.id === orgId)?.timezone ?? DEFAULT_TIMEZONE;
  const orgName = (orgId: string) => me?.organizations.find((o) => o.id === orgId)?.name ?? '';
  const pending = items.some((i) => i.status === 'pending' || i.status === 'sending');

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {!persistent ? <Banner tone="danger" icon="alert" text={t('x.sync.notPersistent')} /> : null}
      {!online ? <Banner tone="warning" icon="cloudOff" text={t('common.offline')} /> : null}
      {pending ? (
        <Button label={syncing ? t('x.sync.syncing') : t('x.sync.now')} icon="sync" loading={syncing} disabled={!online} onPress={() => void flush(true)} />
      ) : null}
      {items.length === 0 ? <Txt variant="muted">{t('x.sync.empty')}</Txt> : null}
      {[...items].reverse().map((i) => {
        const tz = tzFor(i.orgId);
        const at = new Date(i.deviceRecordedAt);
        const status = displayStatus(i);
        return (
          <Card key={i.clientEventId}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2] }}>
              <Txt style={{ fontWeight: '600', flex: 1 }}>{t(`x.event.${i.body.type}`)}</Txt>
              <StatusChip status={status} />
            </View>
            <Txt variant="small">
              {t('x.sync.recordedAt', { time: `${fmtInstantDate(at, tz, prefs)} ${fmtTime(at, tz, prefs)}` })}
              {orgName(i.orgId) ? ` · ${orgName(i.orgId)}` : ''}
            </Txt>
            {i.status === 'pending' || i.status === 'sending' ? <Txt variant="small">{t('x.sync.willRetry')}</Txt> : null}
            {i.status === 'synced' ? <Txt variant="small">{t('x.sync.syncedAs', { status: t(`verification.${status}`) })}</Txt> : null}
            {i.status === 'rejected' ? (
              <>
                <Txt color={colors.danger}>
                  {(() => {
                    const info = describeError(i.rejectCode ?? '');
                    return t(info.key, info.vars);
                  })()}
                </Txt>
                <Txt variant="small">{t('x.sync.rejectedHelp')}</Txt>
                <Button
                  label={t('x.checkin.requestCorrection')}
                  variant="secondary"
                  onPress={() => router.push({ pathname: '/correction', params: { workDate: localDateKey(at, tz), kind: correctionKindFor(i.rejectCode) } })}
                />
                <Button label={t('x.sync.dismiss')} variant="ghost" onPress={() => void dismiss(i.clientEventId)} />
              </>
            ) : null}
          </Card>
        );
      })}
    </Screen>
  );
}
