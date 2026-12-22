import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MenuError, formatRule, parseMenu } from '../src/index.ts';

const fails = (source: string, line: number, message: RegExp) =>
  assert.throws(
    () => parseMenu(source),
    (e) => e instanceof MenuError && e.line === line && message.test(e.message),
  );

test('rules survive a round trip through text', () => {
  const lines = [
    'Buy: ₹1250.5 -> 1 mug + 10 points',
    'Refund: 1 mug -> ₹100  [limit 3 per account]',
    'Join: nothing -> nothing  [once, opens account, needs 2 points]',
  ];
  const menu = parseMenu(['money rupees ₹', ...lines].join('\n'));
  assert.deepEqual(menu.rules.map((r) => formatRule(menu, r)), lines);
});

test('money can be declared after it is used, and thousands separators work', () => {
  const menu = parseMenu('Buy: $1,000 -> 1 tv\nmoney cash $');
  assert.equal(`${menu.rules[0].takes.get('cash')}`, '1000');
});

test('item names work in any script', () => {
  const menu = parseMenu('खरीदो: 10 cash -> 1 चाय');
  assert.ok(menu.rules[0].gives.has('चाय'));
});

test('mistakes are reported with the line and what to write instead', () => {
  fails('shop X\nBuy 100 cash -> 1 coffee', 2, /name first/);
  fails('Buy: 100 cash -> 1 iced coffee', 1, /iced coffee/);
  fails('Buy: 1 a -> 1 b\nBuy: 1 b -> 1 a', 2, /already a rule on line 1/);
  fails('Buy: 1 a -> 1 b [sometimes]', 1, /unknown note/);
  fails('Buy: 1 a -> 1 b [limit 0]', 1, /never runs/);
  fails('A: 1 a -> 1 b -> 1 c', 1, /one arrow/);
  fails('hello there', 1, /can't read/);
  fails('money a\nmoney b', 2, /already declared/);
  fails('# nothing here', 0, /no rules/);
});
