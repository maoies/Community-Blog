'use strict';
const express = require('express');
const { randomUUID } = require('node:crypto');
const { validateMember } = require('../public/js/validation');
const { problem, withoutMongoId } = require('./http');

function memberRouter(Member) {
  const router = express.Router();
  router.get('/members', async (_req, res) => res.json(await Member.find({}, withoutMongoId).sort({ _id: 1 }).lean()));
  async function save(req, res) {
    const result = validateMember(req.body);
    if (!result.valid) throw problem(422, 'Please check the entered details.', result.errors);
    const id = req.params.id;
    try {
      if (id) {
        const record = await Member.findOneAndUpdate({ id }, { $set: result.member }, {
          returnDocument: 'after', projection: withoutMongoId, runValidators: true
        }).lean();
        if (!record) throw problem(404, 'Member not found.');
        return res.json(record);
      }
      const record = { id: randomUUID(), ...result.member };
      await Member.create(record);
      res.status(201).json(record);
    } catch (error) {
      if (error.code === 11000) throw problem(409, 'This email address is already registered.');
      throw error;
    }
  }
  router.post('/members', save);
  router.put('/members/:id', save);
  return router;
}
module.exports = { memberRouter };
