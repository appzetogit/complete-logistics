// Scroll animations. Without this file, or when the visitor asks for reduced motion, every page is simply still.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const all = (s) => [...document.querySelectorAll(s)];
  document.documentElement.classList.add('anim');

  // 1. Things that arrive once, the first time they come into view
  let arrivals = all('main h2, main dt, main dd, .pass, .code, #drive li, .teams article > div, details');
  for (const el of arrivals) el.classList.add('arrive');

  // 2. Things that follow the scroll: each gets --p, from 0 to 1
  const follow = [
    ...all('.hero').map((el) => [el, (r) => -r.top / r.height]),
    ...all('.mosaic article').map((el) => [el, (r, vh) => (vh - r.top) / (vh * .8)]),
    ...all('.view').map((el) => [el, (r, vh) => (vh - r.top) / (vh + r.height)]),
    ...all('#drive > svg').map((el) => [el, (r, vh) => (vh - r.top) / (vh * .6)]),
    ...all('.route').map((el) => [el, (r, vh) => (vh * .78 - r.top) / Math.max(r.height, vh * .5)]),
  ];
  const steps = all('.route li');
  let waiting = false, was = [];
  const update = () => {
    waiting = false;
    const vh = innerHeight;
    // anything above this line has arrived, including what a menu link jumped past
    const arrived = arrivals.filter((el) => el.getBoundingClientRect().top < vh * .9);
    const now = follow.map(([el, progress]) => Math.min(1, Math.max(0, progress(el.getBoundingClientRect(), vh))));
    if (arrived.length) arrivals = arrivals.filter((el) => !arrived.includes(el));
    for (const el of arrived) el.classList.add('in');
    follow.forEach(([el], i) => {
      if (now[i] === was[i]) return;
      el.style.setProperty('--p', now[i].toFixed(4));
      if (el.matches('.route')) steps.forEach((li, n) => li.classList.toggle('on', now[i] * 4 >= n + .02));
    });
    was = now;
  };
  const ask = () => { if (!waiting) { waiting = true; requestAnimationFrame(update); } };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  update();
}
