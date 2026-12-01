import React, { useCallback, useEffect, useState } from 'react';
import { DEFAULT_TIMEZONE } from '@samay/core';
import type { SessionItem } from '../src/api/types';
import { errorText } from '../src/lib/errorText';
import { fmtInstantDate, fmtTime } from '../src/lib/format';
import { useApp } from '../src/state/app';
import { Banner, Button, Card, Chip, Loading, Screen, Txt } from '../src/ui/kit';

/** GET /v1/auth/sessions + DELETE /v1/auth/sessions/:id (sign out other devices). */
export default function Sessions() {
  const { t, prefs, api, org } = useApp();
  const tz = org?.timezone ?? DEFAULT_TIMEZONE;
  const [list, setList] = useState<SessionItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setList((await api.sessions()).sessions);
      setError(null);
    } catch (e) {
      setError(errorText(t, e));
    }
  }, [api, t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {error ? <Banner tone="danger" icon="alert" text={error} /> : null}
      {!list && !error ? <Loading /> : null}
      {list?.map((s) => (
        <Card key={s.id}>
          <Txt style={{ fontWeight: '600' }}>{s.deviceName ?? s.platform ?? '—'}</Txt>
          {s.current ? <Chip tone="success" label={t('x.profile.thisDevice')} /> : null}
          <Txt variant="small">
            {fmtInstantDate(new Date(s.lastSeenAt), tz, prefs)} · {fmtTime(new Date(s.lastSeenAt), tz, prefs)}
          </Txt>
          {!s.current ? (
            <Button
              label={t('x.profile.signOutDevice')}
              variant="ghost"
              onPress={() =>
                void api
                  .revokeSession(s.id)
                  .then(load)
                  .catch((e: unknown) => setError(errorText(t, e)))
              }
            />
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
