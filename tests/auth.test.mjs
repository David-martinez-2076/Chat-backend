import { check, BASE, req, loginAdmin, expectStatus } from './helper.mjs';

export async function run() {
  const state = { pass: 0, fail: 0 };
  console.log('\n🔐 Auth route tests');
  console.log('────────────────────────────────────');

  await check('GET /health → 200 + mongo connected', async () => {
    const { status, json } = await req('GET', '/health');
    return {
      ok: status === 200 && json.mongodb && json.mongodb.connected === true,
      detail: `status=${status} connected=${json.mongodb && json.mongodb.connected}`
    };
  }, state);

  await check('POST /auth/login valid → 200 + token', async () => {
    const { status, json } = await req('POST', '/auth/login', {
      body: { email: 'admin@chat.com', password: 'admin123' }
    });
    return {
      ok: status === 200 && !!json.token && json.password === undefined,
      detail: `status=${status} token=${!!json.token}`
    };
  }, state);

  await check('POST /auth/login wrong password → 401', async () => {
    const { status } = await req('POST', '/auth/login', {
      body: { email: 'admin@chat.com', password: 'wrongpassword' }
    });
    return expectStatus(401)({ status });
  }, state);

  await check('POST /auth/verify-email empty body → 400', async () => {
    const { status } = await req('POST', '/auth/verify-email', { body: {} });
    return expectStatus(400)({ status });
  }, state);

  await check('GET /users/me without token → 401', async () => {
    const { status } = await req('GET', '/users/me');
    return expectStatus(401)({ status });
  }, state);

  await check('GET /users/me invalid token → 401', async () => {
    const { status } = await req('GET', '/users/me', { token: 'invalid.token.here' });
    return expectStatus(401)({ status });
  }, state);

  const token = await loginAdmin();
  if (token) {
    await check('GET /users/me valid token → 200 + no password', async () => {
      const { status, json } = await req('GET', '/users/me', { token });
      return {
        ok: status === 200 && json.password === undefined && !!json._id,
        detail: `status=${status} noPassword=${json.password === undefined}`
      };
    }, state);

    await check('POST /auth/logout → 2xx', async () => {
      const { status } = await req('POST', '/auth/logout', { token });
      return { ok: status >= 200 && status < 300, detail: `status=${status}` };
    }, state);
  } else {
    console.log('  ⚠️  Skipping authenticated auth tests (admin login failed)');
  }

  console.log(`   ${state.pass} passed, ${state.fail} failed\n`);
  return state.fail === 0;
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const ok = await run();
  process.exit(ok ? 0 : 1);
}
