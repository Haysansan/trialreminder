// JWT checks. The User Service signs tokens at login; every other service
// verifies the signature locally with the shared JWT_SECRET, so there is no
// extra call to the User Service on each request.
const jwt = require('jsonwebtoken');
const { HttpError } = require('./errors');

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error('JWT_SECRET is not set');
  return value;
}

function signUserToken(user) {
  return jwt.sign({ email: user.email }, secret(), {
    algorithm: 'HS256',
    subject: String(user.id),
    expiresIn: '1h',
  });
}

// Short-lived token one service uses to call another (role "service").
function signServiceToken(serviceName) {
  return jwt.sign({ role: 'service' }, secret(), {
    algorithm: 'HS256',
    subject: serviceName,
    expiresIn: '5m',
  });
}

function requireAuth(req, res, next) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(new HttpError(401, 'missing token'));
  try {
    const payload = jwt.verify(token, secret(), { algorithms: ['HS256'] });
    req.user = { id: payload.sub, email: payload.email, role: payload.role || 'user' };
    req.token = token;
    return next();
  } catch {
    return next(new HttpError(401, 'invalid token'));
  }
}

function requireService(req, res, next) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (req.user.role !== 'service') return next(new HttpError(403, 'forbidden'));
    return next();
  });
}

module.exports = { signUserToken, signServiceToken, requireAuth, requireService };
