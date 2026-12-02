import React, { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { DEFAULT_TIMEZONE, localDateKey } from '@samay/core';
import type { LeaveBalancesResponse, LeaveRequest } from '../../src/api/types';
import { errorText } from '../../src/lib/errorText';
import { fmtDateKey, fmtNumber } from '../../src/lib/format';
import { useApp } from '../../src/state/app';
import { Banner, Button, Card, Chip, Loading, Screen, Txt, spacing } from '../../src/ui/kit';

export default function LeaveTab() {
  const { t, prefs, api, orgId, org } = useApp();
  const router = useRouter();
  const [balances, setBalances] = useState<LeaveBalancesResponse | null>(null);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    try {
      const [b, r] = await Promise.all([api.leaveBalances(), api.myLeaveRequests()]);
      setBalances(b);
      setRequests(r.requests);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setLoading(false);
    }
  }, [api, orgId, t]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const cancel = (r: LeaveRequest) =>
    Alert.alert(t('x.leave.cancel'), t('x.leave.cancelConfirm'), [
      { text: t('common.back'), style: 'cancel' },
      {
        text: t('x.leave.cancel'),
        style: 'destructive',
        onPress: () =>
          void api
            .cancelLeave(r.id)
            .then(load)
            .catch((e: unknown) => setError(errorText(t, e))),
      },
    ]);

  const todayIso = localDateKey(new Date(), org?.timezone ?? DEFAULT_TIMEZONE);

  return (
    <Screen onRefresh={() => void load()} refreshing={loading}>
      <Txt variant="title">{t('nav.leave')}</Txt>
      <Button label={t('leave.request')} size="lg" icon="calendar" onPress={() => router.push('/leave-request')} />
      {error ? <Banner tone="danger" icon="alert" text={error} actionLabel={t('common.retry')} onAction={() => void load()} /> : null}
      {loading && !balances ? <Loading /> : null}

      {balances ? (
        <Card>
          <Txt variant="h2">{t('x.leave.balances')}</Txt>
          <Txt variant="small">
            {fmtDateKey(balances.period.start, prefs)} – {fmtDateKey(balances.period.end, prefs)}
          </Txt>
          {balances.balances.length === 0 ? <Txt variant="muted">{t('x.leave.noTypes')}</Txt> : null}
          {balances.balances.map((b) => (
            <View
              key={b.leaveTypeId}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2], paddingVertical: spacing[1] }}
            >
              <View style={{ flex: 1 }}>
                <Txt>{prefs.locale === 'ne' && b.nameNe ? b.nameNe : b.name}</Txt>
                <Txt variant="small">{t('x.leave.usedPending', { used: fmtNumber(b.used, prefs), pending: fmtNumber(b.pending, prefs) })}</Txt>
              </View>
              <Chip
                tone={b.unlimited ? 'neutral' : b.available > 0 ? 'success' : 'warning'}
                label={b.unlimited ? t('x.leave.unlimited') : t('x.leave.available', { count: fmtNumber(b.available, prefs) })}
              />
            </View>
          ))}
        </Card>
      ) : null}

      <Txt variant="h2">{t('x.leave.myRequests')}</Txt>
      {requests.length === 0 && !loading ? <Txt variant="muted">{t('x.common.noData')}</Txt> : null}
      {requests.map((r) => {
        const cancellable = r.status === 'pending' || (r.status === 'approved' && r.startDate > todayIso);
        return (
          <Card key={r.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing[2] }}>
              <Txt style={{ fontWeight: '600', flex: 1 }}>{prefs.locale === 'ne' && r.leaveTypeNameNe ? r.leaveTypeNameNe : r.leaveTypeName}</Txt>
              <Chip
                tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : r.status === 'pending' ? 'warning' : 'neutral'}
                label={t(`leave.status.${r.status}`)}
              />
            </View>
            <Txt variant="muted">
              {fmtDateKey(r.startDate, prefs)}
              {r.endDate !== r.startDate ? ` – ${fmtDateKey(r.endDate, prefs)}` : ''} · {t('leave.days', { count: fmtNumber(r.days, prefs) })}
            </Txt>
            <Txt variant="small">{r.reason}</Txt>
            {cancellable ? <Button label={t('x.leave.cancel')} variant="ghost" onPress={() => cancel(r)} /> : null}
          </Card>
        );
      })}
    </Screen>
  );
}
