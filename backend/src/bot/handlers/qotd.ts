// src/bot/handlers/qotd.ts — Question of the Day answer handler
import * as db from '../../db';
import * as redis from '../../services/redis';
import * as referrals from '../../services/referrals';
import {
  correctAnswer,
  formatStreakCard,
  freePassPromoKeyboard,
  freePassPromoMessage,
  qotdResultKeyboard,
  SUBJECT_WINDOW_HRS,
} from '../formatter';

const VALID_QOTD_OPTIONS = new Set(['A', 'B', 'C', 'D', 'E']);

// QOTD answer is handled outside a session — look up the question directly
export async function handleQOTDAnswer(ctx: any, questionId: string, option: string): Promise<void> {
  const qId = parseInt(questionId, 10);
  const opt = (option || '').toUpperCase();
  if (!Number.isSafeInteger(qId) || qId <= 0 || !VALID_QOTD_OPTIONS.has(opt)) {
    await ctx.answerCbQuery().catch(() => {});
    return;
  }

  // Prevent double-answering — look up user & question first so an unknown user or
  // missing question doesn't burn the user's daily QOTD slot in Redis.
  const date = new Date(Date.now() + 3600_000).toISOString().split('T')[0]; // WAT date
  const [user, q] = await Promise.all([
    db.getUser(ctx.from.id),
    db.getQuestionById(qId),
  ]);

  if (!user || !q) { await ctx.answerCbQuery().catch(() => {}); return; }

  const answeredOk = await redis.markQOTDAnswered(ctx.from.id, date);
  if (!answeredOk) {
    await ctx.answerCbQuery("You already answered today's question!", { show_alert: true });
    return;
  }
  await ctx.answerCbQuery();

  const isCorrect = opt === q.correct_option;

  // Fire-and-forget: the user doesn't need this write acknowledged to see their result.
  db.logAttempt({
    userId: user.id,
    questionId: q.id,
    selectedOption: opt,
    isCorrect,
    sessionId: `qotd_${date}`,
  })
    .then(() => referrals.rewardReferrer(user, ctx.telegram))
    .catch((err) => console.error('[handleQOTDAnswer] logAttempt persist error:', err));
  const streakPromise = db.updateStreak(ctx.from.id).catch((err) => {
    console.error('[handleQOTDAnswer] updateStreak error:', err);
    return undefined;
  });

  await ctx.reply(
    `📅 <b>Question of the Day: Result</b>\n\n${correctAnswer(q, opt)}`,
    {
      parse_mode: 'HTML',
      reply_markup: qotdResultKeyboard(q.id, q.question_text.includes('*')),
    }
  );

  const streakResult = await streakPromise;
  if (streakResult?.isFirstToday) {
    const weekActivity = await db.getWeeklyActivity(user.id);
    await ctx.reply(formatStreakCard(streakResult.streak, weekActivity), { parse_mode: 'HTML' });
  }

  if (user.plan !== 'premium') {
    const shouldNudge = await redis.claimOnce(
      `free_pass_promo:${ctx.from.id}`,
      SUBJECT_WINDOW_HRS * 3600
    ).catch(() => false);
    if (shouldNudge) {
      await ctx.reply(freePassPromoMessage(), {
        parse_mode: 'HTML',
        reply_markup: freePassPromoKeyboard(false),
      });
    }
  }
}
