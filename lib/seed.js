'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { connectDatabase } = require('./database');
const { validate } = require('./http');
const rules = require('../public/js/product-validation');

const root = path.join(__dirname, '..');

async function readRows(file, optional = false) {
  try {
    const rows = JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
    if (!Array.isArray(rows)) throw new TypeError(file + ' must contain an array.');
    return rows;
  } catch (error) {
    if (optional && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function insertNew(Model, rows, key) {
  if (!rows.length) return 0;
  const result = await Model.bulkWrite(rows.map(row => ({
    updateOne: { filter: { [key]: row[key] }, update: { $setOnInsert: row }, upsert: true }
  })));
  return result.upsertedCount;
}

async function seed(models) {
  const previousProducts = await readRows('data/products.json', true);
  const products = previousProducts.length ? previousProducts : await readRows('public/data/products.json');
  const count = await insertNew(models.Product, products.map(product => validate(rules.validate(product))), 'productId');
  const imported = models.Shopper.db.collection('app_migrations');
  if (!(await imported.findOne({ _id: 'shopper-seed' }))) {
    await insertNew(models.Shopper, await readRows('data/members.json', true), 'id');
    await imported.updateOne({ _id: 'shopper-seed' }, { $setOnInsert: { completedAt: new Date() } }, { upsert: true });
  }
  for (const [name, file] of Object.entries({
    Finalization: 'finalizations', Submission: 'submissions', Billing: 'orders', Return: 'returns'
  })) {
    await insertNew(models[name], await readRows('data/' + file + '.json', true), 'id');
  }
  return count;
}

async function main() {
  const { connection, models } = await connectDatabase();
  try { console.log('Catalog items imported: ' + await seed(models)); }
  finally { await connection.close(); }
}

if (require.main === module) {
  main().catch(error => {
    console.error('Catalog import failed:', error.name);
    process.exitCode = 1;
  });
}
module.exports = { seed };
