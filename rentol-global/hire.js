{
  const $ = (id) => document.getElementById(id);
  const form = $('hform'), note = $('hnote'), send = $('hsend'), date = $('startDate');
  const MAIL = 'rentolofficial89@gmail.com';

  // Today in the visitor's own time zone
  const now = new Date();
  date.min = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');

  const say = (text, bad) => { note.textContent = text; note.classList.toggle('bad', Boolean(bad)); };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const entry = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));
    send.disabled = true;
    say('Sending your enquiry...');
    try {
      const res = await fetch(`${API_BASE}/driver-hire/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });
      const reply = await res.json().catch(() => ({}));
      // Our own 4xx messages say what to fix; anything else is a fault on our side
      if (!res.ok || !reply.data?.reference) {
        const known = [400, 429].includes(res.status) && reply.message;
        say(known ? reply.message : `Your enquiry could not be sent. Please try again, or write to ${MAIL}.`, true);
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
