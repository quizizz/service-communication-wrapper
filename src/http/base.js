const axios = require('axios');
const { performance } = require('perf_hooks');
const crypto = require('crypto');
const QError = require('../helpers/error');

const DEFAULT_CIRCUIT_BREAKER_OPTIONS = {
  timeout: 5000, // Set a timeout for requests
  resetTimeout: 10000, // Time in milliseconds to wait before attempting to close the circuit
  errorThresholdPercentage: 90, // Percentage of failed requests before opening the circuit
};

/**
 * Thrown by the default circuit breaker fallback while the circuit is open.
 */
class CircuitOpenError extends Error {
  constructor({ method, route, request, headers }) {
    super('circuit open');
    this.method = method;
    this.route = route;
    this.request = request;
    this.headers = headers;
  }
}

async function CircuitBreakerDefaultFallbackFunction(req, error) {
  if (error && error.message === 'Breaker is open') {
    throw new CircuitOpenError(req);
  }
  throw error;
}

function wrapperDefaultAxiosConfig() {
  return {
    headers: {
      'Content-Type': 'application/json',
    },
    responseType: 'json', // default
    validateStatus: function (status) {
      return status <= 504;
    },
  };
}

/**
 * HttpCommunication with its own axios instance (the behaviour of the
 * feat/keepalive-experimental-1.x branches and v0.0.23).
 *
 * - When `axiosConfig` is given it is merged over axios' defaults and the
 *   wrapper defaults (validateStatus <= 504, JSON), so non-2xx responses up to
 *   504 become a QError (or go to `errorHandler`).
 * - Requests go through `this.axiosClient`, so agents (keep-alive), timeouts
 *   and interceptors set on it apply to every call.
 * - The opossum circuit breaker is opt-in: pass `circuitBreakerConfig`
 *   (without `disable: true`) to enable it.
 */
class HttpCommunication {
  constructor({ name, axiosConfig, contextStorage, errorHandler, circuitBreakerConfig } = {}) {
    this.name = name;
    this.axiosConfig = this.buildAxiosConfig(axiosConfig);
    this.axiosClient = this.buildAxiosClient(this.axiosConfig);
    this.errorHandler = errorHandler;
    this.contextStorage = contextStorage;
    this.circuitBreaker = undefined;
    this.metrics = undefined;

    if (circuitBreakerConfig && !circuitBreakerConfig.disable) {
      this.setupCircuitBreaker(circuitBreakerConfig);
    }
  }

  buildAxiosConfig(axiosConfig) {
    const defaults = wrapperDefaultAxiosConfig();
    if (!axiosConfig) {
      return defaults;
    }
    return {
      ...axios.defaults,
      ...defaults,
      ...axiosConfig,
    };
  }

  buildAxiosClient(config) {
    return new axios.Axios(config);
  }

  setupCircuitBreaker(circuitBreakerConfig) {
    // Loaded lazily so that services which never enable the breaker never load opossum.
    const CircuitBreaker = require('opossum');
    this.circuitBreaker = new CircuitBreaker(this.makeRequest.bind(this), {
      ...DEFAULT_CIRCUIT_BREAKER_OPTIONS,
      ...circuitBreakerConfig.options,
    });
    this.circuitBreaker.fallback(circuitBreakerConfig.fallbackFunction || CircuitBreakerDefaultFallbackFunction);
    if (circuitBreakerConfig.metricsRegistry) {
      const PrometheusMetrics = require('opossum-prometheus');
      this.metrics = new PrometheusMetrics({
        circuits: [this.circuitBreaker],
        registry: circuitBreakerConfig.metricsRegistry,
      });
    }
  }

  static getRequestContext(req, customContextValue) {
    const start = performance.now();
    return {
      traceId: req.get('x-q-traceid') ? req.get('x-q-traceid') : HttpCommunication.generateHexString(16),
      spanId: HttpCommunication.generateHexString(8),
      userId: (req.user && req.user.id)
        ? String(req.user.id)
        : req.get('x-q-userid'),
      ab: req.get('x-q-ab-route'),
      debug: req.get('x-q-debug'),
      requestContextToken: req.get('x-q-request-context-token'),
      reqStartTime: start,
      path: req && req.route ? req.route.path : undefined,
      ...customContextValue,
    };
  }

  static generateHexString(size) {
    return crypto.randomBytes(size).toString('hex');
  }

  handleError(params, response) {
    if (this.errorHandler) {
      this.errorHandler(params, response);
      return;
    }

    const { method, route, request } = params;
    if (response.status >= 400) {
      if (response.data) {
        const { error, errorType = 'server.UKW' } = response.data;
        throw new QError(error, errorType, {
          service: this.name,
          data: response.data,
          status: response.status,
          request,
          method,
          route,
          type: errorType,
        });
      }
      throw new QError('Unknown internal service error', `${this.name}_internal_service.UNKOWN_ERROR`, {
        service: this.name,
        request,
        data: response.data,
        status: response.status,
        text: response.statusText,
        method,
        route,
      });
    }
  }

  createRequestURL(url, query = {}) {
    const searchParams = new URLSearchParams(query);
    const finalURL = new URL(url);
    finalURL.search = searchParams.toString();
    return finalURL.toString();
  }

  populateHeadersFromContext(ctx) {
    const customHeaders = {
      'X-Q-TRACEID': (ctx && ctx.traceId) ? ctx.traceId : HttpCommunication.generateHexString(32),
    };
    if (ctx) {
      if (ctx.userId) customHeaders['X-Q-USERID'] = ctx.userId;
      if (ctx.ab) customHeaders['X-Q-AB-ROUTE'] = ctx.ab;
      if (ctx.debug) customHeaders['X-Q-DEBUG'] = ctx.debug;
      if (ctx.requestContextToken) customHeaders['X-Q-REQUEST-CONTEXT-TOKEN'] = ctx.requestContextToken;
    }
    return customHeaders;
  }

  /**
   * Sends the prepared request. Overridden by the legacy (v0.0.x) class.
   */
  sendRequest(req) {
    return this.axiosClient.request(req);
  }

  async makeRequest(params) {
    const { route, method, request, headers = {} } = params;
    const requestURL = this.createRequestURL(route, request ? request.query : undefined);
    const requestContext = this.contextStorage ? this.contextStorage.getStore() : null;
    let finalHeaders = {};

    // Headers (including the per-call ones) are only sent when there is a request context.
    // This matches every earlier release.
    if (requestContext) {
      finalHeaders = {
        ...this.axiosConfig.headers,
        ...this.populateHeadersFromContext(requestContext),
        ...headers,
      };
    }

    const req = {
      method,
      url: requestURL,
      headers: finalHeaders,
    };
    if (request && request.body) {
      req.data = request.body;
    }

    const response = await this.sendRequest(req);
    this.handleError(params, response);
    return response.data;
  }

  executeHTTPRequest(method, route, request, headers) {
    const params = { method, route, request, headers };
    if (this.circuitBreaker) {
      return this.circuitBreaker.fire(params);
    }
    return this.makeRequest(params);
  }

  async post(route, request, headers = {}) {
    return this.executeHTTPRequest('post', route, request, headers);
  }

  async put(route, request, headers = {}) {
    return this.executeHTTPRequest('put', route, request, headers);
  }

  async patch(route, request, headers = {}) {
    return this.executeHTTPRequest('patch', route, request, headers);
  }

  async delete(route, request, headers = {}) {
    return this.executeHTTPRequest('delete', route, request, headers);
  }

  async get(route, request = {}, headers = {}) {
    return this.executeHTTPRequest('get', route, request, headers);
  }
}

module.exports = {
  HttpCommunication,
  CircuitOpenError,
  CircuitBreakerDefaultFallbackFunction,
  DEFAULT_CIRCUIT_BREAKER_OPTIONS,
};
