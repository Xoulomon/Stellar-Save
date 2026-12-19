/**
 * Thin re-export of the canonical structured logger.
 *
 * The single logging implementation lives in `../lib/logger`; this module is
 * kept so existing `import { logger } from './utils/logger'` call sites keep
 * working without change.
 *
 * Usage:
 *   import { logger } from './utils/logger';
 *   logger.info('server started', { port: 3000 });
 */

export {
  logger,
  logger as default,
  type LogEntry,
  type LogFields,
  type LogLevel,
} from '../lib/logger';
