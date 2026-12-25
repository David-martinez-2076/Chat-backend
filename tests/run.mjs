import { pathToFileURL } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(import.meta.filename);
const suiteFiles = ['logger.test.mjs', 'auth.test.mjs', 'messages.test.mjs', 'conversations.test.mjs'];
const suites = suiteFiles.map(f => pathToFileURL(path.join(__dirname, f)).href);

let allOk = true;

console.log('╔════════════════════════════════════════════════════════╗');
console.log('║  Backend route test suite                              ║');
console.log('║  Target: http://localhost:5000/api                     ║');
console.log('╚════════════════════════════════════════════════════════╝');

for (const suiteUrl of suites) {
  const mod = await import(suiteUrl);
  if (typeof mod.run === 'function') {
    const ok = await mod.run();
    allOk = allOk && ok;
  } else {
    console.log(`\n⚠️  ${suiteUrl} has no run() export`);
  }
}

console.log('══════════════════════════════════════════════════════════');
if (allOk) {
  console.log('✅ All backend test suites passed');
  process.exit(0);
} else {
  console.log('❌ One or more backend test suites failed');
  process.exit(1);
}
