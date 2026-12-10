// Technician name matching for misspelt or partial names ("Yusof" → "Yusoff").

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

const norm = (s: string): string =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/** Strip honorifics the managers may type ("technician Ali", "En. Bala"). */
const stripTitles = (s: string): string =>
  s.replace(/^(technician|tech|juruteknik|encik|en|mr|mrs|ms|puan|pn|cik)\.?\s+/i, '');

export type TechnicianMatch =
  | { kind: 'exact'; name: string }
  | { kind: 'fuzzy'; name: string; input: string }
  | { kind: 'ambiguous'; input: string; candidates: string[] }
  | { kind: 'none'; input: string };

/**
 * Exact (case-insensitive) → single close match (edit distance ≤ 2, or ≤ 1 for
 * short names, or a unique prefix/first-name match) → ambiguous → none.
 */
export function matchTechnician(input: string, names: readonly string[]): TechnicianMatch {
  const q = norm(stripTitles(input.trim()));
  if (!q) return { kind: 'none', input };
  const exact = names.find((n) => norm(n) === q);
  if (exact) return { kind: 'exact', name: exact };

  const prefix = names.filter((n) => norm(n).startsWith(q) || norm(n).split(' ')[0] === q);
  if (prefix.length === 1 && q.length >= 3) return { kind: 'fuzzy', name: prefix[0], input };

  const maxDist = q.length <= 3 ? 1 : 2;
  const scored = names
    .map((n) => ({ n, d: Math.min(levenshtein(q, norm(n)), levenshtein(q, norm(n).split(' ')[0])) }))
    .filter((x) => x.d <= maxDist)
    .sort((a, b) => a.d - b.d);
  if (scored.length === 1 || (scored.length > 1 && scored[0].d < scored[1].d)) {
    return { kind: 'fuzzy', name: scored[0].n, input };
  }
  if (scored.length > 1) return { kind: 'ambiguous', input, candidates: scored.map((x) => x.n) };
  if (prefix.length > 1) return { kind: 'ambiguous', input, candidates: prefix };
  return { kind: 'none', input };
}
