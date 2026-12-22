import { gsap } from 'gsap';
import {
  Frac,
  MenuError,
  check,
  findFixes,
  foldSteps,
  formatAmount,
  lint,
  parseMenu,
  proofRows,
  type Fix,
  type Menu,
  type Verdict,
} from '../../src/index.ts';
import { examples } from './examples.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Colour one line of rule text without changing a single character, so it lines up with the textarea. */
function highlight(line: string): string {
  const hash = line.indexOf('#');
  const code = hash >= 0 ? line.slice(0, hash) : line;
  const comment = hash >= 0 ? `<span class="t-c">${esc(line.slice(hash))}</span>` : '';
  let html: string;
  const kw = /^(\s*)(shop|money|item|start)(\b.*)$/.exec(code);
  if (kw) html = `${kw[1]}<span class="t-k">${kw[2]}</span>${amounts(kw[3])}`;
  else if (code.includes('->')) {
    const colon = code.indexOf(':');
    const name = colon >= 0 ? `<span class="t-n">${esc(code.slice(0, colon))}</span>:` : '';
    let rest = colon >= 0 ? code.slice(colon + 1) : code;
    let note = '';
    const bracket = /\[[^\]]*\]\s*$/.exec(rest);
    if (bracket) {
      note = `<span class="t-note">${esc(bracket[0])}</span>`;
      rest = rest.slice(0, bracket.index);
    }
    html = name + amounts(rest).replace('-&gt;', '<span class="t-a">-&gt;</span>') + note;
  } else html = esc(code);
  return html + comment;
}
const amounts = (s: string) => esc(s).replace(/(\d[\d,]*(?:\.\d+)?)/g, '<span class="t-q">$1</span>');

export function startKitchen(root: HTMLElement): { load(id: string): void } {
  const input = root.querySelector<HTMLTextAreaElement>('[data-input]')!;
  const hl = root.querySelector<HTMLElement>('[data-hl]')!;
  const gutter = root.querySelector<HTMLElement>('[data-gutter]')!;
  const out = root.querySelector<HTMLElement>('[data-verdict]')!;
  const chips = root.querySelector<HTMLElement>('[data-examples]')!;
  const fileName = root.querySelector<HTMLElement>('[data-file]')!;
  const timing = root.querySelector<HTMLElement>('[data-time]')!;
  const share = root.querySelector<HTMLButtonElement>('[data-share]')!;
  let ring: gsap.core.Tween | null = null;
  // The coin only runs while the result is on screen, so the lap count means something when you look.
  let onScreen = false;
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    ring?.paused(!onScreen);
  }).observe(out);
  let flashLine = -1;

  for (const ex of examples) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.dataset.id = ex.id;
    let status = 'safe';
    try {
      status = check(parseMenu(ex.source)).status;
    } catch {}
    b.innerHTML = `<i class="chip-dot ${status}"></i>${esc(ex.label)}`;
    b.addEventListener('click', () => load(ex.id));
    chips.append(b);
  }

  const paint = (errorLine = 0) => {
    const lines = input.value.split('\n');
    hl.innerHTML = lines
      .map((l, i) => `<span class="hl-line${i + 1 === errorLine ? ' err' : ''}${i + 1 === flashLine ? ' flash' : ''}">${highlight(l) || ' '}</span>`)
      .join('\n');
    gutter.textContent = lines.map((_, i) => i + 1).join('\n');
  };
  const sync = () => {
    hl.scrollTop = input.scrollTop;
    hl.scrollLeft = input.scrollLeft;
    gutter.scrollTop = input.scrollTop;
  };
  input.addEventListener('scroll', sync);

  let timer = 0;
  input.addEventListener('input', () => {
    flashLine = -1;
    paint();
    clearTimeout(timer);
    timer = window.setTimeout(run, 220);
  });

  function load(id: string, source?: string) {
    const ex = examples.find((e) => e.id === id);
    input.value = source ?? ex?.source.trimEnd() ?? '';
    fileName.textContent = ex ? `${ex.id}.lunch` : 'your-rules.lunch';
    chips.querySelectorAll<HTMLElement>('.chip').forEach((c) => c.classList.toggle('on', c.dataset.id === id));
    flashLine = -1;
    run();
  }

  function run() {
    ring?.kill();
    ring = null;
    let menu: Menu;
    let verdict: Verdict;
    const t0 = performance.now();
    try {
      menu = parseMenu(input.value);
      verdict = check(menu);
    } catch (e) {
      const line = e instanceof MenuError ? e.line : 0;
      paint(line);
      timing.textContent = '';
      out.innerHTML = `<div class="v v-err"><div class="v-stamp">CAN'T READ IT</div><p class="v-msg">${esc((e as Error).message)}</p><p class="v-hint">A rule looks like <code>Buy a coffee: ₹100 -&gt; 1 coffee + 10 points</code></p></div>`;
      return;
    }
    const ms = performance.now() - t0;
    timing.textContent = `checked in ${ms < 1 ? '<1' : Math.round(ms)} ms`;
    paint();
    const warnings = lint(menu)
      .map((w) => `<li>line ${w.line}: ${esc(w.message)}</li>`)
      .join('');
    const warn = warnings ? `<ul class="v-warn">${warnings}</ul>` : '';
    const money = (v: Frac) => esc(formatAmount(menu, menu.money, v));

    if (verdict.status === 'safe') renderSafe(menu, verdict.proof, money, warn);
    else if (verdict.status === 'unstarted') {
      out.innerHTML = `<div class="v v-maybe"><div class="v-stamp">NOT PROVED</div>${warn}
        <p class="v-msg">The numbers allow a loop worth ${money(verdict.profit)} a lap through <b>${verdict.rules.map((i) => esc(menu.rules[i].name)).join(', ')}</b>, but no way to start it was found. Treat it as a risk.</p></div>`;
    } else renderLoop(menu, verdict, money, warn);
    gsap.from(out.querySelectorAll('.v > *'), { y: 24, autoAlpha: 0, stagger: 0.05, duration: 0.6, ease: 'expo.out' });
    gsap.from(out.querySelector('.v-stamp'), { scale: 2.4, rotate: -18, autoAlpha: 0, duration: 0.55, ease: 'back.out(2.2)' });
  }

  function renderLoop(menu: Menu, verdict: Extract<Verdict, { status: 'exploitable' }>, money: (v: Frac) => string, warn: string) {
    const { loop } = verdict;
    const nodes = foldSteps(loop.steps).flatMap((g) => g.steps.map((s) => ({ name: menu.rules[s.rule].name, times: s.times * g.times })));
    const shown = nodes.slice(0, 8);
    const R = 140;
    const svgNodes = shown
      .map((n, i) => {
        const a = (i / shown.length) * Math.PI * 2 - Math.PI / 2;
        const x = 200 + Math.cos(a) * R;
        const y = 200 + Math.sin(a) * R;
        const lx = 200 + Math.cos(a) * (R + 34);
        const ly = 200 + Math.sin(a) * (R + 34);
        const anchor = Math.abs(Math.cos(a)) < 0.3 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
        return `<g class="ring-node" style="--d:${i * 0.08}s"><circle cx="${x}" cy="${y}" r="13"/><text x="${lx}" y="${ly}" text-anchor="${anchor}" dominant-baseline="middle">${esc(n.name)}${n.times > 1 ? ` ×${n.times}` : ''}</text></g>`;
      })
      .join('');
    const extra = [...loop.gains].filter(([k]) => k !== menu.money);
    const route = (steps: typeof loop.steps) =>
      foldSteps(steps)
        .map((g) => {
          const inner = g.steps.map((s) => `${esc(menu.rules[s.rule].name)}${s.times > 1 ? ` <em>×${s.times}</em>` : ''}`).join(' → ');
          return g.times > 1 ? `<span class="rep">${g.times} × (${inner})</span>` : inner;
        })
        .join(' → ');
    const fixes = findFixes(menu, verdict);
    out.innerHTML = `<div class="v v-bad">
      <div class="v-stamp">FREE LUNCH</div>${warn}
      <div class="v-head">
        <div class="v-big"><span class="v-num">${money(loop.profit)}</span><span class="v-cap">taken every lap, forever</span></div>
        <div class="v-meta"><span>Money needed to start</span><b>${money(loop.capital)}</b></div>
      </div>
      <div class="ring-wrap">
        <svg class="ring" viewBox="-60 -10 520 420" role="img" aria-label="The loop">
          <circle class="ring-track" cx="200" cy="200" r="${R}"/>
          <circle class="ring-dash" cx="200" cy="200" r="${R}"/>
          ${svgNodes}
          <g class="ring-coin"><circle r="17"/><text text-anchor="middle" dominant-baseline="central">${esc(menu.symbol || '$')}</text></g>
        </svg>
        <div class="ring-center"><small>laps</small><span data-laps>0</span><b data-total>${money(Frac.of(0))}</b></div>
      </div>
      <ol class="route">
        ${loop.setup.length ? `<li><span>Once</span><p>${route(loop.setup)}</p></li>` : ''}
        <li><span>Repeat</span><p>${route(loop.steps)}</p></li>
        ${extra.length ? `<li><span>Piles up</span><p>${extra.map(([k, v]) => esc(formatAmount(menu, k, v))).join(', ')} a lap</p></li>` : ''}
      </ol>
      <h4 class="v-sub">${fixes.length ? 'One-line fixes. Each is proved to close every loop.' : 'No single line closes this. Change a few rules and it re-checks.'}</h4>
      <div class="fixes"></div>
    </div>`;
    const list = out.querySelector<HTMLElement>('.fixes')!;
    fixes.slice(0, 4).forEach((f, i) => list.append(fixCard(f, i)));

    // Send the coin round the ring. Each lap adds the profit to the till.
    const coin = out.querySelector<SVGGElement>('.ring-coin')!;
    const laps = out.querySelector<HTMLElement>('[data-laps]')!;
    const total = out.querySelector<HTMLElement>('[data-total]')!;
    const state = { a: 0 };
    let n = 0;
    const place = () => {
      const a = state.a * Math.PI * 2 - Math.PI / 2;
      coin.setAttribute('transform', `translate(${200 + Math.cos(a) * R} ${200 + Math.sin(a) * R})`);
    };
    place();
    ring = gsap.to(state, {
      a: 1,
      duration: Math.max(2.4, shown.length * 0.7),
      ease: 'none',
      repeat: -1,
      onUpdate: place,
      onRepeat: () => {
        n++;
        laps.textContent = String(n);
        total.textContent = formatAmount(menu, menu.money, loop.profit.mul(Frac.of(n)));
        gsap.fromTo(total, { scale: 1.35 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' });
      },
    });
    ring.paused(!onScreen);
  }

  function fixCard(f: Fix, i: number): HTMLElement {
    const card = document.createElement('article');
    card.className = 'fix';
    card.innerHTML = `<span class="fix-n">0${i + 1}</span><p class="fix-what">${esc(f.summary)}</p>
      <pre class="fix-diff"><del>- ${esc(f.before)}</del>\n<ins>+ ${esc(f.after)}</ins></pre>
      <button class="fix-apply">Apply this fix</button>`;
    card.querySelector('button')!.addEventListener('click', () => {
      input.value = f.menu.source;
      flashLine = f.menu.rules[f.rule].line;
      run();
      out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return card;
  }

  function renderSafe(menu: Menu, proof: Extract<Verdict, { status: 'safe' }>['proof'], money: (v: Frac) => string, warn: string) {
    const rows = proofRows(menu, proof);
    const most = rows.reduce((m, r) => Math.max(m, r.takes.toNumber(), r.gives.toNumber()), 0) || 1;
    const tags = proof.tags
      .filter((t) => t.kind === 'limit' || t.name !== menu.money)
      .map(
        (t, i) =>
          `<li class="tag" style="--i:${i}"><span>${t.kind === 'limit' ? `the right to use<br/><b>${esc(t.name)}</b>` : `1 <b>${esc(t.name)}</b>`}</span><strong>${money(t.price)}</strong></li>`,
      )
      .join('');
    const table = rows
      .map((r) => {
        const name = esc(menu.rules[r.rule].name);
        if (r.dead) return `<li class="row dead"><span>${name}</span><em>can never run</em></li>`;
        return `<li class="row"><span>${name}</span><div class="bars"><i class="in" style="--w:${(r.takes.toNumber() / most) * 100}%"></i><i class="out" style="--w:${(r.gives.toNumber() / most) * 100}%"></i></div><em>takes ${money(r.takes)} · gives ${money(r.gives)}</em></li>`;
      })
      .join('');
    out.innerHTML = `<div class="v v-good">
      <div class="v-stamp">PROVED SAFE</div>${warn}
      <div class="v-head"><div class="v-big"><span class="v-num">${money(proof.ceiling)}</span><span class="v-cap">is the most one customer can ever take</span></div></div>
      ${proof.lossPerMoney.sign ? `<p class="v-msg">Something sells below cost: you lose ${money(proof.lossPerMoney)} for every ${money(Frac.of(1))} a customer spends.</p>` : ''}
      <p class="v-msg">The proof: price everything like this, and no rule ever gives more than it takes. Check it with a calculator.</p>
      <ul class="tags">${tags}</ul>
      <ul class="rows">${table}</ul>
    </div>`;
    gsap.from(out.querySelectorAll('.tag'), { y: -120, rotate: () => gsap.utils.random(-40, 40), stagger: 0.07, duration: 1, ease: 'elastic.out(1, 0.45)', delay: 0.15 });
    gsap.from(out.querySelectorAll('.bars i'), { scaleX: 0, transformOrigin: 'left center', stagger: 0.04, duration: 0.9, ease: 'expo.out', delay: 0.3 });
  }

  share.addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#rules=${encodeURIComponent(btoa(unescape(encodeURIComponent(input.value))))}`;
    history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url);
      share.textContent = 'Link copied';
    } catch {
      share.textContent = 'Link in address bar';
    }
    setTimeout(() => (share.textContent = 'Share these rules'), 1800);
  });

  const shared = /#rules=(.+)$/.exec(location.hash)?.[1];
  let fromLink: string | undefined;
  if (shared)
    try {
      fromLink = decodeURIComponent(escape(atob(decodeURIComponent(shared))));
    } catch {}
  if (fromLink) load('', fromLink);
  else load(examples[0].id);
  return { load: (id) => load(id) };
}
