import { check, req, loginAdmin, expectStatus } from './helper.mjs';

const NONEXISTENT_ID = '000000000000000000000000';
const INVALID_ID = 'not-an-id';

export async function run() {
  const state = { pass: 0, fail: 0 };
  console.log('\n💬 Message route tests');
  console.log('────────────────────────────────────');

  const token = await loginAdmin();
  if (!token) {
    console.log('  ⚠️  Skipping message tests (admin login failed)');
    console.log(`   ${state.pass} passed, ${state.fail} failed\n`);
    return state.fail === 0;
  }

  await check(`GET /messages/${INVALID_ID} → 400 (invalid ObjectId)`, async () => {
    const { status } = await req('GET', `/messages/${INVALID_ID}`, { token });
    return expectStatus(400)({ status });
  }, state);

  await check(`GET /messages/${NONEXISTENT_ID} → 404 (not found)`, async () => {
    const { status } = await req('GET', `/messages/${NONEXISTENT_ID}`, { token });
    return expectStatus(404)({ status });
  }, state);

  await check('POST /messages invalid conversationId → 400', async () => {
    const { status } = await req('POST', '/messages', {
      token,
      body: { conversationId: INVALID_ID, content: 'hello' }
    });
    return expectStatus(400)({ status });
  }, state);

  await check(`POST /messages/${NONEXISTENT_ID}/delivered → 404`, async () => {
    const { status } = await req('POST', `/messages/${NONEXISTENT_ID}/delivered`, { token });
    return expectStatus(404)({ status });
  }, state);

  await check(`POST /messages/${NONEXISTENT_ID}/seen → 404`, async () => {
    const { status } = await req('POST', `/messages/${NONEXISTENT_ID}/seen`, { token });
    return expectStatus(404)({ status });
  }, state);

  await check(`PATCH /messages/${INVALID_ID} → 400 (invalid message id)`, async () => {
    const { status } = await req('PATCH', `/messages/${INVALID_ID}`, {
      token,
      body: { content: 'edited' }
    });
    return expectStatus(400)({ status });
  }, state);

  await check(`DELETE /messages/${INVALID_ID} → 400 (invalid message id)`, async () => {
    const { status } = await req('DELETE', `/messages/${INVALID_ID}`, { token });
    return expectStatus(400)({ status });
  }, state);

  console.log(`   ${state.pass} passed, ${state.fail} failed\n`);
  return state.fail === 0;
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const ok = await run();
  process.exit(ok ? 0 : 1);
}
