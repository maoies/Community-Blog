'use strict';
const mongoose = require('mongoose');
const { MongoServerError } = require('mongodb');
const { createModels } = require('../models');

const defaultUri = 'mongodb://127.0.0.1:27017/community_hub_l11';

async function migrateMembers(db) {
  const collections = await db.listCollections({ name: { $in: ['members', 'shopper'] } }, { nameOnly: true }).toArray();
  const names = new Set(collections.map(collection => collection.name));
  if (!names.has('members')) return;
  if (!names.has('shopper')) {
    try {
      await db.collection('members').rename('shopper');
      return;
    } catch (error) {
      if (!(error instanceof MongoServerError) || ![26, 48].includes(error.code)) throw error;
    }
  }
  // A database can contain both names if some rows were already moved. Existing
  // shopper records take precedence. Keep legacy data for recovery.
  const migrations = db.collection('app_migrations');
  const id = 'l12-shopper';
  if (await migrations.findOne({ _id: id })) return;
  const shopper = db.collection('shopper');
  for await (const { _id, ...record } of db.collection('members').find()) {
    try {
      await shopper.updateOne({ $or: [{ id: record.id }, { email: record.email }] },
        { $setOnInsert: record }, { upsert: true });
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
    }
  }
  await migrations.updateOne({ _id: id }, { $setOnInsert: { completedAt: new Date() } }, { upsert: true });
}

async function connectDatabase(uri = process.env.MONGODB_URI || defaultUri) {
  const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try {
    await migrateMembers(connection.db);
    const models = createModels(connection);
    await Promise.all(Object.values(models).map(model => model.init()));
    return { connection, models };
  } catch (error) {
    await connection.close();
    throw error;
  }
}

module.exports = { connectDatabase };
