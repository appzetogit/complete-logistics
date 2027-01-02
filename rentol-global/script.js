{
  const $ = (id) => document.getElementById(id);

  const nav = $('nav'), menu = $('menu');
  const setMenu = (open) => { nav.classList.toggle('open', open); menu.setAttribute('aria-expanded', open); };
  menu.onclick = () => setMenu(!nav.classList.contains('open'));
  nav.onclick = () => setMenu(false);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

  $('year').textContent = new Date().getFullYear();

  // Home page only
  if ($('world')) {
    // Place things on the planet: [symbol, angle in degrees from the top, scale]
    const put = (radius) => ([id, angle, scale = 1]) =>
      `<use href="#${id}" transform="rotate(${angle} 800 1130) translate(800 ${1130 - radius}) scale(${scale})"/>`;
    const marks = [
      ['block', 52, 1.2], ['palm', 56], ['block', 60], ['tree', 64], ['block', -47], ['spire', -42], ['block', -37, 1.2], ['palm', -33.5], ['clock', -30], ['tree', -26.5], ['block', -23, .9],
      ['eiffel', -18], ['tree', -13.5, .8], ['taj', -6], ['palm', 2.8], ['gate', 9], ['tree', 15, .9], ['spire', 18.5, .85],
      ['block', 22.5, .9], ['tree', 26], ['pagoda', 30], ['tree', 34, .8], ['block', 37, 1.2], ['clock', 42], ['block', 47],
    ];
    $('marks').innerHTML = marks.map(put(800)).join('');

    const fleet = ['car', 'truck', 'auto', 'scoot'];
    $('traffic').innerHTML = Array.from({ length: 32 }, (_, i) => [fleet[i % 4], i * 11.25 - 5, .88]).map(put(758)).join('');

    for (const link of document.querySelectorAll('[data-role]')) link.addEventListener('click', () => { $('role').value = link.dataset.role; });

    $('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const d = new FormData(e.target);
      const subject = `${d.get('role')} enquiry from ${d.get('place')}`;
      const body = `Name: ${d.get('name')}\nCity and country: ${d.get('place')}\nI am a: ${d.get('role')}\n\n${d.get('msg')}`;
      location.href = `mailto:rentolofficial89@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      $('note').textContent = 'If your email app did not open, write to rentolofficial89@gmail.com.';
    });
  }
}
