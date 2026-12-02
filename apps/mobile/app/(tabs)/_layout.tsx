import React from 'react';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { useApp } from '../../src/state/app';
import { Icon } from '../../src/ui/icons';

export default function TabsLayout() {
  const { t, colors, session } = useApp();
  if (!session) return <Redirect href="/sign-in" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, minHeight: 60 },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('nav.home'), tabBarIcon: ({ color }) => <Icon name="home" color={String(color)} /> }} />
      <Tabs.Screen name="attendance" options={{ title: t('nav.attendance'), tabBarIcon: ({ color }) => <Icon name="clock" color={String(color)} /> }} />
      <Tabs.Screen name="leave" options={{ title: t('nav.leave'), tabBarIcon: ({ color }) => <Icon name="calendar" color={String(color)} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('nav.profile'), tabBarIcon: ({ color }) => <Icon name="user" color={String(color)} /> }} />
    </Tabs>
  );
}
