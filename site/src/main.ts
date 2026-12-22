// Latin and Latin Extended only (the rupee sign lives in Extended). The full family ships big Japanese subsets.
import '@fontsource/dela-gothic-one/latin.css';
import '@fontsource/dela-gothic-one/latin-ext.css';
import '@fontsource-variable/martian-mono';
import '@fontsource-variable/schibsted-grotesk';
import './style.css';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { startHero } from './hero.ts';
import { startKitchen } from './kitchen.ts';
import { startStory } from './story.ts';

gsap.registerPlugin(ScrollTrigger, SplitText);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(pointer: fine)').matches;
const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll<T>(s)];

// Hero: the receipt loop, and a till that keeps leaking while you read.
let leaked = 0;
const leak = $('[data-leak]');
const hero = startHero($<HTMLCanvasElement>('.hero-gl'), () => {
  leaked += 10;
  leak.textContent = `₹${leaked.toLocaleString('en-IN')}`;
  gsap.fromTo(leak, { scale: 1.25, color: '#ffc21a' }, { scale: 1, color: '#fff8ea', duration: 0.6, ease: 'back.out(3)' });
}, still);
ScrollTrigger.create({ trigger: '.hero', start: 'top top', end: 'bottom top', onUpdate: (s) => hero.setScroll(s.progress) });

startStory($('#story'));

// Verdicts change height as you type, which moves everything below them. Re-measure the scroll triggers when that happens.
let measure = 0;
new ResizeObserver(() => {
  clearTimeout(measure);
  measure = window.setTimeout(() => ScrollTrigger.refresh(), 120);
}).observe($('main'));
const kitchen = startKitchen($('#kitchen'));

$$('[data-load]').forEach((b) =>
  b.addEventListener('click', () => {
    kitchen.load(b.dataset.load!);
    $('#kitchen').scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
  }),
);

$$<HTMLButtonElement>('[data-copy]').forEach((b) =>
  b.addEventListener('click', async () => {
    const hint = $('.cmd-hint', b);
    try {
      await navigator.clipboard.writeText(b.dataset.copy!);
      hint.textContent = 'copied';
    } catch {
      hint.textContent = 'select it';
    }
    setTimeout(() => (hint.textContent = 'copy'), 1600);
  }),
);

// The nav tucks away while you read and comes back when you scroll up.
const nav = $('[data-nav]');
ScrollTrigger.create({
  start: 0,
  end: 'max',
  onUpdate: (s) => {
    nav.classList.toggle('tucked', s.direction === 1 && s.scroll() > 400);
    nav.classList.toggle('solid', s.scroll() > 80);
  },
});

document.fonts.ready.then(() => {
  if (still) {
    gsap.set('[data-intro], .hero-title .line', { autoAlpha: 1 });
    return;
  }
  // Intro: letters climb out of their lines, the sticker slaps on.
  // Split into words as well as letters, so a line can only wrap between words.
  const title = SplitText.create('.hero-title .line', { type: 'words, chars' });
  gsap
    .timeline({ defaults: { ease: 'expo.out' } })
    .from(title.chars, { yPercent: 115, autoAlpha: 0, rotate: 8, duration: 1.1, stagger: 0.018 })
    .from('.sticker', { scale: 0, rotate: -35, duration: 0.9, ease: 'elastic.out(1, 0.5)' }, 0.55)
    .from('[data-intro]', { y: 30, autoAlpha: 0, duration: 0.9, stagger: 0.09 }, 0.5)
    .from('.nav', { yPercent: -120, duration: 0.8 }, 0.3);

  // Section titles, word by word.
  $$('[data-split]').forEach((el) => {
    // No mask: a clipping mask cuts off descenders, so the y in fly reads as a v.
    const split = SplitText.create(el, { type: 'words' });
    gsap.from(split.words, { yPercent: 110, autoAlpha: 0, duration: 1, stagger: 0.06, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 85%' } });
  });
  $$('[data-reveal]').forEach((el) =>
    gsap.from(el, { y: 60, autoAlpha: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 88%' } }),
  );
  gsap.from('.chip', { y: 30, autoAlpha: 0, stagger: 0.05, duration: 0.7, ease: 'back.out(2)', scrollTrigger: { trigger: '.chips', start: 'top 90%' } });

  gsap.from('.proof-card', {
    y: 160,
    rotateX: -55,
    rotate: (i: number) => [-8, 4, -3][i],
    autoAlpha: 0,
    stagger: 0.14,
    duration: 1.3,
    ease: 'expo.out',
    scrollTrigger: { trigger: '.proof-cards', start: 'top 80%' },
  });
  gsap.from('.ticket', { y: 80, rotate: (i: number) => (i % 2 ? 6 : -6), autoAlpha: 0, stagger: 0.08, duration: 1, ease: 'back.out(1.6)', scrollTrigger: { trigger: '.tickets', start: 'top 88%' } });
  ScrollTrigger.refresh();
});

// Counters that run up when they come into view.
$$('[data-count]').forEach((el) => {
  const to = Number(el.dataset.count);
  const suffix = el.dataset.suffix ?? '';
  const n = { v: 0 };
  ScrollTrigger.create({
    trigger: el,
    start: 'top 90%',
    once: true,
    onEnter: () => gsap.to(n, { v: to, duration: to ? 1.8 : 0.1, ease: 'power3.out', onUpdate: () => (el.textContent = `${Math.round(n.v).toLocaleString('en-US')}${suffix}`) }),
  });
});

// Marquees speed up and lean with the scroll.
const marquee = gsap.to('[data-marquee]', { xPercent: -50, ease: 'none', duration: 22, repeat: -1 });
const footer = gsap.to('[data-footer]', { xPercent: -33.333, ease: 'none', duration: 16, repeat: -1 });
const lean = gsap.quickTo('.marquee-track', 'skewX', { duration: 0.4, ease: 'power3' });
ScrollTrigger.create({
  onUpdate: (s) => {
    const v = s.getVelocity();
    const boost = gsap.utils.clamp(1, 6, 1 + Math.abs(v) / 350) * (v < 0 ? -1 : 1);
    gsap.to([marquee, footer], { timeScale: boost, duration: 0.2, overwrite: true });
    gsap.to([marquee, footer], { timeScale: 1, duration: 1.2, delay: 0.25 });
    lean(gsap.utils.clamp(-12, 12, v / -220));
  },
});
if (still) [marquee, footer].forEach((t) => t.pause());

// The Mint loop: a coin goes card → coins → bank → pay, and the miles pile up.
const miles = $('[data-miles]');
const mintPath = $<SVGPathElement>('#mint-path');
const coin = $<SVGCircleElement>('.mint-coin');
const length = mintPath.getTotalLength();
const travel = { d: 0 };
let laps = 0;
gsap.to(travel, {
  d: 1,
  duration: 3.2,
  ease: 'none',
  repeat: -1,
  paused: still,
  onUpdate: () => {
    const p = mintPath.getPointAtLength(travel.d * length);
    coin.setAttribute('cx', String(p.x));
    coin.setAttribute('cy', String(p.y));
  },
  onRepeat: () => {
    laps++;
    miles.textContent = (laps * 250).toLocaleString('en-US');
    gsap.fromTo(miles, { scale: 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' });
  },
});

// The terminal types the command, then prints the real output.
const term = $('[data-terminal]');
const cmd = $('[data-type]', term);
const output = $('[data-out]', term);
gsap.set(output, { autoAlpha: 0 });
ScrollTrigger.create({
  trigger: term,
  start: 'top 75%',
  once: true,
  onEnter: () => {
    const text = cmd.dataset.type!;
    const typed = { n: 0 };
    gsap
      .timeline()
      .to(typed, { n: text.length, duration: still ? 0 : 1.6, ease: 'none', onUpdate: () => (cmd.textContent = text.slice(0, Math.round(typed.n))) })
      .to(output, { autoAlpha: 1, duration: 0.01 }, '+=0.3')
      .from(output.childNodes.length ? output : output, { clipPath: 'inset(0 0 100% 0)', duration: still ? 0 : 1.2, ease: 'steps(14)' });
  },
});

// A soft cursor that swells over anything clickable, and buttons that lean towards it.
if (fine && !still) {
  const cursor = $('.cursor');
  const x = gsap.quickTo(cursor, 'x', { duration: 0.35, ease: 'power3' });
  const y = gsap.quickTo(cursor, 'y', { duration: 0.35, ease: 'power3' });
  addEventListener('pointermove', (e) => {
    x(e.clientX);
    y(e.clientY);
    const hot = (e.target as Element).closest('a, button, textarea, .chip');
    cursor.classList.toggle('hot', !!hot);
    cursor.classList.toggle('text', !!hot && hot.tagName === 'TEXTAREA');
  });
  document.documentElement.classList.add('custom-cursor');
  $$('.magnetic').forEach((el) => {
    const mx = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'elastic.out(1, 0.4)' });
    const my = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'elastic.out(1, 0.4)' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      mx((e.clientX - r.left - r.width / 2) * 0.3);
      my((e.clientY - r.top - r.height / 2) * 0.4);
    });
    el.addEventListener('pointerleave', () => {
      mx(0);
      my(0);
    });
  });
}
