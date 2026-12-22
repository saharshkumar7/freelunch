import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';

const cli = resolve('src/cli.ts');
const dir = mkdtempSync(join(tmpdir(), 'freelunch-'));
after(() => rmSync(dir, { recursive: true }));
const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8' });
const example = (n: string) => resolve('examples', n);

test('check exits 1 and shows the route when there is a loop', () => {
  const r = run('check', example('corner-coffee.lunch'));
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /FREE LUNCH\. ₹10 every time round/);
  assert.match(r.stdout, /10 × \(Buy a coffee, Refund a coffee\)/);
});

test('check exits 0 and shows the proof when there is none', () => {
  const r = run('check', example('fair-cafe.lunch'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Most one customer can ever take +₹50/);
});

test('--json is valid and complete', () => {
  const [r] = JSON.parse(run('check', '--json', example('corner-coffee.lunch')).stdout);
  assert.equal(r.profit, '10');
  assert.equal(r.fixes[0].line, 6);
});

test('--github points at the line to change', () => {
  assert.match(run('check', '--github', example('corner-coffee.lunch')).stderr, /::error file=.*line=6,title=Free lunch found::₹10/);
});

test('fix repairs the file, and --dry-run leaves it alone', () => {
  const file = join(dir, 'shop.lunch');
  copyFileSync(example('corner-coffee.lunch'), file);
  const before = readFileSync(file, 'utf8');
  assert.equal(run('fix', '--dry-run', file).status, 0);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.equal(run('fix', file).status, 0);
  assert.equal(run('check', file).status, 0);
});

test('init writes a starter with a hole in it and never overwrites', () => {
  assert.equal(run('init').status, 0);
  assert.equal(run('check', 'rules.lunch').status, 1);
  assert.equal(run('init').status, 2);
});

test('bad input exits 2 with a plain message, not a stack trace', () => {
  writeFileSync(join(dir, 'bad.lunch'), 'Buy 5 cash -> 1 a');
  for (const args of [['check', 'bad.lunch'], ['check', 'missing.lunch'], ['fix', 'missing.lunch'], ['nope'], ['check', '--nope'], []]) {
    const r = run(...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.doesNotMatch(r.stderr, /\n\s+at /, args.join(' '));
  }
});
