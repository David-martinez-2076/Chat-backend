import assert from 'node:assert';
import { pathToFileURL } from 'node:url';
import { debug, info, warn, error } from '../utils/logger.js';

const origLog = console.log;
const origError = console.error;

function check(name, fn) {
  try {
    fn();
    return { ok: true };
  } catch (e) {
    return { ok: false, detail: e.message };
  }
}

export async function run() {
  const state = { pass: 0, fail: 0 };
  origLog('\n📝 Logger tests');
  origLog('────────────────────────────────────');

  let logs = [];
  let errors = [];
  console.log = (...args) => logs.push(args.join(' '));
  console.error = (...args) => errors.push(args.join(' '));

  const reset = () => { logs = []; errors = []; };

  reset();
  info('test info message', { key: 'value' });
  const r1 = check('info writes to stdout', () => {
    assert.ok(logs.some(l => l.includes('test info message')));
    assert.ok(logs.some(l => l.includes('INFO')));
  });
  if (r1.ok) { state.pass++; origLog(`  ✅ info writes to stdout`); }
  else { state.fail++; origError(`  ❌ info writes to stdout — ${r1.detail}`); }

  reset();
  error('test error message', { key: 'value' });
  const r2 = check('error writes to stderr', () => {
    assert.ok(errors.some(l => l.includes('test error message')));
    assert.ok(errors.some(l => l.includes('ERROR')));
  });
  if (r2.ok) { state.pass++; origLog(`  ✅ error writes to stderr`); }
  else { state.fail++; origError(`  ❌ error writes to stderr — ${r2.detail}`); }

  reset();
  warn('test warn message');
  const r3 = check('warn writes to stdout', () => {
    assert.ok(logs.some(l => l.includes('WARN')));
  });
  if (r3.ok) { state.pass++; origLog(`  ✅ warn writes to stdout`); }
  else { state.fail++; origError(`  ❌ warn writes to stdout — ${r3.detail}`); }

  const prevFormat = process.env.LOG_FORMAT;
  const prevLevel = process.env.LOG_LEVEL;
  process.env.LOG_FORMAT = 'json';
  process.env.LOG_LEVEL = 'debug';
  reset();
  debug('json debug test');
  const r4 = check('JSON format outputs level field', () => {
    assert.ok(logs.some(l => {
      try { return JSON.parse(l).level === 'debug'; } catch { return false; }
    }));
  });
  if (r4.ok) { state.pass++; origLog(`  ✅ JSON format outputs level field`); }
  else { state.fail++; origError(`  ❌ JSON format — ${r4.detail}`); }
  process.env.LOG_FORMAT = prevFormat;
  process.env.LOG_LEVEL = prevLevel;

  process.env.LOG_LEVEL = 'info';
  reset();
  debug('should be hidden');
  const r5 = check('debug hidden at info level', () => {
    assert.ok(!logs.some(l => l.includes('should be hidden')));
  });
  if (r5.ok) { state.pass++; origLog(`  ✅ debug hidden at info level`); }
  else { state.fail++; origError(`  ❌ debug hidden — ${r5.detail}`); }
  process.env.LOG_LEVEL = prevLevel;

  // Restore console
  console.log = origLog;
  console.error = origError;

  origLog(`   ${state.pass} passed, ${state.fail} failed\n`);
  return state.fail === 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ok = await run();
  process.exit(ok ? 0 : 1);
}
