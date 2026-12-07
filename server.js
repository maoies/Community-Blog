'use strict';
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { connectDatabase } = require('./lib/database');
const { productRouter } = require('./lib/product-api');
const { cartRouter } = require('./lib/cart-api');
const { checkoutRouter, submissionRouter } = require('./lib/workflow-api');
const { finalizationRouter } = require('./lib/finalization-api');
const { memberRouter } = require('./lib/member-api');

function createServer({ models, logOperation }) {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  if (logOperation) app.use('/api', (req, res, next) => {
    // Only log known API paths and record identifiers, without body or query data.
    const fields = /^\/(members|shopper|products|cart|shipping|billing|orders|returns)(?:\/[A-Za-z0-9-]+){0,4}$/.exec(req.path);
    if (fields) {
      const apiPath = req.path;
      res.once('finish', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return;
        const collection = { members: 'shopper', cart: 'shopping_cart', orders: 'billing' }[fields[1]] || fields[1];
        const createdId = res.get('Location')?.split('/').at(-1);
        const record = createdId ? ' | id ' + createdId : '';
        logOperation(`[MongoDB] ${collection} | ${req.method} /api${apiPath} | HTTP ${res.statusCode}${record}`);
      });
    }
    next();
  });
  app.use('/api', express.json({ limit: '64kb' }));
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
      if (!req.is('application/json')) return res.status(415).json({ message: 'Send application/json.' });
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ message: 'Send a valid JSON object.' });
      }
    }
    next();
  });

  app.use('/api', productRouter(models.Product), cartRouter(models), checkoutRouter(models),
    finalizationRouter(models), submissionRouter(models.Submission), memberRouter(models.Shopper));
  app.use('/api', (_req, res) => res.status(404).json({ message: 'Endpoint not found.' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use((_req, res) => res.status(404).send('Page not found.'));
  app.use((error, _req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error('Request failed:', error.name);
    const message = error.type === 'entity.parse.failed' ? 'Send a valid JSON document.' :
      status < 500 ? error.message : 'The request could not be completed. Please try again.';
    res.status(status).json({ message, ...(error.errors && status < 500 ? { errors: error.errors } : {}) });
  });

  return http.createServer(app);
}

async function start() {
  const { connection, models } = await connectDatabase();
  const server = createServer({ models, logOperation: console.log });
  const port = Number(process.env.PORT || 3000);
  console.log('MongoDB connected: ' + connection.name);
  server.on('error', async error => {
    console.error('Server could not start:', error.code || error.name);
    await connection.close();
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => console.log('Server listening at http://localhost:' + server.address().port));
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      const timeout = setTimeout(() => server.closeAllConnections(), 3000);
      timeout.unref();
      server.close(() => {
        clearTimeout(timeout);
        connection.close().catch(error => {
          console.error('Database could not close:', error.name);
          process.exitCode = 1;
        });
      });
    });
  }
}

if (require.main === module) {
  start().catch(error => {
    console.error('MongoDB connection or setup failed:', error.name);
    process.exitCode = 1;
  });
}

module.exports = { createServer };
