import React from 'react';
import { Alert, View } from 'react-native';
import { useRouter } from 'expo-router';
import { maskPhone } from '@samay/core';
import { appVersion } from '../../src/platform/device';
import { useApp } from '../../src/state/app';
import { useSync } from '../../src/state/sync';
import { useToday } from '../../src/state/today';
import { SamayMark } from '../../src/ui/icons';
import { Card, Divider, KeyValue, ListItem, Screen, Txt, spacing } from '../../src/ui/kit';

export default function Profile() {
  const { t, me, org, session, signOut, prefs } = useApp();
  const { items } = useSync();
  const today = useToday();
  const router = useRouter();
  const emp = today.data?.employee;
  const pending = items.filter((i) => i.status !== 'synced').length;

  const confirmSignOut = () =>
    Alert.alert(t('auth.signOut'), t('x.profile.signOutConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('auth.signOut'), style: 'destructive', onPress: () => void signOut().then(() => router.replace('/sign-in')) },
    ]);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
        <SamayMark size={48} />
        <View style={{ flex: 1 }}>
          <Txt variant="title">{emp?.fullName ?? me?.user.fullName ?? session?.fullName ?? ''}</Txt>
          {emp?.designation ? <Txt variant="muted">{emp.designation}</Txt> : null}
        </View>
      </View>
      <Card>
        <KeyValue label={t('x.profile.organization')} value={org?.name ?? '—'} />
        {org ? <KeyValue label={t('x.profile.role')} value={prefs.locale === 'ne' && org.role.nameNe ? org.role.nameNe : org.role.name} /> : null}
        {emp?.employeeCode ? <KeyValue label={t('x.profile.employeeCode')} value={emp.employeeCode} /> : null}
        {emp?.branchName ? <KeyValue label={t('x.home.branch')} value={emp.branchName} /> : null}
        {me?.user.email ? <KeyValue label={t('x.profile.email')} value={me.user.email} /> : null}
        {me?.user.phone ? <KeyValue label={t('x.profile.phone')} value={maskPhone(me.user.phone)} /> : null}
      </Card>
      <Card>
        <ListItem icon="id" title={t('nav.idCard')} onPress={() => router.push('/id-card')} />
        <Divider />
        <ListItem icon="bell" title={t('nav.notifications')} onPress={() => router.push('/notifications')} />
        <Divider />
        <ListItem
          icon="sync"
          title={t('x.sync.title')}
          subtitle={pending ? t('x.sync.pending', { count: pending }) : t('x.sync.synced')}
          onPress={() => router.push('/offline-records')}
        />
        <Divider />
        <ListItem icon="gear" title={t('nav.settings')} onPress={() => router.push('/settings')} />
        <Divider />
        <ListItem icon="devices" title={t('x.profile.sessions')} onPress={() => router.push('/sessions')} />
        <Divider />
        <ListItem icon="help" title={t('nav.help')} onPress={() => router.push('/help')} />
      </Card>
      <Card>
        <ListItem icon="sos" danger title={t('nav.sos')} onPress={() => router.push('/sos')} />
      </Card>
      <Card>
        <ListItem icon="logout" danger title={t('auth.signOut')} onPress={confirmSignOut} />
        <Divider />
        <ListItem icon="alert" danger title={t('x.delete.title')} onPress={() => router.push('/delete-account')} />
      </Card>
      <Txt variant="small" center>
        {t('app.name')} — {t('app.tagline')} · {t('x.profile.version', { version: appVersion })}
      </Txt>
      <Txt variant="small" center>
        {t('app.by')} · {t('x.profile.brandProvisional')}
      </Txt>
    </Screen>
  );
}
