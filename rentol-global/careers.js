const byId = (id) => document.getElementById(id);

function renderJobs(jobs) {
  const list = byId('jobs');
  list.replaceChildren();
  byId('nojobs').hidden = jobs.length > 0;
  const role = byId('job');
  role.replaceChildren(new Option('General application'));
  for (const job of jobs) {
    role.add(new Option(job.title));
    const item = document.createElement('li');
    const text = document.createElement('div');
    const add = (tag, value, parent) => { const el = document.createElement(tag); el.textContent = value; parent.append(el); return el; };
    add('h3', job.title, text);
    add('p', [job.team, job.location, job.type].filter(Boolean).join(' · '), text).className = 'meta';
    if (job.about) add('p', job.about, text);
    item.append(text);
    const apply = add('a', 'Apply', item);
    apply.href = '#apply';
    apply.className = 'btn';
    apply.setAttribute('aria-label', `Apply for ${job.title}`);
    apply.addEventListener('click', () => { role.value = job.title; });
    list.append(item);
  }
}
renderJobs(JOBS);

byId('applyform').addEventListener('submit', (e) => {
  e.preventDefault();
  const d = new FormData(e.target);
  const body = `Name: ${d.get('name')}\nPhone: ${d.get('phone')}\nCity and country: ${d.get('place')}\nApplying for: ${d.get('job')}\nYears of experience: ${d.get('years')}\n\n${d.get('msg')}\n\n(CV attached)`;
  location.href = `mailto:rentolofficial89@gmail.com?subject=${encodeURIComponent(`Job application: ${d.get('job')}, ${d.get('name')}`)}&body=${encodeURIComponent(body)}`;
  byId('applynote').textContent = 'Attach your CV before you send. If your email app did not open, write to rentolofficial89@gmail.com.';
});
