// At the free limit, Next and Skip send only the limit message.
const { ROOT: B } = require('./setup');
const req = require;
const db = req(B + '/dist/src/db/index.js'),
  redis = req(B + '/dist/src/services/redis.js'),
  pr = req(B + '/dist/src/bot/handlers/practice.js');
const T = 9000000000000030;
let uid,
  n = 0,
  bad = 0,
  out = [],
  mine = false;
const ok = (nm, c, x = '') => {
  n++;
  if (!c) bad++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${nm}  ${c ? '' : x}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ctx = (d) => ({
  from: { id: T, first_name: 'Audit' },
  telegram: { sendMessage: async () => ({}) },
  callbackQuery: { data: d },
  answerCbQuery: async () => {},
  reply: async (t) => {
    out.push(t);
    return { message_id: 1, chat: { id: T } };
  },
  replyWithPhoto: async (p, o) => {
    out.push(o.caption);
    return { message_id: 1, chat: { id: T } };
  },
  replyWithDice: async () => {},
  editMessageText: async () => {},
});
const LIM = /used all 5 free questions/,
  DONE = /gone through all available|last question available/;
const has = (re) => out.filter((t) => re.test(t)).length;
const brief = () =>
  JSON.stringify(
    out.map((t) =>
      t
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 95)
    )
  );
const plan = async (p) => {
  await db.query('UPDATE users SET plan=$1,plan_expires_at=$2 WHERE id=$3', [
    p,
    p === 'premium' ? new Date(Date.now() + 9e8) : null,
    uid,
  ]);
  await wait(2200);
  await redis.deleteUserData(T);
  out = [];
};
(async () => {
  try {
    if ((await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [T])).rowCount)
      throw new Error('test id exists');
    mine = true;
    uid = (
      await db.query(
        `INSERT INTO users(telegram_id,first_name,notifications_enabled,exam_type,subjects,phone_number) VALUES($1,'Audit',false,'WAEC',ARRAY['english','physics'],'0') RETURNING id`,
        [T]
      )
    ).rows[0].id;
    const ids = async (s) =>
      (
        await db.query(
          `SELECT id FROM questions WHERE subject=$1 AND exam_type='WAEC' AND year=2021 AND is_active`,
          [s]
        )
      ).rows.map((r) => r.id);
    const phy = await ids('physics'),
      che = await ids('chemistry');
    const q = await db.getQuestionById(phy[0]);
    const sess = (o) =>
      redis.setSession(T, {
        mode: 'practice',
        subject: 'physics',
        examType: 'WAEC',
        year: 2021,
        sessionId: 'audit',
        qNum: 1,
        total: 0,
        correct: 0,
        currentQuestion: q,
        startTime: Date.now(),
        usedIds: [q.id],
        awaitingNext: true,
        ...o,
      });
    await plan('free');
    await pr.startPractice(ctx(), await db.getUser(T), 'physics', 2021, 0, 'WAEC', '__all__');
    let shown = 1;
    for (let i = 0; i < 5; i++) {
      await pr.handleAnswer(ctx('answer:A'));
      await wait(2100);
      if (i === 4) out = [];
      await pr.handleNext(ctx('practice:next'));
      await wait(2100);
      if (i < 4) shown++;
    }
    console.log(
      `   (${shown} questions shown, ${phy.length} active WAEC physics 2021 questions)\n   after the 5th answer, Next sends: ${brief()}`
    );
    ok('5 answered, then Next: only the limit message', has(LIM) === 1 && has(DONE) === 0);
    await plan('free');
    for (let i = 0; i < 5; i++) await redis.incrementSubjectUsage(T, 'physics');
    await sess({ awaitingNext: false });
    await pr.handleSkip(ctx('practice:skip'));
    ok('Skip at the limit: only the limit message', has(LIM) === 1 && has(DONE) === 0, brief());
    await plan('free');
    for (const s of ['physics', 'chemistry'])
      for (let i = 0; i < 5; i++) await redis.incrementSubjectUsage(T, s);
    await sess({ practiceSubjects: ['physics', 'chemistry'] });
    await pr.handleNext(ctx());
    ok(
      'several subjects, all at the limit: only the limit message',
      has(LIM) === 1 && has(DONE) === 0,
      brief()
    );
    await plan('free');
    for (let i = 0; i < 5; i++) await redis.incrementSubjectUsage(T, 'chemistry');
    await sess({ practiceSubjects: ['physics', 'chemistry'], usedIds: phy });
    await pr.handleNext(ctx());
    ok(
      'one subject finished, the other at the limit: only the limit message',
      has(LIM) === 1 && has(DONE) === 0,
      brief()
    );
    await plan('free');
    await sess({ usedIds: phy });
    await pr.handleNext(ctx());
    ok(
      'questions really finished (free): says so, no limit message',
      has(LIM) === 0 && has(DONE) === 1,
      brief()
    );
    await plan('premium');
    await sess({ usedIds: phy });
    await pr.handleNext(ctx());
    ok('questions really finished (Premium): says so', has(LIM) === 0 && has(DONE) === 1, brief());
    await plan('premium');
    await sess({ practiceSubjects: ['physics', 'chemistry'], usedIds: [...phy, ...che] });
    await pr.handleNext(ctx());
    ok('several subjects, all finished: says so', has(LIM) === 0 && has(DONE) === 1, brief());
    await plan('premium');
    await sess({ usedIds: phy.slice(0, 30) });
    await pr.handleNext(ctx());
    ok(
      'Premium after 30 questions: gets another question',
      has(LIM) === 0 && has(DONE) === 0 && out.length === 1,
      brief()
    );
  } catch (e) {
    bad++;
    console.log('ERROR', e.stack);
  } finally {
    if (mine && uid) {
      await wait(500);
      for (const t of ['attempts', 'sr_cards', 'achievements', 'bookmarks'])
        await db.query(`DELETE FROM ${t} WHERE user_id=$1`, [uid]);
      await db.query('DELETE FROM users WHERE id=$1', [uid]);
      await redis.deleteUserData(T);
    }
    console.log(
      'left behind:',
      (await db.query('SELECT 1 FROM users WHERE telegram_id=$1', [T])).rowCount
    );
    console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`);
    process.exit(bad ? 1 : 0);
  }
})();
