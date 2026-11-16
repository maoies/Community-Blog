'use strict';
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { connectDatabase } = require('../../lib/database');
const { seed } = require('../../lib/seed');
const { createServer } = require('../../server');

async function databaseFixture(t) {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/community_hub_l11';
  const db = new URL(uri);
  db.pathname = '/community_hub_test_' + randomUUID().replaceAll('-', '');
  const { connection, models } = await connectDatabase(db.href);
  t.after(async () => {
    try { await connection.dropDatabase(); }
    finally { await connection.close(); }
  });
  await seed(models);
  return models;
}

async function apiFixture(t) {
  const models = await databaseFixture(t);
  let server, base;
  async function stop() {
    if (!server?.listening) return;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  async function start() {
    server = createServer({ models });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  await start();
  t.after(stop);
  return {
    models, base,
    async restart() { await stop(); await start(); },
    send(method, route, data, headers = {}) {
      return fetch(base + route, {
        method, headers: { 'Content-Type': 'application/json', ...headers },
        ...(data === undefined ? {} : { body: typeof data === 'string' ? data : JSON.stringify(data) })
      });
    }
  };
}
module.exports = { apiFixture, databaseFixture };
