// Lists that load a page at a time (Production, Intake, Sales, Stock history).
// A request with ?limit= gets { rows, next, total }: at most `limit` rows, `next` = what to send as ?after= for the
// rows that follow (null on the last page), `total` = every row the filters match (first page only, else null).
// ?after= is the last row's place in the list order, not a page number, so a row saved while someone is paging
// cannot make a row show twice or be skipped. A request with no ?limit= gets what it got before.

/** ?limit= of a request: a whole number from 1, at most 500; anything else = not paged (null). */
export function limitOf(q: any): number | null {
  const n = Number(q?.limit);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 500) : null;
}

/** ?after= for a list ordered by id, newest first: the last id seen, or null. */
export function afterId(q: any): number | null {
  return /^\d+$/.test(String(q?.after ?? '')) ? Number(q.after) : null;
}

/** ?after= for a list ordered by a day, then id, newest first ("2026-12-12_731"): [day, id], or nulls. */
export function afterDayId(q: any): [string | null, number | null] {
  const m = /^(\d{4}-\d{2}-\d{2})_(\d+)$/.exec(String(q?.after ?? ''));
  return m ? [m[1], Number(m[2])] : [null, null];
}

/**
 * The page answer from rows fetched with LIMIT limit + 1 (the extra row only says that more follow).
 * `cursor` gives a row's ?after= value.
 */
export function pageOf<T>(rows: T[], limit: number, cursor: (r: T) => string, total: number | null) {
  const more = rows.length > limit;
  const page = more ? rows.slice(0, limit) : rows;
  return { rows: page, next: more ? cursor(page[page.length - 1]) : null, total };
}
