const axios = require('axios');
const { HttpCommunication: KeepAliveHttpCommunication } = require('./base');

/**
 * HttpCommunication with the behaviour of the v0.0.x tags (v0.0.11 - v0.0.15).
 *
 * - A given `axiosConfig` REPLACES the wrapper defaults instead of being merged
 *   with them. With `axiosConfig`, axios' own validateStatus applies, so a
 *   non-2xx response rejects with an AxiosError (`err.response.status`).
 *   Without it, responses up to 504 become a QError.
 * - Requests go through the global axios instance.
 */
class HttpCommunication extends KeepAliveHttpCommunication {
  buildAxiosConfig(axiosConfig) {
    if (axiosConfig) {
      return axiosConfig;
    }
    return super.buildAxiosConfig(undefined);
  }

  buildAxiosClient() {
    return undefined;
  }

  sendRequest(req) {
    const { method, url, headers, data } = req;
    const finalReq = {
      method,
      url,
      ...this.axiosConfig,
      headers,
    };
    if ('data' in req) {
      finalReq.data = data;
    }
    return axios(finalReq);
  }
}

module.exports = HttpCommunication;
