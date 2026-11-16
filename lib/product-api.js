'use strict';
const express = require('express');
const rules = require('../public/js/product-validation');
const { problem, validate, productPattern, withoutMongoId, missing } = require('./http');

function checkProductId(id) {
  if (!productPattern.test(id)) throw problem(404, 'Product not found.');
  return id;
}

async function priceItems(Product, selections) {
  const ids = selections.map(item => item.productId);
  const catalog = await Product.find({ productId: { $in: ids } }, withoutMongoId).lean();
  const byId = new Map(catalog.map(product => [product.productId, product]));
  return selections.map(({ productId, quantity }) => {
    const product = byId.get(productId);
    if (!product) throw problem(409, 'A selected resource is unavailable. Refresh your selection.', { items: 'Remove unavailable resources and try again.' });
    return { ...product, quantity, lineSubtotal: Math.round(product.price * 100) * quantity / 100 };
  });
}

function cartTotals(items) {
  const total = items.reduce((sum, item) => sum + Math.round(item.lineSubtotal * 100), 0) / 100;
  return { currency: 'USD', items, totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0), subtotal: total, total };
}

function productRouter(Product) {
  const router = express.Router();
  router.get('/products', async (_req, res) => res.json(await Product.find({}, withoutMongoId).sort({ productId: 1 }).lean()));
  router.get('/products/:productId', async (req, res) => {
    const product = await Product.findOne({ productId: checkProductId(req.params.productId) }, withoutMongoId).lean();
    if (!product) throw problem(404, 'Product not found.');
    res.json(product);
  });
  router.post('/products', async (req, res) => {
    const product = validate(rules.validate(req.body), 'Please check the product fields.');
    try { await Product.create(product); }
    catch (error) {
      if (error.code === 11000) throw problem(409, 'This product ID already exists. Choose a different ID.');
      throw error;
    }
    res.location('/api/products/' + product.productId).status(201).json(product);
  });
  function filterFor(req) {
    const productId = checkProductId(req.params.productId);
    if (req.body?.expectedProduct === undefined) return { productId };
    const expected = rules.validate(req.body.expectedProduct);
    if (!expected.valid || expected.product.productId !== productId) throw problem(409, 'Reload the catalog before saving or deleting.');
    return expected.product;
  }
  async function missingUpdate(productId) {
    if (await Product.exists({ productId })) throw problem(409, 'This product changed in another browser. Reload before saving or deleting.');
    throw problem(404, 'Product not found. Refresh the catalog.');
  }
  router.put('/products/:productId', async (req, res) => {
    const filter = filterFor(req);
    const product = validate(rules.validate(req.body), 'Please check the product fields.');
    if (product.productId !== filter.productId) throw problem(422, 'A saved product ID cannot be changed.');
    const updated = await Product.findOneAndUpdate(filter, { $set: product }, {
      returnDocument: 'after', runValidators: true, projection: withoutMongoId
    }).lean();
    if (!updated) await missingUpdate(filter.productId);
    res.json(updated);
  });
  router.delete('/products/:productId', async (req, res) => {
    const filter = filterFor(req);
    if (!(await Product.deleteOne(filter)).deletedCount) await missingUpdate(filter.productId);
    res.json({ productId: filter.productId, deleted: true });
  });
  router.all('/products', missing('GET, POST'));
  router.all('/products/:productId', missing('GET, PUT, DELETE'));
  router.post('/cart/preview', async (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || !items.length || items.length > 999) throw problem(422, 'Add at least one valid product before preparing the cart.');
    const ids = new Set(items.map(item => item?.productId));
    if (ids.size !== items.length || items.some(item => !productPattern.test(item?.productId || '') ||
      !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99)) {
      throw problem(422, 'Each cart item needs a unique product ID and a whole-number quantity from 1 to 99.');
    }
    res.json(cartTotals(await priceItems(Product, items)));
  });
  router.all('/cart/preview', missing('POST'));
  return router;
}
module.exports = { productRouter, priceItems, cartTotals };
