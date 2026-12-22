import { Frac, ONE } from './rational.ts';
import { check, isSafe, type Verdict } from './engine.ts';
import { formatAmount, formatRule, withRule, type Amounts, type Menu, type Rule } from './menu.ts';

export interface Fix {
  kind: 'clawback' | 'number' | 'limit';
  rule: number;
  /** Plain words for a person deciding whether to accept it. */
  summary: string;
  before: string;
  after: string;
  menu: Menu;
}

/** Every one-line change that closes every loop, gentlest first. Each one is re-proved before it is listed. */
export function findFixes(menu: Menu, verdict: Verdict = check(menu)): Fix[] {
  return proposals(menu, verdict, isSafe);
}

/** Change lines one at a time until the whole file is safe. */
export function repair(menu: Menu): { menu: Menu; fixes: Fix[]; safe: boolean } {
  const fixes: Fix[] = [];
  for (let round = 0; round < 12; round++) {
    const verdict = check(menu);
    if (verdict.status === 'safe') return { menu, fixes, safe: true };
    const used = loopRules(verdict);
    const closesThisLoop = (m: Menu) => isSafe({ ...m, rules: m.rules.filter((_, i) => used.has(i)) });
    // Prefer one line that fixes everything. Failing that, close this loop and go again.
    const pick = proposals(menu, verdict, isSafe)[0] ?? proposals(menu, verdict, closesThisLoop)[0];
    if (!pick) break;
    fixes.push(pick);
    menu = pick.menu;
  }
  return { menu, fixes, safe: isSafe(menu) };
}

function loopRules(v: Verdict): Set<number> {
  if (v.status === 'exploitable') return new Set(v.loop.steps.map((s) => s.rule));
  return new Set(v.status === 'unstarted' ? v.rules : []);
}

function proposals(menu: Menu, verdict: Verdict, works: (m: Menu) => boolean): Fix[] {
  const inLoop = [...loopRules(verdict)].sort((a, b) => a - b);
  const found: (Fix & { cost: number })[] = [];
  const offer = (kind: Fix['kind'], index: number, rule: Rule, summary: string, cost: number) => {
    const next = withRule(menu, index, rule);
    if (works(next)) found.push({ kind, rule: index, summary, cost, before: formatRule(menu, menu.rules[index]), after: formatRule(menu, rule), menu: next });
  };
  const show = (k: string, v: Frac) => formatAmount(menu, k, v);

  for (const i of inLoop) {
    const r = menu.rules[i];

    // A rule that undoes another should also take back the extras the first one handed out.
    for (const j of inLoop) {
      const source = menu.rules[j];
      if (i === j || !undoes(r, source)) continue;
      for (const [undone, qty] of r.takes) {
        const made = source.gives.get(undone);
        if (!made || undone === menu.money) continue;
        const missing = [...source.gives].filter(([k]) => k !== undone && k !== menu.money && !r.takes.has(k) && !r.gives.has(k));
        if (!missing.length) continue;
        const takes: Amounts = new Map(r.takes);
        for (const [k, v] of missing) takes.set(k, v.mul(qty).div(made));
        const back = missing.map(([k]) => show(k, takes.get(k)!)).join(' and ');
        offer('clawback', i, { ...r, takes }, `"${r.name}" also takes back the ${back} that "${source.name}" gave`, 0);
      }
    }

    // Nudge one number by as little as possible. Raising a price or cutting a reward never opens
    // a new loop, so a binary search finds the exact tipping point.
    for (const [k, v] of r.takes) {
      const patch = (n: Frac): Rule => ({ ...r, takes: new Map(r.takes).set(k, n) });
      const to = tippingPoint(v, 1, (n) => works(withRule(menu, i, patch(n))));
      if (to) offer('number', i, patch(to), `"${r.name}" takes ${show(k, to)} instead of ${show(k, v)}`, 1 + change(v, to));
    }
    const product = [...r.gives.keys()][0];
    for (const [k, v] of r.gives) {
      const patch = (n: Frac): Rule => {
        const gives = new Map(r.gives);
        if (n.sign) gives.set(k, n);
        else gives.delete(k);
        return { ...r, gives };
      };
      const to = tippingPoint(v, -1, (n) => works(withRule(menu, i, patch(n))));
      // Dropping a bonus is a fix. Dropping the thing being sold is not.
      if (!to || (!to.sign && k === product)) continue;
      const text = to.sign ? `"${r.name}" gives ${show(k, to)} instead of ${show(k, v)}` : `"${r.name}" stops giving ${show(k, v)}`;
      offer('number', i, patch(to), text, 1 + change(v, to));
    }

    if (r.limit?.per !== 'customer') {
      const text = r.opensAccount ? `One account per person: "${r.name}" works once per customer` : `"${r.name}" works once per customer`;
      offer('limit', i, { ...r, limit: { times: 1, per: 'customer' } }, text, r.opensAccount ? 0.5 : 2.5);
    }
  }
  return found.sort((a, b) => a.cost - b.cost).map(({ cost, ...f }) => f);
}

/** True when a rule hands back at least half of everything the other one charged, like a refund. */
function undoes(rule: Rule, source: Rule): boolean {
  if (!source.takes.size) return false;
  return [...rule.takes].some(([k, qty]) => {
    const made = source.gives.get(k);
    if (!made) return false;
    return [...source.takes].every(([paid, v]) => {
      const back = rule.gives.get(paid);
      return back !== undefined && back.mul(Frac.of(2)).cmp(v.mul(qty).div(made)) >= 0;
    });
  });
}

const change = (from: Frac, to: Frac) => Math.min(1, Math.abs(to.toNumber() - from.toNumber()) / from.toNumber());

/** Smallest move from v (up or down) that makes ok() true, in whole units, or hundredths for decimals. */
function tippingPoint(v: Frac, direction: 1 | -1, ok: (n: Frac) => boolean): Frac | null {
  const unit = v.d === 1n ? ONE : new Frac(1n, 100n);
  const at = (steps: bigint) => v.add(unit.mul(new Frac(steps * BigInt(direction))));
  const whole = v.div(unit).floor();
  let high = direction < 0 ? whole : 1n;
  if (direction < 0) {
    if (high < 1n || !ok(at(high))) return null;
  } else {
    while (!ok(at(high))) if ((high *= 2n) > whole * 20n + 20n) return null;
  }
  let low = 0n;
  while (high - low > 1n) {
    const mid = (low + high) / 2n;
    if (ok(at(mid))) high = mid;
    else low = mid;
  }
  return at(high);
}
