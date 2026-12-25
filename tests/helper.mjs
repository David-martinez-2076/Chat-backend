import assert from 'node:assert';

export const BASE = 'http://localhost:5000/api';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Make an authenticated (or unauthenticated) JSON request to the API.
 * Retries once on 429 (rate limited) after a short delay.
 */
export async function req(method, path, { token, body, rawHeaders } = {}) {
  const headers = { ...(rawHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  // Retry once on rate limit
  if (res.status === 429) {
    await sleep(1000);
    const res2 = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    let json2;
    try { json2 = await res2.json(); } catch { json2 = {}; }
    return { status: res2.status, json: json2, headers: res2.headers };
  }
  let json;
  try { json = await res.json(); } catch { json = {}; }
  return { status: res.status, json, headers: res.headers };
}

/**
 * Register a single test result.
 * @param {string} name
 * @param {() => Promise<{ok: boolean, detail?: string} | boolean>} fn
 * @param {object} state {pass, fail}
 */
export async function check(name, fn, state) {
  try {
    const result = await fn();
    const ok = result === true || (result && result.ok === true);
    const detail = typeof result === 'string' ? result : (result && result.detail) || '';
    if (ok) {
      state.pass++;
      console.log(`  ✅ ${name}`);
    } else {
      state.fail++;
      console.log(`  ❌ ${name} ${detail ? '— ' + detail : ''}`);
    }
  } catch (err) {
    state.fail++;
    console.log(`  ❌ ${name} — threw: ${err.message}`);
  }
}

/**
 * Helper to assert a status code inside a test function.
 */
export function expectStatus(status) {
  return ({ status: actual }) => ({
    ok: actual === status,
    detail: `expected ${status}, got ${actual}`
  });
}

/**
 * Login as admin and return the token (or null on failure).
 */
export async function loginAdmin() {
  const { status, json } = await req('POST', '/auth/login', {
    body: { email: 'admin@chat.com', password: 'admin123' }
  });
  if (status === 200 && json.token) return json.token;
  return null;
}
