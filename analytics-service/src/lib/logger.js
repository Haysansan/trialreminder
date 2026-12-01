// JSON logger (pino). Promtail ships these lines to Loki.
// This folder (src/lib) is identical in all five services. Edit it in one
// service and copy it to the others.
const pino = require('pino');
const { name } = require('../../package.json');

const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  base: { service: name },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
  redact: ['password', '*.password', 'token', '*.token', 'headers.authorization'],
});

module.exports = logger;
