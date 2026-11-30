// Challenge rooms: lobby, room size, answers, leaving, consent and a full game.
const { ROOT: B } = require('./setup');
const fs = require('fs'),
  req = require;
const H = B + '/dist/src/bot/handlers/',
  db = req(B + '/dist/src/db/index.js'),
  redis = req(B + '/dist/src/services/redis.js'),
  ch = req(H + 'challenge.js'),
  pr = req(H + 'practice.js');
const router = fs.existsSync(H + 'answers.js') ? req(H + 'answers.js').routeAnswer : null;
const ID = [...Array(14)].map((_, i) => 9000000000000010 + i),
  [C, A, X, NEW, NOC, KID, KIDOK] = ID;
let n = 0,
  bad = 0,
  mine = false,
  rooms = [];
const ok = (nm, c, x = '') => {
  n++;
  if (!c) bad++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${nm}  ${c ? '' : x}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let out = [];
const tg = {
  sendMessage: async (to, text, o) => {
    out.push({ to: Number(to), text, kb: o?.reply_markup?.inline_keyboard });
  },
  sendPhoto: async (to, _, o) => {
    out.push({ to: Number(to), text: o.caption, kb: o.reply_markup?.inline_keyboard });
  },
};
const ctx = (id, data, text) => ({
  from: { id, first_name: 'P' + (id % 100), username: null },
  telegram: tg,
  message: text ? { text } : undefined,
  callbackQuery: data ? { data } : undefined,
  answerCbQuery: async (t) => {
    if (t) out.push({ to: id, alert: t });
  },
  reply: async (t, o) => tg.sendMessage(id, t, o),
  replyWithPhoto: async (p, o) => tg.sendPhoto(id, p, o),
  replyWithDice: async () => {},
  editMessageText: async (t, o) => tg.sendMessage(id, t, o),
});
const to = (id) => out.filter((m) => m.to === id);
const said = (id, re) => to(id).some((m) => re.test(m.text || m.alert || ''));
const btn = (id, re) => {
  for (const m of [...to(id)].reverse())
    for (const b of (m.kb || []).flat()) if (re.test(b.callback_data || '')) return b.callback_data;
  return null;
};
// Same routing as index.ts
const tap = async (id, data) => {
  const c = ctx(id, data);
  if (data.startsWith('answer:')) {
    if (router) return router(c);
    const s = await redis.getSession(id);
    return s?.mode === 'challenge' ? ch.handleChallengeAnswer(c) : pr.handleAnswer(c);
  }
  if (data.startsWith('challenge:next')) return ch.handleChallengeNext(c);
  if (data.startsWith('challenge:finish')) return ch.handleChallengeFinish(c);
  if (data.startsWith('challenge:start_now:')) return ch.handleChallengeStartNow(c);
  if (data.startsWith('challenge:ready:')) return ch.handleChallengeReady(c);
  if (data.startsWith('challenge:leave:')) return ch.handleChallengeLeave(c);
  throw new Error('no route ' + data);
};
const part = async (r, id) =>
  (
    await db.query('SELECT * FROM room_participants WHERE room_id=$1 AND telegram_id=$2', [
      r.id,
      id,
    ])
  ).rows[0];
const count = async (r) =>
  (await db.query('SELECT COUNT(*)::int n FROM room_participants WHERE room_id=$1', [r.id])).rows[0]
    .n;
const status = async (r) =>
  (await db.query('SELECT status FROM practice_rooms WHERE id=$1', [r.id])).rows[0].status;
const reset = async () => {
  out = [];
  for (const id of ID) {
    await redis.clearSession(id);
    for (const l of ['challenge:answer', 'challenge:next', 'practice:answer'])
      await redis.releaseLockForTest?.(id, l);
  }
};
const mk = async (o = {}) => {
  const r = await db.createRoom({
    creatorTelegramId: C,
    subject: 'physics',
    examType: 'WAEC',
    year: null,
    numQuestions: o.q || 3,
    timeLimitSecs: 600,
    expectedPlayers: o.max || 5,
  });
  rooms.push(r.id);
  for (const id of o.in || [C, A]) {
    await db.query(
      'INSERT INTO room_participants(room_id,telegram_id,first_name,ready) VALUES($1,$2,$3,$4)',
      [r.id, id, 'P' + (id % 100), !o.unready]
    );
    await redis.setSession(id, { step: 'challenge_lobby', roomCode: r.code });
  }
  return r;
};
const go = async (r) => {
  const p = await db.getRoomParticipants(r.id);
  await ch.startChallengeCron(tg, r, p);
};
(async () => {
  try {
    if (
      (await db.query('SELECT 1 FROM users WHERE telegram_id=ANY($1::bigint[])', [ID])).rowCount ||
      (await db.query('SELECT 1 FROM room_participants WHERE telegram_id=ANY($1::bigint[])', [ID]))
        .rowCount
    )
      throw new Error('test ids exist, not touching them');
    mine = true;
    for (const id of ID)
      if (id !== NEW)
        await db.query(
          `INSERT INTO users(telegram_id,first_name,notifications_enabled,plan,plan_expires_at,exam_type,subjects,age_group,consent_given_at,guardian_consent_at) VALUES($1,$2,false,'premium',NOW()+INTERVAL '9 days','WAEC',ARRAY['english','physics'],$3,$4,$5)`,
          [
            id,
            'P' + (id % 100),
            id === NOC ? null : [KID, KIDOK].includes(id) ? 'under18' : 'adult',
            id === NOC || id === KID ? null : new Date(),
            id === KIDOK ? new Date() : null,
          ]
        );
    let r, r2, b, b2, p, s;
    console.log('-- lobby');
    await reset();
    r = await mk();
    await tap(A, 'challenge:start_now:' + r.code);
    ok('Start Now: other players are refused', (await status(r)) === 'waiting');
    await tap(C, 'challenge:start_now:' + r.code);
    ok(
      'Start Now: works for the creator, and everyone gets a question',
      (await status(r)) === 'active' && !!btn(C, /^answer:/) && !!btn(A, /^answer:/),
      await status(r)
    );
    await reset();
    r = await mk({ in: [C] });
    await ch.handleChallengeJoin(ctx(A), r.code);
    ok(
      'others are told someone joined, not the person joining',
      said(C, /joined the room/) && !said(A, /joined the room/),
      JSON.stringify(to(A).map((m) => m.text?.slice(0, 40)))
    );
    out = [];
    await ch.handleChallengeJoin(ctx(A), r.code);
    ok('reopening the link does not announce them again', !said(C, /joined the room/));
    out = [];
    await ch.handleChallengeJoin(ctx(C), r.code);
    ok(
      'creator reopening the link keeps Start Now and the crown',
      !!btn(C, /start_now/) && to(C).some((m) => /P10 👑/.test(m.text || ''))
    );
    await reset();
    r = await mk({ in: [C] });
    await ch.handleChallengeJoin(ctx(A), r.code.toLowerCase());
    ok('link works in lower case', !!(await part(r, A)));
    await reset();
    r = await mk({ unready: true });
    out = [];
    await tap(X, 'challenge:ready:' + r.code);
    ok(
      'outsider tapping Ready sends nothing to the room',
      !said(C, /is ready/) && !said(A, /is ready/)
    );
    out = [];
    await tap(A, 'challenge:ready:' + r.code);
    ok(
      'Ready: others are told, not the player',
      said(C, /is ready/) && !said(A, /P11<\/b> is ready/)
    );
    out = [];
    await tap(A, 'challenge:ready:' + r.code);
    ok('tapping Ready twice announces it once', !said(C, /is ready/));
    console.log('-- room size');
    await reset();
    r = await mk({ in: [C], max: 3 });
    await db.query('UPDATE room_participants SET ready=false WHERE room_id=$1', [r.id]);
    await Promise.all(ID.slice(7, 14).map((id) => ch.handleChallengeJoin(ctx(id), r.code)));
    ok(
      '7 join at once, 2 places left: room has exactly 3',
      (await count(r)) === 3,
      `has ${await count(r)}`
    );
    ok(
      'the other 5 are told it is full',
      ID.slice(7, 14).filter((id) => said(id, /full/i)).length === 5,
      `told ${ID.slice(7, 14).filter((id) => said(id, /full/i)).length}`
    );
    await reset();
    r = await mk({ max: 2 });
    await ch.handleChallengeCodeInput(ctx(X, null, r.code));
    ok('joining by code follows the limit too', !(await part(r, X)) && said(X, /full/i));
    await reset();
    r = await mk({ max: 3 });
    out = [];
    await ch.handleChallengeJoin(ctx(A), r.code);
    ok('a player already in can reopen it', said(A, /Challenge Room/) && !said(A, /full/i));
    let lost = 0;
    for (let i = 0; i < 15; i++) {
      await reset();
      r = await mk({ max: 9 });
      await Promise.all([
        tap(C, 'challenge:start_now:' + r.code).then(async () => {
          if ((await status(r)) === 'waiting') await go(r);
        }),
        ch.handleChallengeJoin(ctx(X), r.code),
      ]);
      const in_ = !!(await part(r, X));
      s = await redis.getSession(X);
      if (in_ && !(s?.mode === 'challenge' && btn(X, /^answer:/))) lost++;
    }
    ok(
      'joining as it starts: in with a question, or refused (15 rounds)',
      lost === 0,
      `${lost} of 15 left without a question`
    );
    console.log('-- answers');
    await reset();
    r = await mk();
    await go(r);
    b = btn(C, /^answer:A/);
    await tap(C, b);
    await wait(2200);
    await tap(C, b);
    p = await part(r, C);
    ok(
      'old answer button does not answer the next question',
      p.total_answered === 1 && p.current_q_idx === 1,
      `answered ${p.total_answered}`
    );
    ok(
      'player is told why',
      to(C).some((m) => m.alert)
    );
    await reset();
    r = await mk();
    await go(r);
    await wait(2200);
    for (let i = 0; i < 3; i++) {
      await tap(C, btn(C, /^answer:A/));
      if (i < 2) {
        out = out.filter((m) => m.to !== C);
        await ch.handleChallengeNext(ctx(C, 'challenge:next'));
        if (!btn(C, /^answer:/)) {
          await wait(2100);
          await ch.handleChallengeNext(ctx(C, 'challenge:next'));
        }
      }
    }
    p = await part(r, C);
    ok(
      'fast player: no answers are lost',
      p.total_answered === 3,
      `answered ${p.total_answered} of 3`
    );
    await reset();
    await wait(2200);
    r = await mk();
    await go(r);
    b = btn(C, /^answer:A/);
    await Promise.all([...Array(10)].map(() => tap(C, b)));
    p = await part(r, C);
    ok(
      '10 taps at the same moment count once',
      p.total_answered === 1,
      `answered ${p.total_answered}`
    );
    await reset();
    await wait(2200);
    r = await mk({ q: 1 });
    await go(r);
    b = btn(C, /^answer:A/);
    await tap(C, b);
    b2 = btn(C, /finish/);
    await wait(2200);
    r2 = await mk();
    await go(r2);
    await tap(C, b);
    p = await part(r2, C);
    ok(
      "an earlier game's answer button does nothing in a new game",
      p.total_answered === 0,
      `answered ${p.total_answered}`
    );
    await tap(C, b2);
    p = await part(r2, C);
    ok(
      "an earlier game's Finish button does not end a new game",
      p.finished === false && (await redis.getSession(C))?.mode === 'challenge'
    );
    await wait(2200);
    await tap(C, 'answer:A');
    p = await part(r2, C);
    ok(
      'a practice answer button does nothing in a challenge',
      p.total_answered === 0,
      `answered ${p.total_answered}`
    );
    await reset();
    await wait(2200);
    r = await mk();
    await go(r);
    b = btn(C, /^answer:A/);
    const q = await db.getQuestionById(r.question_ids[0]);
    await redis.setSession(C, {
      mode: 'practice',
      subject: 'physics',
      sessionId: 'audit',
      qNum: 1,
      currentQuestion: q,
      startTime: Date.now(),
    });
    await tap(C, b);
    await wait(300);
    const at = (
      await db.query(
        'SELECT COUNT(*)::int n FROM attempts a JOIN users u ON u.id=a.user_id WHERE u.telegram_id=$1',
        [C]
      )
    ).rows[0].n;
    ok('a challenge answer button does nothing in practice', at === 0, `logged ${at}`);
    await reset();
    await wait(2200);
    r = await mk();
    await go(r);
    s = await redis.getSession(C);
    delete s.taggedButtons;
    await redis.setSession(C, s);
    await tap(C, 'answer:A');
    p = await part(r, C);
    ok(
      'games already running when we deploy still work',
      p.total_answered === 1,
      `answered ${p.total_answered}`
    );
    await reset();
    await wait(2200);
    r = await mk();
    await go(r);
    await tap(C, btn(C, /^answer:A/));
    await redis.updateSession(C, { currentQIdx: 0 });
    out = [];
    await wait(2100);
    await ch.handleChallengeNext(ctx(C, 'challenge:next'));
    ok(
      'if the saved session falls behind, Next still shows the right question',
      to(C).some((m) => /Question 2\/3/.test(m.text || '')),
      (to(C)[0]?.text || '').slice(0, 60)
    );
    console.log('-- leaving');
    await reset();
    r = await mk();
    out = [];
    await tap(C, 'challenge:leave:' + r.code);
    ok(
      'creator leaves the lobby: room is cancelled and players are told',
      (await status(r)) === 'ended' && said(A, /cancelled/i),
      await status(r)
    );
    await reset();
    r = await mk();
    await go(r);
    out = [];
    await tap(C, 'challenge:leave:' + r.code);
    ok(
      'old Leave button during a game does not end or leave it',
      (await status(r)) === 'active' &&
        !!(await part(r, C)) &&
        (await redis.getSession(C))?.mode === 'challenge',
      `${await status(r)}, in=${!!(await part(r, C))}`
    );
    await reset();
    r = await mk();
    out = [];
    await tap(X, 'challenge:leave:' + r.code);
    ok(
      'outsider tapping Leave sends nothing to the room',
      !said(C, /left the room/) && !said(A, /left the room/)
    );
    await reset();
    r = await mk();
    await redis.setSession(A, { mode: 'practice', subject: 'physics' });
    await tap(A, 'challenge:leave:' + r.code);
    ok(
      'leaving does not clear a practice session',
      !(await part(r, A)) && (await redis.getSession(A))?.mode === 'practice'
    );
    console.log('-- sign-up and consent');
    await reset();
    r = await mk({ in: [C] });
    await ch.handleChallengeJoin(ctx(NEW), r.code);
    ok(
      'never signed up: not added, asked to sign up',
      !(await part(r, NEW)) && said(NEW, /Terms|Privacy|agree/i),
      `added=${!!(await part(r, NEW))}`
    );
    for (const [id, nm] of [
      [NOC, 'no consent yet'],
      [KID, 'under 18, guardian has not agreed'],
    ]) {
      await ch.handleChallengeJoin(ctx(id), r.code);
      const l = !!(await part(r, id));
      await ch.handleChallengeCodeInput(ctx(id, null, r.code));
      ok(
        `${nm}: not added by link or code`,
        !l && !(await part(r, id)),
        `link=${l}, code=${!!(await part(r, id))}`
      );
    }
    await ch.handleChallengeJoin(ctx(KIDOK), r.code);
    ok('under 18, guardian agreed: can join', !!(await part(r, KIDOK)));
    console.log('-- a full game');
    await reset();
    await wait(2200);
    r = await mk({ q: 2 });
    await go(r);
    for (const id of [C, A]) {
      for (let i = 0; i < 2; i++) {
        await tap(id, btn(id, /^answer:A/));
        if (i < 1) await ch.handleChallengeNext(ctx(id, 'challenge:next'));
        await wait(2100);
      }
      await tap(id, btn(id, /finish/));
    }
    ok(
      'both finish: room ends, each gets the results once',
      (await status(r)) === 'ended' &&
        [C, A].every(
          (id) => to(id).filter((m) => /Challenge Results/.test(m.text || '')).length === 1
        ),
      await status(r)
    );
    ok(
      '"has finished" goes to the other player only',
      said(A, /P10<\/b> has finished/) && !said(C, /P10<\/b> has finished/)
    );
  } catch (e) {
    bad++;
    console.log('ERROR', e.stack);
  } finally {
    if (mine) {
      if (rooms.length)
        await db.query('DELETE FROM practice_rooms WHERE id=ANY($1::int[])', [rooms]);
      await db.query('DELETE FROM room_participants WHERE telegram_id=ANY($1::bigint[])', [ID]);
      await wait(300);
      for (const t of ['attempts', 'sr_cards', 'achievements', 'bookmarks'])
        await db.query(
          `DELETE FROM ${t} WHERE user_id IN (SELECT id FROM users WHERE telegram_id=ANY($1::bigint[]))`,
          [ID]
        );
      await db.query('DELETE FROM users WHERE telegram_id=ANY($1::bigint[])', [ID]);
      for (const id of ID) await redis.deleteUserData(id);
      console.log(
        'left behind: users',
        (await db.query('SELECT 1 FROM users WHERE telegram_id=ANY($1::bigint[])', [ID])).rowCount,
        '| players',
        (
          await db.query('SELECT 1 FROM room_participants WHERE telegram_id=ANY($1::bigint[])', [
            ID,
          ])
        ).rowCount,
        '| rooms',
        rooms.length
          ? (await db.query('SELECT 1 FROM practice_rooms WHERE id=ANY($1::int[])', [rooms]))
              .rowCount
          : 0
      );
    }
    console.log(bad ? `${bad} of ${n} FAILED` : `ALL ${n} PASSED`);
    process.exit(bad ? 1 : 0);
  }
})();
