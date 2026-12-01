// Prometheus metrics (prom-client): request count and duration histogram,
// plus Node.js process metrics. Exposed on GET /metrics.
const client = require('prom-client');

const register = new client.Registry();
client.collectDefaultMetrics({ register });

const labelNames = ['method', 'route', 'status_code'];

const httpRequests = new client.Counter({
  name: 'http_requests_total',
  help: 'Number of HTTP requests',
  labelNames,
  registers: [register],
});

const httpDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames,
  buckets: [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [register],
});

function middleware(req, res, next) {
  if (req.path === '/metrics') return next();
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    // Use the route pattern (/users/:id), not the raw URL, to keep labels few.
    const route = req.route ? `${req.baseUrl || ''}${req.route.path}` : 'unmatched';
    const labels = { method: req.method, route, status_code: String(res.statusCode) };
    end(labels);
    httpRequests.inc(labels);
  });
  next();
}

async function handler(req, res) {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
}

module.exports = { middleware, handler, register };
