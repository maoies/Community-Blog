'use strict';
const { Schema } = require('mongoose');
const productRules = require('../public/js/product-validation');

const requiredText = { type: String, required: true };
const id = { ...requiredText, unique: true };
const requestId = { ...requiredText, unique: true };
const quantity = { type: Number, required: true, min: 1, max: 99, validate: Number.isInteger };
const productId = { ...requiredText, match: /^P\d{3}$/ };
const productFields = {
  productId, name: requiredText, description: requiredText,
  category: { ...requiredText, enum: productRules.categories },
  unitOfMeasure: { ...requiredText, enum: productRules.units },
  price: { type: Number, required: true, min: 0, max: 99999.99 }
};
const item = new Schema({
  ...productFields, quantity, lineSubtotal: { type: Number, required: true, min: 0 }
}, { _id: false });
const address = new Schema({
  line1: requiredText, line2: String, city: requiredText, region: requiredText,
  postalCode: requiredText, country: requiredText
}, { _id: false });
const payment = new Schema({
  method: requiredText, last4: { ...requiredText, match: /^\d{4}$/ }, expiration: requiredText
}, { _id: false });
const datedRecord = { id, requestId, schemaVersion: Number, createdAt: requiredText };
const returnFields = {
  ...datedRecord, orderId: { ...requiredText, index: true }, items: [item],
  document: Schema.Types.Mixed, reason: requiredText, condition: requiredText, notes: String,
  currency: requiredText, requestedAmount: Number, status: requiredText,
  revision: { type: Number, default: 0 }, updatedAt: String
};
const returnClaim = new Schema({
  ...returnFields, id: requiredText, requestId: requiredText, orderId: requiredText,
  initialDocument: Schema.Types.Mixed, deleted: Boolean
}, { _id: false });
const shippingFields = {
  id, cartId: { ...requiredText, index: true }, requestId,
  recipientName: { ...requiredText, minlength: 2, maxlength: 80 },
  deliveryEmail: { ...requiredText, maxlength: 254, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  deliveryMethod: { ...requiredText, enum: ['Digital delivery'] }, createdAt: requiredText
};

function createModels(connection) {
  const model = (name, fields, collection) => connection.model(name, new Schema(fields, {
    collection, versionKey: false, id: false
  }));
  const CartItem = model('CartItem', { cartId: requiredText, productId, quantity }, 'shopping_cart');
  CartItem.schema.index({ cartId: 1, productId: 1 }, { unique: true });
  const models = {
    Product: model('Product', { ...productFields, productId: { ...productId, unique: true } }, 'products'),
    CartItem,
    Shipping: model('Shipping', shippingFields, 'shipping'),
    Billing: model('Billing', {
      ...datedRecord, shippingId: { type: String, index: true }, cartId: String,
      document: Schema.Types.Mixed, fullName: requiredText, email: requiredText, address, payment,
      currency: requiredText, items: [item], subtotal: Number, shipping: Schema.Types.Mixed,
      total: Number, status: requiredText, returnRevision: { type: Number, default: 0 },
      returnClaims: { type: [returnClaim], select: false }
    }, 'billing'),
    Return: model('Return', returnFields, 'returns'),
    Shopper: model('Shopper', { id, fullName: requiredText, email: id, age: Number, address: requiredText, phone: String }, 'shopper'),
    Finalization: model('Finalization', {
      ...datedRecord, status: requiredText, options: Schema.Types.Mixed, selection: Schema.Types.Mixed
    }, 'finalizations'),
    Submission: model('Submission', {
      ...datedRecord, title: requiredText, author: requiredText, category: requiredText,
      summary: requiredText, content: requiredText, document: Schema.Types.Mixed,
      status: requiredText, reviewedAt: String
    }, 'submissions')
  };
  models.Billing.schema.index({ 'returnClaims.requestId': 1 }, { unique: true, sparse: true });
  models.Billing.schema.index({ 'returnClaims.id': 1 }, { unique: true, sparse: true });
  return models;
}

module.exports = { createModels };
