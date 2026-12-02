import React, { useState } from 'react';
import { useRouter } from 'expo-router';
import { maskPhone, normalizePhone } from '@samay/core';
import { useApp } from '../src/state/app';
import { errorText } from '../src/lib/errorText';
import { deviceInfo } from '../src/platform/device';
import { secure } from '../src/platform/secure';
import { defaultApiBaseUrl, getApiBaseUrl, normalizeServerUrl, setServerOverride } from '../src/config';
import { Banner, Button, Card, Field, Screen, Segmented, Txt } from '../src/ui/kit';

type Mode = 'email' | 'phone';

export default function SignIn() {
  const { t, api, signIn, sessionExpired, pendingInvite, me, colors } = useApp();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('phone');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [e164, setE164] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServer, setShowServer] = useState(false);
  const [server, setServer] = useState(getApiBaseUrl());
  const [serverMsg, setServerMsg] = useState<string | null>(null);

  const saveServer = async (value: string | null) => {
    if (value === null) {
      setServerOverride(null);
      await secure.saveServer(null);
      setServer(defaultApiBaseUrl);
      setServerMsg(t('x.server.saved'));
      return;
    }
    const url = normalizeServerUrl(value);
    if (!url) {
      setServerMsg(t('x.server.invalid'));
      return;
    }
    setServerOverride(url === defaultApiBaseUrl ? null : url);
    await secure.saveServer(url === defaultApiBaseUrl ? null : url);
    setServer(url);
    setServerMsg(t('x.server.saved'));
  };

  const after = () => {
    router.replace('/');
  };

  const loginEmail = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(email.trim(), password, deviceInfo());
      await signIn(res);
      after();
    } catch (e) {
      setError(errorText(t, e, 'login'));
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async () => {
    const p = normalizePhone(phone);
    if (!p) {
      setError(t('x.auth.invalidPhone'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.requestOtp(p.e164);
      setE164(p.e164);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!e164) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.verifyOtp(e164, code.trim(), deviceInfo(), fullName.trim() || undefined);
      await signIn(res);
      after();
    } catch (e) {
      setError(errorText(t, e, 'otp'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {sessionExpired ? <Banner tone="warning" icon="alert" text={t('x.auth.sessionExpired')} /> : null}
      {pendingInvite && !me ? <Banner tone="info" text={t('x.join.invite.signInFirst')} /> : null}
      <Segmented
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
        }}
        options={[
          { value: 'phone', label: t('x.auth.method.phone') },
          { value: 'email', label: t('x.auth.method.email') },
        ]}
      />
      <Card>
        {mode === 'email' ? (
          <>
            <Field
              label={t('auth.email')}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
            />
            <Field
              label={t('auth.password')}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              onSubmitEditing={() => void loginEmail()}
            />
            <Button label={t('auth.signIn')} size="lg" loading={busy} disabled={!email || !password} onPress={() => void loginEmail()} />
          </>
        ) : e164 === null ? (
          <>
            <Field
              label={t('auth.phone')}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              placeholder="98XXXXXXXX"
              hint={t('x.auth.phoneHint')}
            />
            <Button label={t('auth.sendOtp')} size="lg" loading={busy} disabled={phone.length < 6} onPress={() => void sendOtp()} />
          </>
        ) : (
          <>
            <Txt variant="muted">{t('x.auth.otpSent', { phone: maskPhone(e164) })}</Txt>
            <Field
              label={t('auth.otp')}
              value={code}
              onChangeText={(v) => setCode(v.replace(/[^0-9०-९]/g, '').replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={6}
            />
            <Field label={t('x.auth.fullName')} value={fullName} onChangeText={setFullName} autoComplete="name" textContentType="name" />
            <Button label={t('x.auth.verify')} size="lg" loading={busy} disabled={code.length !== 6} onPress={() => void verifyOtp()} />
            <Button
              label={t('x.auth.changeNumber')}
              variant="ghost"
              onPress={() => {
                setE164(null);
                setCode('');
              }}
            />
          </>
        )}
        {error ? (
          <Txt color={colors.danger} accessibilityRole="alert">
            {error}
          </Txt>
        ) : null}
      </Card>
      <Banner tone="neutral" text={t('x.onboarding.createOrgHint')} />
      <Button label={`${t('x.server.title')}: ${getApiBaseUrl().replace(/^https?:\/\//, '')}`} variant="ghost" onPress={() => setShowServer((v) => !v)} />
      {showServer ? (
        <Card>
          <Field
            label={t('x.server.title')}
            value={server}
            onChangeText={(v) => {
              setServer(v);
              setServerMsg(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            hint={t('x.server.hint')}
          />
          <Button label={t('common.save')} onPress={() => void saveServer(server)} />
          <Button label={t('x.server.reset')} variant="ghost" onPress={() => void saveServer(null)} />
          {serverMsg ? <Txt variant="muted">{serverMsg}</Txt> : null}
        </Card>
      ) : null}
    </Screen>
  );
}
