/**
 * Check-in / check-out / break flow, designed for minimal taps:
 *   Home button → (first time only: location explainer → OS prompt) → fresh GPS fix → [QR scan if required]
 *   → auto-submit when nothing needs the employee's attention, otherwise a short review step.
 * Location is read ONLY here, at the moment of the action. The geofence shown is a preview; the server decides.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { DEFAULT_TIMEZONE, localDateKey, parseQr } from '@samay/core';
import type { AttendanceEventBody, UiAction } from '../src/api/types';
import { correctionKindFor, describeError, type ErrorInfo } from '../src/attendance/errors';
import { type SubmitOutcome, submitAttendance } from '../src/attendance/submit';
import { eventTypeFor, methodFor, planFor } from '../src/attendance/today';
import { fmtTime } from '../src/lib/format';
import { type RawFix, acquireFix, previewGeofence, toLocationPayload } from '../src/location/fix';
import { appVersion, getDeviceId } from '../src/platform/device';
import { getLocationPermission, locationServicesEnabled, readFix, requestLocationPermission } from '../src/platform/location';
import { useApp } from '../src/state/app';
import { useSync } from '../src/state/sync';
import { useToday } from '../src/state/today';
import { Banner, Button, Card, Chip, Field, KeyValue, Loading, Screen, StatusChip, Txt, radius, spacing } from '../src/ui/kit';

type Stage =
  | { k: 'start' }
  | { k: 'explain' }
  | { k: 'blocked'; code: 'location_permission_denied' | 'location_approximate' | 'location_services_off' }
  | { k: 'locating'; attempt: number; max: number }
  | { k: 'review' }
  | { k: 'scan' }
  | { k: 'submitting' }
  | { k: 'done'; outcome: SubmitOutcome };

const ACTIONS: UiAction[] = ['check_in', 'check_out', 'break_start', 'break_end'];
const TITLE: Record<UiAction, 'attendance.checkIn' | 'attendance.checkOut' | 'attendance.startBreak' | 'attendance.endBreak'> = {
  check_in: 'attendance.checkIn',
  check_out: 'attendance.checkOut',
  break_start: 'attendance.startBreak',
  break_end: 'attendance.endBreak',
};

export default function CheckIn() {
  const params = useLocalSearchParams<{ action?: string }>();
  const action: UiAction = ACTIONS.includes(params.action as UiAction) ? (params.action as UiAction) : 'check_in';
  const { t, prefs, session, orgId, api, colors } = useApp();
  const { queue, online, flush } = useSync();
  const today = useToday();
  const router = useRouter();
  const [camPerm, requestCamPerm] = useCameraPermissions();

  const data = today.data;
  const mode = data?.employee.workingMode ?? 'office';
  const v = data?.verification;
  const plan = v ? planFor(mode, action, v) : null;
  const tz = data?.timezone ?? DEFAULT_TIMEZONE;

  // One idempotency key for this whole attempt: retries after a network failure can never double-record.
  const clientEventId = useRef(Crypto.randomUUID()).current;
  const cancelled = useRef(false);
  const onlineRef = useRef(online);
  onlineRef.current = online;
  const scanLock = useRef(false);
  const [stage, setStage] = useState<Stage>({ k: 'start' });
  const [fix, setFix] = useState<RawFix | null>(null);
  const [fixProblem, setFixProblem] = useState<ErrorInfo | null>(null);
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [visitRef, setVisitRef] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  useEffect(
    () => () => {
      cancelled.current = true;
    },
    [],
  );

  const preview = fix && data && mode === 'office' ? previewGeofence(fix, data.geofences) : null;

  // ------------------------------------------------------------------ submit
  const submit = useCallback(
    async (opts: { fix: RawFix | null; qr: string | null }) => {
      if (!data || !session || !orgId || !v) return;
      setStage({ k: 'submitting' });
      const now = Date.now();
      const body: AttendanceEventBody = {
        clientEventId,
        type: eventTypeFor(action, mode),
        method: methodFor(mode, !!opts.fix, !!opts.qr),
        deviceId: await getDeviceId().catch(() => undefined),
        appVersion,
      };
      if (opts.fix) body.location = toLocationPayload(opts.fix, now);
      if (opts.qr) body.qrToken = opts.qr;
      if (note.trim()) body.note = note.trim().slice(0, 500);
      if (visitRef.trim()) body.visitReference = visitRef.trim().slice(0, 120);
      const outcome = await submitAttendance(
        { postEvent: (b, org) => api.postEvent(b, org), queue, now: () => Date.now() },
        { body, orgId, userId: session.userId, online: onlineRef.current, offlineAllowed: v.offlineAllowed },
      );
      if (cancelled.current) return;
      setStage({ k: 'done', outcome });
      if (outcome.kind === 'recorded') void today.refresh();
      if (outcome.kind === 'queued' && onlineRef.current) void flush(false);
    },
    [action, api, clientEventId, data, flush, mode, note, orgId, queue, session, today, v, visitRef],
  );

  /** After location (and QR) are settled, either auto-submit or stop for review. */
  const decide = useCallback(
    (f: RawFix | null, qr: string | null) => {
      if (!plan) return;
      if (plan.requiresQr && !qr) {
        setStage({ k: 'scan' });
        return;
      }
      const pv = f && data && mode === 'office' ? previewGeofence(f, data.geofences) : null;
      const needsAttention =
        plan.showFieldNote || !!f?.mocked || (pv !== null && pv.result !== 'inside' && pv.result !== 'no_geofence') || (!f && plan.locationMandatory);
      if (needsAttention) setStage({ k: 'review' });
      else void submit({ fix: f, qr });
    },
    [data, mode, plan, submit],
  );

  // ------------------------------------------------------------------ location
  const locate = useCallback(async () => {
    if (!v || !plan) return;
    setFixProblem(null);
    if (!(await locationServicesEnabled())) {
      if (plan.locationMandatory) setStage({ k: 'blocked', code: 'location_services_off' });
      else decide(null, qrToken);
      return;
    }
    setStage({ k: 'locating', attempt: 1, max: 3 });
    const r = await acquireFix({
      getFix: () => readFix(),
      now: () => Date.now(),
      maxAccuracyM: v.maxAccuracyM,
      maxAttempts: 3,
      onAttempt: (attempt, max) => !cancelled.current && setStage({ k: 'locating', attempt, max }),
      isCancelled: () => cancelled.current,
    });
    if (cancelled.current) return;
    if (r.ok) {
      setFix(r.fix);
      decide(r.fix, qrToken);
      return;
    }
    if (r.reason === 'low_accuracy' && r.best) {
      setFix(r.best);
      setFixProblem({
        key: 'x.checkin.accuracyNeeded',
        recovery: 'retry_location',
        vars: { meters: Math.round(r.best.accuracyM ?? 9999), required: v.maxAccuracyM },
      });
    } else {
      setFix(null);
      setFixProblem(describeError(r.reason === 'error' ? 'location_timeout' : 'location_stale'));
    }
    if (!plan.locationMandatory) {
      // Location is optional for this action: continue without it (or with QR only).
      decide(null, qrToken);
      return;
    }
    setStage({ k: 'review' });
  }, [decide, plan, qrToken, v]);

  const begin = useCallback(async () => {
    if (!plan) return;
    const perm = await getLocationPermission();
    if (perm === 'undetermined') return setStage({ k: 'explain' });
    if (perm === 'granted') return void locate();
    if (!plan.locationMandatory) return decide(null, qrToken);
    setStage({ k: 'blocked', code: perm === 'approximate' ? 'location_approximate' : 'location_permission_denied' });
  }, [decide, locate, plan, qrToken]);

  useEffect(() => {
    if (stage.k === 'start' && plan) void begin();
    // run once when the policy is known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan !== null]);

  const allow = async () => {
    const p = await requestLocationPermission();
    if (p === 'granted') void locate();
    else if (plan && !plan.locationMandatory) decide(null, qrToken);
    else setStage({ k: 'blocked', code: p === 'approximate' ? 'location_approximate' : 'location_permission_denied' });
  };

  // ------------------------------------------------------------------ QR
  const onScanned = (raw: string) => {
    if (scanLock.current) return;
    const parsed = parseQr(raw);
    if (!parsed) {
      setQrError(t('errors.qr_invalid'));
      return;
    }
    scanLock.current = true;
    setQrError(null);
    setQrToken(raw.trim());
    // Never forward a fix that failed the accuracy/freshness policy.
    decide(fixProblem ? null : fix, raw.trim());
  };

  const confirm = () => {
    if (plan?.fieldNoteRequired && !note.trim() && !visitRef.trim()) {
      setNoteError(t('x.checkin.fieldNoteRequired'));
      return;
    }
    if (plan?.requiresQr && !qrToken) {
      scanLock.current = false;
      setStage({ k: 'scan' });
      return;
    }
    // A weak/stale fix is never sent: the server would reject it. Without a usable fix we send QR-only / no location
    // (only reachable when location is optional for this action).
    void submit({ fix: fixProblem ? null : fix, qr: qrToken });
  };

  // ------------------------------------------------------------------ recovery buttons for server errors
  const recover = (info: ErrorInfo) => {
    switch (info.recovery) {
      case 'retry_location':
        setFix(null);
        void locate();
        break;
      case 'scan_qr':
        setQrToken(null);
        scanLock.current = false;
        setStage({ k: 'scan' });
        break;
      case 'open_settings':
        void Linking.openSettings();
        break;
      case 'refresh':
        void today.refresh();
        router.back();
        break;
      case 'request_correction':
        router.replace({ pathname: '/correction', params: { workDate: localDateKey(new Date(), tz), kind: 'location_failure' } });
        break;
      case 'sign_in':
        router.replace('/sign-in');
        break;
      default:
        void submit({ fix, qr: qrToken });
    }
  };

  const recoveryLabel = (info: ErrorInfo): string | null => {
    switch (info.recovery) {
      case 'retry_location':
        return t('x.checkin.retryLocation');
      case 'scan_qr':
        return t('attendance.scanQr');
      case 'open_settings':
        return t('x.common.openSettings');
      case 'refresh':
        return t('x.common.refresh');
      case 'request_correction':
        return t('x.checkin.requestCorrection');
      case 'sign_in':
        return t('auth.signIn');
      case 'retry':
        return t('common.retry');
      default:
        return null;
    }
  };

  const title = t(TITLE[action]);
  const header = <Stack.Screen options={{ title }} />;

  if (!data || !plan || !v) {
    return (
      <Screen edges={['left', 'right', 'bottom']}>
        {header}
        {today.loading ? (
          <Loading />
        ) : (
          <Banner
            tone="danger"
            icon="alert"
            text={today.noEmployee ? t('x.home.noEmployee') : t('x.home.loadFailed')}
            actionLabel={t('common.retry')}
            onAction={() => void today.refresh()}
          />
        )}
      </Screen>
    );
  }

  // ------------------------------------------------------------------ render
  if (stage.k === 'scan') {
    return (
      <Screen scroll={false} edges={['left', 'right', 'bottom']}>
        {header}
        <Txt variant="h2">{t('attendance.scanQr')}</Txt>
        <Txt variant="muted">{plan.requiresQr ? t('x.checkin.qrRequired') : t('x.checkin.scanHint')}</Txt>
        {!camPerm ? (
          <Loading />
        ) : !camPerm.granted ? (
          <Card>
            <Txt>{t('x.checkin.cameraDenied')}</Txt>
            {camPerm.canAskAgain ? (
              <Button label={t('x.checkin.allowCamera')} onPress={() => void requestCamPerm()} />
            ) : (
              <Button label={t('x.common.openSettings')} onPress={() => void Linking.openSettings()} />
            )}
          </Card>
        ) : (
          <View style={{ flex: 1, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000' }}>
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={(r) => onScanned(r.data)} />
          </View>
        )}
        {qrError ? <Banner tone="danger" text={qrError} /> : <Txt variant="small">{t('x.checkin.scanHint')}</Txt>}
        <Button label={t('common.cancel')} variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {header}
      <Txt variant="muted">{mode !== 'office' ? t('x.checkin.workingMode', { mode: t(`attendance.mode.${mode}`) }) : t('location.disclosure')}</Txt>

      {stage.k === 'start' ? <Loading /> : null}

      {stage.k === 'explain' ? (
        <Card>
          <Txt variant="h2">{t('x.checkin.explainerTitle')}</Txt>
          <Txt>{t('location.disclosure')}</Txt>
          <Button label={t('x.checkin.allow')} size="lg" icon="location" onPress={() => void allow()} />
          <Button label={t('common.cancel')} variant="ghost" onPress={() => router.back()} />
        </Card>
      ) : null}

      {stage.k === 'blocked' ? (
        <Card>
          <Txt>{t(describeError(stage.code).key)}</Txt>
          <Button label={t('x.common.openSettings')} onPress={() => void Linking.openSettings()} />
          <Button label={t('common.retry')} variant="secondary" onPress={() => void begin()} />
          {plan.qrAvailable && !plan.requiresQr && v.allowedMethods.includes('qr') ? (
            <Button label={t('x.checkin.useQr')} variant="ghost" icon="qr" onPress={() => setStage({ k: 'scan' })} />
          ) : null}
        </Card>
      ) : null}

      {stage.k === 'locating' ? (
        <Card style={{ alignItems: 'center' }}>
          <Loading />
          <Txt center>{t('location.acquiring')}</Txt>
          <Txt variant="muted" center>
            {t('x.checkin.gettingFix', { n: stage.attempt, max: stage.max })}
          </Txt>
        </Card>
      ) : null}

      {stage.k === 'review' || stage.k === 'submitting' ? (
        <>
          <Card>
            {fix ? (
              <>
                <KeyValue label={t('x.home.location')} value={t('location.accuracy', { meters: Math.round(fix.accuracyM ?? 9999) })} />
                {preview && preview.nearest ? (
                  <>
                    <Txt variant="muted">
                      {t('x.checkin.distancePreview', {
                        meters: Math.round(preview.nearest.distanceM),
                        place: preview.nearest.name ?? data.employee.branchName ?? '—',
                        radius: preview.nearest.radiusM,
                      })}
                    </Txt>
                    <Chip
                      tone={preview.result === 'inside' ? 'success' : preview.result === 'outside' ? 'danger' : 'warning'}
                      label={
                        preview.result === 'inside' ? t('location.inside') : preview.result === 'outside' ? t('location.outside') : t('location.uncertain')
                      }
                    />
                  </>
                ) : mode === 'office' && data.geofences.length === 0 ? (
                  <Txt variant="muted">{t('x.checkin.noGeofence')}</Txt>
                ) : null}
                <Txt variant="small">{t('x.checkin.previewNote')}</Txt>
              </>
            ) : null}
            {fixProblem ? (
              <Banner
                tone="warning"
                icon="location"
                text={t(fixProblem.key, fixProblem.vars)}
                actionLabel={t('x.checkin.retryLocation')}
                onAction={() => void locate()}
              />
            ) : null}
            {fix?.mocked ? <Banner tone="danger" icon="alert" text={t('x.checkin.mocked')} /> : null}
            {qrToken ? <Chip tone="success" label={t('x.checkin.qrScanned')} /> : null}
          </Card>

          {plan.showFieldNote ? (
            <Card>
              <Field label={t('x.checkin.visitRef')} value={visitRef} onChangeText={setVisitRef} maxLength={120} />
              <Field label={t('x.checkin.note')} value={note} onChangeText={setNote} maxLength={500} multiline error={noteError} />
            </Card>
          ) : null}

          <Button
            size="xl"
            label={stage.k === 'submitting' ? t('x.checkin.submitting') : `${t('x.checkin.confirm')} · ${title}`}
            loading={stage.k === 'submitting'}
            disabled={stage.k === 'submitting' || (plan.locationMandatory && (!fix || !!fixProblem))}
            onPress={confirm}
          />
          {plan.qrAvailable && !qrToken && stage.k === 'review' ? (
            <Button
              label={plan.requiresQr ? t('attendance.scanQr') : t('x.checkin.useQr')}
              variant="secondary"
              icon="qr"
              onPress={() => {
                scanLock.current = false;
                setStage({ k: 'scan' });
              }}
            />
          ) : null}
          <Button label={t('common.cancel')} variant="ghost" onPress={() => router.back()} />
        </>
      ) : null}

      {stage.k === 'done' ? (
        <Result
          outcome={stage.outcome}
          tz={tz}
          place={data.employee.branchName ?? '—'}
          onRecover={recover}
          recoveryLabel={recoveryLabel}
          onClose={() => router.back()}
        />
      ) : null}
      {!online && stage.k !== 'done' ? (
        <Banner tone="warning" icon="cloudOff" text={v.offlineAllowed ? t('attendance.savedOffline') : t('x.checkin.offlineNotAllowed')} />
      ) : null}
      <View style={{ height: spacing[2] }} />
      <Txt variant="small" color={colors.textMuted}>
        {t('x.checkin.at', { time: fmtTime(new Date(Date.now() + today.skewMs), tz, prefs) })}
      </Txt>
    </Screen>
  );
}

function Result({
  outcome,
  tz,
  place,
  onRecover,
  recoveryLabel,
  onClose,
}: {
  outcome: SubmitOutcome;
  tz: string;
  place: string;
  onRecover: (i: ErrorInfo) => void;
  recoveryLabel: (i: ErrorInfo) => string | null;
  onClose: () => void;
}) {
  const { t, prefs } = useApp();
  const router = useRouter();
  if (outcome.kind === 'recorded') {
    const ev = outcome.response.event;
    return (
      <Card>
        <Txt variant="title">{t('x.checkin.recordedTitle')}</Txt>
        <Txt>{fmtTime(new Date(ev.occurredAt), tz, prefs)}</Txt>
        <StatusChip status={ev.verificationStatus} />
        {ev.verificationStatus === 'pending_review' ? <Txt variant="muted">{t('x.checkin.pendingReviewInfo')}</Txt> : null}
        <Button label={t('common.done')} size="lg" onPress={onClose} />
      </Card>
    );
  }
  if (outcome.kind === 'queued') {
    return (
      <Card>
        <Txt variant="title">{t('x.checkin.queuedTitle')}</Txt>
        <StatusChip status="pending_sync" />
        <Txt>{t('attendance.savedOffline')}</Txt>
        <Button label={t('common.done')} size="lg" onPress={onClose} />
      </Card>
    );
  }
  const info = describeError(outcome.code, outcome.details);
  const label = recoveryLabel(info);
  return (
    <Card>
      <Banner tone="danger" icon="alert" text={t(info.key, info.vars)} />
      {(() => {
        // Localized distance from the server's error details (never the server's English sentence).
        const d = (outcome.details ?? {}) as { distanceM?: number; radiusM?: number };
        return typeof d.distanceM === 'number' && typeof d.radiusM === 'number' ? (
          <Txt variant="small">{t('x.checkin.distancePreview', { meters: Math.round(d.distanceM), place, radius: d.radiusM })}</Txt>
        ) : null;
      })()}
      {label ? <Button label={label} size="lg" onPress={() => onRecover(info)} /> : null}
      {info.recovery === 'retry_location' || info.recovery === 'scan_qr' ? (
        <Button
          label={t('x.checkin.requestCorrection')}
          variant="ghost"
          onPress={() => router.replace({ pathname: '/correction', params: { workDate: localDateKey(new Date(), tz), kind: correctionKindFor(outcome.code) } })}
        />
      ) : null}
      <Button label={t('x.common.close')} variant="secondary" onPress={onClose} />
    </Card>
  );
}
