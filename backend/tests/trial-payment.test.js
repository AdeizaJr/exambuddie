// A trial student who pays keeps the days they have left.
const { ROOT: B } = require('./setup');
const req = require;
const TID = 9000000000000002,
  REF = 'audit-test-ref-1';
const axios = req('axios');
const fake = async () => ({
  data: {
    status: true,
    data: {
      status: 'success',
      id: 999,
      amount: 150000,
      currency: 'NGN',
      metadata: { telegram_id: TID, plan: 'monthly' },
      customer: { customer_code: 'CUS_AUDIT' },
    },
  },
});
for (const o of [axios, axios.default].filter(Boolean)) {
  o.get = fake;
  o.post = o.put = async () => {
    throw new Error('BLOCKED');
  };
}
const payments = req(B + '/dist/src/services/payments.js'),
  db = req(B + '/dist/src/db/index.js'),
  redis = req(B + '/dist/src/services/redis.js');
(async () => {
  let uid,
    bad = 0;
  const ok = (n, c, x = '') => {
    if (!c) bad++;
    console.log((c ? 'PASS' : 'FAIL') + '  ' + n + ' ' + x);
  };
  try {
    if ((await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [TID])).rowCount)
      throw new Error('test id exists');
    const trialEnd = new Date(Date.now() + 4 * 864e5);
    uid = (
      await db.query(
        `INSERT INTO users(telegram_id,first_name,notifications_enabled,plan,plan_expires_at,trial_used) VALUES($1,'Audit',false,'premium',$2,true) RETURNING id`,
        [TID, trialEnd]
      )
    ).rows[0].id;
    await db.query('INSERT INTO trial_grants(telegram_id,granted_at,trial_days) VALUES($1,$2,5)', [
      TID,
      new Date(Date.now() - 864e5),
    ]);
    const onTrial = async () =>
      (await db.query(`SELECT (${db.ON_TRIAL_SQL}) AS t FROM users WHERE id=$1`, [uid])).rows[0].t;
    ok('counts as trial before paying', (await onTrial()) === true);
    await db.query(
      `INSERT INTO subscriptions(user_id,plan,amount_ngn,paystack_tx_ref,status) VALUES($1,'monthly',1500,$2,'pending')`,
      [uid, REF]
    );
    await payments.activateSubscription(REF);
    const u = async () => (await db.query('SELECT * FROM users WHERE id=$1', [uid])).rows[0];
    const d = async () =>
      Math.round((new Date((await u()).plan_expires_at) - trialEnd) / 36e5) / 24;
    ok(
      '30 days added after the trial end',
      Math.abs((await d()) - 30) < 0.1,
      `(+${await d()} days)`
    );
    ok('no longer counts as trial (no trial-ending message)', (await onTrial()) === false);
    await payments.activateSubscription(REF);
    ok(
      'same payment processed twice adds nothing',
      Math.abs((await d()) - 30) < 0.1,
      `(+${await d()} days)`
    );
    ok('checkout blocked straight after paying', !!(await payments.getCheckoutBlock(await u())));
  } catch (e) {
    bad++;
    console.log('ERROR', e.stack);
  } finally {
    if (uid) {
      await db.query('DELETE FROM subscriptions WHERE user_id=$1', [uid]);
      await db.query('DELETE FROM users WHERE id=$1', [uid]);
    }
    await db.query('DELETE FROM trial_grants WHERE telegram_id=$1', [TID]);
    await redis.clearCachedUser(TID);
    console.log(
      'left behind:',
      (
        await db.query(
          'SELECT (SELECT COUNT(*) FROM users WHERE telegram_id=$1)+(SELECT COUNT(*) FROM trial_grants WHERE telegram_id=$1) AS n',
          [TID]
        )
      ).rows[0].n
    );
    console.log(bad ? bad + ' FAILED' : 'ALL PASSED');
    process.exit(bad ? 1 : 0);
  }
})();
