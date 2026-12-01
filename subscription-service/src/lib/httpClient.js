// Plain HTTP calls to other services: 2-second timeout and one retry.
// Network errors, timeouts and 5xx responses count as failures; after the
// retry the caller gets a ServiceUnavailableError and decides the fallback.
const logger = require('./logger');
const { ServiceUnavailableError } = require('./errors');

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function createClient({ name, baseUrl, timeoutMs = 2000, retries = 1, fetchImpl = fetch }) {
  async function request(method, path, { body, headers = {}, req } = {}) {
    const log = req?.log || logger;
    const allHeaders = { accept: 'application/json', ...headers };
    if (req?.id) allHeaders['x-request-id'] = req.id;
    if (body !== undefined) allHeaders['content-type'] = 'application/json';

    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const res = await fetchImpl(`${baseUrl}${path}`, {
          method,
          headers: allHeaders,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await res.text();
        if (res.status < 500) return { status: res.status, data: text ? parse(text) : null };
        lastError = new Error(`${name} responded ${res.status}`);
      } catch (err) {
        lastError = err.name === 'TimeoutError' ? new Error(`timeout after ${timeoutMs} ms`) : err;
      }
      const label = attempt === 0 ? 'call failed' : `retry ${attempt}/${retries} failed`;
      log.warn({ target: name, method, path, err: lastError.cause?.code || lastError.message }, `${name} ${label}`);
    }
    throw new ServiceUnavailableError(name, lastError);
  }

  return {
    request,
    get: (path, options) => request('GET', path, options),
    post: (path, body, options) => request('POST', path, { ...options, body }),
  };
}

module.exports = { createClient };
