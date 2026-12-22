<p align="center">
  <img src="docs/hero.jpg" alt="Freelunch: someone will find the free lunch in your rules" width="900" />
</p>

<h1 align="center">Freelunch</h1>

<p align="center"><b>Prove nobody can loop your coupons, refunds, referrals and points for free money.</b></p>

<p align="center"><a href="https://saharshkumar7.github.io/freelunch/"><b>Live site and playground →</b></a></p>

<p align="center">
  <a href="https://github.com/saharshkumar7/freelunch/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/saharshkumar7/freelunch/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Runtime dependencies: 0" src="https://img.shields.io/badge/runtime%20dependencies-0-1d5e3f" />
  <img alt="Exact arithmetic" src="https://img.shields.io/badge/arithmetic-exact-ec3b24" />
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-ffc21a" /></a>
</p>

---

Three rules, each one perfectly normal:

```text
Buy a coffee:    ₹100 -> 1 coffee + 10 points
Refund a coffee: 1 coffee -> ₹100
Redeem points:   100 points -> ₹10
```

Buy, refund, keep the points. Ten times. Redeem. You are ₹10 up, and you can do it again forever. Nobody wrote a bug: every rule was signed off on its own. The leak only exists when they meet.

Freelunch reads rules like these and either **shows you the loop** or **proves there isn't one**:

```text
$ npx github:saharshkumar7/freelunch check examples/corner-coffee.lunch

  Corner Coffee examples/corner-coffee.lunch
  ----------------------------------------------------------
  FREE LUNCH. ₹10 every time round, forever.
  Money needed to start                                 ₹100

  Repeat:  10 × (Buy a coffee, Refund a coffee), then Redeem points

  One-line fixes, each proved to close every loop:
  1. "Refund a coffee" also takes back the 10 points that "Buy a coffee" gave
     Refund a coffee: 1 coffee + 10 points -> ₹100
  2. "Buy a coffee" takes ₹101 instead of ₹100
     Buy a coffee: ₹101 -> 1 coffee + 10 points
  3. "Refund a coffee" gives ₹99 instead of ₹100
     Refund a coffee: 1 coffee -> ₹99
```

Apply fix 1 and check again:

```text
  SAFE. Nobody can loop these rules for free money.
  Most one customer can ever take                         ₹0

  The proof. At these prices, no rule gives more than it takes:
    1 cash                                                ₹1
    1 coffee                                              ₹0
    1 points                                             ₹10

    Buy a coffee                        takes 100, gives 100
    Refund a coffee                     takes 100, gives 100
    Redeem points                       takes 1000, gives 10
```

That last block is a **certificate**. Price every item like that and no rule hands over more value than it takes, so no sequence of moves, in any order, at any scale, can come out ahead. You can check it with a calculator, and Freelunch checks it again with a 20-line checker that shares no code with the solver.

## Try it in your browser

The website runs the real engine in the page. Pick a menu or type your own, watch the loop run, apply a fix, see the proof.

<p align="center"><img src="docs/playground.jpg" alt="The playground: rules on the left, the exploit loop and one-line fixes on the right" width="900" /></p>

```sh
npm install
npm run dev        # http://localhost:5173
```

## What it does

| | |
|---|---|
| **Find** | Each rule becomes a move that changes what a customer holds. Linear programming over exact fractions finds the cheapest bundle of moves that leaves them richer and never shorter of anything. |
| **Replay** | A separate, deliberately plain simulator plays the loop twice, move by move, with only the money the report says you need. If any step fails, nothing is reported. |
| **Fix** | Tries every one-line change to the rules in the loop: take back a bonus on refund, nudge one number to its exact tipping point, or cap a rule. Each candidate is re-proved over the whole file before it is shown. |
| **Prove** | No loop? By linear programming duality there is then a set of prices under which no rule creates value. Freelunch prints it, plus the most a single customer can ever take. |

It also knows when a rule **can never run** (it needs something nobody hands out), counts **limits** (`[once]`, `[limit 3]`) and **per-account limits** against how freely accounts can be opened, and handles **requirements** that are checked but not spent (`[needs 500 points]`).

## The rule file

One rule per line: a name, what it takes, an arrow, what it gives.

```text
# comments start with #
shop Refer a Friend          # a name for reports
money cash $                 # which item is money, and its symbol
item hoodie worth 18         # what an item costs you to hand over (default 0)
start 1 voucher              # what every customer starts with
start 200 cash               # leave this out and the wallet is unlimited

Sign up:     nothing -> 1 member            [opens account]
Gift:        1 member -> 1 referral + $5    [once per account]
Cash in:     2 referral -> $10
Lounge:      nothing -> 1 drink             [needs 3 referral]
```

| Note | Meaning |
|---|---|
| `[once]`, `[limit 3]` | The rule works that many times per customer. |
| `[once per account]`, `[limit 3 per account]` | Per account. Accounts come from rules marked `[opens account]`. |
| `[opens account]` | Running this rule opens one more account. |
| `[needs 500 points]` | Must be held, but is not spent. |

Amounts can be decimals and use thousands separators (`$1,250.50`). Item names work in any script (`1 चाय`). Mistakes come back with the line number and what to write instead.

## Use it

```sh
npx github:saharshkumar7/freelunch check                 # every .lunch file under this folder
npx github:saharshkumar7/freelunch check rules/ --json   # machine-readable
npx github:saharshkumar7/freelunch fix promo.lunch       # change as few lines as possible, prove, save
npx github:saharshkumar7/freelunch init                  # a starter file, with a hole in it
```

Exit codes: `0` everything proved safe, `1` a loop was found (or one could not be ruled out), `2` a file could not be read.

### In CI

```yaml
- uses: actions/checkout@v4
- uses: saharshkumar7/freelunch@v0
  with:
    path: rules/
```

The pull request fails and the line to change is annotated.

### In your tests

```ts
import { readFileSync } from 'node:fs';
import { assertNoFreeLunch } from 'freelunch';

assertNoFreeLunch(readFileSync('promo.lunch', 'utf8'));
// Error: Corner Coffee: ₹10 free every time round. 10 × (Buy a coffee, Refund a coffee), then Redeem points
```

The full API (`parseMenu`, `check`, `findFixes`, `repair`, `replay`, `checkProof`) is typed and exported from `src/index.ts`.

## Examples

| File | What leaks |
|---|---|
| [`corner-coffee.lunch`](examples/corner-coffee.lunch) | Refunds keep the loyalty points. |
| [`refer-a-friend.lunch`](examples/refer-a-friend.lunch) | A per-account bonus, when accounts cost nothing. |
| [`gift-card-bonus.lunch`](examples/gift-card-bonus.lunch) | Bonus credit on gift cards that can buy more gift cards. |
| [`blacksmith.lunch`](examples/blacksmith.lunch) | A game's scrap recycler and its vendor, which never met in testing. |
| [`us-mint-coins.lunch`](examples/us-mint-coins.lunch) | The real 2011 US Mint dollar-coin loop ([NPR](https://www.npr.org/sections/money/2011/07/22/138610663/dollar-coin-loophole-closes-for-frequent-fliers)). Amounts are illustrative. |
| [`fair-cafe.lunch`](examples/fair-cafe.lunch) | Nothing. Proved safe, with a ₹50 ceiling from the welcome voucher. |

## How sure is "proved"?

- Every number is an exact fraction on `BigInt`. There is no floating point anywhere in a verdict.
- "Safe" comes with a certificate that is checked independently before it is returned.
- "Free lunch" comes with a route that is replayed independently, two laps, before it is returned.
- The test suite generates 4,000 random rule files on every run and checks the engine against a separate brute-force simulator: no route may fail, no proved ceiling may be beaten, and no file called safe may contain a loop the brute force can find.
- When the arithmetic allows a loop but no way to start it is found, the answer is **not proved**, never safe.

## What it can't see

Freelunch proves things about the rules you write down. It does not read your code, so it cannot see race conditions (redeeming one code from 30 tabs at once), rounding in your real implementation, refunds your code forgets to restrict, or rules you left out. It finds loops that come out ahead **every lap**. It does not price one-off generosity like a sign-up bonus. That shows up as the ceiling instead.

## Develop

```sh
npm install
npm test           # engine, fixes, parser, CLI, 4,000 random cross-checks
npm run typecheck
npm run build      # the npm package, into dist/
npm run dev        # the website
```

The engine is `src/`: `menu.ts` (the rule language), `simplex.ts` (exact two-phase simplex), `engine.ts` (find, replay, prove), `fix.ts` and `cli.ts`. It has no runtime dependencies and runs in Node 20.12+ and any modern browser. The website is `site/` (Vite, three.js, GSAP).

## Related work

Game-economy checkers such as [balancelab](https://github.com/sandeep-alluru/balancelab) and [economyshopgui-exploit-checker](https://github.com/yshulvwm/economyshopgui-exploit-checker) look for profitable cycles in fixed exchange rates. Freelunch works on stateful rules (limits, accounts, requirements), proves the absence of loops with a checkable certificate, and proposes fixes that are proved before they are shown.

## License

MIT © 2026 Saharsh Kumar
