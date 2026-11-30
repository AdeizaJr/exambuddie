// The safety check itself: refuses anything that isn't local, and blocks real network calls.
const { spawnSync } = require('child_process');
const path = require('path');

const SETUP = path.join(__dirname, 'setup.js');
const LOCAL_ENV = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
};
const REMOTE_DB = 'postgresql://u:p@db.example.com:5432/db';
let n = 0;
let bad = 0;

function run(env, code = '') {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('RAILWAY_') && k !== 'NODE_ENV')
  );
  return spawnSync(process.execPath, ['-e', `require(${JSON.stringify(SETUP)});${code}`], {
    cwd: path.join(__dirname, '..'),
    env: { ...clean, ...LOCAL_ENV, ...env },
    encoding: 'utf8',
    timeout: 20000,
  });
}

function check(name, pass, detail = '') {
  n++;
  if (!pass) bad++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${pass ? '' : detail}`);
}

const refusals = {
  'remote database': { DATABASE_URL: REMOTE_DB },
  'remote Redis': { REDIS_URL: 'redis://cache.example.com:6379' },
  'local-looking database URL that overrides its host': {
    DATABASE_URL: `${LOCAL_ENV.DATABASE_URL}?host=db.example.com`,
  },
  'address that only starts with "localhost"': {
    DATABASE_URL: 'postgresql://u:p@localhost.example.com/db',
  },
  'empty database URL': { DATABASE_URL: '' },
  'invalid Redis URL': { REDIS_URL: 'not a url' },
  'NODE_ENV=production': { NODE_ENV: 'production' },
  'running on Railway': { RAILWAY_ENVIRONMENT: 'production' },
};
for (const [name, env] of Object.entries(refusals)) {
  const r = run(env, "console.log('RAN')");
  check(`refuses: ${name}`, r.status === 99 && !r.stdout.includes('RAN'), `exit=${r.status}`);
}

let r = run({}, "console.log('RAN')");
check(
  'runs when everything is local',
  r.status === 0 && r.stdout.includes('RAN'),
  r.stderr.slice(0, 200)
);

r = run({ DATABASE_URL: REMOTE_DB });
check(
  'refusal never prints the address or password',
  !/example\.com|u:p@/.test(r.stdout + r.stderr)
);

r = run(
  { PAYSTACK_SECRET_KEY: 'sk_live_REAL', TELEGRAM_BOT_TOKEN: 'REAL', ANTHROPIC_API_KEY: 'REAL' },
  'console.log(JSON.stringify([process.env.PAYSTACK_SECRET_KEY,process.env.TELEGRAM_BOT_TOKEN,process.env.ANTHROPIC_API_KEY]))'
);
check('real keys are replaced or removed', r.status === 0 && !r.stdout.includes('REAL'), r.stdout);

const calls = {
  fetch: "fetch('https://example.com')",
  axios: "require('axios').get('https://example.com')",
  'plain http': "new Promise((ok,no)=>require('http').get('http://example.com',ok).on('error',no))",
  https: "new Promise((ok,no)=>require('https').get('https://example.com',ok).on('error',no))",
  'raw IP address':
    "new Promise((ok,no)=>require('net').connect(443,'93.184.216.34',ok).on('error',no))",
  postgres: `new (require('pg').Client)({connectionString:'${REMOTE_DB}'}).connect()`,
};
for (const [name, call] of Object.entries(calls)) {
  // Must be our block, not just an offline computer
  const code = `(async()=>{try{await ${call};console.log('CONNECTED')}catch(e){console.log(/Network blocked in tests/.test([e.message,e.cause&&e.cause.message].join(' '))?'BLOCKED':'OTHER '+e.message)}process.exit(0)})()`;
  r = run({}, code);
  check(
    `blocks network: ${name}`,
    r.stdout.trim() === 'BLOCKED',
    (r.stdout + r.stderr).slice(0, 200)
  );
}

console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`);
process.exit(bad ? 1 : 0);
