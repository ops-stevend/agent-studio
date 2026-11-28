import pino, { type DestinationStream } from 'pino';

import type { ServerConfig } from './config.js';

const secretFields = [
  'authorization',
  'cookie',
  'password',
  'token',
  'apiKey',
  'api_key',
  'secret',
  'credentials',
];

export function createLogger(level: ServerConfig['LOG_LEVEL'], destination?: DestinationStream) {
  const options: pino.LoggerOptions = {
    level,
    redact: {
      paths: [
        ...secretFields,
        ...secretFields.map((field) => `*.${field}`),
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
      ],
      censor: '[REDACTED]',
    },
    serializers: {
      // URLs, headers and bodies may contain credentials; omit them from request logs.
      req: (request: { id: string; method: string }) => ({
        id: request.id,
        method: request.method,
      }),
    },
  };
  return destination ? pino(options, destination) : pino(options);
}
