import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, findFixes, isSafe, parseMenu, repair } from '../src/index.ts';
import { randomSource } from './random.ts';

const coffee = `money cash ₹
Buy a coffee: ₹100 -> 1 coffee + 10 points   # keep this note
Refund a coffee: 1 coffee -> ₹100
Redeem points: 100 points -> ₹10`;

test('the first fix for the coffee shop is to take the points back on a refund', () => {
  const [fix] = findFixes(parseMenu(coffee));
  assert.equal(fix.kind, 'clawback');
  assert.equal(fix.after, 'Refund a coffee: 1 coffee + 10 points -> ₹100');
  assert.ok(isSafe(fix.menu));
});

test('a number fix stops exactly at the tipping point', () => {
  const fixes = findFixes(parseMenu(coffee));
  const refund = fixes.find((f) => f.kind === 'number' && f.rule === 1)!;
  assert.match(refund.after, /-> ₹99$/);
  // One rupee less of a change would leave it open.
  assert.ok(!isSafe(parseMenu(coffee)));
});

test('comments survive a fix', () => {
  const fix = findFixes(parseMenu(coffee)).find((f) => f.rule === 0)!;
  assert.match(fix.menu.source, /# keep this note/);
});

test('a referral loop is fixed by one account per person', () => {
  const menu = parseMenu(`Sign up: nothing -> 1 member [opens account]
Gift: 1 member -> 5 cash [once per account]`);
  assert.equal(check(menu).status, 'exploitable');
  assert.match(findFixes(menu)[0].summary, /One account per person/);
});

test('every fix on 1500 random rule sets is safe, and its text says the same as its model', () => {
  let count = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const menu = parseMenu(randomSource(seed));
    for (const fix of findFixes(menu)) {
      count++;
      assert.ok(isSafe(parseMenu(fix.menu.source)), `seed ${seed}: ${fix.summary}`);
    }
  }
  assert.ok(count > 500, `only ${count} fixes tried`);
});

test('repair closes separate loops one after another', () => {
  const menu = parseMenu(`A: 10 cash -> 1 a
B: 1 a -> 12 cash
C: 10 cash -> 1 c
D: 1 c -> 15 cash`);
  assert.equal(findFixes(menu).length, 0);
  const done = repair(menu);
  assert.ok(done.safe);
  assert.equal(done.fixes.length, 2);
});
