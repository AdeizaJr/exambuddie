// Every test loads this first. The tests add and delete real rows, so it must be
// impossible to run them against the live database, Redis, Paystack or Telegram.
const net = require('net');
const path = require('path');

const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });

const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function refuse(reason) {
  console.error(`REFUSING TO RUN TESTS: ${reason}`);
  process.exit(99);
}

if (process.env.NODE_ENV === 'production') refuse('NODE_ENV is production');
if (Object.keys(process.env).some((k) => k.startsWith('RAILWAY_')))
  refuse('this is running on (or through) Railway');

for (const key of ['DATABASE_URL', 'REDIS_URL']) {
  if (!process.env[key]) refuse(`${key} is not set`);
  let url;
  try {
    url = new URL(process.env[key]);
  } catch {
    refuse(`${key} is not a valid URL`);
  }
  if (!LOCAL.has(url.hostname)) refuse(`${key} is not local`);
  // Postgres lets "?host=" override the host in the main part of the URL
  if (url.searchParams.has('host') || url.searchParams.has('hostaddr'))
    refuse(`${key} overrides its host`);
}

// Never use real keys, even test-mode ones
process.env.NODE_ENV = 'development';
process.env.MINIAPP_DEV_AUTH = '1';
process.env.PAYSTACK_SECRET_KEY = 'local-fake-key';
process.env.TELEGRAM_BOT_TOKEN = 'local-fake-token';
process.env.APP_URL = 'http://localhost';
for (const key of [
  'ANTHROPIC_API_KEY',
  'PAYSTACK_PUBLIC_KEY',
  'SUPPORT_CHAT_ID',
  'ZOHO_SMTP_USER',
  'ZOHO_SMTP_PASS',
  'ZOHO_SMTP_TO',
]) {
  delete process.env[key];
}

// Second layer: block every connection that isn't local. This sits underneath pg, redis,
// axios, fetch and https, so a missing fake fails the test instead of reaching a real
// service. It doesn't apply to other programs a test starts.
const realConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function connect(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  let host;
  if (first && typeof first === 'object') host = first.path ? null : first.host;
  else if (typeof first === 'number' || /^\d+$/.test(String(first)))
    host = typeof args[1] === 'string' ? args[1] : undefined;
  else host = null; // a local socket file
  if (host && !LOCAL.has(host)) throw new Error(`Network blocked in tests: ${host}`);
  return realConnect.apply(this, args);
};

module.exports = {
  ROOT,
  // Loads a compiled backend file, e.g. dist('db/index.js'). Run "npm run build" first.
  dist: (file) => require(path.join(ROOT, 'dist/src', file)),
};
