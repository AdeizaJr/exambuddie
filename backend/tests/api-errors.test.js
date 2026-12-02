// Bad requests and a database outage return errors without stopping the server.
const { ROOT: B } = require('./setup');
const req = require;
const crypto = require('crypto');

const outage = process.argv[2] === 'outage';
if (outage) process.env.DATABASE_URL = 'postgresql://x:x@127.0.0.1:1/none';
const U = 'http://127.0.0.1:38917';
let bad = 0;
async function t(name, want, path, opt = {}) {
  let got,
    body = '';
  try {
    const r = await fetch(U + path, { ...opt, signal: AbortSignal.timeout(8000) });
    got = r.status;
    body = (await r.text()).slice(0, 110);
  } catch {
    got = 'NO RESPONSE';
  }
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got} (want ${want})  ${body}`);
}
const json = (method, b, h = {}) => ({
  method,
  headers: { 'Content-Type': 'application/json', ...h },
  body: typeof b === 'string' ? b : JSON.stringify(b),
});
req(B + '/dist/src/api/server.js')
  .default({ telegram: { sendMessage: async () => ({}) } })
  .listen(38917, '127.0.0.1', async () => {
    if (outage) {
      await t(
        'login while DB is down',
        500,
        '/api/admin/login',
        json('POST', { username: 'audit-nosuchuser', password: 'x' })
      );
      await t('still running, and health reports the DB failure', 503, '/health');
      console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
      process.exit(bad ? 1 : 0);
    }
    const db = req(B + '/dist/src/db/index.js'),
      auth = req(B + '/dist/src/services/auth.js');
    const tid = (await db.query('select telegram_id from users limit 1')).rows[0].telegram_id;
    const adm = (await db.query('select id,username from admin_users limit 1')).rows[0];
    const qid = (
      await db.query('select question_id from attempts where question_id is not null limit 1')
    ).rows[0].question_id;
    const n = async () => (await db.query('select count(*)::int n from questions')).rows[0].n;
    const before = await n();
    const M = { headers: { 'x-dev-user-id': String(tid) } };
    console.log('-- the four triggers');
    await t('webhook, signature but no body', 401, '/webhooks/paystack', {
      method: 'POST',
      headers: { 'x-paystack-signature': 'aa' },
    });
    await t(
      'login, NUL username',
      400,
      '/api/admin/login',
      json('POST', { username: 'a\u0000b', password: 'x' })
    );
    await t('mini app, bad bookmark id', 400, '/api/miniapp/bookmarks/abc/check', M);
    if (adm) {
      const A = { Authorization: 'Bearer ' + auth.signToken(adm) };
      await t('admin, delete answered question', 409, '/api/admin/questions/' + qid, {
        method: 'DELETE',
        headers: A,
      });
      console.log('-- other bad input');
      await t('admin, non-numeric question id', 400, '/api/admin/questions/abc', {
        method: 'DELETE',
        headers: A,
      });
      await t(
        'admin, bad telegram id (uncaught DB error)',
        400,
        '/api/admin/users/abc/plan',
        json('PUT', { plan: 'free' }, A)
      );
      await t('admin, normal list still works', 200, '/api/admin/questions?limit=1', {
        headers: A,
      });
      await t('admin, logout revokes token', 200, '/api/admin/logout', {
        method: 'POST',
        headers: A,
      });
      await t('admin, revoked token rejected', 401, '/api/admin/questions?limit=1', {
        headers: A,
      });
    } else {
      bad++;
      console.log('FAIL  no local admin, admin tests not run');
    }
    await t('mini app, id over INT range', 400, '/api/miniapp/bookmarks/99999999999/check', M);
    await t(
      'mini app, exam_type too long',
      400,
      '/api/miniapp/me',
      json('PUT', { exam_type: 'X'.repeat(40) }, M.headers)
    );
    await t('malformed JSON', 400, '/api/admin/login', json('POST', '{bad'));
    console.log('-- normal requests');
    await t('mini app, valid bookmark check', 200, '/api/miniapp/bookmarks/1/check', M);
    await t('mini app, no login', 401, '/api/miniapp/me');
    await t('admin, no login', 401, '/api/admin/stats');
    const p = JSON.stringify({ event: 'audit.noop', data: {} });
    await t(
      'webhook, valid signature',
      200,
      '/webhooks/paystack',
      json('POST', p, {
        'x-paystack-signature': crypto
          .createHmac('sha512', 'local-fake-key')
          .update(p)
          .digest('hex'),
      })
    );
    await t(
      'webhook, wrong signature',
      401,
      '/webhooks/paystack',
      json('POST', p, { 'x-paystack-signature': 'aa' })
    );
    await t('pricing', 200, '/api/pricing');
    await t('health, same process', 200, '/health');
    const after = await n();
    if (after !== before) bad++;
    console.log(
      `${after === before ? 'PASS' : 'FAIL'}  question count unchanged: ${before} -> ${after}`
    );
    console.log(bad ? `${bad} FAILED` : 'ALL PASSED');
    process.exit(bad ? 1 : 0);
  });
