import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { check, formatAmount, parseMenu, replay, type Frac } from '../../src/index.ts';
import { examples } from './examples.ts';

/** The coffee-shop leak, printed on a receipt one line per scroll step. Every number comes from the engine. */
export function startStory(root: HTMLElement): void {
  const menu = parseMenu(examples[0].source);
  const t0 = performance.now();
  const verdict = check(menu);
  const ms = performance.now() - t0;
  if (verdict.status !== 'exploitable') return;
  const { loop } = verdict;

  // One receipt line per single move.
  const moves = [...loop.setup, ...loop.steps].flatMap((s) => Array.from({ length: s.times }, () => s.rule));
  const { states } = replay(menu, moves.map((rule) => ({ rule, times: 1 })), loop.capital);
  const money = (v: Frac) => formatAmount(menu, menu.money, v);
  const list = root.querySelector<HTMLOListElement>('[data-lines]')!;
  const lines = moves.map((rule, i) => {
    const r = menu.rules[rule];
    const li = document.createElement('li');
    const cash = states[i + 1].get(menu.money)!.sub(states[i].get(menu.money)!);
    const pts = states[i + 1].get('points')!.sub(states[i].get('points')!);
    li.innerHTML = `<span>${r.name.toUpperCase()}</span><span class="dots"></span><b>${cash.sign >= 0 ? '+' : '−'}${money(cash.sign >= 0 ? cash : cash.neg())}</b>${pts.sign ? `<i>${pts.sign > 0 ? '+' : '−'}${Math.abs(pts.toNumber())} pts</i>` : ''}`;
    li.dataset.rule = String(rule);
    list.append(li);
    return li;
  });

  const cards = [...root.querySelectorAll<HTMLElement>('[data-rule-card]')];
  const cashOut = root.querySelector<HTMLElement>('[data-cash]')!;
  const ptsOut = root.querySelector<HTMLElement>('[data-points]')!;
  const paper = root.querySelector<HTMLElement>('[data-paper]')!;
  const msOut = root.querySelector<HTMLElement>('[data-ms]');
  if (msOut) msOut.textContent = ms < 1 ? 'under 1' : String(Math.round(ms));
  const capOut = root.querySelector<HTMLElement>('[data-capital]');
  if (capOut) capOut.textContent = money(loop.capital);

  let shown = -1;
  const render = (p: number) => {
    cards.forEach((c, i) => c.classList.toggle('on', p > 0.02 + i * 0.04));
    const count = Math.max(0, Math.min(lines.length, Math.floor(((p - 0.14) / 0.7) * lines.length)));
    if (count !== shown) {
      shown = count;
      lines.forEach((l, i) => l.classList.toggle('on', i < count));
      const s = states[count];
      cashOut.textContent = money(s.get(menu.money)!);
      ptsOut.textContent = String(s.get('points')!.toNumber());
      const current = count ? moves[count - 1] : -1;
      cards.forEach((c, i) => c.classList.toggle('active', i === current));
      // The paper feeds up out of the printer as lines are added.
      const lineHeight = lines[0].offsetHeight || 30;
      paper.style.transform = `translateY(${-Math.max(0, count - 9) * lineHeight}px)`;
    }
    root.classList.toggle('done', p > 0.86);
  };
  render(0);

  ScrollTrigger.create({
    trigger: root,
    start: 'top top',
    end: () => `+=${Math.max(2200, innerHeight * 2.6)}`,
    pin: root.querySelector<HTMLElement>('.story-pin')!,
    scrub: true,
    invalidateOnRefresh: true,
    onUpdate: (self) => render(self.progress),
  });
}
