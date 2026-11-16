'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { apiFixture } = require('./helpers/database');

test('L11 cart and digital checkout persist through an Express restart', async t => {
  const app = await apiFixture(t);
  const cartId = randomUUID();
  const url = '/api/cart/' + cartId + '/items';
  const send = async (method, path, body, status) => {
    const response = await app.send(method, path, body);
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data;
  };
  const other = '/api/cart/' + randomUUID() + '/items';
  await send('POST', url, { productId: 'P101', quantity: 1 }, 201);
  await send('PUT', url + '/P101', { quantity: 2, expectedQuantity: 1 }, 200);
  await send('PUT', url + '/P101', { quantity: 3, expectedQuantity: 1 }, 409);
  assert.deepEqual(await send('GET', other, undefined, 200), []);
  await send('POST', url, { productId: 'P102', quantity: 1 }, 201);
  await send('DELETE', url + '/P102', undefined, 200);

  const shipping = {
    cartId, requestId: randomUUID(), recipientName: 'Demo Reader', deliveryEmail: 'demo@example.com',
    deliveryMethod: 'Digital delivery'
  };
  await send('POST', '/api/shipping', { ...shipping, deliveryEmail: 'invalid' }, 422);
  const delivery = await send('POST', '/api/shipping', shipping, 201);
  assert.equal((await send('POST', '/api/shipping', shipping, 200)).id, delivery.id);
  const order = await send('POST', '/api/billing', {
    cartId, shippingId: delivery.id, requestId: randomUUID(), fullName: 'Demo Reader', email: 'demo@example.com',
    address: { line1: '123 Example Lane', city: 'Sample City', region: 'PA', postalCode: '16801', country: 'United States' },
    payment: { cardNumber: '4242 4242 4242 4242', expiration: '12/45', securityCode: '123' },
    items: [{ productId: 'P101', quantity: 2 }], expectedTotalCents: 998
  }, 201);
  const returned = await send('POST', '/api/returns', {
    orderId: order.id, requestId: randomUUID(), items: [{ productId: 'P101', quantity: 1 }],
    reason: 'Wrong resource selected', condition: 'Not accessed'
  }, 201);
  await app.restart();
  const items = await send('GET', url, undefined, 200);
  assert.deepEqual(items, [{ productId: 'P101', quantity: 2 }]);
  const lookup = await send('GET', '/api/orders/' + order.id, undefined, 200);
  assert.equal(lookup.items[0].availableQuantity, 1);
  assert.equal(lookup.shippingId, delivery.id);
  assert.equal((await send('GET', '/api/returns/' + returned.id, undefined, 200)).orderId, order.id);
  const counts = await Promise.all(['Product', 'CartItem', 'Shipping', 'Billing', 'Return'].map(name => app.models[name].countDocuments()));
  assert.deepEqual(counts, [5, 1, 1, 1, 1]);
});
