class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = status < 500;
  }
}

// Thrown by the HTTP client when another service cannot be reached.
class ServiceUnavailableError extends HttpError {
  constructor(serviceName, cause) {
    super(503, `${serviceName} unavailable`);
    this.expose = true;
    this.serviceName = serviceName;
    this.cause = cause;
  }
}

module.exports = { HttpError, ServiceUnavailableError };
