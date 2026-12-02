// Payments and renewals (simulated): never paid without Premium, never counted twice.
const { ROOT: B } = require('./setup');
const crypto = require('crypto');
const req = require;

const TID = 9000000000000003,
  PLAN = 'PLN_AUDIT_TEST',
  CUS = 'CUS_AUDIT_TEST';
// Fake Paystack: no real network calls
let verifyDown = false;
const tx = {};
const axios = req('axios');
for (const o of [axios, axios.default].filter(Boolean)) {
  o.get = async (u) => {
    if (verifyDown) throw new Error('simulated Paystack outage');
    const r = decodeURIComponent(u.split('/').pop());
    if (!tx[r]) throw new Error('tx not found');
    return { data: { status: true, data: tx[r] } };
  };
  o.post = o.put = async () => {
    throw new Error('NETWORK BLOCKED');
  };
}
// Turns the next matching statement into a genuine Postgres error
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
  redis = req(B + '/dist/src/services/redis.js');
const U = 'http://127.0.0.1:38918';
let uid,
  bad = 0,
  n = 0,
  base;
const ok = (name, c, x = '') => {
  n++;
  if (!c) bad++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${name}  ${x}`);
};
const hook = async (event, data, sig) => {
  const p = JSON.stringify({ event, data });
  const r = await fetch(U + '/webhooks/paystack', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-paystack-signature':
        sig || crypto.createHmac('sha512', 'local-fake-key').update(p).digest('hex'),
    },
    body: p,
  });
  return r.status;
};
const user = async () => (await db.query('SELECT * FROM users WHERE id=$1', [uid])).rows[0];
const days = async () => {
  const u = await user();
  return u.plan === 'premium' && u.plan_expires_at
    ? Math.round((new Date(u.plan_expires_at) - base) / 864e5)
    : 0;
};
const sub = async (ref) =>
  (await db.query('SELECT * FROM subscriptions WHERE paystack_tx_ref=$1', [ref])).rows[0];
const reset = async () => {
  failNext = null;
  verifyDown = false;
  base = Date.now();
  await db.query('DELETE FROM subscriptions WHERE user_id=$1', [uid]);
  await db.query("UPDATE users SET plan='free',plan_expires_at=NULL WHERE id=$1", [uid]);
  await redis.clearCachedUser(TID);
};
let seq = 1000;
const pending = async (ref) => {
  await db.query(
    `INSERT INTO subscriptions(user_id,plan,amount_ngn,paystack_tx_ref,paystack_plan_code,status) VALUES($1,'monthly',1500,$2,$3,'pending')`,
    [uid, ref, PLAN]
  );
  tx[ref] = {
    status: 'success',
    id: ++seq,
    amount: 150000,
    currency: 'NGN',
    metadata: { telegram_id: TID, plan: 'monthly' },
    customer: { customer_code: CUS },
  };
};
const charge = (ref) => ({
  status: 'success',
  reference: ref,
  amount: 150000,
  customer: { customer_code: CUS },
  plan: { plan_code: PLAN },
});
const renewal = (ref) => {
  tx[ref] = { status: 'success', id: ++seq, metadata: {}, customer: { customer_code: CUS } };
  return charge(ref);
};
req(B + '/dist/src/api/server.js')
  .default({ telegram: { sendMessage: async () => ({}), sendPhoto: async () => ({}) } })
  .listen(38918, '127.0.0.1', async () => {
    try {
      if ((await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [TID])).rowCount)
        throw new Error('test id exists, not touching it');
      uid = (
        await db.query(
          `INSERT INTO users(telegram_id,first_name,notifications_enabled) VALUES($1,'Audit',false) RETURNING id`,
          [TID]
        )
      ).rows[0].id;
      let s, d, r;
      console.log('-- first payment, Premium step fails');
      await reset();
      await pending('AUDIT-A');
      failNext = /UPDATE users/;
      s = await hook('charge.success', charge('AUDIT-A'));
      r = await sub('AUDIT-A');
      ok('asks Paystack to resend', s === 500, `got ${s}`);
      ok(
        'nothing half-saved',
        r.status === 'pending' && (await days()) === 0,
        `sub=${r.status}, days=${await days()}`
      );
      s = await hook('charge.success', charge('AUDIT-A'));
      ok(
        'resend gives Premium',
        s === 200 && (await days()) === 30,
        `got ${s}, days=${await days()}`
      );
      s = await hook('charge.success', charge('AUDIT-A'));
      ok(
        'extra resend adds nothing',
        s === 200 && (await days()) === 30,
        `got ${s}, days=${await days()}`
      );
      console.log('-- renewal, Premium step fails');
      failNext = /UPDATE users/;
      s = await hook('charge.success', renewal('AUDIT-R1'));
      ok('asks Paystack to resend', s === 500, `got ${s}`);
      ok(
        'nothing half-saved',
        !(await sub('AUDIT-R1')) && (await days()) === 30,
        `row=${!!(await sub('AUDIT-R1'))}, days=${await days()}`
      );
      s = await hook('charge.success', charge('AUDIT-R1'));
      ok(
        'resend gives Premium',
        s === 200 && (await days()) === 60,
        `got ${s}, days=${await days()}`
      );
      s = await hook('charge.success', charge('AUDIT-R1'));
      ok(
        'resent renewal: 200, adds nothing',
        s === 200 && (await days()) === 60,
        `got ${s}, days=${await days()}`
      );
      console.log('-- Paystack check unavailable');
      await reset();
      await pending('AUDIT-C');
      verifyDown = true;
      s = await hook('charge.success', charge('AUDIT-C'));
      ok('asks Paystack to resend', s === 500, `got ${s}`);
      verifyDown = false;
      s = await hook('charge.success', charge('AUDIT-C'));
      ok('works once back', s === 200 && (await days()) === 30, `got ${s}, days=${await days()}`);
      console.log('-- at the same moment');
      await reset();
      await pending('AUDIT-D');
      await Promise.all(
        [...Array(5)]
          .map(() => hook('charge.success', charge('AUDIT-D')))
          .concat([fetch(U + '/payment/callback?reference=AUDIT-D')])
      );
      ok(
        'one payment, 5 webhooks + browser = 30 days',
        (await days()) === 30,
        `days=${await days()}`
      );
      await reset();
      await pending('AUDIT-E1');
      await pending('AUDIT-E2');
      await Promise.all(['AUDIT-E1', 'AUDIT-E2'].map((x) => hook('charge.success', charge(x))));
      ok('two payments = 60 days', (await days()) === 60, `days=${await days()}`);
      await reset();
      await pending('AUDIT-F');
      await hook('charge.success', charge('AUDIT-F'));
      d = renewal('AUDIT-F2');
      await Promise.all([...Array(5)].map(() => hook('charge.success', d)));
      ok('one renewal sent 5 times = 30 more days', (await days()) === 60, `days=${await days()}`);
      console.log('-- charge that matches no student');
      const al = async () =>
        (
          await db.query(
            "SELECT COUNT(*)::int n FROM system_alerts WHERE message LIKE '%AUDIT-NOBODY%'"
          )
        ).rows[0].n;
      const no = { ...charge('AUDIT-NOBODY'), customer: { customer_code: 'CUS_AUDIT_NOBODY' } };
      s = [await hook('charge.success', no), await hook('charge.success', no)];
      ok(
        'accepted, with exactly one admin alert',
        s.join() === '200,200' && (await al()) === 1,
        `got ${s}, alerts=${await al()}`
      );
      console.log('-- auto-renewal notice (subscription.create)');
      await reset();
      await pending('AUDIT-G');
      const cr = {
        subscription_code: 'SUB_AUDIT_G',
        email_token: 't',
        customer: { customer_code: CUS },
        plan: { plan_code: PLAN },
      };
      s = await hook('subscription.create', cr);
      ok('arrives before payment: asks to resend', s === 500, `got ${s}`);
      await hook('charge.success', charge('AUDIT-G'));
      s = await hook('subscription.create', cr);
      r = await sub('AUDIT-G');
      ok(
        'resend links it',
        s === 200 && r.paystack_subscription_code === 'SUB_AUDIT_G' && r.is_recurring,
        `got ${s}, code=${r.paystack_subscription_code}`
      );
      await hook('charge.success', renewal('AUDIT-G2'));
      s = await hook('subscription.create', cr);
      r = await sub('AUDIT-G2');
      ok(
        'extra resend leaves the renewal row alone',
        s === 200 && !r.paystack_subscription_code,
        `got ${s}, code=${r.paystack_subscription_code}`
      );
      s = await hook('subscription.create', {
        ...cr,
        subscription_code: 'SUB_AUDIT_X',
        plan: { plan_code: 'PLN_NOT_OURS' },
      });
      ok('not our plan: ignored', s === 200, `got ${s}`);
      failNext = /UPDATE subscriptions SET cancelled_at/;
      s = await hook('subscription.disable', { subscription_code: 'SUB_AUDIT_G' });
      ok('failed cancellation: asks to resend', s === 500, `got ${s}`);
      s = await hook('subscription.disable', { subscription_code: 'SUB_AUDIT_G' });
      r = await sub('AUDIT-G');
      ok('resent cancellation is saved', s === 200 && !!r.cancelled_at, `got ${s}`);
      console.log('-- safety');
      ok(
        'wrong signature refused',
        (await hook('charge.success', charge('AUDIT-G'), 'aa')) === 401
      );
      ok(
        'unknown payment reference refused',
        (await fetch(U + '/payment/callback?reference=AUDIT-UNKNOWN')).status === 400
      );
      await reset();
      await pending('AUDIT-H');
      tx['AUDIT-H'].status = 'failed';
      await fetch(U + '/payment/callback?reference=AUDIT-H');
      ok(
        'failed payment gives nothing',
        (await days()) === 0 && (await sub('AUDIT-H')).status === 'pending'
      );
      await reset();
      await pending('AUDIT-I');
      tx['AUDIT-I'].amount = 100;
      const underpaid = await fetch(U + '/payment/callback?reference=AUDIT-I');
      ok(
        'underpaid transaction refused',
        underpaid.status === 400 && (await days()) === 0 && (await sub('AUDIT-I')).status === 'pending'
      );
      await reset();
      await pending('AUDIT-J');
      tx['AUDIT-J'].currency = 'USD';
      const wrongCur = await fetch(U + '/payment/callback?reference=AUDIT-J');
      ok(
        'wrong currency refused',
        wrongCur.status === 400 && (await days()) === 0 && (await sub('AUDIT-J')).status === 'pending'
      );
    } catch (e) {
      bad++;
      console.log('ERROR', e.stack);
    } finally {
      failNext = null;
      if (uid) {
        await db.query('DELETE FROM subscriptions WHERE user_id=$1', [uid]);
        await db.query('DELETE FROM users WHERE id=$1', [uid]);
      }
      await db.query(
        "DELETE FROM system_alerts WHERE message LIKE '%AUDIT-%' OR message LIKE '%SUB_AUDIT_%'"
      );
      await redis.clearCachedUser(TID);
      const l = (
        await db.query(
          "SELECT (SELECT COUNT(*) FROM users WHERE telegram_id=$1)+(SELECT COUNT(*) FROM subscriptions WHERE paystack_tx_ref LIKE 'AUDIT-%')+(SELECT COUNT(*) FROM system_alerts WHERE message LIKE '%AUDIT%') AS n",
          [TID]
        )
      ).rows[0].n;
      console.log('test data left behind:', l);
      console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`);
      process.exit(bad ? 1 : 0);
    }
  });
