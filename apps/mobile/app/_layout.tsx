import React, { useEffect } from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppProvider, useApp } from '../src/state/app';
import { SyncProvider } from '../src/state/sync';
import { TodayProvider } from '../src/state/today';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function Navigator() {
  const { booted, colors, dark, t } = useApp();
  useEffect(() => {
    if (booted) void SplashScreen.hideAsync().catch(() => undefined);
  }, [booted]);
  if (!booted) return null;
  const header = {
    headerStyle: { backgroundColor: colors.surface },
    headerTintColor: colors.text,
    headerTitleStyle: { color: colors.text },
    contentStyle: { backgroundColor: colors.background },
  };
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ ...header, headerBackTitle: t('common.back') }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ title: t('auth.signIn') }} />
        <Stack.Screen name="join-org" options={{ title: t('onboarding.joinOrg'), headerBackVisible: false }} />
        <Stack.Screen name="join" options={{ title: t('x.join.invite.title') }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="check-in" options={{ presentation: 'modal', title: t('attendance.checkIn') }} />
        <Stack.Screen name="correction" options={{ title: t('x.corr.title') }} />
        <Stack.Screen name="leave-request" options={{ title: t('leave.request') }} />
        <Stack.Screen name="id-card" options={{ title: t('nav.idCard') }} />
        <Stack.Screen name="settings" options={{ title: t('nav.settings') }} />
        <Stack.Screen name="notifications" options={{ title: t('nav.notifications') }} />
        <Stack.Screen name="sessions" options={{ title: t('x.profile.sessions') }} />
        <Stack.Screen name="delete-account" options={{ title: t('x.delete.title') }} />
        <Stack.Screen name="help" options={{ title: t('nav.help') }} />
        <Stack.Screen name="sos" options={{ title: t('sos.title') }} />
        <Stack.Screen name="offline-records" options={{ title: t('x.sync.title') }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <SyncProvider>
          <TodayProvider>
            <Navigator />
          </TodayProvider>
        </SyncProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}
