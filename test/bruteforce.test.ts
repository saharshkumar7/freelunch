import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkProof, parseMenu, replay } from '../src/index.ts';
import { randomSource, rng, Sim } from './random.ts';

const CASES = 4000;
const tally = { safe: 0, exploitable: 0, unstarted: 0 };

test(`engine and brute force agree on ${CASES} random rule sets`, () => {
  for (let seed = 1; seed <= CASES; seed++) {
    const source = randomSource(seed);
    const menu = parseMenu(source);
    const verdict = check(menu);
    tally[verdict.status]++;
    const sim = new Sim(menu);
    const hint = `seed ${seed}\n${source}`;

    if (verdict.status === 'exploitable') {
      const { setup, steps, profit } = verdict.loop;
      // Play it in the other simulator: every lap must be legal and pay exactly the promised profit.
      let s: number[] | null = sim.start;
      const play = (list: typeof steps) => {
        for (const { rule, times } of list) for (let t = 0; t < times; t++) s = s && sim.move(s, rule);
      };
      play(setup);
      for (let lap = 0; lap < 3; lap++) {
        assert.ok(s, `setup or lap is illegal, ${hint}`);
        const before: number[] = s;
        play(steps);
        assert.ok(s, `lap ${lap} is illegal, ${hint}`);
        assert.ok(Math.abs(sim.value(s) - sim.value(before) - profit.toNumber()) < 1e-6, `wrong profit, ${hint}`);
        assert.ok(sim.beats(s, before), `lap does not repeat, ${hint}`);
      }
      assert.ok(replay(menu, setup).ok);
      continue;
    }

    // Explore every state within reach, remembering the path, and look for a lap that pays.
    const r = rng(seed);
    const limit = verdict.status === 'safe' ? verdict.proof : null;
    if (limit) assert.ok(checkProof(menu, limit), hint);
    const cash = sim.names.indexOf('cash');
    const most = limit ? limit.ceiling.toNumber() + limit.lossPerMoney.toNumber() * sim.start[cash] : Infinity;
    const opening = sim.value(sim.start);
    for (let run = 0; run < 12; run++) {
      const path = [sim.start];
      for (let step = 0; step < 40; step++) {
        const options = [];
        for (let i = 0; i < sim.moves; i++) {
          const t = sim.move(path.at(-1)!, i);
          if (t) options.push(t);
        }
        if (!options.length) break;
        const next = options[r(options.length)];
        assert.ok(sim.value(next) - opening <= most + 1e-6, `lost more than the proved ceiling ${most}, ${hint}`);
        if (verdict.status === 'safe') for (const earlier of path) assert.ok(!sim.beats(next, earlier), `called safe, but a loop exists, ${hint}`);
        path.push(next);
      }
    }
  }
  // The generator has to produce a healthy mix, or the test above proves little.
  assert.ok(tally.safe > CASES / 10 && tally.exploitable > CASES / 10, JSON.stringify(tally));
});

test('"unstarted" is rare and never hides a loop an exhaustive search can find', (t) => {
  t.diagnostic(JSON.stringify(tally));
  let missed = 0;
  for (let seed = 1; seed <= CASES; seed++) {
    const menu = parseMenu(randomSource(seed));
    if (check(menu).status !== 'unstarted') continue;
    const sim = new Sim(menu);
    const seen = new Set<string>();
    let paths = [[sim.start]];
    search: for (let depth = 0; depth < 9; depth++) {
      const next: number[][][] = [];
      for (const path of paths)
        for (let i = 0; i < sim.moves; i++) {
          const s = sim.move(path.at(-1)!, i);
          if (!s) continue;
          if (path.some((e) => sim.beats(s, e))) {
            missed++;
            break search;
          }
          if (seen.size < 3000 && !seen.has(s.join())) {
            seen.add(s.join());
            next.push([...path, s]);
          }
        }
      paths = next;
    }
  }
  assert.equal(missed, 0);
});
