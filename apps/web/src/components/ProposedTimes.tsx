'use client';

import { formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Correction } from '@/lib/types';
import { useLabel } from './labels';

export function ProposedTimes({ items }: { items: Correction['proposed'] }) {
  const prefs = usePrefs();
  const label = useLabel();
  if (!items?.length) return <span className="text-muted">—</span>;
  return (
    <ul className="space-y-0.5 text-sm">
      {items.map((p, i) => (
        <li key={i}>
          <span className="text-muted">{label('att.type.', p.type)}:</span> {formatDateTime(p.at, prefs)}
        </li>
      ))}
    </ul>
  );
}

