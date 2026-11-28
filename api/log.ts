/**
 * Structured logger over `console.*`, the Workers-native log sink (Workers Logs, `wrangler tail`).
 * Every line is JSON `{ level, msg, ...fields }`.
 *
 * SECURITY: never pass tokens, cookies, secrets, or request bodies as fields.
 */

type Fields = Record<string, unknown>;

export const log = {
    /** Happy-path liveness. */
    info: (msg: string, fields?: Fields): void => console.log(JSON.stringify({ level: 'info', msg, ...fields })),
    /** Recoverable degradation: something failed and the request or room carried on. */
    warn: (msg: string, fields?: Fields): void => console.warn(JSON.stringify({ level: 'warn', msg, ...fields })),
    /** A handled failure worth investigating. */
    error: (msg: string, fields?: Fields): void => console.error(JSON.stringify({ level: 'error', msg, ...fields })),
};
