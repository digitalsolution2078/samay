import React from 'react';
import { Redirect } from 'expo-router';
import { useApp } from '../src/state/app';
import { Loading, Screen } from '../src/ui/kit';

/** Entry gate: onboarding → sign-in → join organization → tabs. */
export default function Index() {
  const { onboarded, session, me, pendingInvite } = useApp();
  if (!onboarded) return <Redirect href="/onboarding" />;
  if (!session) return <Redirect href="/sign-in" />;
  if (pendingInvite) return <Redirect href={{ pathname: '/join', params: { invite: pendingInvite } }} />;
  if (!me) {
    // /me not loaded yet (or offline): if we have a stored org, go straight to the app (offline-capable).
    return <OfflineOrLoading />;
  }
  if (me.organizations.length === 0) return <Redirect href="/join-org" />;
  return <Redirect href="/(tabs)" />;
}

function OfflineOrLoading() {
  const { orgId } = useApp();
  if (orgId) return <Redirect href="/(tabs)" />;
  return (
    <Screen scroll={false}>
      <Loading />
    </Screen>
  );
}
