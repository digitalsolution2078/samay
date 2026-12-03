'use client';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';

/** Lets a signed-in user delete their account from the web (same API as the app: DELETE /v1/me). */
export function DeleteAccountForm() {
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'signin' | 'owner' | 'error'>('idle');
  const submit = async () => {
    setState('busy');
    try {
      await api.del('/v1/me', { confirm: 'DELETE' });
      await api.auth('logout').catch(() => undefined);
      setState('done');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setState('signin');
      else if (e instanceof ApiError && e.code === 'owner_cannot_delete') setState('owner');
      else setState('error');
    }
  };
  if (state === 'done') return <p role="status" className="rounded-lg bg-success-bg px-4 py-3 font-medium text-success">Your account has been deleted. / तपाईंको खाता मेटाइयो।</p>;
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="mb-1 block font-medium">Type DELETE to confirm</span>
        <input className="input w-full" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
      </label>
      <button type="button" className="btn btn-danger min-h-[48px] w-full" disabled={confirm.trim() !== 'DELETE' || state === 'busy'} onClick={() => void submit()}>
        {state === 'busy' ? 'Deleting…' : 'Delete my account permanently'}
      </button>
      {state === 'signin' && (
        <p role="alert" className="text-danger">
          Please <a className="link" href="/login?next=/delete-account">sign in</a> first, then return to this page.
        </p>
      )}
      {state === 'owner' && <p role="alert" className="text-danger">You own an organization. Transfer ownership in Organization settings first, then delete your account.</p>}
      {state === 'error' && <p role="alert" className="text-danger">Something went wrong. Please try again.</p>}
    </div>
  );
}
