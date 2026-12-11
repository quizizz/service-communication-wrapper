import { Axios, AxiosRequestConfig, AxiosResponse } from 'axios';

export type HttpMethod = 'post' | 'get' | 'delete' | 'patch' | 'put';

export type RequestErrorHandler = (params: any, response: AxiosResponse | any) => void;

/** The request argument of get/post/put/patch/delete. */
export interface HTTPRequest extends Record<string, any> {
  body?: any;
  query?: string | Record<string, any> | string[][] | URLSearchParams;
}

export interface CircuitBreakerRequest {
  method: HttpMethod;
  route: string;
  request?: HTTPRequest;
  headers?: Record<string, any>;
}

export type CircuitBreakerFallbackMethod = (request: CircuitBreakerRequest, error?: Error) => any;

export interface CircuitBreakerConfig {
  /** opossum options; defaults: timeout 5000, resetTimeout 10000, errorThresholdPercentage 90 */
  options?: Record<string, any>;
  disable?: boolean;
  /** a prom-client Registry; enables opossum-prometheus metrics */
  metricsRegistry?: any;
  fallbackFunction?: CircuitBreakerFallbackMethod;
}

/**
 * axios request config. Plain objects are accepted too, so that services whose
 * own axios version differs (e.g. a root axios 0.27 AxiosRequestConfig) still compile.
 */
export type HTTPCommunicationAxiosConfig = AxiosRequestConfig | Record<string, any>;

export interface HTTPCommunicationConfig {
  name: string;
  axiosConfig?: HTTPCommunicationAxiosConfig;
  /** an AsyncLocalStorage (or anything with getStore()) holding the request context */
  contextStorage?: any;
  errorHandler?: RequestErrorHandler;
  /** opt-in: the circuit breaker is enabled only when this is given without `disable: true` */
  circuitBreakerConfig?: CircuitBreakerConfig;
}

export interface RequestContextSource {
  user?: { id?: string | number };
  get(key: string): any;
  route?: { path?: string };
}

export declare class CircuitOpenError extends Error {
  method: HttpMethod;
  route: string;
  request?: HTTPRequest;
  headers?: Record<string, any>;
  constructor(args: CircuitBreakerRequest);
}

export declare const CircuitBreakerDefaultFallbackFunction: CircuitBreakerFallbackMethod;

export declare class QError extends Error {
  type: string;
  cause: any;
  constructor(message: string, type?: string, cause?: any);
}

export declare class BaseHttpCommunication {
  name: string;
  axiosConfig: AxiosRequestConfig;
  contextStorage?: any;
  errorHandler?: RequestErrorHandler;
  metrics?: any;

  /**
   * HttpCommunication to communicate with another service
   */
  constructor(config: HTTPCommunicationConfig);

  /**
   * Builds the context object from an express request (trace id, user id, ab route,
   * debug, request context token, start time, route path) plus any custom values.
   */
  // The declared shape is the one v0.0.15 declared (debug and requestContextToken are
  // returned too but not declared, so stores typed with their own `debug` still compile).
  static getRequestContext(req: RequestContextSource | any, customContextValue?: Record<string, unknown>): {
    traceId: string;
    spanId: string;
    userId: string;
    ab: string;
    reqStartTime: number;
    path: string;
  };

  static generateHexString(size: number): string;

  createRequestURL(url: string, query?: HTTPRequest['query']): string;

  populateHeadersFromContext(ctx?: {
    traceId?: string;
    userId?: string;
    ab?: string;
    debug?: any;
    requestContextToken?: string;
  }): Record<string, any>;

  get<T = any>(route: string, request?: HTTPRequest, headers?: Record<string, any>): Promise<T>;
  post<T = any>(route: string, request?: HTTPRequest, headers?: Record<string, any>): Promise<T>;
  put<T = any>(route: string, request?: HTTPRequest, headers?: Record<string, any>): Promise<T>;
  patch<T = any>(route: string, request?: HTTPRequest, headers?: Record<string, any>): Promise<T>;
  delete<T = any>(route: string, request?: HTTPRequest, headers?: Record<string, any>): Promise<T>;
  executeHTTPRequest(method: HttpMethod, route: string, request?: HTTPRequest, headers?: Record<string, any>): Promise<any>;
}

/**
 * v0.0.11 - v0.0.15 behaviour: `axiosConfig` replaces the wrapper defaults and
 * requests use the global axios instance.
 */
export declare class LegacyHttpCommunication extends BaseHttpCommunication {}

/**
 * feat/keepalive-experimental-1.x / v0.0.23 behaviour: `axiosConfig` is merged
 * with the defaults and requests use `axiosClient`.
 */
export declare class KeepAliveHttpCommunication extends BaseHttpCommunication {
  axiosClient: Axios;
}
