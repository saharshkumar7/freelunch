import { Frac, ONE, ZERO } from './rational.ts';

export type Amounts = Map<string, Frac>;

export interface Item {
  name: string;
  /** What one unit costs the business to hand over. Money is always worth 1. */
  worth: Frac;
  start: Frac;
}

export interface Rule {
  name: string;
  takes: Amounts;
  gives: Amounts;
  /** Must be held, but is not spent. */
  needs: Amounts;
  limit: { times: number; per: 'customer' | 'account' } | null;
  opensAccount: boolean;
  /** 1-based source line, or 0 for rules built in code. */
  line: number;
}

export interface Menu {
  name: string;
  money: string;
  symbol: string;
  /** False when the file does not say how much money a customer can bring. */
  walletStated: boolean;
  items: Item[];
  rules: Rule[];
  source: string;
}

export class MenuError extends Error {
  readonly line: number;
  constructor(message: string, line: number) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = 'MenuError';
    this.line = line;
  }
}

const WORD = String.raw`[\p{L}_][\p{L}\p{M}\p{N}_-]*`;
const NUM = String.raw`\d[\d,]*(?:\.\d+)?`;
const AMOUNT = new RegExp(`^(${NUM})?\\s*(${WORD})$`, 'u');
const ONLY_NUM = new RegExp(`^${NUM}$`);
const num = (s: string) => Frac.of(s.replaceAll(',', ''));
const strip = (raw: string) => raw.replace(/#.*$/, '').trim();

/** Read the rule language. Throws MenuError with a line number when something is off. */
export function parseMenu(source: string): Menu {
  const menu: Menu = { name: 'Untitled', money: 'cash', symbol: '', walletStated: false, items: [], rules: [], source };
  const lines = source.split(/\r?\n/);
  const item = (name: string): Item => {
    let it = menu.items.find((i) => i.name === name);
    if (!it) menu.items.push((it = { name, worth: ZERO, start: ZERO }));
    return it;
  };

  // The money line may sit anywhere, so find it before reading amounts.
  let moneyLine = 0;
  lines.forEach((raw, i) => {
    const m = new RegExp(`^money\\s+(${WORD})(?:\\s+(\\S+))?$`, 'u').exec(strip(raw));
    if (!m) return;
    if (moneyLine) throw new MenuError(`money is already declared on line ${moneyLine}`, i + 1);
    moneyLine = i + 1;
    menu.money = m[1];
    menu.symbol = m[2] ?? '';
  });
  item(menu.money).worth = ONE;

  const amounts = (text: string, line: number, keepZero = false): Amounts => {
    const out: Amounts = new Map();
    const t = text.trim();
    if (!t || t === 'nothing') return out;
    for (const part of t.split('+')) {
      const p = part.trim();
      const afterSymbol = menu.symbol && p.startsWith(menu.symbol) ? p.slice(menu.symbol.length).trim() : '';
      let name = menu.money;
      let qty: Frac;
      if (ONLY_NUM.test(afterSymbol)) qty = num(afterSymbol);
      else {
        const m = AMOUNT.exec(p);
        if (!m) throw new MenuError(`can't read "${p}". Write an amount and one word, like "10 points"`, line);
        name = m[2];
        qty = m[1] ? num(m[1]) : ONE;
      }
      item(name);
      if (qty.sign || keepZero) out.set(name, (out.get(name) ?? ZERO).add(qty));
    }
    return out;
  };

  lines.forEach((raw, i) => {
    const line = i + 1;
    const text = strip(raw);
    if (!text || line === moneyLine) return;

    if (text.includes('->')) {
      const rule = parseRule(text, line, amounts);
      const twin = menu.rules.find((r) => r.name === rule.name);
      if (twin) throw new MenuError(`"${rule.name}" is already a rule on line ${twin.line}`, line);
      menu.rules.push(rule);
      return;
    }
    let m: RegExpExecArray | null;
    if ((m = /^shop\s+(.+)$/.exec(text))) menu.name = m[1].trim();
    else if ((m = new RegExp(`^item\\s+(${WORD})(?:\\s+worth\\s+(.+))?$`, 'u').exec(text))) {
      const it = item(m[1]);
      if (!m[2]) return;
      const v = (menu.symbol ? m[2].replace(menu.symbol, '') : m[2]).trim();
      if (!ONLY_NUM.test(v)) throw new MenuError(`"${m[2]}" is not an amount of money`, line);
      if (m[1] === menu.money) throw new MenuError('money is always worth 1', line);
      it.worth = num(v);
    } else if ((m = /^start\s+(.+)$/.exec(text))) {
      for (const [name, qty] of amounts(m[1], line, true)) {
        item(name).start = qty;
        if (name === menu.money) menu.walletStated = true;
      }
    } else throw new MenuError(`can't read "${text}". A rule looks like "Buy a coffee: 100 ${menu.money} -> 1 coffee"`, line);
  });

  if (!menu.rules.length) throw new MenuError('there are no rules yet', 0);
  return menu;
}

function parseRule(text: string, line: number, amounts: (t: string, l: number) => Amounts): Rule {
  const rule: Rule = { name: '', takes: new Map(), gives: new Map(), needs: new Map(), limit: null, opensAccount: false, line };
  let body = text;
  const tail = /\[([^\]]*)\]\s*$/.exec(body);
  if (tail) {
    body = body.slice(0, tail.index);
    for (const raw of tail[1].split(',')) {
      const note = raw.trim().replace(/\s+/g, ' ');
      let m: RegExpExecArray | null;
      if ((m = /^(?:once|limit (\d{1,9}))(?: per (customer|account))?$/.exec(note))) {
        const times = Number(m[1] ?? 1);
        if (!times) throw new MenuError('a limit of 0 means the rule never runs, so delete it instead', line);
        rule.limit = { times, per: (m[2] as 'customer' | 'account') ?? 'customer' };
      } else if (note === 'opens account') rule.opensAccount = true;
      else if ((m = /^needs (.+)$/.exec(note))) rule.needs = amounts(m[1], line);
      else throw new MenuError(`unknown note "[${note}]". Use once, limit N, per account, opens account, or needs N item`, line);
    }
  }
  const colon = body.indexOf(':');
  const arrow = body.indexOf('->');
  if (colon < 0 || colon > arrow) throw new MenuError('give the rule a name first, like "Refund: 1 coffee -> 100 cash"', line);
  rule.name = body.slice(0, colon).trim();
  if (!rule.name) throw new MenuError('the rule has no name', line);
  if (body.indexOf('->', arrow + 2) >= 0) throw new MenuError('one arrow per rule', line);
  rule.takes = amounts(body.slice(colon + 1, arrow), line);
  rule.gives = amounts(body.slice(arrow + 2), line);
  return rule;
}

export function formatAmount(menu: Pick<Menu, 'money' | 'symbol'>, name: string, qty: Frac): string {
  return name === menu.money && menu.symbol ? `${menu.symbol}${qty}` : `${qty} ${name}`;
}

export function formatSide(menu: Menu, a: Amounts): string {
  return [...a].map(([k, v]) => formatAmount(menu, k, v)).join(' + ') || 'nothing';
}

export function formatRule(menu: Menu, r: Rule): string {
  const notes: string[] = [];
  if (r.limit) notes.push((r.limit.times === 1 ? 'once' : `limit ${r.limit.times}`) + (r.limit.per === 'account' ? ' per account' : ''));
  if (r.opensAccount) notes.push('opens account');
  if (r.needs.size) notes.push(`needs ${formatSide(menu, r.needs)}`);
  return `${r.name}: ${formatSide(menu, r.takes)} -> ${formatSide(menu, r.gives)}${notes.length ? `  [${notes.join(', ')}]` : ''}`;
}

/** Copy of the menu with one rule replaced, in both the model and the source text. */
export function withRule(menu: Menu, index: number, rule: Rule): Menu {
  const rules = menu.rules.map((r, i) => (i === index ? rule : r));
  const lines = menu.source.split(/\r?\n/);
  if (rule.line) {
    const old = lines[rule.line - 1];
    const comment = /\s*#.*$/.exec(old)?.[0] ?? '';
    const indent = /^\s*/.exec(old)![0];
    lines[rule.line - 1] = indent + formatRule(menu, rule) + comment;
  }
  return { ...menu, rules, source: lines.join('\n') };
}
