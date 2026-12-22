import type { Menu } from './menu.ts';

export interface Warning {
  line: number;
  message: string;
}

/** Catch typos, which would otherwise split one item into two and hide a loop. */
export function lint(menu: Menu): Warning[] {
  const out: Warning[] = [];
  for (const item of menu.items) {
    if (item.name === menu.money) continue;
    const giver = menu.rules.find((r) => r.gives.has(item.name));
    const taker = menu.rules.find((r) => r.takes.has(item.name) || r.needs.has(item.name));
    const twin = menu.items.find((o) => o !== item && near(o.name, item.name));
    const hint = twin ? ` Did you mean "${twin.name}"?` : '';
    if (taker && !giver && item.start.sign === 0)
      out.push({ line: taker.line, message: `"${taker.name}" uses ${item.name}, but nothing ever gives it.${hint}` });
    else if (giver && !taker && twin) out.push({ line: giver.line, message: `"${giver.name}" gives ${item.name}, but nothing uses it.${hint}` });
  }
  for (const r of menu.rules)
    if (r.limit?.per === 'account' && !menu.rules.some((o) => o.opensAccount))
      out.push({ line: r.line, message: `"${r.name}" is limited per account, but no rule opens an account, so a customer is assumed to have just one.` });
  return out;
}

/** Same word give or take case, a plural s, or one edit. */
function near(a: string, b: string): boolean {
  a = a.toLowerCase();
  b = b.toLowerCase();
  if (a === b || a + 's' === b || b + 's' === a) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}
