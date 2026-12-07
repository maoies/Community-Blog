'use strict';
const express = require('express');
const { randomUUID } = require('node:crypto');
const { validateMember } = require('../public/js/validation');
const { problem, withoutMongoId } = require('./http');

function memberRouter(Shopper) {
  const router = express.Router();
  const list = ['/members', '/shopper'];
  const item = ['/members/:id', '/shopper/:id'];
  router.get(list, async (_req, res) => res.json(await Shopper.find({}, withoutMongoId).sort({ _id: 1 }).lean()));
  router.get(item, async (req, res) => {
    const record = await Shopper.findOne({ id: req.params.id }, withoutMongoId).lean();
    if (!record) throw problem(404, 'Member not found.');
    res.json(record);
  });
  async function save(req, res) {
    const result = validateMember(req.body);
    if (!result.valid) throw problem(422, 'Please check the entered details.', result.errors);
    const id = req.params.id;
    try {
      if (id) {
        const record = await Shopper.findOneAndUpdate({ id }, { $set: result.member }, {
          returnDocument: 'after', projection: withoutMongoId, runValidators: true
        }).lean();
        if (!record) throw problem(404, 'Member not found.');
        return res.json(record);
      }
      const record = { id: randomUUID(), ...result.member };
      await Shopper.create(record);
      res.location('/api/shopper/' + record.id).status(201).json(record);
    } catch (error) {
      if (error.code === 11000) throw problem(409, 'This email address is already registered.');
      throw error;
    }
  }
  router.post(list, save);
  router.put(item, save);
  router.delete(item, async (req, res) => {
    const result = await Shopper.deleteOne({ id: req.params.id });
    if (!result.deletedCount) throw problem(404, 'Member not found.');
    res.json({ id: req.params.id, message: 'Member removed.' });
  });
  return router;
}
module.exports = { memberRouter };
