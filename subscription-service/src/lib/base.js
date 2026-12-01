// Common Express setup: JSON body, request ID, metrics, /health, /metrics,
// 404 and error handling. Services add their own routes in between.
const express = require('express');
const logger = require('./logger');
const metrics = require('./metrics');
const { requestContext } = require('./requestContext');

// Failure demo: INJECT_DELAY_MS slows every API response (not /health or /metrics).
function injectDelay(req, res, next) {
  const ms = Number(process.env.INJECT_DELAY_MS || 0);
  if (!ms || req.path === '/health' || req.path === '/metrics') return next();
  return setTimeout(next, ms);
}

function createBaseApp({ health } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use(metrics.middleware);
  app.use(injectDelay);
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', async (req, res) => {
    try {
      if (health) await health();
      res.json({ status: 'ok' });
    } catch (err) {
      req.log.error({ err: err.code || err.message }, 'health check failed');
      res.status(503).json({ status: 'error' });
    }
  });
  app.get('/metrics', metrics.handler);
  return app;
}

function finishApp(app) {
  app.use((req, res) => res.status(404).json({ error: 'not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) (req.log || logger).error({ err }, err.message);
    res.status(status).json({ error: err.expose ? err.message : 'internal error' });
  });
  return app;
}

module.exports = { createBaseApp, finishApp };
