'use strict';
const mongoose = require('mongoose');
const { createModels } = require('../models');

const defaultUri = 'mongodb://127.0.0.1:27017/community_hub_l11';

async function connectDatabase(uri = process.env.MONGODB_URI || defaultUri) {
  const connection = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try {
    const models = createModels(connection);
    await Promise.all(Object.values(models).map(model => model.init()));
    return { connection, models };
  } catch (error) {
    await connection.close();
    throw error;
  }
}

module.exports = { connectDatabase };
