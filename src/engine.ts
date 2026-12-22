import { Frac, ONE, ZERO, gcdAll, lcmOfDenominators, sum } from './rational.ts';
import { minimise, type Constraint } from './simplex.ts';
import type { Menu, Rule } from './menu.ts';

/** Wallet used when the file does not state one. The report says how little of it is really needed. */
const OPEN_WALLET = 1_000_000n;

export interface Step {
  rule: number;
  times: number;
}

export interface Loop {
  /** Steps that get the customer into position. Run once. */
  setup: Step[];
  /** Steps that can be repeated forever. */
  steps: Step[];
  /** What the business loses every time round. */
  profit: Frac;
  /** Everything that piles up each time round, money included. */
  gains: Map<string, Frac>;
  /** Least money this route needs up front. */
  capital: Frac;
}

export interface PriceTag {
  /** An item, or the right to use a limited rule. */
  name: string;
  kind: 'item' | 'limit';
  price: Frac;
}

export interface Proof {
  /** Give everything these prices and no rule that can run ever hands over more than it takes. */
  tags: PriceTag[];
  /** Rules that can never run, because something they need is never handed out. */
  dead: number[];
  /** The most the business can lose to one customer, beyond losses that scale with spending. */
  ceiling: Frac;
  /** Extra loss for each unit of money the customer brings. Above zero means something sells below cost. */
  lossPerMoney: Frac;
}

export type Verdict =
  | { status: 'exploitable'; loop: Loop }
  | { status: 'safe'; proof: Proof }
  /** The arithmetic allows a loop, but no way to start it was found within the search budget. */
  | { status: 'unstarted'; rules: number[]; profit: Frac };

interface Place {
  name: string;
  kind: 'item' | 'limit';
  worth: Frac;
  start: Frac;
}
interface Action {
  pre: Frac[];
  delta: Frac[];
}
interface Net {
  places: Place[];
  actions: Action[];
  money: number;
  /** Rules that might run at some point. The others provably never do. */
  live: boolean[];
}
type Route = { setup: Step[]; steps: Step[] };

/** Turn the rules into counters and moves. A limit becomes a token that runs out. */
function compile(menu: Menu): Net {
  const places: Place[] = menu.items.map((i) => ({
    name: i.name,
    kind: 'item',
    worth: i.worth,
    start: i.name === menu.money && !menu.walletStated ? new Frac(OPEN_WALLET) : i.start,
  }));
  const index = new Map(menu.items.map((i, k) => [i.name, k]));
  const hasOpener = menu.rules.some((r) => r.opensAccount);
  const token = new Map<Rule, number>();
  for (const r of menu.rules) {
    if (!r.limit) continue;
    const fromAccounts = r.limit.per === 'account' && hasOpener;
    token.set(r, places.length);
    places.push({ name: r.name, kind: 'limit', worth: ZERO, start: fromAccounts ? ZERO : Frac.of(r.limit.times) });
  }
  const actions = menu.rules.map((r) => {
    const pre = places.map(() => ZERO);
    const out = places.map(() => ZERO);
    for (const [k, v] of r.takes) pre[index.get(k)!] = v;
    for (const [k, v] of r.gives) out[index.get(k)!] = v;
    const t = token.get(r);
    if (t !== undefined) pre[t] = ONE;
    if (r.opensAccount)
      for (const [other, place] of token)
        if (other.limit!.per === 'account') out[place] = out[place].add(Frac.of(other.limit!.times));
    const delta = out.map((v, i) => v.sub(pre[i]));
    for (const [k, v] of r.needs) {
      const i = index.get(k)!;
      if (v.cmp(pre[i]) > 0) pre[i] = v;
    }
    return { pre, delta };
  });
  const start = places.map((p) => p.start);
  // A rule can only ever run if everything it needs is there from the start or handed out by a rule that can run.
  const live = actions.map(() => false);
  const made = places.map(() => false);
  for (let changed = true; changed; ) {
    changed = false;
    actions.forEach((a, k) => {
      if (live[k] || !a.pre.every((p, i) => !p.sign || made[i] || start[i].cmp(p) >= 0)) return;
      live[k] = changed = true;
      a.delta.forEach((d, i) => d.sign > 0 && (made[i] = true));
    });
  }
  return { places, actions, money: index.get(menu.money)!, live };
}

const dot = (a: Frac[], b: Frac[]) => {
  let t = ZERO;
  for (let i = 0; i < a.length; i++) if (a[i].sign && b[i].sign) t = t.add(a[i].mul(b[i]));
  return t;
};

/** Fewest moves that leave every counter no lower and the business worse off. Null when none exist. */
function loopCounts(net: Net): number[] | null {
  const { places, live } = net;
  const actions = net.actions.filter((_, k) => live[k]);
  if (!actions.length) return null;
  const worth = places.map((p) => p.worth);
  const constraints: Constraint[] = places.map((_, i) => ({ coef: actions.map((a) => a.delta[i]), op: '>=', rhs: ZERO }));
  constraints.push({ coef: actions.map((a) => dot(worth, a.delta)), op: '>=', rhs: ONE });
  const lp = minimise(actions.map(() => ONE), constraints);
  if (lp.status !== 'optimal') return null;
  const scale = new Frac(lcmOfDenominators(lp.x));
  const whole = lp.x.map((v) => v.mul(scale).n);
  const g = gcdAll(whole);
  let k = 0;
  return live.map((alive) => (alive ? Number(whole[k++] / g) : 0));
}

/**
 * Prices under which no rule that can run creates value. By linear programming duality
 * they exist exactly when loopCounts finds nothing, so one of the two always answers.
 */
function priceTags(net: Net): Proof | null {
  const { places, money, live } = net;
  const worth = places.map((p) => p.worth);
  const actions = net.actions.filter((_, k) => live[k]);
  const constraints: Constraint[] = actions.map((a) => ({ coef: a.delta, op: '<=', rhs: dot(worth, a.delta).neg() }));
  const first = minimise(places.map((p) => p.start), constraints);
  if (first.status !== 'optimal') return null;
  // Same ceiling, smallest tags: keeps the proof readable.
  constraints.push({ coef: places.map((p) => p.start), op: '<=', rhs: first.value });
  const lp = minimise(places.map(() => ONE), constraints);
  if (lp.status !== 'optimal') return null;
  return {
    tags: places.map((p, i) => ({ name: p.name, kind: p.kind, price: p.worth.add(lp.x[i]) })),
    dead: live.flatMap((alive, k) => (alive ? [] : [k])),
    ceiling: sum(places.map((p, i) => (i === money ? ZERO : p.start.mul(lp.x[i])))),
    lossPerMoney: lp.x[money],
  };
}

export const isSafe = (menu: Menu): boolean => loopCounts(compile(menu)) === null;

const canFire = (s: Frac[], a: Action) => a.pre.every((p, i) => !p.sign || s[i].cmp(p) >= 0);
const fire = (s: Frac[], a: Action, k: number) => {
  const f = Frac.of(k);
  return s.map((v, i) => (a.delta[i].sign ? v.add(a.delta[i].mul(f)) : v));
};

/** How many times in a row an action can run, up to cap. */
function runLength(s: Frac[], a: Action, cap: number): number {
  if (!canFire(s, a)) return 0;
  let k = cap;
  a.pre.forEach((p, i) => {
    if (a.delta[i].sign >= 0) return;
    const times = Number(s[i].sub(p).div(a.delta[i].neg()).floor()) + 1;
    if (times < k) k = times;
  });
  return k;
}

/** Put a bag of moves into an order that never runs short. */
function schedule(net: Net, from: Frac[], counts: number[], budget: number): Step[] | null {
  const dead = new Set<string>();
  const trail: Step[] = [];
  let nodes = 0;
  const visit = (s: Frac[], left: number[]): boolean => {
    if (left.every((c) => c === 0)) return true;
    const key = left.join();
    if (dead.has(key) || ++nodes > budget) return false;
    for (let a = 0; a < left.length; a++) {
      if (!left[a]) continue;
      const most = runLength(s, net.actions[a], left[a]);
      for (const k of most > 1 ? [most, 1] : [most]) {
        if (k < 1) continue;
        trail.push({ rule: a, times: k });
        if (visit(fire(s, net.actions[a], k), left.with(a, left[a] - k))) return true;
        trail.pop();
      }
    }
    dead.add(key);
    return false;
  };
  return visit(from, counts) ? trail : null;
}

/** Run the loop the arithmetic found: straight away if possible, otherwise after some setup moves. */
function routeFor(net: Net, start: Frac[], counts: number[]): Route | null {
  // Small wallets first, so the route shown is cheap to pull off.
  const full = start[net.money];
  const prices = net.actions.filter((_, k) => counts[k]).map((a) => a.pre[net.money]);
  const dearest = prices.reduce((a, b) => (b.cmp(a) > 0 ? b : a), ZERO);
  for (const wallet of [ZERO, ...[1, 2, 4, 8, 16, 32, 64].map((k) => dearest.mul(Frac.of(k)))]) {
    if (wallet.cmp(full) > 0) break;
    const steps = schedule(net, start.with(net.money, wallet), counts, 800);
    if (steps) return { setup: [], steps };
  }
  // It needs some setup first. Small wallets first again, so the setup stays modest.
  let last: Frac | null = null;
  for (const wallet of [dearest.mul(Frac.of(16)), dearest.mul(Frac.of(256)), full]) {
    if (wallet.cmp(full) > 0 || (last && wallet.cmp(last) <= 0)) continue;
    last = wallet;
    const route = withSetup(net, start.with(net.money, wallet), counts);
    if (route) return route;
  }
  return null;
}

/** Breadth-first search for a few moves after which the loop can run. */
function withSetup(net: Net, start: Frac[], counts: number[]): Route | null {
  const seen = new Set([start.join()]);
  let frontier: { s: Frac[]; trail: Step[] }[] = [{ s: start, trail: [] }];
  let tried = 0;
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const { s, trail } of frontier) {
      for (let a = 0; a < net.actions.length; a++) {
        const most = runLength(s, net.actions[a], 1000);
        if (!most) continue;
        for (const k of usefulRuns(net, s, a, most)) {
          const t = fire(s, net.actions[a], k);
          const key = t.join();
          if (seen.has(key)) continue;
          seen.add(key);
          if (++tried > 1200) return null;
          const path = [...trail, { rule: a, times: k }];
          const steps = schedule(net, t, counts, 200);
          if (steps) return { setup: path, steps };
          next.push({ s: t, trail: path });
        }
      }
    }
    frontier = next;
  }
  return null;
}

/** Once, just enough to unlock some other move, or as often as possible. Cheapest first. */
function usefulRuns(net: Net, s: Frac[], a: number, most: number): number[] {
  const runs = new Set([1, most]);
  const { delta } = net.actions[a];
  for (const other of net.actions)
    other.pre.forEach((p, i) => {
      if (delta[i].sign <= 0 || s[i].cmp(p) >= 0) return;
      const k = -Number(s[i].sub(p).div(delta[i]).floor());
      if (k >= 1 && k <= most) runs.add(k);
    });
  return [...runs].sort((x, y) => x - y);
}

/**
 * Last resort when the loop the arithmetic found cannot be started: try every order of single moves,
 * breadth first, and stop at the first point where the customer is better off than at some earlier
 * point on the same path. Whatever happened in between can then be repeated forever.
 */
function anyLoop(net: Net, start: Frac[]): Route | null {
  const worth = net.places.map((p) => p.worth);
  const beats = (later: Frac[], earlier: Frac[]) =>
    later.every((v, i) => v.cmp(earlier[i]) >= 0) && dot(worth, later).cmp(dot(worth, earlier)) > 0;
  const seen = new Set<string>();
  let paths = [{ states: [start], moves: [] as number[], uses: net.actions.map(() => 0) }];
  for (let depth = 0; depth < 10 && paths.length; depth++) {
    const next: typeof paths = [];
    for (const path of paths) {
      const s = path.states.at(-1)!;
      for (let a = 0; a < net.actions.length; a++) {
        if (!canFire(s, net.actions[a])) continue;
        const t = fire(s, net.actions[a], 1);
        const moves = [...path.moves, a];
        const from = path.states.findIndex((e) => beats(t, e));
        if (from >= 0) return { setup: runs(moves.slice(0, from)), steps: runs(moves.slice(from)) };
        const uses = path.uses.with(a, path.uses[a] + 1);
        const key = `${t.join()}|${uses.join()}`;
        if (seen.size < 5000 && !seen.has(key)) {
          seen.add(key);
          next.push({ states: [...path.states, t], moves, uses });
        }
      }
    }
    paths = next;
  }
  return null;
}

/** [a, a, b] becomes a ×2, b ×1. */
function runs(moves: number[]): Step[] {
  const out: Step[] = [];
  for (const rule of moves) {
    const last = out.at(-1);
    if (last?.rule === rule) last.times++;
    else out.push({ rule, times: 1 });
  }
  return out;
}

export interface Replay {
  /** Holdings before the first step and after each one, by item name. */
  states: Map<string, Frac>[];
  ok: boolean;
}

/** Run steps one at a time straight from the rules. Shares no code with the search, so it can check it. */
export function replay(menu: Menu, steps: Step[], wallet?: Frac): Replay {
  const held = new Map(menu.items.map((i) => [i.name, i.start]));
  if (wallet) held.set(menu.money, wallet);
  else if (!menu.walletStated) held.set(menu.money, new Frac(OPEN_WALLET));
  let accounts = menu.rules.some((r) => r.opensAccount) ? 0 : 1;
  const used = menu.rules.map(() => 0);
  const states = [new Map(held)];
  for (const { rule, times } of steps) {
    const r = menu.rules[rule];
    for (let t = 0; t < times; t++) {
      const allowed = r.limit ? r.limit.times * (r.limit.per === 'account' ? accounts : 1) : Infinity;
      if (++used[rule] > allowed) return { states, ok: false };
      for (const [k, v] of [...r.needs, ...r.takes]) if (held.get(k)!.cmp(v) < 0) return { states, ok: false };
      for (const [k, v] of r.takes) held.set(k, held.get(k)!.sub(v));
      for (const [k, v] of r.gives) held.set(k, held.get(k)!.add(v));
      if (r.opensAccount) accounts++;
    }
    states.push(new Map(held));
  }
  return { states, ok: true };
}

/** The main question: can a customer go round in circles and come out ahead every time? */
export function check(menu: Menu): Verdict {
  const net = compile(menu);
  const counts = loopCounts(net);
  if (!counts) {
    const proof = priceTags(net);
    if (!proof || !checkProof(menu, proof)) throw new Error('internal error: the proof did not check out');
    return { status: 'safe', proof };
  }

  const start = net.places.map((p) => p.start);
  const route = routeFor(net, start, counts) ?? anyLoop(net, start);
  if (!route) {
    const total = net.places.map((_, i) => sum(net.actions.map((a, k) => a.delta[i].mul(Frac.of(counts[k])))));
    return { status: 'unstarted', rules: counts.flatMap((c, i) => (c ? [i] : [])), profit: dot(net.places.map((p) => p.worth), total) };
  }

  const total = net.places.map((_, i) => sum(route.steps.map((s) => net.actions[s.rule].delta[i].mul(Frac.of(s.times)))));
  const gains = new Map<string, Frac>();
  net.places.forEach((p, i) => p.kind === 'item' && total[i].sign && gains.set(p.name, total[i]));
  const all = [...route.setup, ...route.steps];
  const loop: Loop = { ...route, profit: dot(net.places.map((p) => p.worth), total), gains, capital: capitalFor(menu, all) };
  // Two laps, replayed independently with only that much money, before anything is reported.
  if (loop.profit.sign <= 0 || !replay(menu, [...all, ...route.steps], loop.capital).ok)
    throw new Error('internal error: the loop did not replay');
  return { status: 'exploitable', loop };
}

/** The deepest the balance ever dips is the money needed up front. */
function capitalFor(menu: Menu, steps: Step[]): Frac {
  let balance = ZERO;
  let lowest = ZERO;
  for (const { rule, times } of steps) {
    const r = menu.rules[rule];
    const take = r.takes.get(menu.money) ?? ZERO;
    const need = r.needs.get(menu.money) ?? ZERO;
    const net = (r.gives.get(menu.money) ?? ZERO).sub(take);
    // The balance moves in a straight line within a run, so only its first and last moves matter.
    for (const before of [balance, balance.add(net.mul(Frac.of(times - 1)))])
      for (const dip of [before.sub(take), before.sub(need)]) if (dip.cmp(lowest) < 0) lowest = dip;
    balance = balance.add(net.mul(Frac.of(times)));
  }
  return lowest.neg();
}

export interface ProofRow {
  rule: number;
  takes: Frac;
  gives: Frac;
  /** The rule can never run, so its values do not matter. */
  dead: boolean;
}

/** The whole proof on one page: value in and value out of every rule at the given prices. */
export function proofRows(menu: Menu, proof: Proof): ProofRow[] {
  const prices = (kind: PriceTag['kind']) => new Map(proof.tags.filter((t) => t.kind === kind).map((t) => [t.name, t.price]));
  const item = prices('item');
  const limit = prices('limit');
  const value = (a: Map<string, Frac>) => sum([...a].map(([k, v]) => v.mul(item.get(k)!)));
  return menu.rules.map((r, rule) => {
    let takes = value(r.takes);
    let gives = value(r.gives);
    if (r.limit) takes = takes.add(limit.get(r.name)!);
    if (r.opensAccount)
      for (const o of menu.rules)
        if (o.limit?.per === 'account') gives = gives.add(limit.get(o.name)!.mul(Frac.of(o.limit.times)));
    return { rule, takes, gives, dead: proof.dead.includes(rule) };
  });
}

/** Rules that can run at some point, worked out from the text alone. */
function rulesThatCanRun(menu: Menu): boolean[] {
  const held = new Map(menu.items.map((i) => [i.name, i.start]));
  if (!menu.walletStated) held.set(menu.money, new Frac(OPEN_WALLET));
  const handedOut = new Set<string>();
  const opener = menu.rules.some((r) => r.opensAccount);
  const runs = menu.rules.map(() => false);
  let accounts = false;
  for (let changed = true; changed; ) {
    changed = false;
    menu.rules.forEach((r, k) => {
      if (runs[k] || (r.limit?.per === 'account' && opener && !accounts)) return;
      if (![...r.takes, ...r.needs].every(([name, v]) => handedOut.has(name) || held.get(name)!.cmp(v) >= 0)) return;
      runs[k] = changed = true;
      accounts ||= r.opensAccount;
      for (const [name, v] of r.gives) if (v.cmp(r.takes.get(name) ?? ZERO) > 0) handedOut.add(name);
    });
  }
  return runs;
}

/** Independent check of a proof. Simple on purpose: this is the part you have to trust. */
export function checkProof(menu: Menu, proof: Proof): boolean {
  const price = new Map(proof.tags.filter((t) => t.kind === 'item').map((t) => [t.name, t.price]));
  const canRun = rulesThatCanRun(menu);
  return (
    proof.tags.every((t) => t.price.sign >= 0) &&
    menu.items.every((i) => price.get(i.name)!.cmp(i.worth) >= 0) &&
    proof.dead.every((k) => !canRun[k]) &&
    proofRows(menu, proof).every((r) => r.dead || r.gives.cmp(r.takes) <= 0)
  );
}

/** Fold repeats so "buy, refund, buy, refund" reads as "2 × (buy, refund)". */
export function foldSteps(steps: Step[]): { times: number; steps: Step[] }[] {
  const out: { times: number; steps: Step[] }[] = [];
  const same = (a: Step, b: Step) => a.rule === b.rule && a.times === b.times;
  for (let i = 0; i < steps.length; ) {
    let best = { times: 1, size: 1 };
    for (let size = 1; size <= 6 && i + size * 2 <= steps.length; size++) {
      let times = 1;
      while (i + size * (times + 1) <= steps.length && steps.slice(i, i + size).every((s, k) => same(s, steps[i + size * times + k]))) times++;
      if (times > 1 && times * size > best.times * best.size) best = { times, size };
    }
    out.push({ times: best.times, steps: steps.slice(i, i + best.size) });
    i += best.times * best.size;
  }
  return out;
}
