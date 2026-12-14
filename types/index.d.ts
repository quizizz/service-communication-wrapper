export * from './common';
import { LegacyHttpCommunication } from './common';

/** Plain entry: HttpCommunication keeps the v0.0.11 - v0.0.15 behaviour. */
export declare class HttpCommunication extends LegacyHttpCommunication {}
