'use strict';
const express = require('express');
const { randomUUID } = require('node:crypto');
const rules = require('../public/js/finalization-validation');
const { priceItems, cartTotals } = require('./product-api');
const { problem, validate, validRequestId, byRequest, checkRetry, saveOnce, withoutMongoId, missing } = require('./http');

function finalizationRouter({ Finalization, Product }) {
  const router = express.Router();
  router.get('/finalizations', async (_req, res) => res.json(await Finalization.find({}, withoutMongoId).sort({ createdAt: 1, id: 1 }).lean()));
  router.get('/finalizations/:id', async (req, res) => {
    const record = await Finalization.findOne({ id: req.params.id }, withoutMongoId).lean();
    if (!record) throw problem(404, 'Confirmation not found.');
    res.json(record);
  });
  router.post('/finalizations', async (req, res) => {
    const options = validate(rules.validate(req.body), 'Please check the highlighted options.');
    const requestId = validRequestId(req.body?.requestId);
    const previous = checkRetry(await byRequest(Finalization, requestId), options, 'options');
    if (previous) return res.status(200).json(previous);
    const { items, currency, totalQuantity, total } = cartTotals(await priceItems(Product, options.items));
    const result = await saveOnce(Finalization, {
      id: randomUUID(), requestId, schemaVersion: 1, status: 'confirmed', createdAt: new Date().toISOString(),
      options, selection: { items, currency, totalQuantity, total }
    }, options, 'options');
    res.location('/api/finalizations/' + result.saved.id).status(result.status).json(result.saved);
  });
  router.all('/finalizations', missing('GET, POST'));
  router.all('/finalizations/:id', missing('GET'));
  return router;
}
module.exports = { finalizationRouter };
