import { Frac, ONE, ZERO } from './rational.ts';

export interface Constraint {
  coef: Frac[];
  op: '<=' | '>=';
  rhs: Frac;
}

export type LpResult =
  | { status: 'optimal'; x: Frac[]; value: Frac }
  | { status: 'infeasible' }
  | { status: 'unbounded' };

/**
 * Minimise cost·x subject to the constraints and x >= 0.
 * Two-phase tableau simplex over exact fractions. Bland's rule rules out cycling,
 * so it always terminates with a correct answer.
 */
export function minimise(cost: Frac[], constraints: Constraint[]): LpResult {
  const n = cost.length;
  const m = constraints.length;
  // Columns: variables, one slack per row, then artificials where the slack cannot start in the basis.
  const rows: Frac[][] = [];
  const basis: number[] = [];
  const artificialRows: number[] = [];

  constraints.forEach((c, i) => {
    const flip = c.op === '>=';
    let rhs = flip ? c.rhs.neg() : c.rhs;
    let coef = flip ? c.coef.map((v) => v.neg()) : c.coef;
    let slack = ONE;
    if (rhs.sign < 0) {
      rhs = rhs.neg();
      coef = coef.map((v) => v.neg());
      slack = slack.neg();
      artificialRows.push(i);
    }
    const row = [...coef];
    for (let j = 0; j < m; j++) row.push(j === i ? slack : ZERO);
    row.push(rhs);
    rows.push(row);
    basis.push(n + i);
  });

  const real = n + m;
  const width = real + artificialRows.length;
  rows.forEach((row, i) => {
    const rhs = row.pop()!;
    artificialRows.forEach((r, k) => {
      row.push(r === i ? ONE : ZERO);
      if (r === i) basis[i] = real + k;
    });
    row.push(rhs);
  });

  const pivot = (obj: Frac[], r: number, c: number) => {
    const p = rows[r][c];
    rows[r] = rows[r].map((v) => (v.sign ? v.div(p) : v));
    const pr = rows[r];
    const clear = (row: Frac[]) => {
      const f = row[c];
      if (!f.sign) return;
      for (let j = 0; j <= width; j++) if (pr[j].sign) row[j] = row[j].sub(f.mul(pr[j]));
    };
    rows.forEach((row, i) => i !== r && clear(row));
    clear(obj);
    basis[r] = c;
  };

  const run = (obj: Frac[], allowed: number): 'optimal' | 'unbounded' => {
    for (;;) {
      let c = -1;
      for (let j = 0; j < allowed; j++)
        if (obj[j].sign < 0) {
          c = j;
          break;
        }
      if (c < 0) return 'optimal';
      let r = -1;
      let best: Frac | null = null;
      for (let i = 0; i < rows.length; i++) {
        if (rows[i][c].sign <= 0) continue;
        const ratio = rows[i][width].div(rows[i][c]);
        const cmp = best ? ratio.cmp(best) : -1;
        if (cmp < 0 || (cmp === 0 && basis[i] < basis[r])) {
          best = ratio;
          r = i;
        }
      }
      if (r < 0) return 'unbounded';
      pivot(obj, r, c);
    }
  };

  const objective = (c: Frac[]): Frac[] => {
    const obj = Array.from({ length: width + 1 }, (_, j) => c[j] ?? ZERO);
    basis.forEach((b, i) => {
      const f = obj[b];
      if (!f.sign) return;
      for (let j = 0; j <= width; j++) obj[j] = obj[j].sub(f.mul(rows[i][j]));
    });
    return obj;
  };

  if (artificialRows.length) {
    const phase1 = objective(Array.from({ length: width }, (_, j) => (j >= real ? ONE : ZERO)));
    run(phase1, width);
    if (phase1[width].sign !== 0) return { status: 'infeasible' };
    // Push leftover artificials (all sitting at zero) out of the basis.
    for (let i = 0; i < rows.length; i++) {
      if (basis[i] < real) continue;
      const c = rows[i].findIndex((v, j) => j < real && v.sign !== 0);
      if (c >= 0) pivot(phase1, i, c);
    }
  }

  const obj = objective(cost);
  if (run(obj, real) === 'unbounded') return { status: 'unbounded' };
  const x = Array.from({ length: n }, () => ZERO);
  basis.forEach((b, i) => {
    if (b < n) x[b] = rows[i][width];
  });
  return { status: 'optimal', x, value: obj[width].neg() };
}
