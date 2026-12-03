// Mini app API: free limits, drills, bookmarks, profile and leaderboard rank.
const { ROOT: B } = require('./setup');
const req = require;

const db = req(B + '/dist/src/db/index.js'),
  redis = req(B + '/dist/src/services/redis.js');
const F = 9000000000000007,
  P = 9000000000000008,
  U = 'http://127.0.0.1:38920/api/miniapp';
let n = 0,
  bad = 0,
  mine = false;
const ok = (name, c, x = '') => {
  n++;
  if (!c) bad++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${name}  ${x}`);
};
const call = async (t, m, p, b) => {
  const r = await fetch(U + p, {
    method: m,
    headers: { 'x-dev-user-id': String(t), 'Content-Type': 'application/json' },
    body: b ? JSON.stringify(b) : undefined,
  });
  let j = null;
  try {
    j = await r.json();
  } catch {
    // not every reply has a JSON body
  }
  return { s: r.status, b: j };
};
const id = {};
const wipe = async () => {
  for (const t of [F, P]) {
    if (id[t]) {
      await db.query('DELETE FROM attempts WHERE user_id=$1', [id[t]]);
      await db.query('DELETE FROM bookmarks WHERE user_id=$1', [id[t]]);
      await db.query('DELETE FROM sessions WHERE user_id=$1', [id[t]]);
      await db.query(
        `UPDATE users SET daily_count=0,daily_reset_at=CURRENT_DATE,exam_type='WAEC',subjects=ARRAY['english','physics'] WHERE id=$1`,
        [id[t]]
      );
    }
    await redis.deleteUserData(t);
  }
};
const answer = (t, q, o = 'A') => call(t, 'POST', '/answer', { questionId: q, selectedOption: o });
req(B + '/dist/src/api/server.js')
  .default({ telegram: { sendMessage: async () => ({}) } })
  .listen(38920, '127.0.0.1', async () => {
    try {
      if (
        (await db.query('SELECT 1 FROM users WHERE telegram_id=ANY($1::bigint[])', [[F, P]]))
          .rowCount
      )
        throw new Error('test id exists, not touching it');
      mine = true;
      for (const [t, plan] of [
        [F, 'free'],
        [P, 'premium'],
      ])
        id[t] = (
          await db.query(
            `INSERT INTO users(telegram_id,first_name,notifications_enabled,plan,plan_expires_at,exam_type) VALUES($1,'Audit',false,$2,$3,'WAEC') RETURNING id`,
            [t, plan, plan === 'premium' ? new Date(Date.now() + 9e8) : null]
          )
        ).rows[0].id;
      const qs = async (s, l) =>
        (
          await db.query(
            `SELECT id,correct_option FROM questions WHERE subject=$1 AND is_active AND exam_type='WAEC' AND has_diagram=FALSE AND explanation IS NOT NULL ORDER BY id LIMIT $2`,
            [s, l]
          )
        ).rows;
      const phy = await qs('physics', 40),
        chem = await qs('chemistry', 10);
      const ids = (a) => a.map((q) => q.id);
      let r, rs, c;
      console.log('-- free limit: 5 per subject every 6 hours');
      await wipe();
      await redis.markMiniappServed(F, ids(phy).concat(ids(chem)));
      rs = [];
      for (let i = 0; i < 6; i++) rs.push((await answer(F, phy[i].id)).s);
      ok('5 allowed, 6th refused', rs.join() === '200,200,200,200,200,429', rs.join());
      r = await answer(F, chem[0].id);
      ok('another subject still works', r.s === 200, `got ${r.s}`);
      r = await call(F, 'GET', '/question?subject=physics&examType=WAEC');
      c = await call(F, 'GET', '/question?subject=chemistry&examType=WAEC');
      ok(
        'no new question in the used-up subject only',
        r.s === 429 && c.s === 200,
        `physics ${r.s}, chemistry ${c.s}`
      );
      const u = await redis.getSubjectUsage(F, 'physics');
      ok(
        'resets within 6 hours',
        u.expiresAt - Date.now() > 0 && u.expiresAt - Date.now() <= 6 * 36e5
      );
      await wipe();
      await redis.markMiniappServed(F, ids(phy));
      rs = (await Promise.all(phy.slice(0, 20).map((q) => answer(F, q.id)))).map((x) => x.s);
      ok(
        '20 at the same moment: exactly 5 accepted',
        rs.filter((s) => s === 200).length === 5 && rs.filter((s) => s === 429).length === 15,
        `accepted ${rs.filter((s) => s === 200).length}`
      );
      const refused = phy.slice(0, 20)[rs.indexOf(429)];
      await redis.clearSession(F);
      ok(
        'a refused question can be answered later',
        refused && (await redis.claimMiniappServed(F, refused.id))
      );
      await wipe();
      await redis.markMiniappServed(F, [phy[0].id]);
      rs = (await Promise.all([...Array(10)].map(() => answer(F, phy[0].id)))).map((x) => x.s);
      c = (await redis.getSubjectUsage(F, 'physics')).count;
      ok(
        'same answer sent 10 times: counted once',
        rs.filter((s) => s === 200).length === 1 && c === 1,
        `accepted ${rs.filter((s) => s === 200).length}, counted ${c}`
      );
      await wipe();
      for (let i = 0; i < 5; i++) await redis.incrementSubjectUsage(F, 'physics');
      await redis.markMiniappServed(F, ids(phy));
      r = await answer(F, phy[0].id);
      ok('questions used in the bot count here too', r.s === 429, `got ${r.s}`);
      await wipe();
      await Promise.all([...Array(20)].map(() => redis.incrementSubjectUsage(F, 'physics')));
      c = (await redis.getSubjectUsage(F, 'physics')).count;
      ok('bot counter: 20 at the same moment counts 20', c === 20, `counted ${c}`);
      await wipe();
      await redis.markMiniappServed(P, ids(phy));
      rs = (await Promise.all(phy.slice(0, 12).map((q) => answer(P, q.id)))).map((x) => x.s);
      ok(
        'Premium has no limit',
        rs.every((s) => s === 200)
      );
      console.log('-- drills are Premium');
      await wipe();
      const tp = (
        await db.query(
          `SELECT topic FROM questions WHERE subject='physics' AND exam_type='WAEC' AND is_active AND topic<>'' GROUP BY topic ORDER BY COUNT(*) DESC LIMIT 1`
        )
      ).rows[0].topic;
      const dp = '/drill?subject=physics&topic=' + encodeURIComponent(tp);
      r = await call(F, 'GET', dp);
      ok('free student refused', r.s === 403, `got ${r.s}`);
      r = await call(P, 'GET', dp);
      ok(
        'Premium gets questions, without answers',
        r.s === 200 &&
          r.b.length > 0 &&
          r.b.every((q) => !('correct_option' in q) && !('explanation' in q))
      );
      console.log('-- bookmarks');
      for (const [t, nm] of [
        [F, 'free'],
        [P, 'Premium'],
      ]) {
        await wipe();
        r = await call(t, 'POST', '/bookmarks/' + phy[0].id);
        ok(`${nm}: can't bookmark a question they were never shown`, r.s === 403, `got ${r.s}`);
      }
      r = await call(F, 'POST', '/bookmarks/2147483000');
      ok('question that does not exist: refused', r.s === 403, `got ${r.s}`);
      await wipe();
      await redis.markMiniappServed(F, [phy[0].id]);
      r = await call(F, 'POST', '/bookmarks/' + phy[0].id);
      c = (await call(F, 'GET', '/bookmarks')).b.find((q) => q.id === phy[0].id);
      ok('skipped question can be saved', r.s === 200 && !!c, `got ${r.s}`);
      ok(
        'but its answer stays hidden',
        c && c.answered === false && !c.correct_option && !c.explanation && !c.explanation_html,
        JSON.stringify({ a: c?.answered, o: c?.correct_option })
      );
      r = await answer(F, phy[0].id);
      ok('it can still be answered after viewing bookmarks', r.s === 200, `got ${r.s}`);
      c = (await call(F, 'GET', '/bookmarks')).b.find((q) => q.id === phy[0].id);
      ok(
        'answer shows once they have tried it',
        c.correct_option === phy[0].correct_option &&
          !!c.explanation &&
          !!c.explanation_html &&
          c.answered === true
      );
      await redis.markMiniappServed(F, [phy[0].id]);
      await call(F, 'GET', '/bookmarks');
      r = await answer(F, phy[0].id);
      ok("shown again, then looked up: doesn't count", r.s === 409, `got ${r.s}`);
      r = await call(F, 'POST', '/bookmarks/' + phy[0].id);
      ok('answered question can be bookmarked', r.s === 200);
      await wipe();
      await db.addBookmark(id[F], phy[1].id);
      c = (await call(F, 'GET', '/bookmarks')).b.find((q) => q.id === phy[1].id);
      ok('skipped in the bot: saved, answer hidden', c && !c.correct_option && !c.explanation);
      console.log('-- profile');
      const me = (t, b) => call(t, 'PUT', '/me', b);
      const saved = async (t) =>
        (await db.query('SELECT exam_type,subjects FROM users WHERE id=$1', [id[t]])).rows[0];
      await wipe();
      r = await me(F, { exam_type: 'HACK' });
      ok(
        'made-up exam type refused',
        r.s === 400 && (await saved(F)).exam_type === 'WAEC',
        `got ${r.s}`
      );
      await wipe();
      r = await me(F, { subjects: ['english', '<b>x</b>'] });
      ok(
        'made-up subject refused',
        r.s === 400 && (await saved(F)).subjects.length === 2,
        `got ${r.s}`
      );
      await wipe();
      r = await me(F, { subjects: 'physics' });
      ok('subjects must be a list', r.s === 400, `got ${r.s}`);
      await wipe();
      r = await me(F, { exam_type: 'JAMB', subjects: ['nope'] });
      ok(
        'one bad value: nothing is saved',
        r.s === 400 && (await saved(F)).exam_type === 'WAEC',
        `got ${r.s}, saved ${(await saved(F)).exam_type}`
      );
      const six = ['english', 'physics', 'chemistry', 'biology', 'math', 'geography'];
      await wipe();
      r = await me(F, { subjects: six });
      ok(
        'free: more than 5 subjects refused',
        r.s === 403 && (await saved(F)).subjects.length === 2,
        `got ${r.s}`
      );
      await wipe();
      r = await me(F, { subjects: six.slice(0, 5) });
      ok('free: 5 allowed', r.s === 200, `got ${r.s}`);
      await wipe();
      r = await me(P, { subjects: six });
      ok(
        'Premium: more than 5 allowed',
        r.s === 200 && (await saved(P)).subjects.length === 6,
        `got ${r.s}`
      );
      await wipe();
      await db.query('UPDATE users SET subjects=$1 WHERE id=$2', [[...six, 'economics'], id[F]]);
      await redis.clearCachedUser(F);
      r = await me(F, { subjects: six });
      ok(
        'trial ended with 7: can remove one',
        r.s === 200 && (await saved(F)).subjects.length === 6,
        `got ${r.s}`
      );
      r = await me(F, { subjects: [...six.slice(0, 5), 'commerce'] });
      ok('but not swap one for another while over 5', r.s === 403, `got ${r.s}`);
      await wipe();
      r = await me(P, { subjects: ['physics', 'physics', 'chemistry'] });
      ok(
        'English is kept and duplicates removed',
        (await saved(P)).subjects.join() === 'english,physics,chemistry',
        (await saved(P)).subjects.join()
      );
      await wipe();
      await call(F, 'GET', '/me');
      r = await me(F, { exam_type: 'JAMB' });
      c = await call(F, 'GET', '/me');
      ok(
        'change shows straight away',
        r.b.exam_type === 'JAMB' && c.b.exam_type === 'JAMB',
        `reply ${r.b.exam_type}, next ${c.b.exam_type}`
      );
      console.log('-- leaderboard');
      await wipe();
      await redis.markMiniappServed(P, ids(phy));
      for (const q of phy.slice(0, 6)) await answer(P, q.id, q.correct_option);
      r = await call(P, 'GET', '/leaderboard');
      c = await db.getLeaderboardRank(P);
      ok(
        'shows the same rank as the bot',
        c !== null && r.b.myRank === c,
        `mini app ${r.b.myRank}, bot ${c}`
      );
      console.log('-- JAMB CBT simulator');
      await wipe();
      r = await call(F, 'GET', '/jamb/subjects');
      const jambSubjs = r.b?.subjects || [];
      ok(
        'lists available JAMB subjects with English first',
        r.s === 200 && jambSubjs.length >= 4 && jambSubjs[0].subject === 'english',
        `status ${r.s}, count ${jambSubjs.length}`
      );
      const fourJamb = jambSubjs.slice(0, 4).map((x) => x.subject);
      r = await call(F, 'POST', '/jamb/start', { subjects: fourJamb, mode: 'mini' });
      ok('free student refused JAMB CBT start', r.s === 403, `got ${r.s}`);
      r = await call(P, 'POST', '/jamb/start', { subjects: fourJamb.slice(0, 3), mode: 'mini' });
      ok('rejects fewer than 4 subjects', r.s === 400, `got ${r.s}`);
      r = await call(P, 'POST', '/jamb/start', { subjects: fourJamb, mode: 'bogus' });
      ok('rejects unknown mode', r.s === 400, `got ${r.s}`);
      r = await call(P, 'POST', '/jamb/start', { subjects: fourJamb, mode: 'mini' });
      const jambStart = r.b;
      const allJambQs = (jambStart?.sections || []).flatMap((sec) => sec.questions);
      ok(
        'Premium starts 4-subject JAMB mock with zero answer leakage',
        r.s === 200 &&
          jambStart.sections?.length === 4 &&
          jambStart.sections[0].subject === 'english' &&
          allJambQs.length > 0 &&
          allJambQs.every((q) => !('correct_option' in q) && !('explanation' in q)),
        `status ${r.s}, sections ${jambStart?.sections?.length}, qs ${allJambQs.length}`
      );
      // Load real correct answers from DB to verify server-side grading math
      const keyRows = (
        await db.query('SELECT id, correct_option FROM questions WHERE id = ANY($1::int[])', [
          allJambQs.map((q) => q.id),
        ])
      ).rows;
      const keyMap = new Map(keyRows.map((row) => [row.id, row.correct_option]));
      // Answer English 100% right, leave other 3 subjects blank -> expected ~100/400
      const submittedAnswers = {};
      for (const q of jambStart.sections[0].questions) {
        submittedAnswers[String(q.id)] = keyMap.get(q.id);
      }
      r = await call(F, 'POST', '/jamb/submit', {
        sessionId: jambStart.sessionId,
        answers: submittedAnswers,
        durationSecs: 120,
      });
      ok('free user cannot submit someone else’s JAMB mock', r.s === 403, `got ${r.s}`);
      r = await call(P, 'POST', '/jamb/submit', {
        sessionId: jambStart.sessionId,
        answers: submittedAnswers,
        durationSecs: 120,
      });
      const sub = r.b;
      ok(
        'grades server-side and returns /400 score + review',
        r.s === 200 &&
          sub.jambScore === 100 &&
          sub.maxScore === 400 &&
          sub.subjects?.length === 4 &&
          sub.subjects[0].jambScore === 100 &&
          sub.subjects[1].jambScore === 0 &&
          Object.keys(sub.review || {}).length === allJambQs.length,
        `status ${r.s}, score ${sub?.jambScore}/${sub?.maxScore}`
      );
      const sessSaved = (
        await db.query('SELECT subject, total_questions, correct_count FROM sessions WHERE id=$1', [
          jambStart.sessionId,
        ])
      ).rows[0];
      ok(
        'persists JAMB mock session and attempts to Postgres',
        sessSaved &&
          sessSaved.subject === '__jamb_mock__' &&
          sessSaved.total_questions === allJambQs.length &&
          sessSaved.correct_count === jambStart.sections[0].questions.length,
        JSON.stringify(sessSaved)
      );
      r = await call(P, 'POST', '/jamb/submit', {
        sessionId: jambStart.sessionId,
        answers: submittedAnswers,
        durationSecs: 120,
      });
      ok('blocks duplicate submission of same JAMB mock', r.s === 409, `got ${r.s}`);
    } catch (e) {
      bad++;
      console.log('ERROR', e.stack);
    } finally {
      if (mine) {
        await wipe();
        for (const t of [F, P]) if (id[t]) await db.query('DELETE FROM users WHERE id=$1', [id[t]]);
        for (const t of [F, P]) await redis.deleteUserData(t);
        console.log(
          'test students left behind:',
          (await db.query('SELECT 1 FROM users WHERE telegram_id=ANY($1::bigint[])', [[F, P]]))
            .rowCount
        );
      }
      console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`);
      process.exit(bad ? 1 : 0);
    }
  });
