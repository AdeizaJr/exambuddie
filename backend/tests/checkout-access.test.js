// Who can reach checkout, from the menu, plan buttons and website links.
const { ROOT: B } = require('./setup');
const req = require;
const axios = req('axios');
for (const o of [axios, axios.default].filter(Boolean))
  for (const m of ['get', 'post', 'put'])
    o[m] = async () => {
      throw new Error('NETWORK BLOCKED IN TEST');
    };
const payments = req(B + '/dist/src/services/payments.js');
payments.createPaymentLink = async () => ({ link: 'https://example.test/pay', txRef: 'TEST-REF' });
const db = req(B + '/dist/src/db/index.js'),
  redis = req(B + '/dist/src/services/redis.js'),
  stats = req(B + '/dist/src/bot/handlers/stats.js');
const TID = 9000000000000001;
let uid,
  bad = 0;
const D = (n) => new Date(Date.now() + n * 864e5).toISOString();
async function set(plan, exp, subs) {
  await db.query('DELETE FROM subscriptions WHERE user_id=$1', [uid]);
  await db.query('UPDATE users SET plan=$1,plan_expires_at=$2 WHERE id=$3', [
    plan,
    exp === null ? null : D(exp),
    uid,
  ]);
  for (const s of subs)
    await db.query(
      `INSERT INTO subscriptions(user_id,plan,amount_ngn,status,started_at,expires_at,is_recurring,paystack_subscription_code,cancelled_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        uid,
        s.plan || 'monthly',
        s.plan === 'daily' ? 100 : s.plan === 'weekly' ? 500 : 1500,
        s.status || 'active',
        s.start === undefined ? null : D(s.start),
        s.exp === undefined ? null : D(s.exp),
        !!s.rec,
        s.code || null,
        s.cancel === undefined ? null : D(s.cancel),
      ]
    );
  await redis.clearCachedUser(TID);
}
async function go(kind) {
  const out = [];
  const ctx = {
    from: { id: TID, first_name: 'Audit', username: null },
    callbackQuery: { data: 'subscribe:monthly' },
    answerCbQuery: async () => {},
    reply: async (t) => {
      out.push(t);
    },
  };
  if (kind === 'menu') await stats.handleSubscribe(ctx);
  else if (kind === 'button') await stats.handleSubscribePlan(ctx);
  else await stats.handleSubscribeDeepLink(ctx, 'monthly');
  return out.join('\n');
}
const cases = [
  ['free student', 'allow', 'free', null, []],
  ['trial, 4 days left', 'allow', 'premium', 4, []],
  ['trial with an abandoned checkout', 'allow', 'premium', 4, [{ status: 'pending' }]],
  ['gifted or referral Premium', 'allow', 'premium', 20, []],
  [
    'auto-renewing, 20 days left',
    'block',
    'premium',
    20,
    [{ start: -10, exp: 20, rec: 1, code: 'SUB_T1' }],
  ],
  [
    'auto-renewing, 2 days left',
    'block',
    'premium',
    2,
    [{ start: -28, exp: 2, rec: 1, code: 'SUB_T1' }],
  ],
  [
    'auto-renewing, after a renewal (new row has no code)',
    'block',
    'premium',
    25,
    [
      { start: -35, exp: -5, rec: 1, code: 'SUB_T1' },
      { start: -5, exp: 25, rec: 1 },
    ],
  ],
  ['just paid, auto-renew not confirmed yet', 'block', 'premium', 30, [{ start: -0.001, exp: 30 }]],
  ['one-off payer, 20 days left', 'block', 'premium', 20, [{ start: -10, exp: 20 }]],
  [
    'one-off payer, 2 days left (gets the reminder)',
    'allow',
    'premium',
    2,
    [{ start: -28, exp: 2 }],
  ],
  [
    'one-off daily pass, 20 hours left (blocks double-pay)',
    'block',
    'premium',
    20 / 24,
    [{ plan: 'daily', start: -4 / 24, exp: 20 / 24 }],
  ],
  [
    'one-off daily pass, 4 hours left (within 6h renewal window)',
    'allow',
    'premium',
    4 / 24,
    [{ plan: 'daily', start: -20 / 24, exp: 4 / 24 }],
  ],
  [
    'one-off weekly, 5 days left (blocks double-pay)',
    'block',
    'premium',
    5,
    [{ plan: 'weekly', start: -2, exp: 5 }],
  ],
  [
    'one-off weekly, 2 days left (within 3-day renewal window)',
    'allow',
    'premium',
    2,
    [{ plan: 'weekly', start: -5, exp: 2 }],
  ],
  [
    'cancelled auto-renew, 20 days left',
    'allow',
    'premium',
    20,
    [{ start: -10, exp: 20, rec: 1, code: 'SUB_T1', cancel: -1 }],
  ],
  [
    'cancelled after a renewal',
    'allow',
    'premium',
    25,
    [
      { start: -35, exp: -5, rec: 1, code: 'SUB_T1', cancel: -1 },
      { start: -5, exp: 25, rec: 1 },
    ],
  ],
  [
    'cancelled an old plan, then paid again',
    'block',
    'premium',
    29,
    [
      { start: -60, exp: -30, rec: 1, code: 'SUB_T1', cancel: -40 },
      { start: -1, exp: 29 },
    ],
  ],
  [
    'lapsed, old auto-renew never marked cancelled',
    'allow',
    'free',
    -5,
    [{ start: -35, exp: -5, rec: 1, code: 'SUB_T1' }],
  ],
  [
    'Premium removed by admin, subscription row still live',
    'allow',
    'free',
    null,
    [{ start: -10, exp: 20 }],
  ],
];
(async () => {
  try {
    const ex = await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [TID]);
    if (ex.rowCount) throw new Error('test id already exists, not touching it');
    uid = (
      await db.query(
        `INSERT INTO users(telegram_id,first_name,notifications_enabled) VALUES($1,'Audit',false) RETURNING id`,
        [TID]
      )
    ).rows[0].id;
    for (const [name, want, plan, exp, subs] of cases) {
      await set(plan, exp, subs);
      const got = {};
      for (const k of ['menu', 'button', 'deeplink']) {
        await redis.clearCachedUser(TID);
        const t = await go(k);
        got[k] = /Choose your plan|Secure Payment Link/.test(t) ? 'allow' : 'block';
        if (
          process.argv[2] === '-v' &&
          k === 'button' &&
          /trial, 4|one-off payer, 20|auto-renewing, 20/.test(name)
        )
          console.log('\n[' + name + ']\n' + t + '\n');
      }
      const ok = Object.values(got).every((v) => v === want);
      if (!ok) bad++;
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: want ${want}, got ${JSON.stringify(got)}`);
    }
  } catch (e) {
    bad++;
    console.log('ERROR', e.stack);
  } finally {
    if (uid) {
      await db.query('DELETE FROM subscriptions WHERE user_id=$1', [uid]);
      await db.query('DELETE FROM users WHERE id=$1', [uid]);
      await redis.clearCachedUser(TID);
      const l = await db.query('SELECT COUNT(*)::int n FROM users WHERE telegram_id=$1', [TID]);
      console.log('test student left behind:', l.rows[0].n);
    }
    console.log(bad ? `${bad} of ${cases.length} FAILED` : `ALL ${cases.length} PASSED`);
    process.exit(bad ? 1 : 0);
  }
})();
