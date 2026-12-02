// A payment and an account deletion at the same moment never deadlock.
const { ROOT: B } = require('./setup');
const req = require;
const TID = 9000000000000006,
  axios = req('axios');
for (const o of [axios, axios.default].filter(Boolean)) {
  o.get = async () => ({
    data: {
      status: true,
      data: { status: 'success', id: 777, amount: 150000, currency: 'NGN', customer: { customer_code: 'CUS_RACE' } },
    },
  });
  o.post = o.put = async () => {
    throw new Error('BLOCKED');
  };
}
const db = req(B + '/dist/src/db/index.js'),
  pay = req(B + '/dist/src/services/payments.js'),
  redis = req(B + '/dist/src/services/redis.js');
(async () => {
  let dead = 0,
    broken = 0,
    paidFirst = 0,
    delFirst = 0;
  const N = 40;
  if ((await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [TID])).rowCount) {
    console.log('test id exists');
    process.exit(1);
  }
  try {
    for (let i = 0; i < N; i++) {
      const ref = `exambuddie-${TID}-${i}-race`;
      const uid = (
        await db.query(
          `INSERT INTO users(telegram_id,first_name,notifications_enabled) VALUES($1,'Audit',false) RETURNING id`,
          [TID]
        )
      ).rows[0].id;
      await db.query(
        `INSERT INTO subscriptions(user_id,plan,amount_ngn,paystack_tx_ref,status) VALUES($1,'monthly',1500,$2,'pending')`,
        [uid, ref]
      );
      const rs = await Promise.allSettled([pay.activateSubscription(ref), db.deleteUser(TID)]);
      for (const r of rs)
        if (
          r.status === 'rejected' &&
          (r.reason.code === '40P01' || /deadlock/i.test(r.reason.message))
        )
          dead++;
      if (rs[1].status === 'rejected') {
        broken++;
        console.log('delete failed:', rs[1].reason.message);
      }
      const gone = !(await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [TID])).rowCount;
      const s = (
        await db.query('SELECT user_id,status FROM subscriptions WHERE paystack_tx_ref=$1', [
          'deleted_' + ref,
        ])
      ).rows[0];
      if (!gone || !s || s.user_id !== null) broken++;
      if (s?.status === 'active') paidFirst++;
      else delFirst++;
    }
  } finally {
    await db.query('DELETE FROM subscriptions WHERE paystack_tx_ref LIKE $1', [
      `%exambuddie-${TID}-%`,
    ]);
    await db.query('DELETE FROM users WHERE telegram_id=$1', [TID]);
    await redis.clearCachedUser(TID);
  }
  console.log(
    `${N} rounds: deadlocks=${dead}, broken=${broken} (payment first ${paidFirst}, deletion first ${delFirst})`
  );
  process.exit(dead || broken ? 1 : 0);
})();
