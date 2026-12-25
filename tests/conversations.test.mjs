import { check, req, loginAdmin, expectStatus } from './helper.mjs';

const NONEXISTENT_ID = '000000000000000000000000';
const INVALID_ID = 'not-an-id';

export async function run() {
  const state = { pass: 0, fail: 0 };
  console.log('\n💬 Conversation route tests');
  console.log('────────────────────────────────────');

  const token = await loginAdmin();
  if (!token) {
    console.log('  ⚠️  Skipping authenticated conversation tests (admin login failed)');
    console.log(`   ${state.pass} passed, ${state.fail} failed\n`);
    return state.fail === 0;
  }

  await check('GET /conversations/my-conversations → 200', async () => {
    const { status } = await req('GET', '/conversations/my-conversations', { token });
    return { ok: status === 200, detail: `status=${status}` };
  }, state);

  await check('POST /conversations/get-or-create invalid id → 400', async () => {
    const { status } = await req('POST', '/conversations/get-or-create', {
      token,
      body: { targetUserId: INVALID_ID }
    });
    return expectStatus(400)({ status });
  }, state);

  await check(`POST /conversations/get-or-create nonexistent user → 404`, async () => {
    const { status } = await req('POST', '/conversations/get-or-create', {
      token,
      body: { targetUserId: NONEXISTENT_ID }
    });
    return expectStatus(404)({ status });
  }, state);

  await check(`PATCH /conversations/${INVALID_ID}/archive → 400`, async () => {
    const { status } = await req('PATCH', `/conversations/${INVALID_ID}/archive`, { token });
    return expectStatus(400)({ status });
  }, state);

  await check(`PATCH /conversations/${NONEXISTENT_ID}/archive → 4xx (not 500)`, async () => {
    const { status } = await req('PATCH', `/conversations/${NONEXISTENT_ID}/archive`, { token });
    return { ok: status >= 400 && status < 500, detail: `status=${status}` };
  }, state);

  console.log(`   ${state.pass} passed, ${state.fail} failed\n`);
  return state.fail === 0;
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const ok = await run();
  process.exit(ok ? 0 : 1);
}
