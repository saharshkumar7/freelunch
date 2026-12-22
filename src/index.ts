import { check, foldSteps, type Step } from './engine.ts';
import { parseMenu, type Menu } from './menu.ts';

export { Frac } from './rational.ts';
export { parseMenu, formatRule, formatSide, formatAmount, MenuError, type Menu, type Rule, type Item, type Amounts } from './menu.ts';
export {
  check,
  isSafe,
  replay,
  checkProof,
  proofRows,
  foldSteps,
  type Verdict,
  type Loop,
  type Proof,
  type PriceTag,
  type ProofRow,
  type Step,
  type Replay,
} from './engine.ts';
export { findFixes, repair, type Fix } from './fix.ts';
export { lint, type Warning } from './lint.ts';

/** One line of text for a route, with repeats folded. */
export function describeSteps(menu: Menu, steps: Step[]): string {
  return foldSteps(steps)
    .map((g) => {
      const inner = g.steps.map((s) => `${menu.rules[s.rule].name}${s.times > 1 ? ` ×${s.times}` : ''}`).join(', ');
      return g.times > 1 ? `${g.times} × (${inner})` : inner;
    })
    .join(', then ');
}

/** For test suites: throws with the exploit spelled out unless the rules are proved safe. */
export function assertNoFreeLunch(rules: string | Menu): void {
  const menu = typeof rules === 'string' ? parseMenu(rules) : rules;
  const v = check(menu);
  if (v.status === 'safe') return;
  if (v.status === 'unstarted') throw new Error(`${menu.name}: the numbers allow a free-money loop, but no way to start it was found`);
  throw new Error(`${menu.name}: ${menu.symbol}${v.loop.profit} free every time round. ${describeSteps(menu, v.loop.steps)}`);
}
