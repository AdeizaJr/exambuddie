// Account deletion: Paystack billing (simulated) is always stopped first.
const { ROOT: B } = require('./setup');
const req = require;

const TID = 9000000000000004,
  TID2 = 9000000000000005,
  EMAIL = (t) => `${t}@exambuddie.bot`;
// Simulated Paystack, always holding another student's live subscription
let P;
const herr = (status, message) =>
  Object.assign(new Error('Request failed with status code ' + status), {
    response: {
      status,
      data: {
        status: false,
        message,
        code: message === 'Customer not found' ? 'customer_not_found' : 'not_found',
      },
    },
  });
const fresh = () => {
  P = {
    down: false,
    ignoreFilter: false,
    disableFails: false,
    calls: 0,
    disabled: [],
    customers: [{ id: 1, customer_code: 'CUS_OTHER', email: 'other@exambuddie.bot' }],
    subs: [
      {
        subscription_code: 'SUB_OTHER',
        email_token: 'tok',
        status: 'active',
        customer: { id: 1, customer_code: 'CUS_OTHER', email: 'other@exambuddie.bot' },
      },
    ],
  };
};
const cust = (t) => {
  const c = { id: (t % 1000) + 50, customer_code: 'CUS_AUD' + (t % 1000), email: EMAIL(t) };
  P.customers.push(c);
  return c;
};
const psub = (c, code, status = 'active') =>
  P.subs.push({
    subscription_code: code,
    email_token: 'tok',
    status,
    customer: { id: c.id, customer_code: c.customer_code, email: c.email },
  });
const axios = req('axios');
for (const o of [axios, axios.default].filter(Boolean)) {
  o.get = async (u, cfg = {}) => {
    P.calls++;
    if (P.down) throw new Error('simulated Paystack outage');
    const url = new URL(u);
    for (const [k, v] of Object.entries(cfg.params || {})) url.searchParams.set(k, v);
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (parts[0] === 'customer') {
      if (P.odd404) throw herr(404, 'Some other 404');
      const c = P.customers.find((x) => x.email === parts[1] || x.customer_code === parts[1]);
      if (!c) throw herr(404, 'Customer not found');
      return { data: { status: true, data: { ...c } } };
    }
    if (parts[0] === 'subscription' && parts[1]) {
      const s = P.subs.find((x) => x.subscription_code === parts[1]);
      if (!s) throw herr(404, 'Subscription not found');
      return { data: { status: true, data: { ...s } } };
    }
    if (parts[0] === 'subscription') {
      const id = Number(url.searchParams.get('customer')),
        per = Number(url.searchParams.get('perPage') || 50),
        pg = Number(url.searchParams.get('page') || 1);
      const all = P.subs.filter((s) => P.ignoreFilter || s.customer.id === id);
      return {
        data: {
          status: true,
          data: all.slice((pg - 1) * per, pg * per).map((s) => ({ ...s })),
          meta: {
            total: all.length,
            page: pg,
            pageCount: Math.max(1, Math.ceil(all.length / per)),
          },
        },
      };
    }
    throw herr(404, '?');
  };
  o.post = async (u, b) => {
    P.calls++;
    if (P.down) throw new Error('simulated Paystack outage');
    if (!u.endsWith('/subscription/disable')) throw new Error('BLOCKED ' + u);
    const s = P.subs.find((x) => x.subscription_code === b.code);
    if (P.disableFails === 'after') {
      s.status = 'non-renewing';
      throw herr(400, 'already inactive');
    }
    if (P.disableFails || !s || s.email_token !== b.token) throw herr(400, 'could not disable');
    s.status = 'non-renewing';
    P.disabled.push(b.code);
    return { data: { status: true } };
  };
  o.put = async () => {
    throw new Error('BLOCKED');
  };
}
const { Client } = req('pg');
const realQ = Client.prototype.query;
let failNext = null;
Client.prototype.query = function (...a) {
  if (failNext && typeof a[0] === 'string' && failNext.test(a[0])) {
    failNext = null;
    a[0] = 'SELECT 1/0';
    if (Array.isArray(a[1])) a[1] = [];
  }
  return realQ.apply(this, a);
};
const db = req(B + '/dist/src/db/index.js'),
  redis = req(B + '/dist/src/services/redis.js'),
  auth = req(B + '/dist/src/services/auth.js'),
  onb = req(B + '/dist/src/bot/handlers/onboarding.js');
let audits = [];
db.logAudit = async (...a) => {
  audits.push(a);
}; // the real audit log can't be cleaned up
const U = 'http://127.0.0.1:38919';
let n = 0,
  bad = 0;
const ok = (name, c, x = '') => {
  n++;
  if (!c) bad++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${name}  ${x}`);
};
const ex = async (t) =>
  !!(await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [t])).rowCount;
const clean = async () => {
  failNext = null;
  for (const t of [TID, TID2]) {
    const u = (await db.query('SELECT id FROM users WHERE telegram_id=$1', [t])).rows[0];
    if (u) {
      await db.query('DELETE FROM subscriptions WHERE user_id=$1', [u.id]);
      await db.query('DELETE FROM bookmarks WHERE user_id=$1', [u.id]);
      await db.query('DELETE FROM users WHERE id=$1', [u.id]);
    }
    await redis.deleteUserData(t);
  }
  await db.query(
    "DELETE FROM subscriptions WHERE paystack_tx_ref LIKE '%exambuddie-90000000000000%' OR paystack_tx_ref LIKE '%AUDDEL-%' OR flutterwave_tx_ref LIKE '%AUDDEL-%'"
  );
  await db.query('DELETE FROM bug_reports WHERE telegram_id IN ($1,$2)', [TID, TID2]);
  await db.query(
    "DELETE FROM system_alerts WHERE source='account-deletion' AND (message LIKE $1 OR message LIKE $2)",
    ['%' + TID + '%', '%' + TID2 + '%']
  );
};
const mk = async (t = TID) =>
  (
    await db.query(
      `INSERT INTO users(telegram_id,first_name,notifications_enabled) VALUES($1,'Audit',false) RETURNING id`,
      [t]
    )
  ).rows[0].id;
const row = (uid, t, o = {}) =>
  db.query(
    `INSERT INTO subscriptions(user_id,plan,amount_ngn,status,paystack_tx_ref,paystack_customer_code,paystack_subscription_code,is_recurring,started_at,expires_at) VALUES($1,'monthly',1500,$2,$3,$4,$5,$6,NOW(),NOW()+INTERVAL '20 days')`,
    [
      uid,
      o.status || 'active',
      o.ref || `exambuddie-${t}-1-${Math.random().toString(36).slice(2, 8)}`,
      o.cus || null,
      o.code || null,
      !!o.code,
    ]
  );
const bot = async (t = TID) => {
  const out = [];
  const ctx = {
    from: { id: t },
    answerCbQuery: async () => {},
    editMessageText: async (m) => out.push(m),
    reply: async (m) => out.push(m),
  };
  try {
    await onb.handleSettingsDeleteConfirm(ctx);
  } catch (e) {
    out.push('THROWN ' + e.message);
  }
  return out.join('|');
};
const alerts = async () =>
  (
    await db.query(
      "SELECT COUNT(*)::int n FROM system_alerts WHERE source='account-deletion' AND message LIKE $1",
      ['%' + TID + '%']
    )
  ).rows[0].n;
let A;
const del = async (body) => {
  const r = await fetch(U + '/api/admin/users', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + A },
    body: JSON.stringify(body),
  });
  return { s: r.status, b: await r.json() };
};
req(B + '/dist/src/api/server.js')
  .default({ telegram: { sendMessage: async () => ({}) } })
  .listen(38919, '127.0.0.1', async () => {
    let mine = false;
    try {
      if ((await ex(TID)) || (await ex(TID2))) throw new Error('test id exists, not touching it');
      mine = true;
      const adm = (await db.query('SELECT id,username FROM admin_users LIMIT 1')).rows[0];
      A = auth.signToken(adm);
      let u, c, m, r;
      const start = async () => {
        await clean();
        fresh();
        audits = [];
        u = await mk();
      };
      console.log('-- student deletes their account');
      await start();
      m = await bot();
      ok(
        'never opened checkout: deleted without calling Paystack',
        !(await ex(TID)) && P.calls === 0,
        `calls=${P.calls}`
      );
      await start();
      P.down = true;
      m = await bot();
      ok('never opened checkout: Paystack outage does not matter', !(await ex(TID)));
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      m = await bot();
      ok(
        'auto-renewing: billing cancelled, then deleted',
        P.disabled.join() === 'SUB_A' && !(await ex(TID)),
        `cancelled=[${P.disabled}]`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_LOST');
      await row(u, TID, { cus: c.customer_code });
      m = await bot();
      ok(
        'code never saved by us: still cancelled',
        P.disabled.join() === 'SUB_LOST' && !(await ex(TID)),
        `cancelled=[${P.disabled}]`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_PEND');
      await row(u, TID, { status: 'pending' });
      m = await bot();
      ok(
        'paid but never activated: still cancelled',
        P.disabled.join() === 'SUB_PEND' && !(await ex(TID)),
        `cancelled=[${P.disabled}]`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_ATT', 'attention');
      psub(c, 'SUB_A2');
      psub(c, 'SUB_NR', 'non-renewing');
      psub(c, 'SUB_DONE', 'completed');
      psub(c, 'SUB_CAN', 'cancelled');
      await row(u, TID, { cus: c.customer_code });
      await bot();
      ok(
        'several: only ones that can still charge are cancelled',
        P.disabled.sort().join() === 'SUB_A2,SUB_ATT' && !(await ex(TID)),
        `cancelled=[${P.disabled}]`
      );
      await start();
      c = cust(TID);
      for (let i = 0; i < 130; i++) psub(c, 'SUB_OLD' + i, 'cancelled');
      psub(c, 'SUB_P2');
      await row(u, TID, { cus: c.customer_code });
      await bot();
      ok(
        'on page 2 of the list: still cancelled',
        P.disabled.join() === 'SUB_P2',
        `cancelled=[${P.disabled}]`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_NEWSTATUS', 'something-new');
      await row(u, TID, { cus: c.customer_code });
      await bot();
      ok('unknown status: treated as still charging', P.disabled.join() === 'SUB_NEWSTATUS');
      await start();
      c = cust(TID);
      psub(c, 'SUB_OLDACC');
      await row(null, TID, { ref: `deleted_exambuddie-${TID}-1-old`, cus: c.customer_code });
      await bot();
      ok(
        'left over from an account they deleted before: cancelled',
        P.disabled.join() === 'SUB_OLDACC',
        `cancelled=[${P.disabled}]`
      );
      await start();
      await db.query(
        `INSERT INTO subscriptions(user_id,plan,amount_ngn,status,flutterwave_tx_ref) VALUES($1,'monthly',800,'pending','AUDDEL-F')`,
        [u]
      );
      await bot();
      ok('old Flutterwave record only: deleted', !(await ex(TID)));
      await start();
      await row(u, TID, { status: 'pending' });
      await bot();
      ok('checkout never reached Paystack: deleted', !(await ex(TID)));
      console.log('-- other students are never touched');
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      P.ignoreFilter = true;
      await bot();
      ok(
        'Paystack ignores our filter: only theirs is cancelled',
        P.disabled.join() === 'SUB_A' && P.subs[0].status === 'active',
        `cancelled=[${P.disabled}], other=${P.subs[0].status}`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      P.subs.push({ subscription_code: 'SUB_NOOWNER', email_token: 'tok', status: 'active' });
      P.subs[P.subs.length - 1].customer = {};
      await row(u, TID, { cus: c.customer_code });
      P.ignoreFilter = true;
      await bot();
      ok(
        'owner missing: stops, cancels nothing',
        P.disabled.length === 0 && (await ex(TID)),
        `cancelled=[${P.disabled}], account kept=${await ex(TID)}`
      );
      console.log('-- billing can not be cancelled');
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      P.down = true;
      m = await bot();
      await bot();
      ok('outage: account kept', await ex(TID));
      ok(
        'student told it was not deleted',
        /hasn't been deleted/.test(m) && !/Account deleted/.test(m)
      );
      ok('one admin alert after two tries', (await alerts()) === 1, `alerts=${await alerts()}`);
      P.down = false;
      await bot();
      ok(
        'works on retry, and its alert is removed',
        !(await ex(TID)) && P.disabled.join() === 'SUB_A' && (await alerts()) === 0,
        `alerts=${await alerts()}`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      P.disableFails = true;
      await bot();
      ok('Paystack refuses: account kept', await ex(TID));
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      P.disableFails = 'after';
      await bot();
      ok('error, but it was already cancelled: deleted', !(await ex(TID)));
      await start();
      c = cust(TID);
      await row(u, TID, { cus: c.customer_code, code: 'SUB_MISSING' });
      await bot();
      ok('our saved subscription is missing at Paystack: account kept', await ex(TID));
      await start();
      await row(u, TID, { cus: 'CUS_GONE' });
      await bot();
      ok('our saved customer is missing at Paystack: account kept', await ex(TID));
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { status: 'pending' });
      P.odd404 = true;
      await bot();
      ok(
        'a different kind of 404: account kept',
        (await ex(TID)) && P.subs.find((s) => s.subscription_code === 'SUB_A').status === 'active'
      );
      console.log('-- deletion itself fails');
      await start();
      await db.query(
        `INSERT INTO bug_reports(telegram_id,name,message) VALUES($1,'Audit','AUDDEL')`,
        [TID]
      );
      failNext = /DELETE FROM users WHERE id/;
      await bot();
      failNext = null;
      ok(
        'nothing is half-deleted',
        (await ex(TID)) &&
          (await db.query('SELECT 1 FROM bug_reports WHERE telegram_id=$1', [TID])).rowCount === 1
      );
      console.log('-- admin');
      await start();
      await redis.setCachedUser(TID, { id: u });
      r = await del({ ids: [TID] });
      ok(
        'deletes, and clears saved Redis data',
        r.s === 200 && r.b.deleted === 1 && !(await ex(TID)) && !(await redis.getCachedUser(TID)),
        `got ${r.s}`
      );
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      r = await del({ ids: [TID] });
      ok(
        'cancels billing first',
        P.disabled.join() === 'SUB_A' && !(await ex(TID)),
        `cancelled=[${P.disabled}]`
      );
      await start();
      await mk(TID2);
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      P.disableFails = true;
      r = await del({ ids: [TID, TID2] });
      ok(
        'two students, one fails: the other is still deleted',
        (await ex(TID)) &&
          !(await ex(TID2)) &&
          r.s === 200 &&
          r.b.deleted === 1 &&
          r.b.failed?.length === 1,
        JSON.stringify(r).slice(0, 150)
      );
      const al = JSON.stringify(audits);
      ok(
        'audit log lists only the student who was deleted',
        al.includes(String(TID2)) &&
          !al.includes(`"ids":[${TID},`) &&
          !al.includes(`"ids":["${TID}"`),
        al.slice(0, 150)
      );
      r = await del({ ids: [TID] });
      ok('only one, and it fails: shows an error', r.s === 502 && !!r.b.error, `got ${r.s}`);
      await start();
      r = await del({ ids: [TID, 'abc'] });
      ok(
        'bad id: refused before deleting anyone',
        r.s === 400 && (await ex(TID)),
        `got ${r.s}, kept=${await ex(TID)}`
      );
      r = await del({ all: true });
      ok('delete everyone still needs confirmation', r.s === 400 && (await ex(TID)));
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      r = await del({ all: true, search: String(TID) });
      ok(
        'delete by search cancels billing too',
        r.b.deleted === 1 && P.disabled.join() === 'SUB_A' && !(await ex(TID)),
        `cancelled=[${P.disabled}]`
      );
      console.log('-- payment records');
      await start();
      c = cust(TID);
      psub(c, 'SUB_A');
      await row(u, TID, { cus: c.customer_code, code: 'SUB_A' });
      await bot();
      r = (
        await db.query(
          "SELECT user_id,cancelled_at FROM subscriptions WHERE paystack_subscription_code='SUB_A'"
        )
      ).rows[0];
      ok(
        'kept, unlinked from the student and marked cancelled',
        r && r.user_id === null && !!r.cancelled_at
      );
    } catch (e) {
      bad++;
      console.log('ERROR', e.stack);
    } finally {
      if (mine) {
        await clean();
        console.log(
          'students left behind:',
          Number(await ex(TID)) + Number(await ex(TID2)),
          '| alerts:',
          await alerts(),
          '| payments:',
          (
            await db.query(
              "SELECT COUNT(*)::int n FROM subscriptions WHERE paystack_tx_ref LIKE '%exambuddie-90000000000000%' OR flutterwave_tx_ref LIKE '%AUDDEL-%'"
            )
          ).rows[0].n
        );
      }
      console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`);
      process.exit(bad ? 1 : 0);
    }
  });
