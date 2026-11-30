// Uncaught errors: log, try to alert, clean up and exit with code 1, without leaking keys.
const { dist } = require('./setup');
const { spawnSync } = require('child_process');
const m = process.argv[2];

if (!m) {
  let bad = 0;
  const modes = ['rejection', 'exception', 'cleanfail', 'alertfail', 'hang'];
  for (const mode of modes) {
    const r = spawnSync(process.execPath, [__filename, mode], { encoding: 'utf8', timeout: 15000 });
    const out = r.stdout + r.stderr;
    const alertOk = ['alertfail', 'hang'].includes(mode) || out.includes('ALERT SAVED');
    const pass =
      r.status === 1 && alertOk && out.includes('[FATAL]') && !out.includes('SECRET_MARKER');
    if (!pass) bad++;
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${mode}  exit=${r.status}`);
  }
  console.log(bad ? `${bad} of ${modes.length} FAILED` : `ALL ${modes.length} PASSED`);
  process.exit(bad ? 1 : 0);
}

const { installProcessGuards } = dist('services/processGuard.js');
installProcessGuards({
  alert: async (x) => {
    if (m === 'hang') return new Promise(() => {});
    if (m === 'alertfail') throw new Error('db down');
    console.log('ALERT SAVED:', x);
  },
  cleanup: () => {
    if (m === 'cleanfail') throw new Error('Bot is not running!');
    console.log('cleanup ran');
  },
});
setInterval(() => {}, 1000);
const e = Object.assign(new Error('boom'), {
  config: { headers: { Authorization: 'Bearer SECRET_MARKER' } },
});
if (m === 'exception')
  setTimeout(() => {
    throw e;
  }, 50);
else Promise.reject(e);
