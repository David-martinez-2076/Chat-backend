// Input sanitization utilities

const MAX_STRING_LENGTH = 20000;
// Fields that must be stored exactly as provided (never trimmed/truncated)
const RAW_FIELDS = new Set(['password', 'currentPassword', 'newPassword']);

/**
 * Sanitize string input.
 * Note: we intentionally do NOT HTML-encode characters like < and >.
 * Text is stored as-is and escaped by React when rendered. Encoding here
 * would double-escape messages (e.g. "2 < 3" would display as "2 &lt; 3").
 */
export const sanitizeString = (str) => {
  if (typeof str !== 'string') return '';

  return str
    // Remove null bytes and non-printable control chars (keep \n, \r, \t)
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_STRING_LENGTH);
};

/**
 * Sanitize object recursively.
 * - Strips dangerous keys ($ operators, dots, prototype pollution keys)
 *   to prevent NoSQL injection and prototype pollution.
 * - Leaves password fields untouched.
 */
export const sanitizeObject = (obj, depth = 0) => {
  if (depth > 10) return undefined;
  if (obj === null || obj === undefined) return obj;

  if (typeof obj === 'string') {
    return sanitizeString(obj);
  }

  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeObject(item, depth + 1));
  }

  if (typeof obj === 'object') {
    const sanitized = {};
    for (const key in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
      if (key.startsWith('$') || key.includes('.') ||
          key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      const value = obj[key];
      sanitized[key] = RAW_FIELDS.has(key) && typeof value === 'string'
        ? value
        : sanitizeObject(value, depth + 1);
    }
    return sanitized;
  }

  return obj;
};

/**
 * Middleware to sanitize request body
 */
export const sanitizeBody = (req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    // Don't sanitize file uploads or binary data
    if (!req.file && !req.files) {
      req.body = sanitizeObject(req.body);
    }
  }
  next();
};

/**
 * Validate and sanitize MongoDB ObjectId
 */
export const isValidObjectId = (id) => {
  if (!id || typeof id !== 'string') return false;
  return /^[0-9a-fA-F]{24}$/.test(id);
};

/**
 * Sanitize filename to prevent path traversal
 */
export const sanitizeFilename = (filename) => {
  if (typeof filename !== 'string') return 'file';

  return filename
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.\./g, '_')
    .substring(0, 255); // Limit length
};
