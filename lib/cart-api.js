'use strict';
const express = require('express');
const { problem, productPattern, uuidPattern, missing } = require('./http');

function cartItems(CartItem, cartId) {
  return CartItem.find({ cartId }, { _id: 0, productId: 1, quantity: 1 }).sort({ productId: 1 }).lean();
}

function validateLine(productId, quantity) {
  if (!productPattern.test(productId || '')) throw problem(422, 'Choose a valid product.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw problem(422, 'Enter a whole-number quantity from 1 to 99.');
}

function cartRouter({ CartItem, Product }) {
  const router = express.Router();
  const lines = '/cart/:cartId/items';
  const line = lines + '/:productId';
  router.param('cartId', (_req, _res, next, cartId) => {
    next(uuidPattern.test(cartId) ? undefined : problem(422, 'A valid cart ID is required.'));
  });
  router.get(lines, async (req, res) => res.json(await cartItems(CartItem, req.params.cartId)));

  router.post(lines, async (req, res) => {
    const { productId, quantity } = req.body || {};
    validateLine(productId, quantity);
    if (!(await Product.exists({ productId }))) throw problem(404, 'This resource is no longer available.');
    const key = { cartId: req.params.cartId, productId };
    const projection = { _id: 0, productId: 1, quantity: 1 };
    const increase = () => CartItem.findOneAndUpdate(
      { ...key, quantity: { $lte: 99 - quantity } }, { $inc: { quantity } },
      { returnDocument: 'after', projection }
    ).lean();
    let updated = await increase();
    if (!updated) {
      // Insert a complete line. A simultaneous insert is handled as another add.
      try {
        await CartItem.create({ ...key, quantity });
        return res.status(201).json({ productId, quantity });
      } catch (error) {
        if (error.code !== 11000) throw error;
        updated = await increase();
      }
    }
    if (!updated) throw problem(409, 'The cart changed or this quantity would exceed 99. Refresh and try again.');
    res.status(201).json(updated);
  });

  router.put('/cart/:cartId/import', async (req, res) => {
    const { cartId } = req.params;
    const { items } = req.body || {};
    if (!Array.isArray(items) || items.length > 999) throw problem(422, 'Provide the saved cart items.');
    for (const item of items) validateLine(item?.productId, item?.quantity);
    if (items.length) {
      await CartItem.bulkWrite(items.map(({ productId, quantity }) => ({
        updateOne: { filter: { cartId, productId }, update: { $setOnInsert: { cartId, productId, quantity } }, upsert: true }
      })));
    }
    res.json(await cartItems(CartItem, cartId));
  });

  router.put(line, async (req, res) => {
    const { cartId, productId } = req.params;
    const { quantity, expectedQuantity } = req.body || {};
    validateLine(productId, quantity);
    if (expectedQuantity !== undefined) validateLine(productId, expectedQuantity);
    const key = { cartId, productId };
    const filter = expectedQuantity === undefined ? key : { ...key, quantity: expectedQuantity };
    const updated = await CartItem.findOneAndUpdate(filter, { $set: { quantity } }, {
      returnDocument: 'after', runValidators: true, projection: { _id: 0, productId: 1, quantity: 1 }
    }).lean();
    if (!updated) {
      if (await CartItem.exists(key)) throw problem(409, 'This quantity changed in another tab. Refresh before updating it.');
      throw problem(404, 'This item is no longer in your cart.');
    }
    res.json(updated);
  });
  router.delete(line, async (req, res) => {
    const { cartId, productId } = req.params;
    await CartItem.deleteOne({ cartId, productId });
    res.json({ productId, deleted: true });
  });
  router.delete(lines, async (req, res) => {
    await CartItem.deleteMany({ cartId: req.params.cartId });
    res.json([]);
  });
  router.all(lines, missing('GET, POST, DELETE'));
  router.all(line, missing('PUT, DELETE'));
  return router;
}

module.exports = { cartRouter, cartItems };
