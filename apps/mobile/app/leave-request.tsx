import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { DEFAULT_TIMEZONE, localDateKey } from '@samay/core';
import type { LeaveBalance } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { fmtNumber } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { DateField } from '../src/ui/DatePicker';
import { Banner, Button, Card, Field, Loading, Screen, Segmented, ToggleRow, Txt, spacing } from '../src/ui/kit';

/** POST /v1/leave/requests with BS/AD date pickers (BS month grid from @samay/core). */
export default function LeaveRequestScreen() {
  const { t, prefs, api, org, colors } = useApp();
  const router = useRouter();
  const tz = org?.timezone ?? DEFAULT_TIMEZONE;
  const todayKey = localDateKey(new Date(), tz);
  const [types, setTypes] = useState<LeaveBalance[] | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [start, setStart] = useState(todayKey);
  const [end, setEnd] = useState(todayKey);
  const [startHalf, setStartHalf] = useState(false);
  const [endHalf, setEndHalf] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    api
      .leaveBalances()
      .then((b) => {
        setTypes(b.balances);
        setTypeId(b.balances[0]?.leaveTypeId ?? null);
      })
      .catch((e: unknown) => setError(errorText(t, e)));
  }, [api, t]);

  const type = types?.find((x) => x.leaveTypeId === typeId) ?? null;

  const submit = async () => {
    setError(null);
    if (!typeId) return;
    if (end < start) return setError(t('x.leave.endBeforeStart'));
    if (reason.trim().length < 3) return setError(t('x.leave.reason'));
    setBusy(true);
    try {
      await api.requestLeave({
        leaveTypeId: typeId,
        startDate: start,
        endDate: end,
        startHalf: !!type?.allowHalfDay && startHalf,
        endHalf: !!type?.allowHalfDay && endHalf && end !== start,
        reason: reason.trim(),
      });
      setSent(true);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        <Banner tone="success" icon="check" text={t('x.leave.sent')} />
        <Button label={t('common.done')} size="lg" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {!types && !error ? <Loading /> : null}
      {types && types.length === 0 ? <Banner tone="warning" text={t('x.leave.noTypes')} /> : null}
      {types && types.length > 0 ? (
        <>
          <Card>
            <Txt variant="label">{t('leave.type')}</Txt>
            <View style={{ gap: spacing[2] }}>
              {Array.from({ length: Math.ceil(types.length / 2) }, (_, i) => types.slice(i * 2, i * 2 + 2)).map((pair, i) => (
                <Segmented
                  key={i}
                  value={typeId ?? ''}
                  onChange={setTypeId}
                  options={pair.map((b) => ({
                    value: b.leaveTypeId,
                    label: `${prefs.locale === 'ne' && b.nameNe ? b.nameNe : b.name}${b.unlimited ? '' : ` (${fmtNumber(b.available, prefs)})`}`,
                  }))}
                />
              ))}
            </View>
          </Card>
          <Card>
            <DateField
              label={t('leave.from')}
              value={start}
              onChange={(d) => {
                setStart(d);
                if (end < d) setEnd(d);
              }}
            />
            <DateField label={t('leave.to')} value={end} onChange={setEnd} minDate={start} />
            {type?.allowHalfDay ? (
              <>
                <ToggleRow label={t('x.leave.startHalf')} value={startHalf} onChange={setStartHalf} />
                {end !== start ? <ToggleRow label={t('x.leave.endHalf')} value={endHalf} onChange={setEndHalf} /> : null}
              </>
            ) : null}
            <Field
              label={t('x.leave.reason')}
              value={reason}
              onChangeText={setReason}
              multiline
              maxLength={1000}
              style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }}
            />
          </Card>
          <Button label={t('common.submit')} size="lg" loading={busy} disabled={!typeId} onPress={() => void submit()} />
        </>
      ) : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Screen>
  );
}
