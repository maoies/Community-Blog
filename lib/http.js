'use strict';
const { randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const productPattern = /^P\d{3}$/;
const withoutMongoId = { _id: 0 };

function problem(status, message, errors) {
  return Object.assign(new Error(message), { status, errors });
}

function validate(result, message = 'Please check the highlighted fields.') {
  if (!result.valid) throw problem(422, message, result.errors);
  return result.document ?? result.product;
}

function validRequestId(requestId) {
  if (!uuidPattern.test(requestId || '')) throw problem(422, 'A valid requestId is required. Reload the page and try again.');
  return requestId;
}

function byRequest(Model, requestId) {
  return Model.findOne({ requestId }, withoutMongoId).lean();
}

function checkRetry(previous, input, field = 'document') {
  if (previous && !isDeepStrictEqual(previous[field], input)) {
    throw problem(409, 'This request ID was already used for different details. Start a new submission.');
  }
  return previous;
}

async function saveOnce(Model, record, data, field) {
  try {
    const { _id, ...saved } = (await Model.create(record)).toObject();
    return { status: 201, saved };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const saved = checkRetry(await byRequest(Model, record.requestId), data, field);
    if (!saved) throw error;
    return { status: 200, saved };
  }
}

function recordId(prefix) {
  return prefix + '-' + randomUUID().slice(0, 8).toUpperCase();
}

function missing(Allow) {
  return (_req, res) => res.set('Allow', Allow).status(405).json({ message: 'This HTTP method is not supported for this endpoint.' });
}

module.exports = { problem, validate, validRequestId, byRequest, checkRetry, saveOnce, recordId, uuidPattern, productPattern, withoutMongoId, missing };
