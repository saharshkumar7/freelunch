import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { Frac, assertNoFreeLunch, check, checkProof, describeSteps, lint, parseMenu, type Menu } from '../src/index.ts';

const loopOf = (menu: Menu) => {
  const v = check(menu);
  assert.equal(v.status, 'exploitable');
  return v.status === 'exploitable' ? v.loop : assert.fail();
};
const proofOf = (menu: Menu) => {
  const v = check(menu);
  assert.equal(v.status, 'safe');
  return v.status === 'safe' ? v.proof : assert.fail();
};

test('every example file says what its name promises', () => {
  for (const f of readdirSync('examples')) {
    const menu = parseMenu(readFileSync(`examples/${f}`, 'utf8'));
    assert.equal(check(menu).status, f.startsWith('fair-') ? 'safe' : 'exploitable', f);
    assert.deepEqual(lint(menu), [], f);
  }
});

test('the coffee shop loop needs only ₹100 and pays ₹10 a lap', () => {
  const menu = parseMenu(readFileSync('examples/corner-coffee.lunch', 'utf8'));
  const loop = loopOf(menu);
  assert.equal(`${loop.profit}`, '10');
  assert.equal(`${loop.capital}`, '100');
  assert.equal(describeSteps(menu, loop.steps), '10 × (Buy a coffee, Refund a coffee), then Redeem points');
});

test('a one-off voucher is a capped cost, not a loop', () => {
  const proof = proofOf(parseMenu('start 1 voucher\nVoucher: 1 voucher -> 50 cash'));
  assert.equal(`${proof.ceiling}`, '50');
  assert.equal(`${proof.lossPerMoney}`, '0');
});

test('limits count', () => {
  assert.equal(check(parseMenu('Gift: nothing -> 5 cash')).status, 'exploitable');
  assert.equal(`${proofOf(parseMenu('Gift: nothing -> 5 cash [once]')).ceiling}`, '5');
  assert.equal(`${proofOf(parseMenu('Gift: nothing -> 5 cash [limit 3]')).ceiling}`, '15');
});

test('a per-account limit is no limit when accounts are free', () => {
  const rules = 'Gift: nothing -> 5 cash [once per account]\n';
  assert.equal(check(parseMenu(rules + 'Join: nothing -> nothing [opens account]')).status, 'exploitable');
  assert.equal(`${proofOf(parseMenu(rules + 'Join: nothing -> nothing [opens account, limit 2]')).ceiling}`, '10');
  // Verification that costs more than the gift closes it too.
  assert.equal(check(parseMenu(rules + 'Join: 6 cash -> nothing [opens account]')).status, 'safe');
});

test('"needs" is checked but not spent, and setup is found', () => {
  const menu = parseMenu(`start 10 cash
Work: 1 cash -> 1 cash + 1 badge
Perk: nothing -> 1 cash [needs 8 badge]`);
  const loop = loopOf(menu);
  assert.equal(describeSteps(menu, loop.setup), 'Work ×8');
  assert.equal(describeSteps(menu, loop.steps), 'Perk');
});

test('a rule that needs something nobody hands out can never run, and the proof says so', () => {
  const proof = proofOf(parseMenu('start 5 cash\nPerk: nothing -> 1 cash [needs 1 crown]'));
  assert.deepEqual(proof.dead, [0]);
});

test('a loop nobody can start is reported as such, never as safe', () => {
  // a and b always add up to 1, so "needs 2 a" never holds. The price tags cannot see that.
  const menu = parseMenu('start 5 cash + 1 a\nSwap: 1 a -> 1 b\nBack: 1 b -> 1 a\nPerk: nothing -> 1 cash [needs 2 a]');
  assert.equal(check(menu).status, 'unstarted');
});

test('no money means no money', () => {
  assert.equal(check(parseMenu('start 0 cash\nDouble: 1 cash -> 2 cash')).status, 'safe');
  assert.equal(check(parseMenu('start 1 cash\nDouble: 1 cash -> 2 cash')).status, 'exploitable');
});

test('a second loop is found when the first one the arithmetic picks cannot start', () => {
  // Perk pays most per move, so the arithmetic picks it first, but it can never start.
  const menu = parseMenu('start 3 cash + 1 a\nSwap: 1 a -> 1 b\nBack: 1 b -> 1 a\nPerk: nothing -> 5 cash [needs 2 a]\nTip: 2 cash -> 3 cash');
  const loop = loopOf(menu);
  assert.equal(describeSteps(menu, loop.steps), 'Tip');
});

test('selling below cost scales with spending and is told apart from a loop', () => {
  const proof = proofOf(parseMenu('item coffee worth 30\nHappy hour: 20 cash -> 1 coffee'));
  assert.equal(`${proof.lossPerMoney}`, '0.5');
});

test('decimals are exact', () => {
  assert.equal(check(parseMenu('A: 0.3 cash -> 1 a\nB: 1 a -> 0.1 cash + 1 b\nC: 1 b -> 0.2 cash')).status, 'safe');
  assert.equal(`${Frac.of('0.1').add(Frac.of('0.2'))}`, '0.3');
  assert.equal(`${new Frac(1n, 3n)}`, '1/3');
  assert.equal(`${new Frac(-5n, 100n)}`, '-0.05');
});

test('a tampered proof is rejected', () => {
  const menu = parseMenu('start 1 voucher\nVoucher: 1 voucher -> 50 cash');
  const proof = proofOf(menu);
  const tags = proof.tags.map((t) => (t.name === 'voucher' ? { ...t, price: Frac.of(49) } : t));
  assert.ok(checkProof(menu, proof));
  assert.ok(!checkProof(menu, { ...proof, tags }));
});

test('assertNoFreeLunch spells out the exploit', () => {
  assert.throws(() => assertNoFreeLunch(readFileSync('examples/corner-coffee.lunch', 'utf8')), /₹10 free every time round/);
  assert.doesNotThrow(() => assertNoFreeLunch(readFileSync('examples/fair-cafe.lunch', 'utf8')));
});

test('typos are pointed out', () => {
  const [w] = lint(parseMenu('Buy: 5 cash -> 1 point\nRedeem: 10 points -> 1 cash'));
  assert.match(w.message, /Did you mean/);
});

test('a 60-rule file is checked in under five seconds', () => {
  const lines = [];
  for (let i = 0; i < 30; i++) lines.push(`Buy ${i}: ${10 + i} cash -> 1 item${String.fromCharCode(97 + (i % 26))}${i} + ${1 + (i % 4)} points`, `Return ${i}: 1 item${String.fromCharCode(97 + (i % 26))}${i} + ${1 + (i % 4)} points -> ${10 + i} cash`);
  const t = performance.now();
  assert.equal(check(parseMenu(lines.join('\n'))).status, 'safe');
  assert.equal(check(parseMenu([...lines, 'Redeem: 50 points -> 5 cash', 'Keep: 1 itema0 -> 10 cash'].join('\n'))).status, 'exploitable');
  assert.ok(performance.now() - t < 5000);
});
