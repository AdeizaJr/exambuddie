// /health reports Postgres and Redis problems quickly, without piling up work or crashing.
// Each one sits behind a local relay that can be cut off or frozen, so the real local
// services are never stopped.
const { dist } = require('./setup');
const net = require('net');

const PORT = 38931;
const FAST_MS = 3500; // the check's own limit is 2 seconds
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let bad = 0;
function ok(name, pass, detail = '') {
  if (!pass) bad++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name} ${pass ? '' : detail}`);
}

// mode: 'up' passes data on, 'frozen' holds it (connections stay open) and 'down' refuses
// connections. loseConnections() makes the open connections go silent for good, while new
// ones still work.
async function relay(envKey, defaultPort) {
  const url = new URL(process.env[envKey]);
  const target = { host: url.hostname.replace(/[[\]]/g, ''), port: Number(url.port) || defaultPort };
  const r = { mode: 'up', pairs: new Set(), sent: '' };
  const server = net.createServer((client) => {
    const upstream = net.connect(target);
    const pair = { client, upstream, held: [], lost: false };
    r.pairs.add(pair);
    const pass = (to) => (data) => {
      if (to === upstream) r.sent += data.toString('latin1');
      if (pair.lost) return;
      if (r.mode === 'frozen') pair.held.push([to, data]);
      else to.write(data);
    };
    client.on('data', pass(upstream));
    upstream.on('data', pass(client));
    for (const s of [client, upstream]) {
      s.on('error', () => {});
      s.on('close', () => {
        client.destroy();
        upstream.destroy();
        r.pairs.delete(pair);
      });
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  url.hostname = '127.0.0.1';
  const { port } = server.address();
  url.port = String(port);
  process.env[envKey] = url.toString();
  r.loseConnections = () => {
    for (const pair of r.pairs) pair.lost = true;
  };
  r.set = async (mode) => {
    const wasDown = r.mode === 'down';
    r.mode = mode;
    if (mode === 'down') server.close(); // new connections are refused, like a real outage
    if (wasDown && mode !== 'down') await new Promise((done) => server.listen(port, '127.0.0.1', done));
    for (const pair of r.pairs) {
      if (mode === 'down') pair.client.destroy();
      if (mode === 'up') for (const [to, data] of pair.held.splice(0)) to.write(data);
    }
  };
  return r;
}

async function health() {
  const start = Date.now();
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/health`, { signal: AbortSignal.timeout(8000) });
    const text = await res.text();
    return { code: res.status, text, body: JSON.parse(text), cache: res.headers.get('cache-control'), ms: Date.now() - start };
  } catch (err) {
    return { code: 0, text: String(err), body: {}, ms: Date.now() - start };
  }
}

function expect(name, h, code, database, redis) {
  const c = h.body.checks || {};
  ok(name, h.code === code && c.database === database && c.redis === redis, `${h.code} ${h.text}`);
}

async function recovers(name) {
  let h;
  for (let i = 0; i < 40; i++) {
    h = await health();
    if (h.code === 200 && h.body.checks) break;
    await wait(250);
  }
  expect(name, h, 200, 'ok', 'ok');
}

const pings = (r) => (r.sent.match(/\bPING\b/gi) || []).length;

async function main() {
  const pg = await relay('DATABASE_URL', 5432);
  const rd = await relay('REDIS_URL', 6379);

  const server = dist('api/server.js').default({ telegram: { sendMessage: async () => ({}) } });
  const db = dist('db/index.js');
  await new Promise((done) => server.listen(PORT, '127.0.0.1', done));

  await recovers('both working: 200');
  const good = await health();
  ok('keeps its existing fields', good.body.status === 'ok' && good.body.service === 'ExamBuddie Bot' && !!good.body.ts);
  ok('is never cached', good.cache === 'no-store', String(good.cache));

  console.log('-- Redis down');
  await rd.set('down');
  await wait(300);
  rd.sent = '';
  const many = await Promise.all(Array.from({ length: 30 }, health));
  expect('503, only Redis is down', many[0], 503, 'ok', 'down');
  ok('status is degraded', many[0].body.status === 'degraded', many[0].text);
  ok('all 30 answered quickly', many.every((h) => h.code === 503 && h.ms < FAST_MS), JSON.stringify(many.map((h) => h.ms)));
  await rd.set('up');
  await wait(50);
  // Wait for the bot's own reconnection before making another check
  for (let i = 0; i < 40 && !rd.pairs.size; i++) await wait(250);
  await wait(500);
  ok('no pings were saved up for the reconnection', pings(rd) === 0, `${pings(rd)} pings`);
  await recovers('recovers when Redis is back');

  console.log('-- Redis frozen');
  rd.sent = '';
  await rd.set('frozen');
  const frozen = await Promise.all(Array.from({ length: 30 }, health));
  expect('503, only Redis is down', frozen[0], 503, 'ok', 'down');
  ok('all 30 answered quickly', frozen.every((h) => h.code === 503 && h.ms < FAST_MS), JSON.stringify(frozen.map((h) => h.ms)));
  await health();
  ok('sent one ping, not one per request', pings(rd) === 1, `${pings(rd)} pings`);
  await rd.set('up');
  await recovers('recovers when Redis responds again');

  console.log('-- Postgres down');
  await pg.set('down');
  await wait(300);
  const pgDown = await health();
  expect('503, only Postgres is down', pgDown, 503, 'down', 'ok');
  ok('answered quickly', pgDown.ms < FAST_MS, `${pgDown.ms}ms`);
  ok('no error details shown', !/ECONN|127\.0\.0\.1|postgres|password|stack|terminated/i.test(pgDown.text), pgDown.text);
  await pg.set('up');
  await recovers('recovers when Postgres is back');

  console.log('-- Postgres frozen');
  await pg.set('frozen');
  const pgFrozen = await Promise.all(Array.from({ length: 30 }, health));
  expect('503, only Postgres is down', pgFrozen[0], 503, 'down', 'ok');
  ok('all 30 answered quickly', pgFrozen.every((h) => h.code === 503 && h.ms < FAST_MS), JSON.stringify(pgFrozen.map((h) => h.ms)));
  ok('used one connection, not one per request', db.pool.totalCount <= 2 && db.pool.waitingCount === 0, `total ${db.pool.totalCount}, waiting ${db.pool.waitingCount}`);
  await pg.set('up');
  await recovers('recovers when Postgres responds again');
  await wait(500);
  ok('every connection was handed back', db.pool.totalCount === db.pool.idleCount, `total ${db.pool.totalCount}, idle ${db.pool.idleCount}`);

  console.log('-- Postgres connection lost for good');
  pg.loseConnections();
  expect('503, only Postgres is down', await health(), 503, 'down', 'ok');
  await recovers('recovers by replacing the lost connection');

  console.log('-- both down');
  await pg.set('down');
  await rd.set('down');
  await wait(300);
  expect('503, both are down', await health(), 503, 'down', 'down');
  await pg.set('up');
  await rd.set('up');
  await recovers('recovers when both are back');
}

process.on('unhandledRejection', (err) => ok('no unhandled rejection', false, String(err)));
main()
  .catch((err) => ok('test ran to the end', false, err.stack))
  .finally(() => {
    console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
    process.exit(bad ? 1 : 0);
  });
