import React, { useCallback, useEffect, useState } from 'react';
import { DEFAULT_TIMEZONE } from '@samay/core';
import type { NotificationItem } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { fmtInstantDate, fmtTime } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { Banner, Button, Card, Loading, Screen, Txt } from '../src/ui/kit';

export default function Notifications() {
  const { t, prefs, api, org, colors } = useApp();
  const tz = org?.timezone ?? DEFAULT_TIMEZONE;
  const [list, setList] = useState<NotificationItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setList((await api.notifications(50)).notifications);
      setError(null);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setLoading(false);
    }
  }, [api, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const unread = list?.some((n) => !n.readAt) ?? false;

  return (
    <Screen edges={['left', 'right', 'bottom']} onRefresh={() => void load()} refreshing={loading}>
      {error ? <Banner tone="danger" icon="alert" text={error} /> : null}
      {!list && !error ? <Loading /> : null}
      {list && list.length === 0 ? <Txt variant="muted">{t('x.notif.empty')}</Txt> : null}
      {unread ? <Button label={t('x.notif.markAll')} variant="secondary" onPress={() => void api.markNotificationsRead().then(load)} /> : null}
      {list?.map((n) => (
        <Card key={n.id} style={n.readAt ? undefined : { borderColor: colors.primary, borderWidth: 1 }}>
          <Txt style={{ fontWeight: n.readAt ? '400' : '700' }}>{n.title}</Txt>
          {n.body ? <Txt variant="muted">{n.body}</Txt> : null}
          <Txt variant="small">
            {fmtInstantDate(new Date(n.createdAt), tz, prefs)} · {fmtTime(new Date(n.createdAt), tz, prefs)}
          </Txt>
        </Card>
      ))}
    </Screen>
  );
}
