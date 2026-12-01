// Gives every request an ID (x-request-id), a child logger that includes it,
// and one "request completed" log line. The same ID is forwarded on every
// service-to-service call, so one Loki search follows the whole request.
const crypto = require('node:crypto');
const logger = require('./logger');

const VALID_ID = /^[\w.-]{1,100}$/;
const QUIET_PATHS = new Set(['/health', '/metrics']);

function requestContext(req, res, next) {
  const incoming = req.get('x-request-id');
  const id = incoming && VALID_ID.test(incoming)
    ? incoming
    : `req-${crypto.randomBytes(4).toString('hex')}`;

  req.id = id;
  req.log = logger.child({ reqId: id });
  res.set('x-request-id', id);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    if (QUIET_PATHS.has(req.path)) return;
    const durationMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
    const entry = { method: req.method, path: req.originalUrl, status: res.statusCode, durationMs };
    if (res.statusCode >= 500) req.log.error(entry, 'request completed');
    else req.log.info(entry, 'request completed');
  });
  next();
}

module.exports = { requestContext };
