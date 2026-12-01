'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/prefs';
import { ErrorAlert } from './ui';

/**
 * Google / Apple sign-in. Rendered ONLY when the corresponding public client id is configured at
 * build time; the API verifies the ID token against the provider's keys and its own client-id list.
 */
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '';
const APPLE_CLIENT_ID = process.env.NEXT_PUBLIC_APPLE_CLIENT_ID ?? '';
const APPLE_REDIRECT_URI = process.env.NEXT_PUBLIC_APPLE_REDIRECT_URI ?? '';

export const oauthConfigured = !!GOOGLE_CLIENT_ID || (!!APPLE_CLIENT_ID && !!APPLE_REDIRECT_URI);

type GoogleId = { accounts: { id: { initialize: (o: object) => void; renderButton: (el: HTMLElement, o: object) => void } } };
type AppleId = { auth: { init: (o: object) => void; signIn: () => Promise<{ authorization: { id_token: string }; user?: { name?: { firstName?: string; lastName?: string } } }> } };

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('script load failed'));
    document.head.appendChild(s);
  });
}

export function OAuthButtons({ onSignedIn }: { onSignedIn: (isNew: boolean) => void }) {
  const t = useT();
  const googleRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !googleRef.current) return;
    const el = googleRef.current;
    loadScript('https://accounts.google.com/gsi/client')
      .then(() => {
        const g = (window as unknown as { google: GoogleId }).google;
        g.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: async (r: { credential: string }) => {
            try {
              const res = await api.auth<{ user: { isNew: boolean } }>('oauth/google', { idToken: r.credential });
              onSignedIn(res.user.isNew);
            } catch (e) {
              setError(e);
            }
          },
        });
        g.accounts.id.renderButton(el, { theme: 'outline', size: 'large', width: 320, text: 'continue_with' });
      })
      .catch((e) => setError(e));
  }, [onSignedIn]);

  async function apple() {
    try {
      await loadScript('https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js');
      const a = (window as unknown as { AppleID: AppleId }).AppleID;
      a.auth.init({ clientId: APPLE_CLIENT_ID, scope: 'name email', redirectURI: APPLE_REDIRECT_URI, usePopup: true });
      const r = await a.auth.signIn();
      const n = r.user?.name;
      const res = await api.auth<{ user: { isNew: boolean } }>('oauth/apple', { idToken: r.authorization.id_token, fullName: n ? `${n.firstName ?? ''} ${n.lastName ?? ''}`.trim() || undefined : undefined });
      onSignedIn(res.user.isNew);
    } catch (e) {
      setError(e);
    }
  }

  if (!oauthConfigured) return null;
  return (
    <div className="space-y-3">
      {GOOGLE_CLIENT_ID && <div ref={googleRef} className="flex min-h-[48px] justify-center" />}
      {APPLE_CLIENT_ID && APPLE_REDIRECT_URI && (
        <button type="button" onClick={apple} className="btn w-full bg-black text-white">
          {t('auth.apple')}
        </button>
      )}
      {error ? <ErrorAlert error={error} /> : null}
    </div>
  );
}
