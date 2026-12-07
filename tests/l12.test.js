'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { apiFixture } = require('./helpers/database');
const { connectDatabase } = require('../lib/database');

const member = { fullName: 'Demo L12 Reader', email: 'reader12@example.test', age: 20,
  address: '120 Example Road', phone: '8145550112' };
const purchase = () => ({ requestId: randomUUID(), fullName: 'Demo Reader', email: 'demo@example.com',
  address: { line1: '123 Example Lane', city: 'Sample City', region: 'PA', postalCode: '16801', country: 'United States' },
  payment: { cardNumber: '4242 4242 4242 4242', expiration: '12/40', securityCode: '123' },
  items: [{ productId: 'P101', quantity: 2 }] });
const returns = orderId => ({ requestId: randomUUID(), orderId, items: [{ productId: 'P101', quantity: 1 }],
  reason: 'Wrong resource selected', condition: 'Not accessed', notes: '' });

async function request(app, method, route, status, data) {
  const response = await app.send(method, route, data);
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body));
  return body;
}

test('shopper create, read, update and delete persist; legacy member URLs use the same collection', async t => {
  const app = await apiFixture(t);
  const saved = await request(app, 'POST', '/api/shopper', 201, member);
  const path = '/api/shopper/' + saved.id;
  assert.equal(app.models.Shopper.collection.name, 'shopper');
  assert.equal((await request(app, 'GET', path, 200)).email, member.email);
  await request(app, 'POST', '/api/members', 409, member);
  await request(app, 'PUT', path, 200, { ...member, age: 21 });
  assert.equal((await app.models.Shopper.findOne({ id: saved.id }).lean()).age, 21);
  await request(app, 'DELETE', '/api/members/' + saved.id, 200);
  await request(app, 'GET', path, 404);
  assert.equal(await app.models.Shopper.countDocuments(), 0);
});

test('L11 members are moved and a later restart does not restore a deleted account', async t => {
  const { MongoClient } = require('mongodb');
  const uri = new URL(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/community_hub_l11');
  uri.pathname = '/community_hub_test_' + randomUUID().replaceAll('-', '');
  const client = await MongoClient.connect(uri.href);
  const db = client.db();
  t.after(async () => { try { await db.dropDatabase(); } finally { await client.close(); } });
  await db.collection('members').insertOne({ id: 'legacy-record', ...member });
  const first = await connectDatabase(uri.href);
  try {
    const migrated = await first.models.Shopper.findOne({ id: 'legacy-record' }).lean();
    assert.equal(migrated.email, member.email);
    await first.models.Shopper.deleteOne({ id: migrated.id });
  } finally { await first.connection.close(); }
  const second = await connectDatabase(uri.href);
  try { assert.equal(await second.models.Shopper.countDocuments(), 0); }
  finally { await second.connection.close(); }
});

test('returns support CRUD, stale edits, retries and order availability across restart', async t => {
  const app = await apiFixture(t);
  const order = await request(app, 'POST', '/api/billing', 201, purchase());
  const input = returns(order.id);
  const saved = await request(app, 'POST', '/api/returns', 201, input);
  const path = '/api/returns/' + saved.id;
  assert.equal((await request(app, 'GET', path, 200)).revision, 0);
  const edit = { ...input, expectedRevision: 0, items: [{ productId: 'P101', quantity: 2 }] };
  const updated = await request(app, 'PUT', path, 200, edit);
  assert.equal(updated.requestedAmount, 9.98);
  assert.equal((await app.models.Return.findOne({ id: saved.id }).lean()).requestedAmount, 9.98);
  await request(app, 'PUT', path, 409, edit);
  const replay = await request(app, 'POST', '/api/returns', 200, input);
  assert.equal(replay.requestedAmount, 9.98);
  await app.restart();
  const orderPath = '/api/orders/' + order.id;
  assert.equal((await request(app, 'GET', orderPath, 200)).items[0].availableQuantity, 0);
  await request(app, 'DELETE', path + '?revision=0', 409);
  await request(app, 'DELETE', path + '?revision=1', 200);
  await request(app, 'GET', path, 404);
  assert.equal(await app.models.Return.countDocuments({ id: saved.id }), 0);
  assert.equal((await request(app, 'GET', orderPath, 200)).items[0].availableQuantity, 2);
  await request(app, 'POST', '/api/returns', 409, input);
});

test('a return read repairs an interrupted projection and simultaneous changes cannot oversubscribe', async t => {
  const app = await apiFixture(t);
  const order = await request(app, 'POST', '/api/billing', 201, purchase());
  const input = returns(order.id);
  const saved = await request(app, 'POST', '/api/returns', 201, input);
  const path = '/api/returns/' + saved.id;
  await app.models.Return.deleteOne({ id: saved.id });
  assert.equal((await request(app, 'GET', path, 200)).id, saved.id);
  assert.equal(await app.models.Return.countDocuments({ id: saved.id }), 1);
  const other = returns(order.id);
  const larger = { ...input, expectedRevision: 0, items: [{ productId: 'P101', quantity: 2 }] };
  const responses = await Promise.all([app.send('POST', '/api/returns', other), app.send('PUT', path, larger)]);
  assert.equal(responses.filter(response => response.status === 409).length, 1);
  assert.equal(responses.filter(response => response.ok).length, 1);
  const latest = await request(app, 'GET', '/api/orders/' + order.id, 200);
  assert.equal(latest.items[0].availableQuantity, 0);
});
