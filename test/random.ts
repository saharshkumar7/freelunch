import { parseMenu, type Menu } from '../src/index.ts';

/** Small seeded generator, so a failing case can be replayed from its seed. */
export function rng(seed: number): (n: number) => number {
  let s = seed >>> 0 || 1;
  return (n) => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) % n;
  };
}

/** A random rule file. Built as text so the parser is tested too. */
export function randomSource(seed: number): string {
  const r = rng(seed * 7919 + 13);
  const items = ['cash', 'a', 'b', 'c'].slice(0, 2 + r(3));
  const side = (max: number) => {
    const picked = new Map<string, number>();
    for (let i = r(max + 1); i > 0; i--) picked.set(items[r(items.length)], 1 + r(5));
    return [...picked].map(([k, v]) => `${v} ${k}`).join(' + ') || 'nothing';
  };
  const opener = r(4) === 0;
  const lines = [`start ${r(12)} cash`];
  if (r(3) === 0) lines.push(`start ${1 + r(4)} a`);
  if (r(3) === 0 && items.includes('b')) lines.push(`item b worth ${1 + r(3)}`);
  const count = 2 + r(4);
  for (let i = 0; i < count; i++) {
    const notes: string[] = [];
    if (r(4) === 0) notes.push(r(2) ? 'once' : `limit ${2 + r(2)}${opener && r(2) ? ' per account' : ''}`);
    if (r(6) === 0) notes.push(`needs ${1 + r(6)} ${items[r(items.length)]}`);
    lines.push(`R${i}: ${side(2)} -> ${side(2)}${notes.length ? ` [${notes.join(', ')}]` : ''}`);
  }
  if (opener) lines.push(`Open: ${side(1)} -> ${side(1)} [opens account${r(3) === 0 ? ', limit 2' : ''}]`);
  return lines.join('\n');
}

/**
 * A second, deliberately naive simulator on plain numbers. It shares nothing with the engine,
 * so agreement between the two means something.
 */
export class Sim {
  readonly names: string[];
  readonly worth: number[];
  readonly start: number[];
  private readonly rules;
  private readonly hasOpener: boolean;

  constructor(menu: Menu) {
    this.names = menu.items.map((i) => i.name);
    this.worth = menu.items.map((i) => i.worth.toNumber());
    this.start = [...menu.items.map((i) => i.start.toNumber()), ...menu.rules.map(() => 0), 0];
    const at = (m: Map<string, { toNumber(): number }>) => [...m].map(([k, v]) => [this.names.indexOf(k), v.toNumber()] as const);
    this.rules = menu.rules.map((r) => ({ takes: at(r.takes), gives: at(r.gives), needs: at(r.needs), limit: r.limit, opens: r.opensAccount }));
    this.hasOpener = menu.rules.some((r) => r.opensAccount);
  }

  get moves(): number {
    return this.rules.length;
  }

  /** State is holdings, then times each rule was used, then accounts opened. Null when not allowed. */
  move(s: number[], i: number): number[] | null {
    const r = this.rules[i];
    const n = this.names.length;
    const accounts = this.hasOpener ? s.at(-1)! : 1;
    if (r.limit && s[n + i] >= r.limit.times * (r.limit.per === 'account' ? accounts : 1)) return null;
    for (const [k, v] of [...r.takes, ...r.needs]) if (s[k] < v) return null;
    const t = [...s];
    for (const [k, v] of r.takes) t[k] -= v;
    for (const [k, v] of r.gives) t[k] += v;
    t[n + i]++;
    if (r.opens) t[t.length - 1]++;
    return t;
  }

  value(s: number[]): number {
    return this.worth.reduce((t, w, i) => t + w * s[i], 0);
  }

  /** What a customer could still do with limited rules from here. */
  private allowance(s: number[], i: number): number {
    const r = this.rules[i];
    if (!r.limit) return Infinity;
    const accounts = this.hasOpener ? s.at(-1)! : 1;
    return r.limit.times * (r.limit.per === 'account' ? accounts : 1) - s[this.names.length + i];
  }

  /** At least as well off as before in every respect, and richer. Such a path repeats forever. */
  beats(later: number[], earlier: number[]): boolean {
    for (let i = 0; i < this.names.length; i++) if (later[i] < earlier[i]) return false;
    for (let i = 0; i < this.rules.length; i++) if (this.allowance(later, i) < this.allowance(earlier, i)) return false;
    return this.value(later) > this.value(earlier);
  }
}
