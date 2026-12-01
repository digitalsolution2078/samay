import { registerYearData } from '@samay/core';
import type { Db } from '../db/pool';

/** Apply platform-verified BS year data (calendar_years) on top of the bundled table, in year order. */
export async function loadCalendarOverrides(db: Db): Promise<number> {
  const { rows } = await db.platform.query<{ year: number; month_days: number[] }>('SELECT year, month_days FROM calendar_years ORDER BY year');
  let n = 0;
  for (const r of rows) {
    try {
      registerYearData(r.year, r.month_days);
      n++;
    } catch {
      // Invalid rows are rejected on write; ignore defensively at load.
    }
  }
  return n;
}
