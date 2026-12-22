/** Exact fractions on BigInt. Every verdict rests on these, so there is no rounding anywhere. */

function gcd(a: bigint, b: bigint): bigint {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b) [a, b] = [b, a % b];
  return a;
}

export class Frac {
  readonly n: bigint;
  readonly d: bigint;

  constructor(n: bigint, d: bigint = 1n) {
    if (d === 0n) throw new RangeError('division by zero');
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = d === 1n ? 1n : gcd(n, d);
    this.n = g > 1n ? n / g : n;
    this.d = g > 1n ? d / g : d;
  }

  static of(v: number | bigint | string | Frac): Frac {
    if (v instanceof Frac) return v;
    if (typeof v === 'bigint') return new Frac(v);
    const s = String(v).trim();
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
    if (!m) throw new SyntaxError(`not a number: ${s}`);
    const dec = m[3] ?? '';
    const n = BigInt(m[2] + dec);
    return new Frac(m[1] ? -n : n, 10n ** BigInt(dec.length));
  }

  add(o: Frac): Frac {
    if (this.d === 1n && o.d === 1n) return new Frac(this.n + o.n);
    return new Frac(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o: Frac): Frac {
    return this.add(o.neg());
  }
  mul(o: Frac): Frac {
    return new Frac(this.n * o.n, this.d * o.d);
  }
  div(o: Frac): Frac {
    return new Frac(this.n * o.d, this.d * o.n);
  }
  neg(): Frac {
    return new Frac(-this.n, this.d);
  }
  cmp(o: Frac): number {
    const l = this.n * o.d;
    const r = o.n * this.d;
    return l < r ? -1 : l > r ? 1 : 0;
  }
  get sign(): number {
    return this.n < 0n ? -1 : this.n > 0n ? 1 : 0;
  }
  /** Largest integer not above this. */
  floor(): bigint {
    const q = this.n / this.d;
    return this.n < 0n && this.n % this.d !== 0n ? q - 1n : q;
  }
  toNumber(): number {
    return Number(this.n) / Number(this.d);
  }
  /** A plain decimal when it terminates, otherwise a fraction like 1/3. */
  toString(): string {
    if (this.d === 1n) return this.n.toString();
    let d = this.d;
    let twos = 0;
    let fives = 0;
    while (d % 2n === 0n) (d /= 2n), twos++;
    while (d % 5n === 0n) (d /= 5n), fives++;
    if (d !== 1n) return `${this.n}/${this.d}`;
    const places = Math.max(twos, fives);
    const scaled = ((this.n < 0n ? -this.n : this.n) * 10n ** BigInt(places)) / this.d;
    const s = scaled.toString().padStart(places + 1, '0');
    return `${this.n < 0n ? '-' : ''}${s.slice(0, -places)}.${s.slice(-places)}`;
  }
}

export const ZERO = new Frac(0n);
export const ONE = new Frac(1n);

export const sum = (xs: Iterable<Frac>): Frac => {
  let t = ZERO;
  for (const x of xs) t = t.add(x);
  return t;
};

export function lcmOfDenominators(xs: Iterable<Frac>): bigint {
  let l = 1n;
  for (const x of xs) l = (l / gcd(l, x.d)) * x.d;
  return l;
}

export function gcdAll(xs: Iterable<bigint>): bigint {
  let g = 0n;
  for (const x of xs) g = gcd(g, x);
  return g || 1n;
}
