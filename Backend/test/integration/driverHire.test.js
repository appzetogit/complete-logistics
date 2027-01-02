// Real-database tests: the website's "Hire a driver" form and the admin panel's Driver Enquiries section.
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
beforeEach(() => t.mongoose.models.TaxiDriverHireEnquiry.deleteMany({}));

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const form = (fields = {}) => ({
  name: 'Asha', phone: '+91 98765 00011', email: '', city: 'Mysuru', state: 'Karnataka',
  hireType: 'Monthly', vehicle: 'Car', drivers: '2', startDate: day(3), message: '', ...fields,
});
// every call comes from its own address, so the rate limit is only met by the test that is about it
const submit = (body, from = `10.1.0.${(ip += 1)}`) =>
  t.api('POST', '/driver-hire/enquiries', { body, headers: { 'x-forwarded-for': from } });
const list = (token = admin.token) => t.api('GET', '/admin/driver-hire/enquiries', { token });

test('a submitted enquiry shows up in the admin list', async () => {
  const sent = await submit(form());
  assert.equal(sent.status, 201, sent.text);
  assert.deepEqual(Object.keys(sent.body.data), ['reference'], 'the public answer carries no personal details');

  const res = await list();
  assert.equal(res.status, 200, res.text);
  const [row] = res.body.data.results;
  assert.equal(row.reference, sent.body.data.reference);
  assert.equal(row.phone, '+919876500011');
  assert.equal(row.drivers, 2);
  assert.equal(row.startDate, day(3));
  assert.equal(row.status, 'new');
});

test('wrong details are refused, today and an email are accepted', async () => {
  const bad = [
    { name: ' ' }, { phone: '123' }, { email: 'nope' }, { city: '' }, { state: { $ne: '' } }, { hireType: 'Forever' }, { vehicle: 'Rocket' },
    { drivers: 0 }, { drivers: 51 }, { drivers: 1.5 }, { startDate: '' }, { startDate: '2099-02-31' }, { startDate: day(-5) }, { message: 'x'.repeat(2001) },
  ];
  for (const fields of bad) assert.equal((await submit(form(fields))).status, 400, JSON.stringify(fields).slice(0, 80));
  assert.equal((await list()).body.data.results.length, 0);
  assert.equal((await submit(form({ startDate: day(0), email: 'asha@example.com' }))).status, 201);
});

test('only an admin with driver_enquiries.view can read, change or delete', async () => {
  await submit(form());
  const [{ id }] = (await list()).body.data.results;
  assert.equal((await t.api('GET', '/admin/driver-hire/enquiries')).status, 401);
  const { token: rider } = await t.factories.user();
  assert.equal((await list(rider)).status, 403);

  const { admin: sub, token } = await t.factories.admin();
  await t.m.Admin.updateOne({ _id: sub._id }, { $set: { admin_type: 'subadmin', role: 'subadmin', permissions: ['drivers.view', 'franchise.view'] } });
  assert.equal((await list(token)).status, 403);
  assert.equal((await t.api('DELETE', `/admin/driver-hire/enquiries/${id}`, { token })).status, 403);
  await t.m.Admin.updateOne({ _id: sub._id }, { $set: { permissions: ['driver_enquiries.view'] } });
  assert.equal((await list(token)).status, 200);
});

test('admin can change the status and delete', async () => {
  await submit(form());
  const [{ id }] = (await list()).body.data.results;
  const patch = (status, target = id) => t.api('PATCH', `/admin/driver-hire/enquiries/${target}/status`, { token: admin.token, body: { status } });
  assert.equal((await patch('confirmed')).body.data.status, 'confirmed');
  assert.equal((await patch('nonsense')).status, 400);
  assert.equal((await patch('closed', 'bad-id')).status, 404);
  assert.equal((await t.api('DELETE', `/admin/driver-hire/enquiries/${id}`, { token: admin.token })).status, 200);
  assert.equal((await list()).body.data.results.length, 0);
});

test('one network cannot flood the form', async () => {
  const codes = [];
  for (let i = 0; i < 21; i += 1) codes.push((await submit(form({ phone: '1' }), '10.9.9.8')).status);
  assert.equal(codes[19], 400);
  assert.equal(codes[20], 429);
});
