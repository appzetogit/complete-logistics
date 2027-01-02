{
  // The backend enforces the same limits (Backend/src/modules/taxi/franchise/models/FranchiseApplication.js).
  const MIN = 2, MAX = 6, AGE_MIN = 22, AGE_MAX = 35;
  const $ = (id) => document.getElementById(id);
  const form = $('fform'), list = $('members'), note = $('fnote'), send = $('fsend');
  const MAIL = 'rentolofficial89@gmail.com';

  const field = (label, name, attrs) => {
    const wrap = document.createElement('div');
    const l = document.createElement('label'), i = document.createElement('input');
    l.textContent = label;
    i.name = name;
    i.required = true;
    for (const [k, v] of Object.entries(attrs)) i.setAttribute(k, v);
    wrap.append(l, i);
    return wrap;
  };

  // Keep titles, ids and buttons right after a member is added or removed
  const refresh = () => {
    const all = [...list.children];
    all.forEach((set, n) => {
      set.querySelector('legend').textContent = n ? `Member ${n + 1}` : 'Team leader';
      set.querySelectorAll('div').forEach((wrap) => {
        const input = wrap.querySelector('input');
        input.id = `m${n}-${input.name}`;
        wrap.querySelector('label').htmlFor = input.id;
      });
      const remove = set.querySelector('button');
      remove.hidden = n === 0 || all.length <= MIN;
      remove.setAttribute('aria-label', `Remove member ${n + 1}`);
    });
    $('add').hidden = all.length >= MAX;
    $('size').textContent = `${all.length} of ${MAX} members`;
    $('people').querySelectorAll('use').forEach((u, n) => u.classList.toggle('in', n < all.length));
  };

  const addMember = (focus) => {
    if (list.children.length >= MAX) return;
    const set = document.createElement('fieldset');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = 'Remove';
    remove.onclick = () => { set.remove(); refresh(); $('add').focus(); };
    set.append(
      document.createElement('legend'),
      field('Full name', 'name', { maxlength: 80, autocomplete: 'off' }),
      field('Age', 'age', { type: 'number', min: AGE_MIN, max: AGE_MAX, inputmode: 'numeric' }),
      field('Phone', 'phone', { type: 'tel', maxlength: 20, autocomplete: 'off' }),
      remove,
    );
    list.append(set);
    refresh();
    if (focus) set.querySelector('input').focus();
  };

  for (let n = 0; n < MIN; n += 1) addMember(false);
  $('add').onclick = () => addMember(true);

  const say = (text, bad) => { note.textContent = text; note.classList.toggle('bad', Boolean(bad)); };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = (id) => $(id).value.trim();
    const members = [...list.children].map((set) =>
      Object.fromEntries([...set.querySelectorAll('input')].map((i) => [i.name, i.value.trim()])));
    send.disabled = true;
    say('Sending your application...');
    try {
      const res = await fetch(`${API_BASE}/franchise/applications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ members, email: value('email'), city: value('city'), state: value('state'), country: value('country'), message: value('message') }),
      });
      const reply = await res.json().catch(() => ({}));
      // Our own 4xx messages say what to fix; anything else is a fault on our side
      if (!res.ok || !reply.data?.reference) {
        const known = [400, 429].includes(res.status) && reply.message;
        say(known ? reply.message : `Your application could not be sent. Please try again, or write to ${MAIL}.`, true);
        return;
      }
      $('ref').textContent = reply.data.reference;
      form.hidden = true;
      $('done').hidden = false;
      $('done').focus();
    } catch {
      say(`We could not reach Rentol. Check your connection and try again, or write to ${MAIL}.`, true);
    } finally {
      send.disabled = false;
    }
  });
}
