/**
 * Minimal structured logger for the chat backend.
 *
 * Usage:
 *   import { info, warn, error, debug } from '../utils/logger.js';
 *   info('User connected', { userId: socket.userId });
 *   error('Failed to send message', err);
 *
 * Behavior:
 *   - debug: only printed when NODE_ENV === 'development'
 *   - info/warn/error: always printed (error goes to stderr)
 *   - JSON output when LOG_FORMAT=json (useful for log collectors)
 *   - Safe to call before/after DB connection (no external deps)
 */

const LOG_LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
const IS_DEV = process.env.NODE_ENV === 'development';

function getCurrentLevel() {
  return LOG_LEVELS[(process.env.LOG_LEVEL || 'info').toLowerCase()] ?? LOG_LEVELS.info;
}

function isJson() {
  return process.env.LOG_FORMAT === 'json';
}

function pad(num) {
  return String(num).padStart(2, '0');
}

function timestamp() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ` +
    `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function levelColor(level) {
  const colors = {
    debug: '\x1b[90m', // gray
    info: '\x1b[36m',  // cyan
    warn: '\x1b[33m',  // yellow
    error: '\x1b[31m'  // red
  };
  const reset = '\x1b[0m';
  return IS_DEV ? `${colors[level] || ''}[${level.toUpperCase()}]${reset}` : `[${level.toUpperCase()}]`;
}

function formatMessage(level, message, meta) {
  if (isJson()) {
    return JSON.stringify({
      level,
      message,
      timestamp: new Date().toISOString(),
      ...(meta && Object.keys(meta).length ? { meta } : {})
    });
  }
  const parts = [`${timestamp()} ${levelColor(level)}`, message];
  if (meta && Object.keys(meta).length) {
    parts.push(JSON.stringify(meta));
  }
  return parts.join(' ');
}

function log(level, message, meta = {}) {
  if (LOG_LEVELS[level] < getCurrentLevel()) return;
  const out = formatMessage(level, message, meta);
  const stream = level === 'error' ? console.error : console.log;
  stream(out);
}

export const debug = (message, meta) => log('debug', message, meta);
export const info = (message, meta) => log('info', message, meta);
export const warn = (message, meta) => log('warn', message, meta);
export const error = (message, meta) => log('error', message, meta);

export default { debug, info, warn, error };
