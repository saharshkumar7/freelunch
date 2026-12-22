#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs, styleText } from 'node:util';
import { MenuError, check, describeSteps, findFixes, formatAmount, formatRule, lint, parseMenu, proofRows, repair, type Menu, type Verdict } from './index.ts';

const HELP = `freelunch: prove nobody can loop your rules for free money

  freelunch check [files or folders]   look for loops (default: this folder)
  freelunch fix <file>                 change as few lines as possible until it is safe
  freelunch init                       write a starter rules.lunch

  --json      machine-readable output from check
  --github    also annotate the lines in a GitHub pull request
  --dry-run   show what fix would change without writing

Exit code: 0 everything is proved safe, 1 a loop was found, 2 something could not be read.`;

const STARTER = `# One rule per line: name, what it takes, what it gives.
shop My Shop
money cash $

Buy a mug: $12 -> 1 mug + 12 points
Return a mug: 1 mug -> $12
Redeem points: 100 points -> $5

# Notes go in brackets: [once], [limit 3 per account], [opens account], [needs 500 points]
`;

type Style = Parameters<typeof styleText>[0];
const paint = (style: Style, s: string) => styleText(style, s, { validateStream: true, stream: process.stdout } as object);
const WIDTH = 58;
const row = (left: string, right: string) => `  ${left}${right.padStart(Math.max(1, WIDTH - left.length))}`;
const rule = `  ${'-'.repeat(WIDTH)}`;

function collect(paths: string[]): string[] {
  const out: string[] = [];
  const walk = (p: string) => {
    for (const e of readdirSync(p, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      if (e.isDirectory()) walk(join(p, e.name));
      else if (e.name.endsWith('.lunch')) out.push(join(p, e.name));
    }
  };
  for (const p of paths) {
    if (!existsSync(p)) throw new MenuError(`${p} does not exist`, 0);
    if (statSync(p).isDirectory()) walk(p);
    else out.push(p);
  }
  return out;
}

function report(file: string, menu: Menu, v: Verdict): void {
  const money = (n: { toString(): string }) => `${menu.symbol}${n}${menu.symbol ? '' : ` ${menu.money}`}`;
  console.log(`\n  ${paint('bold', menu.name)} ${paint('dim', file)}\n${rule}`);
  for (const w of lint(menu)) console.log(paint('yellow', `  line ${w.line}: ${w.message}`));

  if (v.status === 'safe') {
    const { proof } = v;
    console.log(paint('green', '  SAFE. Nobody can loop these rules for free money.'));
    console.log(row('Most one customer can ever take', money(proof.ceiling)));
    if (proof.lossPerMoney.sign) console.log(paint('yellow', `  Something sells below cost: you lose ${money(proof.lossPerMoney)} for every ${money(1)} a customer brings.`));
    console.log(`\n  The proof. At these prices, no rule gives more than it takes:`);
    for (const t of proof.tags) console.log(row(`  ${t.kind === 'limit' ? `the right to use "${t.name}"` : `1 ${t.name}`}`, money(t.price)));
    console.log('');
    for (const r of proofRows(menu, proof)) console.log(row(`  ${menu.rules[r.rule].name}`, `takes ${r.takes}, gives ${r.gives}`));
    return;
  }
  if (v.status === 'unstarted') {
    console.log(paint('yellow', '  NOT PROVED. The numbers allow a loop, but no way to start it was found.'));
    console.log(`  Rules involved: ${v.rules.map((i) => menu.rules[i].name).join(', ')}`);
    return;
  }

  const { loop } = v;
  console.log(paint(['red', 'bold'], `  FREE LUNCH. ${money(loop.profit)} every time round, forever.`));
  console.log(row('Money needed to start', money(loop.capital)));
  if (loop.setup.length) console.log(`\n  Once:    ${describeSteps(menu, loop.setup)}`);
  console.log(`${loop.setup.length ? '' : '\n'}  Repeat:  ${describeSteps(menu, loop.steps)}`);
  const extra = [...loop.gains].filter(([k]) => k !== menu.money);
  if (extra.length) console.log(`  Also piles up: ${extra.map(([k, n]) => formatAmount(menu, k, n)).join(', ')}`);
  const fixes = findFixes(menu, v);
  console.log(fixes.length ? '\n  One-line fixes, each proved to close every loop:' : '\n  No single line fixes this. Try: freelunch fix');
  fixes.slice(0, 4).forEach((f, i) => console.log(`  ${i + 1}. ${f.summary}\n     ${paint('dim', f.after)}`));
}

function toJson(file: string, menu: Menu, v: Verdict) {
  const steps = (list: { rule: number; times: number }[]) => list.map((s) => ({ rule: menu.rules[s.rule].name, times: s.times }));
  const base = { file, shop: menu.name, status: v.status, warnings: lint(menu) };
  if (v.status === 'safe')
    return {
      ...base,
      ceiling: `${v.proof.ceiling}`,
      lossPerMoney: `${v.proof.lossPerMoney}`,
      prices: v.proof.tags.map((t) => ({ name: t.name, kind: t.kind, price: `${t.price}` })),
    };
  if (v.status === 'unstarted') return { ...base, rules: v.rules.map((i) => menu.rules[i].name), profit: `${v.profit}` };
  return {
    ...base,
    profit: `${v.loop.profit}`,
    capital: `${v.loop.capital}`,
    setup: steps(v.loop.setup),
    loop: steps(v.loop.steps),
    fixes: findFixes(menu, v).map((f) => ({ summary: f.summary, line: menu.rules[f.rule].line, before: f.before, after: f.after })),
  };
}

const escapeGithub = (s: string) => s.replaceAll('%', '%25').replaceAll('\n', '%0A').replaceAll('\r', '%0D');

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      github: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  const [command, ...args] = positionals;
  if (values.help || !command) {
    console.log(HELP);
    return command || values.help ? 0 : 2;
  }

  if (command === 'init') {
    if (existsSync('rules.lunch')) throw new MenuError('rules.lunch already exists, so nothing was written', 0);
    writeFileSync('rules.lunch', STARTER);
    console.log('Wrote rules.lunch. It has a hole in it. Find it with: freelunch check');
    return 0;
  }

  if (command === 'fix') {
    if (args.length !== 1) throw new MenuError('name one file to fix', 0);
    const menu = parseMenu(readFileSync(args[0], 'utf8'));
    const done = repair(menu);
    if (!done.fixes.length && done.safe) {
      console.log('Already safe. Nothing to change.');
      return 0;
    }
    for (const f of done.fixes) console.log(`${f.summary}\n${paint('red', `- ${f.before}`)}\n${paint('green', `+ ${f.after}`)}\n`);
    if (!done.safe) {
      console.log('Could not close every loop. Nothing was written.');
      return 1;
    }
    if (values['dry-run']) console.log('Dry run: nothing was written.');
    else {
      writeFileSync(args[0], done.menu.source);
      console.log(`Saved ${args[0]}. Proved safe.`);
    }
    return 0;
  }

  if (command !== 'check') throw new MenuError(`unknown command "${command}". Run freelunch --help`, 0);
  const files = collect(args.length ? args : ['.']);
  if (!files.length) throw new MenuError('no .lunch files found. Create one with: freelunch init', 0);
  const results = [];
  let code = 0;
  for (const path of files) {
    const file = relative('.', path).replaceAll('\\', '/');
    try {
      const menu = parseMenu(readFileSync(path, 'utf8'));
      const v = check(menu);
      if (v.status !== 'safe') code = Math.max(code, 1);
      if (values.json) results.push(toJson(file, menu, v));
      else report(file, menu, v);
      if (values.github && v.status === 'exploitable') {
        const line = menu.rules[findFixes(menu, v)[0]?.rule ?? v.loop.steps[0].rule].line;
        const text = `${menu.symbol}${v.loop.profit} free every time round: ${describeSteps(menu, v.loop.steps)}`;
        console.error(`::error file=${file},line=${line},title=Free lunch found::${escapeGithub(text)}`);
      }
    } catch (e) {
      if (!(e instanceof MenuError)) throw e;
      code = 2;
      if (values.json) results.push({ file, status: 'error', message: e.message, line: e.line });
      else console.error(paint('red', `\n  ${file}, ${e.message}`));
      if (values.github) console.error(`::error file=${file},line=${e.line || 1}::${escapeGithub(e.message)}`);
    }
  }
  if (values.json) console.log(JSON.stringify(results, null, 2));
  else console.log('');
  return code;
}

try {
  process.exitCode = main();
} catch (e) {
  // Bad flags and unreadable files are the user's to fix. Anything else is a bug and keeps its stack.
  const known = e instanceof MenuError || (e instanceof Error && 'code' in e);
  if (!known) throw e;
  console.error((e as Error).message);
  process.exitCode = 2;
}
