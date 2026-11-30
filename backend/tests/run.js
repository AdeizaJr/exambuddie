// Runs every test file, one at a time because they share the local database.
// npm test                  all of them
// npm test -- challenge     only files whose name contains "challenge"
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const TIMEOUT_MS = 5 * 60 * 1000;
const filter = process.argv[2] || '';
const all = fs
  .readdirSync(__dirname)
  .filter((f) => f.endsWith('.test.js'))
  .sort();

function run(file, args = []) {
  const label = [file.replace('.test.js', ''), ...args].join(' ');
  const r = spawnSync(process.execPath, [path.join(__dirname, file), ...args], {
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    maxBuffer: 50 * 1024 * 1024,
  });
  const passed = r.status === 0;
  const lines = (r.stdout || '').trim().split('\n');
  console.log(
    `${passed ? '✅' : '❌'} ${label}: ${passed ? lines[lines.length - 1] : `failed (exit ${r.status ?? r.signal})`}`
  );
  if (!passed) console.log(`${r.stdout || ''}\n${(r.stderr || '').slice(-3000)}`);
  return passed;
}

// Always first. If the safety check is broken, nothing else runs.
if (!run('safety.test.js')) {
  console.log('\nThe safety check failed, so no other tests were run.');
  process.exit(1);
}

const files = all.filter((f) => f !== 'safety.test.js' && f.includes(filter));
if (!files.length) {
  console.log(`No test files match "${filter}".`);
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  if (!run(file)) failed++;
  if (file === 'api-errors.test.js' && !run(file, ['outage'])) failed++;
}
console.log(failed ? `\n${failed} failed` : '\nEverything passed');
process.exit(failed ? 1 : 0);
