import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { DEFAULT_TIMEZONE, localDateKey, zonedToUtc } from '@samay/core';
import type { CorrectionKind, CorrectionRequestBody } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { parseHmInput } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { useToday } from '../src/state/today';
import { DateField } from '../src/ui/DatePicker';
import { Banner, Button, Card, Field, Screen, Segmented, Txt, spacing } from '../src/ui/kit';

const KINDS: CorrectionKind[] = [
  'missed_check_in',
  'missed_check_out',
  'location_failure',
  'offline_sync',
  'wrong_status',
  'wrong_shift',
  'fieldwork',
  'other',
];

/** POST /v1/corrections — times are entered as local wall-clock HH:mm in the organization's timezone. */
export default function Correction() {
  const params = useLocalSearchParams<{ workDate?: string; kind?: string; targetEventId?: string }>();
  const { t, api, org, colors } = useApp();
  const today = useToday();
  const router = useRouter();
  const tz = today.data?.timezone ?? org?.timezone ?? DEFAULT_TIMEZONE;
  const todayKey = localDateKey(new Date(), tz);
  const [workDate, setWorkDate] = useState<string>(
    typeof params.workDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.workDate) ? params.workDate : todayKey,
  );
  const [kind, setKind] = useState<CorrectionKind>(KINDS.includes(params.kind as CorrectionKind) ? (params.kind as CorrectionKind) : 'missed_check_out');
  const [inTime, setIn] = useState('');
  const [outTime, setOut] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    setError(null);
    const proposed: CorrectionRequestBody['proposed'] = [];
    const inMin = inTime.trim() ? parseHmInput(inTime) : null;
    const outMin = outTime.trim() ? parseHmInput(outTime) : null;
    if ((inTime.trim() && inMin === null) || (outTime.trim() && outMin === null)) return setError(t('x.corr.invalidTime'));
    if (inMin !== null) proposed.push({ type: 'check_in', at: zonedToUtc(workDate, inMin, tz).toISOString() });
    if (outMin !== null) {
      // A check-out earlier than the check-in means the shift crossed midnight.
      const m = inMin !== null && outMin <= inMin ? outMin + 1440 : outMin;
      proposed.push({ type: 'check_out', at: zonedToUtc(workDate, m, tz).toISOString() });
    }
    const target = typeof params.targetEventId === 'string' ? params.targetEventId : undefined;
    if (proposed.length === 0 && !target) return setError(t('x.corr.needTimeOrTarget'));
    if (reason.trim().length < 5) return setError(t('x.corr.reasonHint'));
    setBusy(true);
    try {
      await api.requestCorrection({ workDate, kind, proposed, targetEventId: target, reason: reason.trim() });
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
        <Banner tone="success" icon="check" text={t('x.corr.sent')} />
        <Button label={t('common.done')} size="lg" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Card>
        <DateField label={t('x.corr.date')} value={workDate} onChange={setWorkDate} maxDate={todayKey} />
        <Txt variant="label">{t('x.corr.kind')}</Txt>
        <View style={{ gap: spacing[2] }}>
          {[0, 2, 4, 6].map((i) => (
            <Segmented key={i} value={kind} onChange={setKind} options={KINDS.slice(i, i + 2).map((k) => ({ value: k, label: t(`correction.type.${k}`) }))} />
          ))}
        </View>
      </Card>
      <Card>
        <Field
          label={t('x.corr.time', { action: t('attendance.checkIn') })}
          value={inTime}
          onChangeText={setIn}
          placeholder="09:00"
          keyboardType="numbers-and-punctuation"
          maxLength={5}
        />
        <Field
          label={t('x.corr.time', { action: t('attendance.checkOut') })}
          value={outTime}
          onChangeText={setOut}
          placeholder="17:00"
          keyboardType="numbers-and-punctuation"
          maxLength={5}
        />
        <Field
          label={t('common.reason')}
          value={reason}
          onChangeText={setReason}
          multiline
          maxLength={1000}
          hint={t('x.corr.reasonHint')}
          style={{ minHeight: 96, textAlignVertical: 'top', paddingTop: 12 }}
        />
      </Card>
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      <Button label={t('common.submit')} size="lg" loading={busy} onPress={() => void submit()} />
    </Screen>
  );
}
