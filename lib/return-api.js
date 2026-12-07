'use strict';
const express = require('express');
const rules = require('../public/js/l10-validation');
const { cartTotals } = require('./product-api');
const { problem, validate, validRequestId, checkRetry, recordId, withoutMongoId, missing } = require('./http');

const revisionOf = record => record.revision ?? 0;
const lowerVersions = revision => [{ revision: { $exists: false } }, { revision: { $lte: revision } }];

function publicRecord({ initialDocument, deleted, _id, ...record }) {
  return { ...record, revision: revisionOf(record) };
}

function findOrder(Billing, filter) {
  return Billing.findOne(filter).select('+returnClaims').lean();
}

async function returnHistory(Return, order) {
  const records = await Return.find({ orderId: order.id }).lean();
  const active = new Map(records.map(record => [record.id, publicRecord(record)]));
  for (const claim of order.returnClaims || []) {
    if (claim.deleted) active.delete(claim.id);
    else active.set(claim.id, publicRecord(claim));
  }
  return [...active.values()];
}

function returnable(order, requests) {
  const returned = new Map();
  for (const request of requests) {
    for (const item of request.items) {
      returned.set(item.productId, (returned.get(item.productId) || 0) + item.quantity);
    }
  }
  return order.items.map(item => ({
    ...item, availableQuantity: item.quantity - (returned.get(item.productId) || 0)
  }));
}

function calculateReturn(order, history, document) {
  const available = returnable(order, history);
  const items = document.items.map(({ productId, quantity }) => {
    const selected = available.find(item => item.productId === productId);
    if (!selected || quantity > selected.availableQuantity) {
      throw problem(409, 'A return quantity exceeds the remaining purchased amount.', {
        items: 'Select only quantities still available for return.'
      });
    }
    const { availableQuantity, ...product } = selected;
    return { ...product, quantity, lineSubtotal: Math.round(product.price * 100) * quantity / 100 };
  });
  return {
    document, items, reason: document.reason, condition: document.condition, notes: document.notes,
    requestedAmount: cartTotals(items).total
  };
}

// The order revision serializes quantity changes on standalone MongoDB, and its
// claims also supply recovery data for interrupted writes to the returns collection.
async function commitClaim(Billing, order, claim) {
  const exists = order.returnClaims?.some(entry => entry.id === claim.id);
  try {
    const result = await Billing.updateOne(
      { _id: order._id, returnRevision: order.returnRevision ?? { $exists: false } },
      exists
        ? { $inc: { returnRevision: 1 }, $set: { 'returnClaims.$[entry]': claim } }
        : { $inc: { returnRevision: 1 }, $push: { returnClaims: claim } },
      exists ? { arrayFilters: [{ 'entry.id': claim.id }] } : undefined
    );
    return result.modifiedCount === 1;
  } catch (error) {
    if (error.code === 11000) throw problem(409, 'This return or request ID is already in use.');
    throw error;
  }
}

async function syncReturn(Billing, Return, orderId, id) {
  const filter = { id: orderId, 'returnClaims.id': id };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const order = await findOrder(Billing, filter);
    const claim = order?.returnClaims.find(entry => entry.id === id);
    if (!claim) return;
    const projection = { id, $or: lowerVersions(revisionOf(claim)) };
    if (claim.deleted) {
      await Return.deleteOne(projection);
    } else {
      try {
        await Return.replaceOne(projection, publicRecord(claim), { upsert: true, runValidators: true });
      } catch (error) {
        if (error.code !== 11000) throw error;
        const newer = await Return.exists({ id, revision: { $gte: revisionOf(claim) } });
        if (!newer) throw error;
      }
    }
    const latest = await findOrder(Billing, filter);
    const current = latest?.returnClaims.find(entry => entry.id === id);
    if (current && revisionOf(current) === revisionOf(claim)) return;
  }
  throw problem(409, 'This return changed while being saved. Reload it before retrying.');
}

function stale() {
  return problem(409, 'This return has changed. Reload the order and try again.');
}

function requireRevision(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw problem(422, 'A current return revision is required.');
  return value;
}

function returnRouter({ Billing, Return }) {
  const router = express.Router();
  router.get('/returns/:id', async (req, res) => {
    const id = req.params.id;
    const order = await findOrder(Billing, { 'returnClaims.id': id });
    const claim = order?.returnClaims.find(entry => entry.id === id);
    if (claim) {
      await syncReturn(Billing, Return, order.id, id);
      if (claim.deleted) throw problem(404, 'Return request not found.');
      return res.json(publicRecord(claim));
    }
    const record = await Return.findOne({ id }, withoutMongoId).lean();
    if (!record) throw problem(404, 'Return request not found.');
    res.json(publicRecord(record));
  });

  router.post('/returns', async (req, res) => {
    const document = validate(rules.returns(req.body));
    const requestId = validRequestId(req.body.requestId);
    const previous = await Return.findOne({ requestId }, withoutMongoId).lean();
    if (previous && previous.orderId !== document.orderId) {
      throw problem(409, 'This request ID was already used for a different order.');
    }
    const id = recordId('RET');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const order = await findOrder(Billing, { id: document.orderId });
      if (!order) throw problem(404, 'Order not found. Check your confirmation number.', {
        orderId: 'Enter an existing demonstration order number.'
      });
      const history = await returnHistory(Return, order);
      const original = order.returnClaims?.find(entry => entry.requestId === requestId);
      if (original?.deleted) throw problem(409, 'This request was canceled. Start a new request.');
      const retry = original || history.find(entry => entry.requestId === requestId);
      if (retry) {
        checkRetry(retry, document, retry.initialDocument ? 'initialDocument' : 'document');
        if (original) await syncReturn(Billing, Return, order.id, original.id);
        return res.status(200).json(publicRecord(retry));
      }
      const claim = {
        id, requestId, schemaVersion: 1, createdAt: new Date().toISOString(), orderId: order.id,
        ...calculateReturn(order, history, document), currency: 'USD', status: 'requested', revision: 0
      };
      if (!(await commitClaim(Billing, order, claim))) continue;
      await syncReturn(Billing, Return, order.id, id);
      return res.location('/api/returns/' + id).status(201).json(publicRecord(claim));
    }
    throw stale();
  });

  async function changeReturn(req, res) {
    const id = req.params.id;
    const remove = req.method === 'DELETE';
    const value = req.query.revision;
    const expected = requireRevision(remove && typeof value === 'string' && /^\d+$/.test(value)
      ? Number(value) : req.body?.expectedRevision);
    const stored = await Return.findOne({ id }, withoutMongoId).lean();
    const filter = stored ? { id: stored.orderId } : { 'returnClaims.id': id };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const order = await findOrder(Billing, filter);
      const original = order?.returnClaims.find(entry => entry.id === id);
      const record = original || stored;
      if (!order || !record || record.deleted) {
        if (order && original?.deleted) await syncReturn(Billing, Return, order.id, id);
        throw problem(404, 'Return request not found.');
      }
      if (revisionOf(record) !== expected) throw stale();
      const claim = {
        ...record, initialDocument: record.initialDocument ?? record.document,
        revision: expected + 1, updatedAt: new Date().toISOString()
      };
      if (remove) {
        claim.deleted = true;
      } else {
        const document = validate(rules.returns({ ...req.body, orderId: order.id }));
        const history = (await returnHistory(Return, order)).filter(entry => entry.id !== id);
        Object.assign(claim, calculateReturn(order, history, document));
      }
      if (!(await commitClaim(Billing, order, claim))) continue;
      await syncReturn(Billing, Return, order.id, id);
      return res.json(remove ? { id, message: 'Return request canceled.' } : publicRecord(claim));
    }
    throw stale();
  }
  router.put('/returns/:id', changeReturn);
  router.delete('/returns/:id', changeReturn);
  router.all('/returns', missing('POST'));
  router.all('/returns/:id', missing('GET, PUT, DELETE'));
  return router;
}

module.exports = { returnRouter, returnHistory, returnable };
