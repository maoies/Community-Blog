'use strict';
const express = require('express');
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const rules = require('../public/js/l10-validation');
const { cartItems } = require('./cart-api');
const { returnHistory, returnable, returnRouter } = require('./return-api');
const { priceItems, cartTotals } = require('./product-api');
const { problem, validate, validRequestId, byRequest, checkRetry, saveOnce, recordId, uuidPattern, withoutMongoId, missing } = require('./http');

const date = () => new Date().toISOString();

async function saveShipping(Shipping, requestId, cartId, input) {
  const shipping = validate(rules.shipping(input));
  const details = { cartId, ...shipping };
  function matching(previous) {
    if (previous && Object.keys(details).some(key => previous[key] !== details[key])) {
      throw problem(409, 'These delivery details have changed. Save the updated details again.');
    }
    return previous;
  }
  const previous = matching(await byRequest(Shipping, requestId));
  if (previous) return { status: 200, saved: previous };
  const record = { id: randomUUID(), requestId, ...details, createdAt: date() };
  try {
    await Shipping.create(record);
    return { status: 201, saved: record };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const saved = matching(await byRequest(Shipping, requestId));
    if (!saved) throw error;
    return { status: 200, saved };
  }
}

function comparableItems(items) {
  return [...items].sort((a, b) => a.productId.localeCompare(b.productId));
}

async function billingShipping({ Shipping, CartItem }, input, document, requestId) {
  if (input.cartId === undefined && input.shippingId === undefined) {
    // Older L10 API callers submitted delivery contact details as part of billing.
    const result = await saveShipping(Shipping, requestId, requestId, {
      recipientName: document.fullName, deliveryEmail: document.email, deliveryMethod: 'Digital delivery'
    });
    return result.saved;
  }
  if (!uuidPattern.test(input.cartId || '') || !uuidPattern.test(input.shippingId || '')) {
    throw problem(422, 'Save digital delivery details before submitting billing.');
  }
  const shipping = await Shipping.findOne({ id: input.shippingId, cartId: input.cartId }, withoutMongoId).lean();
  if (!shipping) throw problem(422, 'Save digital delivery details for this cart first.');
  const persisted = await cartItems(CartItem, input.cartId);
  if (!isDeepStrictEqual(comparableItems(persisted), comparableItems(document.items))) {
    throw problem(409, 'Your cart changed. Reload the billing summary before submitting.', { items: 'Reload the cart summary.' });
  }
  return shipping;
}

function checkoutRouter(models) {
  const { Billing, Return, Shipping, Product } = models;
  const router = express.Router();
  router.post('/shipping', async (req, res) => {
    const input = req.body || {};
    if (!uuidPattern.test(input.cartId || '')) throw problem(422, 'A valid cart ID is required.');
    const result = await saveShipping(Shipping, validRequestId(input.requestId), input.cartId, input);
    res.location('/api/shipping/' + result.saved.id).status(result.status).json(result.saved);
  });
  router.get('/shipping/:id', async (req, res) => {
    const shipping = await Shipping.findOne({ id: req.params.id, cartId: req.query.cartId }, withoutMongoId).lean();
    if (!shipping) throw problem(404, 'Delivery record not found.');
    res.json(shipping);
  });
  router.post('/billing', async (req, res) => {
    const input = req.body || {};
    const document = validate(rules.billing(input));
    const requestId = validRequestId(input.requestId);
    if (typeof input.shippingId === 'string') document.shippingId = input.shippingId;
    const previous = checkRetry(await byRequest(Billing, requestId), document);
    if (previous) {
      if (input.cartId && input.cartId !== previous.cartId) throw problem(409, 'This order belongs to another cart.');
      delete previous.returnRevision;
      return res.status(200).json(previous);
    }
    const delivery = await billingShipping(models, input, document, requestId);
    const { items, currency, subtotal, total } = cartTotals(await priceItems(Product, document.items));
    if (input.expectedTotalCents !== undefined && input.expectedTotalCents !== Math.round(total * 100)) {
      throw problem(409, 'Catalog prices changed. Reload the summary before submitting.', { items: 'Review current prices before submitting.' });
    }
    const { fullName, email, address, payment } = document;
    const result = await saveOnce(Billing, {
      id: recordId('ORD'), requestId, schemaVersion: 1, createdAt: date(), document,
      cartId: delivery.cartId, shippingId: delivery.id, fullName, email, address, payment,
      currency, items, subtotal, total, shipping: { method: delivery.deliveryMethod, amount: 0 }, status: 'demo_confirmed'
    }, document);
    const { returnRevision, returnClaims, ...saved } = result.saved;
    res.location('/api/orders/' + saved.id).status(result.status).json(saved);
  });
  router.get('/orders/:id', async (req, res) => {
    const order = await Billing.findOne({ id: req.params.id }).select('-_id +returnClaims').lean();
    if (!order) throw problem(404, 'Order not found. Check your confirmation number.');
    const { returnClaims, returnRevision, ...details } = order;
    const history = await returnHistory(Return, order);
    const returns = history.map(({ id, status, requestedAmount, revision }) => ({ id, status, requestedAmount, revision }));
    res.json({ ...details, items: returnable(order, history), returns });
  });
  router.all('/shipping', missing('POST'));
  router.all('/shipping/:id', missing('GET'));
  router.all('/billing', missing('POST'));
  router.all('/orders/:id', missing('GET'));
  router.use(returnRouter(models));
  return router;
}

function submissionRouter(Submission) {
  const router = express.Router();
  const statuses = ['pending', 'approved', 'rejected'];
  router.get('/submissions', async (req, res) => {
    const { status } = req.query;
    if (status && !statuses.includes(status)) throw problem(422, 'Choose a valid review status.');
    res.json(await Submission.find(status ? { status } : {}, withoutMongoId).sort({ createdAt: 1, id: 1 }).lean());
  });
  router.get('/submissions/:id', async (req, res) => {
    const record = await Submission.findOne({ id: req.params.id }, withoutMongoId).lean();
    if (!record) throw problem(404, 'Record not found.');
    res.json(record);
  });
  router.post('/submissions', async (req, res) => {
    const document = validate(rules.submission(req.body));
    const requestId = validRequestId(req.body?.requestId);
    const previous = checkRetry(await byRequest(Submission, requestId), document);
    if (previous) return res.status(200).json(previous);
    const result = await saveOnce(Submission, {
      id: recordId('POST'), requestId, schemaVersion: 1, createdAt: date(), document, ...document, status: 'pending'
    }, document);
    res.location('/api/submissions/' + result.saved.id).status(result.status).json(result.saved);
  });
  router.patch('/submissions/:id', async (req, res) => {
    const { status, expectedStatus } = req.body || {};
    if (!['approved', 'rejected'].includes(status) || !statuses.includes(expectedStatus)) {
      throw problem(422, 'Provide an approval decision and the current expectedStatus.');
    }
    const { id } = req.params;
    const result = await Submission.findOneAndUpdate({ id, status: expectedStatus }, {
      $set: { status, reviewedAt: date() }
    }, { returnDocument: 'after', projection: withoutMongoId }).lean();
    if (!result) {
      if (await Submission.exists({ id })) throw problem(409, 'Another reviewer changed this post. Reload the queue.');
      throw problem(404, 'Post not found.');
    }
    res.json(result);
  });
  router.all('/submissions', missing('GET, POST'));
  router.all('/submissions/:id', missing('GET, PATCH'));
  return router;
}

module.exports = { checkoutRouter, submissionRouter };
