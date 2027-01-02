// Real-database tests: the website's franchise form and the admin panel's Franchise section.
import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { bootstrap } from './harness.js';

let t;
let admin;
let ip = 0;
before(async () => {
  t = await bootstrap();
  admin = await t.factories.admin();
});
after(async () => { await t.stop(); });
beforeEach(() => t.mongoose.models.TaxiFranchiseApplication.deleteMany({}));

const team = (size) => Array.from({ length: size }, (_, i) => ({ name: `Member ${i + 1}`, age: 22 + i, phone: `98765000${10 + i}` }));
const form = (fields = {}) => ({ members: team(2), email: 'Leader@Example.com', city: 'Mysuru', state: 'Karnataka', country: 'India', message: 'Hello', ...fields });
// every call comes from its own address, so the rate limit is only met by the test that is about it
const submit = (body, from = `10.0.0.${(ip += 1)}`) =>
  t.api('POST', '/franchise/applications', { body, headers: { 'x-forwarded-for': from } });
const list = (token = admin.token) => t.api('GET', '/admin/franchise/applications', { token });

test('a submitted form shows up in the admin list', async () => {
  const sent = await submit(form({ members: team(3) }));
  assert.equal(sent.status, 201, sent.text);
  assert.deepEqual(Object.keys(sent.body.data), ['reference'], 'the public answer carries no personal details');

  const res = await list();
  assert.equal(res.status, 200, res.text);
  const [row] = res.body.data.results;
  assert.equal(row.reference, sent.body.data.reference);
  assert.equal(row.members.length, 3);
  assert.equal(row.members[0].name, 'Member 1');
  assert.equal(row.email, 'leader@example.com');
  assert.equal(row.status, 'new');
});

test('team size: 2 and 6 are accepted, 1 and 7 are refused', async () => {
  for (const [size, status] of [[1, 400], [2, 201], [6, 201], [7, 400]]) {
    const res = await submit(form({ members: team(size) }));
    assert.equal(res.status, status, `${size} members: ${res.text}`);
  }
  assert.equal((await submit(form({ members: undefined }))).status, 400);
  assert.equal((await list()).body.data.results.length, 2);
});

test('age: 22 and 35 are accepted, 21 and 36 are refused', async () => {
  for (const [age, status] of [[21, 400], [22, 201], [35, 201], [36, 400], ['', 400], [22.5, 400]]) {
    const members = team(2);
    members[1].age = age;
    assert.equal((await submit(form({ members }))).status, status, `age ${age}`);
  }
});

test('missing or wrong details are refused', async () => {
  const same = team(2);
  same[1].phone = `+91 ${same[0].phone}`;
  for (const fields of [{ members: same }, { email: 'nope' }, { city: ' ' }, { state: { $ne: '' } }, { message: 'x'.repeat(2001) }]) {
    assert.equal((await submit(form(fields))).status, 400, JSON.stringify(fields).slice(0, 80));
  }
  assert.equal((await list()).body.data.results.length, 0);
});

test('only an admin with franchise.view can read, change or delete', async () => {
  await submit(form());
  const [{ id }] = (await list()).body.data.results;

  assert.equal((await t.api('GET', '/admin/franchise/applications')).status, 401);
  const { token: rider } = await t.factories.user();
  assert.equal((await list(rider)).status, 403);

  const { admin: sub, token } = await t.factories.admin();
  await t.m.Admin.updateOne({ _id: sub._id }, { $set: { admin_type: 'subadmin', role: 'subadmin', permissions: ['support.view'] } });
  assert.equal((await list(token)).status, 403);
  assert.equal((await t.api('DELETE', `/admin/franchise/applications/${id}`, { token })).status, 403);

  await t.m.Admin.updateOne({ _id: sub._id }, { $set: { permissions: ['franchise.view'] } });
  assert.equal((await list(token)).status, 200);
});

test('admin can change the status and delete', async () => {
  await submit(form());
  const [{ id }] = (await list()).body.data.results;
  const patch = (status, target = id) => t.api('PATCH', `/admin/franchise/applications/${target}/status`, { token: admin.token, body: { status } });

  assert.equal((await patch('approved')).body.data.status, 'approved');
  assert.equal((await patch('nonsense')).status, 400);
  assert.equal((await patch('approved', 'bad-id')).status, 404);
  assert.equal((await t.api('DELETE', `/admin/franchise/applications/${id}`, { token: admin.token })).status, 200);
  assert.equal((await list()).body.data.results.length, 0);
});

test('one network cannot flood the form', async () => {
  const codes = [];
  for (let i = 0; i < 21; i += 1) codes.push((await submit(form({ email: 'nope' }), '10.9.9.9')).status);
  assert.equal(codes[19], 400);
  assert.equal(codes[20], 429);
});
