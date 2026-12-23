// src/services/cron.ts
import cron from 'node-cron';
import axios from 'axios';
import { v4 as uuidv4 } from 'uuid';
import * as db from '../db';
import * as redis from './redis';
import * as payments from './payments';
import * as outreach from './outreach';
import { deleteAccount } from './accountDeletion';
import {
  sendBroadcast,
  isValidBroadcastTarget,
  isValidBroadcastCta,
  buildBroadcastKeyboard,
} from './broadcast';
import { refreshPricing, getPricing } from './pricing';
import { TRIAL_LABEL } from './trial';
import * as fmt from '../bot/formatter';
import { sendQuestionToChat } from '../bot/sendQuestion';
import { SUBJECT_MAP, SUBJECT_EMOJI, examCountdown } from '../bot/formatter';
import { endExpiredRoom } from '../bot/handlers/challenge';

// Picks a question from one of the user's own weak topics (accuracy < 100% over
// the last 7 days, >=2 attempts — same bar as db.getWeakTopicsAllSubjects). Returns
// null if the user has no qualifying weak topic yet, or no matching question exists.
async function pickWeakTopicQuestion(
  userId: number,
  subjects: string[],
  examType: string | null,
  excludeIds: number[] = []
): Promise<number | null> {
  if (!subjects.length) return null;
  const weakTopics = await db.getWeakTopicsAllSubjects(userId, subjects);
  if (!weakTopics.length) return null;

  const { subject, topic } = weakTopics[Math.floor(Math.random() * weakTopics.length)];
  const params: any[] = [subject, topic];
  let examClause = '';
  if (examType) { params.push(examType); examClause = `AND q.exam_type = $${params.length}`; }
  let excludeClause = '';
  if (excludeIds.length) { params.push(excludeIds); excludeClause = `AND q.id != ALL($${params.length})`; }
  const { rows } = await db.query(
    `SELECT q.id FROM questions q
     WHERE q.is_active = TRUE
       AND q.subject = $1 AND q.topic = $2
       AND q.explanation IS NOT NULL AND length(q.explanation) > 20
       ${examClause}
       ${excludeClause}
     ORDER BY RANDOM() LIMIT 1`,
    params
  );
  return rows[0]?.id ?? null;
}

// node-cron catches a rejected task internally (so a failure never crashes the process)
// but only emits an unlistened 'task-failed' event — a transient DB hiccup during, say,
// the hourly expired-subscription check silently no-ops that entire run with zero
// console output and no alert. Wrapping every scheduled task through this gives each one
// the same logging + system_alerts row the QOTD cron already had.
function safeCron(pattern: string, name: string, task: () => Promise<void>, options?: any): void {
  cron.schedule(pattern, async () => {
    try {
      await outreach.runAsJob(name, task);
    } catch (e: any) {
      console.error(`[CRON] ${name} error:`, e);
      await db.createAlert(`cron:${name}`, e?.message || String(e), 'warning').catch(() => {});
    }
  }, options);
}

export default function startCrons(rawBot: any): void {
  // Same bot, but sends made inside a cron job are recorded per user (bot_message_log)
  // so the admin "Messages" tab shows automatic nudges, not just admin broadcasts/DMs.
  const bot = { telegram: outreach.withSendLogging(rawBot.telegram) };

  // ── Every 15s — manage challenge rooms ────────────────────────────────────
  // startRoom/endRoom are status-guarded so a re-processed room is a no-op even if this
  // tick does overlap — this flag is the cheap first line of defense so a slow tick
  // (busy lobby, slow Telegram API) doesn't even attempt to re-query/re-send at all.
  let challengeTickRunning = false;
  setInterval(async () => {
    if (challengeTickRunning) return;
    challengeTickRunning = true;
    try {
      // Start waiting rooms whose 60s lobby timer has expired
      const expiredLobbies = await db.getExpiredLobbyRooms();
      for (const room of expiredLobbies) {
        const participants = await db.getRoomParticipants(room.id);
        if (participants.length === 0) { await db.endRoom(room.id); continue; }
        const { startChallengeCron } = await import('../bot/handlers/challenge');
        await startChallengeCron(bot.telegram, room);
      }
      // End active rooms whose overall time has expired
      const expired = await db.getExpiredActiveRooms();
      for (const room of expired) {
        await endExpiredRoom(bot.telegram, room);
      }
    } catch (e) {
      console.error('[CRON] challenge room error:', e);
    } finally {
      challengeTickRunning = false;
    }
  }, 15_000);

  // Recover any scheduled broadcasts left in 'sending' state by a crash/redeploy.
  db.recoverStaleScheduledBroadcasts()
    .then((ids) => {
      if (ids.length > 0) {
        console.warn(`[CRON] Recovered ${ids.length} interrupted scheduled broadcast(s): ${ids.join(', ')}`);
        return db.createAlert(
          'cron:scheduled-broadcasts',
          `Scheduled broadcast(s) #${ids.join(', #')} interrupted by restart/redeploy`,
          'warning'
        );
      }
    })
    .catch((e) => console.error('[CRON] Failed to recover stale scheduled broadcasts:', e));

  // ── Every minute — dispatch due scheduled admin broadcasts ────────────────
  let scheduledBroadcastRunning = false;
  safeCron('* * * * *', 'scheduled-broadcasts', async () => {
    if (scheduledBroadcastRunning) return;
    scheduledBroadcastRunning = true;
    try {
      while (true) {
        const job = await db.claimNextDueScheduledBroadcast();
        if (!job) break;
        try {
          if (!isValidBroadcastTarget(job.target)) {
            throw new Error(`Invalid target: ${job.target}`);
          }
          const cta = isValidBroadcastCta(job.cta) ? job.cta : 'none';
          // Pass rawBot (not the bot_message_log-wrapped bot) because sendBroadcast
          // records delivery in admin_message_log/admin_message_recipients.
          const result = await sendBroadcast(rawBot, job.message, job.target, job.created_by, undefined, cta);
          await db.completeScheduledBroadcast(job.id, result);
          console.log(
            `[CRON] Scheduled broadcast #${job.id} (${job.target}) sent: ${result.sent}/${result.total} (${result.failed} failed)`
          );
        } catch (err: any) {
          const msg = err?.message || String(err);
          console.error(`[CRON] Scheduled broadcast #${job.id} failed:`, err);
          await db.failScheduledBroadcast(job.id, msg).catch(() => {});
          await db.createAlert('cron:scheduled-broadcasts', `Broadcast #${job.id} failed: ${msg}`, 'warning').catch(() => {});
        }
      }
    } finally {
      scheduledBroadcastRunning = false;
    }
  });

  // ── Daily 11:15am WAT (10:15am UTC) — Day Pass -> Weekly upsell nudge ─────
  safeCron(
    '15 10 * * *',
    'day-pass-upsell',
    async () => {
      const { rows } = await db.query(
        `SELECT u.id, u.telegram_id, u.first_name
         FROM users u
         WHERE u.plan = 'free'
           AND u.notifications_enabled = TRUE
           AND u.blocked_at IS NULL
           AND (u.day_pass_upsell_sent_at IS NULL OR u.day_pass_upsell_sent_at < NOW() - INTERVAL '14 days')
           AND EXISTS (
             SELECT 1 FROM subscriptions s
             WHERE s.user_id = u.id
               AND s.plan = 'daily'
               AND s.status = 'expired'
               AND s.expires_at BETWEEN NOW() - INTERVAL '48 hours' AND NOW() - INTERVAL '12 hours'
           )
           AND NOT EXISTS (
             SELECT 1 FROM subscriptions s
             WHERE s.user_id = u.id AND s.status = 'active' AND s.expires_at > NOW()
           )`
      );

      if (rows.length === 0) return;

      const p = getPricing();
      const replyMarkup = buildBroadcastKeyboard('subscribe_passes');
      let sent = 0;

      for (const user of rows) {
        if (!(await outreach.claimBudget(user.telegram_id))) continue;
        const msg =
          `⚡ <b>Your Day Pass ended, ${fmt.escHtml(user.first_name)}!</b>\n\n` +
          `Need more time to practise? Instead of renewing daily, grab the <b>Weekly Plan (₦${p.weekly_ngn.toLocaleString()})</b> for 7 full days of unlimited past questions, CBT mocks, and topic drills — or grab another <b>₦${p.daily_ngn.toLocaleString()} Day Pass</b> anytime 👇`;
        try {
          await bot.telegram.sendMessage(user.telegram_id, msg, {
            parse_mode: 'HTML',
            ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
          });
          await db.query(`UPDATE users SET day_pass_upsell_sent_at = NOW() WHERE id = $1`, [user.id]);
          sent++;
        } catch (err) {
          await outreach.refundBudget(user.telegram_id);
          await outreach.noteSendFailure(user.telegram_id, err);
        }
        await new Promise((r) => setTimeout(r, 40));
      }

      if (sent > 0) console.log(`[CRON] Day Pass -> Weekly upsell sent to ${sent}/${rows.length} users`);
    },
    { timezone: 'UTC' } as any
  );

  // ── Every midnight WAT (UTC+1) — reset daily counts ─────────────────────
  safeCron(
    '0 23 * * *',
    'daily-reset',
    async () => {
      // WAT midnight = 23:00 UTC
      console.log('[CRON] Resetting daily question counts and broken streaks...');
      await db.query(`UPDATE users SET daily_count = 0, daily_reset_at = CURRENT_DATE`);
      // Reset streak for users who missed yesterday (WAT).
      // At 23:00 UTC = 00:00 WAT: "yesterday WAT" = CURRENT_DATE (UTC).
      // last_active_date is now stored as WAT date strings.
      const { rowCount } = await db.query(`
        UPDATE users SET streak = 0
        WHERE streak > 0
          AND (last_active_date IS NULL OR last_active_date < CURRENT_DATE)
          AND NOT (
            plan = 'premium'
            AND streak_freeze_used_at = CURRENT_DATE
          )
      `);
      console.log(`[CRON] Broke streaks for ${rowCount} inactive users`);
      // Keep the per-user automatic-message log small (admin view only needs recent history).
      await db.query(`DELETE FROM bot_message_log WHERE sent_at < NOW() - INTERVAL '90 days'`);
    },
    { timezone: 'UTC' } as any
  );

  // ── Every hour — refresh pricing cache (backstop; updatePricing() already
  // refreshes it immediately on admin edit — this just guards against drift) ──
  safeCron('0 * * * *', 'pricing-refresh', async () => {
    await refreshPricing().catch((e) => console.error('[CRON] pricing refresh error:', e.message));
  });

  // ── Every hour — check expired subscriptions ──────────────────────────────
  safeCron('0 * * * *', 'expired-subscriptions', async () => {
    const expired = await payments.checkExpiredSubscriptions();
    for (const user of expired) {
      if (!user.notifications_enabled || user.blocked_at) continue;
      try {
        const text = user.was_trial
          ? fmt.trialEndedMessage(user.first_name)
          : `⏰ <b>Your ExamBuddie Premium has expired, ${fmt.escHtml(user.first_name)}!</b>\n\nYou're back on the free plan (${fmt.SUBJECT_Q_LIMIT} questions per subject every ${fmt.SUBJECT_WINDOW_HRS} hours). Renew to keep unlimited access 👇`;
        await bot.telegram.sendMessage(user.telegram_id, text, {
          parse_mode: 'HTML',
          reply_markup: fmt.subscribeKeyboard(),
        });
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (expired.length > 0)
      console.log(`[CRON] Downgraded ${expired.length} expired subscriptions`);
  });

  // ── 3-day expiry reminders — runs daily at 9am WAT (8am UTC) ──────────────
  // Skips welcome-trial users (they get the personal trial-ending recap below
  // instead) and anyone on a live auto-renewing plan (nothing for them to do).
  safeCron('0 8 * * *', 'expiry-reminders', async () => {
    const { rows } = await db.query(
      `SELECT telegram_id, first_name, plan_expires_at
       FROM users
       WHERE plan = 'premium'
       AND plan_expires_at BETWEEN NOW() AND NOW() + INTERVAL '3 days'
       AND notifications_enabled = true AND blocked_at IS NULL
       AND NOT (${db.ON_TRIAL_SQL})
       AND NOT EXISTS (
         SELECT 1 FROM subscriptions s
         WHERE s.user_id = users.id AND s.status = 'active' AND s.expires_at > NOW()
           AND s.plan = 'daily'
       )
       AND NOT EXISTS (
         SELECT 1 FROM subscriptions s
         WHERE s.user_id = users.id AND s.status = 'active'
           AND s.is_recurring = TRUE AND s.cancelled_at IS NULL
           AND s.paystack_subscription_code IS NOT NULL
       )`
    );

    for (const user of rows) {
      const expiryDate = new Date(user.plan_expires_at).toLocaleDateString('en-NG');
      try {
        await bot.telegram.sendMessage(
          user.telegram_id,
          `⚠️ <b>Reminder, ${fmt.escHtml(user.first_name)}!</b>\n\nYour ExamBuddie Premium expires on <b>${expiryDate}</b>. Renew now to keep uninterrupted access to unlimited questions.\n\n/subscribe`,
          { parse_mode: 'HTML' }
        );
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
  });

  // ── Trial ending recap — daily at 10am WAT (9am UTC) ───────────────────────
  // One message per welcome-trial user, when 1-2 days are left: what they did in
  // the trial, what changes on the free plan, and the plan buttons. The 24-hour
  // window on a daily job means each user lands in it exactly once.
  safeCron('0 9 * * *', 'trial-ending', async () => {
    const { rows } = await db.query(
      `SELECT users.id, users.telegram_id, users.first_name, users.plan_expires_at, tg.granted_at
       FROM users
       JOIN trial_grants tg ON tg.telegram_id = users.telegram_id
       WHERE users.plan = 'premium'
         AND users.plan_expires_at > NOW() + INTERVAL '1 day'
         AND users.plan_expires_at <= NOW() + INTERVAL '2 days'
         AND users.notifications_enabled = true AND users.blocked_at IS NULL
         AND ${db.ON_TRIAL_SQL}`
    );
    for (const user of rows) {
      try {
        const recap = await db.getTrialRecap(user.id, user.granted_at);
        await bot.telegram.sendMessage(
          user.telegram_id,
          fmt.trialEndingMessage(user.first_name, user.plan_expires_at, recap),
          { parse_mode: 'HTML', reply_markup: fmt.subscribeKeyboard() }
        );
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (rows.length) console.log(`[CRON] trial-ending: messaged ${rows.length} users`);
  });

  // Shared footer for the two "stalled new user" nudges below: someone stuck at
  // signup or at their first question may be stuck on a bug, so tell them where
  // to get help.
  const helpFooter =
    `\n\nStuck or something not working? Just reach out, we'd love to help 💙\n` +
    `📧 <a href="mailto:hello@exambuddie.app">hello@exambuddie.app</a>\n` +
    `📱 @exambuddiebot on Instagram, TikTok and X`;

  // ── Every minute — nudge onboarded users stuck at zero attempts ────────────
  // Fires 10 minutes after finishing signup (onboarded_at, stamped by a DB trigger
  // when exam_type is first set). One-shot: the UPDATE ... RETURNING claims each
  // row before sending, so a slow run overlapping the next tick can't double-send.
  // Mid-signup users have no onboarded_at and are left to onboarding-nudge below.
  safeCron('* * * * *', 'activation-nudge', async () => {
    const { rows } = await db.query(
      `UPDATE users u SET activation_nudge_sent_at = NOW()
       WHERE onboarded_at < NOW() - INTERVAL '10 minutes'
         AND activation_nudge_sent_at IS NULL
         AND notifications_enabled = TRUE AND blocked_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id)
       RETURNING telegram_id, first_name`
    );

    for (const user of rows) {
      try {
        await outreach.claimBudget(user.telegram_id); // counts toward the daily cap, never skipped
        await bot.telegram.sendMessage(
          user.telegram_id,
          `👋 <b>Hey ${fmt.escHtml(user.first_name)}!</b>\n\nWelcome to ExamBuddie! You're all set up, but you haven't tried your first question yet. It takes less than a minute, so tap below and give it a go 👇${helpFooter}`,
          {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '📚 Try a Question', callback_data: 'practice:pick' }]] },
          }
        );
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (rows.length > 0) {
      console.log(`[CRON] Sent activation nudge to ${rows.length} stalled new users`);
    }
  });

  // ── Every minute — nudge users who never finished onboarding ───────────────
  // A user without exam_type is excluded from every other broadcast cron (QOTD,
  // weekly summary, did-you-know all filter on `exam_type IS NOT NULL`), so unlike
  // activation-nudge (stalled at zero attempts, but still onboarded) this catches
  // people who dropped mid-signup and would otherwise never hear from the bot again.
  // Fires 10 minutes after joining. One-shot, claimed the same way as activation-nudge.
  safeCron('* * * * *', 'onboarding-nudge', async () => {
    const { rows } = await db.query(
      `UPDATE users SET onboarding_nudge_sent_at = NOW()
       WHERE joined_at < NOW() - INTERVAL '10 minutes'
         AND exam_type IS NULL
         AND onboarding_nudge_sent_at IS NULL
         AND notifications_enabled = TRUE AND blocked_at IS NULL
       RETURNING telegram_id, first_name,
         (trial_used OR EXISTS (SELECT 1 FROM trial_grants t WHERE t.telegram_id = users.telegram_id)) AS had_trial`
    );

    for (const user of rows) {
      try {
        await outreach.claimBudget(user.telegram_id); // counts toward the daily cap, never skipped
        const offer = user.had_trial
          ? ''
          : `\n\n🎁 Your <b>${TRIAL_LABEL} of free Premium</b> starts as soon as you finish.`;
        await bot.telegram.sendMessage(
          user.telegram_id,
          `👋 <b>Hey ${fmt.escHtml(user.first_name)}!</b>\n\nYou're one minute away from your first question. Tap below to finish setting up ExamBuddie 👇${offer}${helpFooter}`,
          {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '✅ Finish Setup', callback_data: 'onboard:resume' }]] },
          }
        );
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (rows.length > 0) {
      console.log(`[CRON] Sent onboarding nudge to ${rows.length} incomplete signups`);
    }
  });

  // ── Every 30 minutes — abandoned-checkout recovery ──────────────────────────
  // Follows up once (max once per 7 days) when a student generated a Paystack checkout
  // link 2-24h ago and never completed payment. Reminds them that Bank Transfer, OPay,
  // USSD, and "Ask a Parent to Pay" on WhatsApp all work.
  safeCron('*/30 * * * *', 'checkout-recovery', async () => {
    const { rows } = await db.query(
      `WITH abandoned AS (
         SELECT DISTINCT ON (s.user_id) s.user_id, s.plan
         FROM subscriptions s
         JOIN users u ON u.id = s.user_id
         WHERE s.status = 'pending'
           AND s.created_at <= NOW() - INTERVAL '2 hours'
           AND s.created_at >= NOW() - INTERVAL '24 hours'
           AND u.notifications_enabled = TRUE
           AND u.blocked_at IS NULL
           AND (u.checkout_nudge_sent_at IS NULL OR u.checkout_nudge_sent_at < NOW() - INTERVAL '7 days')
           AND NOT EXISTS (
             SELECT 1 FROM subscriptions paid
             WHERE paid.user_id = s.user_id
               AND paid.status = 'active'
               AND paid.expires_at > NOW()
           )
         ORDER BY s.user_id, s.created_at DESC
       ),
       claimed AS (
         UPDATE users u SET checkout_nudge_sent_at = NOW()
         FROM abandoned a
         WHERE u.id = a.user_id
         RETURNING u.telegram_id, u.first_name, a.plan
       )
       SELECT telegram_id, first_name, plan FROM claimed`
    );

    const PLAN_LABEL: Record<string, string> = {
      daily: '24h Day Pass',
      weekly: 'Weekly (7 days)',
      monthly: 'Monthly',
      term: 'Term (3 months)',
      yearly: 'Yearly',
    };
    let sent = 0;
    for (const user of rows) {
      let claimed = false;
      try {
        if (!(await outreach.claimBudget(user.telegram_id))) continue;
        claimed = true;
        const planKey = PLAN_LABEL[user.plan] ? user.plan : 'monthly';
        const planName = PLAN_LABEL[planKey];
        await bot.telegram.sendMessage(
          user.telegram_id,
          `👋 <b>Hey ${fmt.escHtml(user.first_name)}, having trouble upgrading?</b>\n\n` +
            `We noticed your <b>${planName}</b> checkout wasn't completed. Just a heads-up:\n\n` +
            `• <b>Bank Transfer, OPay, USSD &amp; Card</b> all work on Paystack\n` +
            `• Don't have a card? Pick your plan below and tap <b>Ask a Parent to Pay</b> to send the link on WhatsApp — your Premium activates automatically once paid.\n\n` +
            `Tap below to get a fresh payment link 👇`,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [{ text: `💳 Retry ${planName} Plan`, callback_data: `subscribe:${planKey}` }],
                [{ text: '💎 See All Plans', callback_data: 'menu:subscribe' }],
                [{ text: '🛟 Need Help?', callback_data: 'support:other' }],
              ],
            },
          }
        );
        sent++;
      } catch (err) {
        if (claimed) await outreach.refundBudget(user.telegram_id);
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (rows.length > 0) {
      console.log(`[CRON] Checkout recovery sent to ${sent}/${rows.length} users`);
    }
  });

  // ── Sunday 22:55 UTC (23:55 WAT) — snapshot leaderboard before weekly reset ──
  safeCron('55 22 * * 0', 'leaderboard-snapshot', async () => {
    console.log('[CRON] Snapshotting weekly leaderboard...');
    const saved = await db.snapshotLeaderboard();
    console.log(`[CRON] Leaderboard snapshot: ${saved} entries saved`);
  }, { timezone: 'UTC' } as any);

  // ── Sunday 7pm UTC (8pm WAT) — tell every user where they stand this week ──
  // Ranked by correct answers out of all users, so even someone who did nothing
  // gets a place (and a nudge), with a few hours left before the midnight reset.
  // The 9pm UTC run is a catch-up for anyone the first run missed (deploy restart,
  // Telegram hiccup); it reuses the same ranks and weekly_ranks.sent_at stops repeats.
  safeCron('0 19 * * 0', 'weekly-rank', () => sendWeeklyRanks(bot), { timezone: 'UTC' } as any);
  safeCron('0 21 * * 0', 'weekly-rank-catchup', () => sendWeeklyRanks(bot), { timezone: 'UTC' } as any);

  // ── Sunday 8am UTC (9am WAT) — morning wave ──────────────────────────────
  safeCron('0 8 * * 0', 'weekly-summary-morning', async () => {
    console.log('[CRON] Weekly summaries — morning wave...');
    const { rows: users } = await db.query(
      `SELECT u.id, u.telegram_id, u.first_name, u.subjects, u.streak, u.plan, u.last_active_date
       FROM users u
       WHERE u.notifications_enabled = TRUE AND blocked_at IS NULL
         AND (u.last_report_sent_at IS NULL OR u.last_report_sent_at < NOW() - INTERVAL '6 days')
         AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id AND a.attempted_at > NOW() - INTERVAL '7 days')
         AND COALESCE(
           (SELECT EXTRACT(HOUR FROM (ph.attempted_at AT TIME ZONE 'Africa/Lagos'))::INT
            FROM attempts ph WHERE ph.user_id = u.id AND ph.attempted_at > NOW() - INTERVAL '30 days'
            GROUP BY EXTRACT(HOUR FROM (ph.attempted_at AT TIME ZONE 'Africa/Lagos'))::INT
            ORDER BY COUNT(*) DESC LIMIT 1),
           9
         ) BETWEEN 6 AND 14`
    );
    await sendWeeklySummaries(users, bot, 'morning');
  });

  // ── Sunday 6pm UTC (7pm WAT) — evening wave (also catches any morning failures) ──
  // Was 4pm UTC, same slot as the daily question-of-the-day cron below — on Sundays
  // both fired at the same second, doubling concurrent bot.telegram.send* pressure for
  // any user eligible for both. Moved 2 hours clear of QOTD and 5 hours clear of the
  // Sunday leaderboard-snapshot job (10:55pm UTC).
  safeCron('0 18 * * 0', 'weekly-summary-evening', async () => {
    console.log('[CRON] Weekly summaries — evening wave...');
    const { rows: users } = await db.query(
      `SELECT u.id, u.telegram_id, u.first_name, u.subjects, u.streak, u.plan, u.last_active_date
       FROM users u
       WHERE u.notifications_enabled = TRUE AND blocked_at IS NULL
         AND (u.last_report_sent_at IS NULL OR u.last_report_sent_at < NOW() - INTERVAL '6 days')
         AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id AND a.attempted_at > NOW() - INTERVAL '7 days')`
    );
    await sendWeeklySummaries(users, bot, 'evening');
  });

  // ── 7am UTC (8am WAT), every day — Did You Know ──────────────────────────
  safeCron('0 7 * * *', 'did-you-know', async () => {
    console.log('[CRON] Sending Did You Know facts...');

    const { rows: users } = await db.query(
      `SELECT u.id, u.telegram_id, u.first_name, u.subjects
       FROM users u
       WHERE u.notifications_enabled = TRUE AND blocked_at IS NULL
         AND u.subjects IS NOT NULL AND array_length(u.subjects, 1) > 0
         AND EXISTS (
           SELECT 1 FROM attempts a WHERE a.user_id = u.id AND a.attempted_at > NOW() - INTERVAL '30 days'
         )`
    );

    if (!users.length) return;

    // Pre-select one fact per (subject_code, difficulty) for today (least-recently-used).
    // Everyone at the same level in a subject shares a fact — only the tier varies per user.
    const allSubjectCodes = [...new Set(users.flatMap((u: any) => u.subjects as string[]))];
    const factMap = await db.getDailyFactsForSubjects(allSubjectCodes);
    const fallbackFact = await db.getRandomFact();

    const dayIndex = Math.floor(Date.now() / 86400000);
    const BATCH_SIZE = 20;
    let sent = 0;
    const usedFactIds = new Set<number>();
    const sentUserIds: number[] = [];

    // New to the subject (no attempts) defaults to 'easy' — build confidence before
    // stretching them. Thresholds match the accuracy-color convention used elsewhere
    // (landing page demo, share card): <50 struggling, 50-70 solid, >70 strong.
    function tierForAccuracy(accuracy: number | null): string {
      if (accuracy === null || accuracy < 50) return 'easy';
      if (accuracy < 70) return 'medium';
      return 'hard';
    }

    for (let i = 0; i < users.length; i += BATCH_SIZE) {
      const batch = users.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(batch.map(async (user: any) => {
        let claimed = false;
        try {
          const subjects: string[] = user.subjects || [];
          // Rotate which subject the user sees today
          const todaySubject = subjects[dayIndex % subjects.length];
          const bySubject = factMap[todaySubject];

          let fact = fallbackFact;
          if (bySubject) {
            const accuracy = await db.getUserSubjectAccuracy(user.id, todaySubject);
            const tier = tierForAccuracy(accuracy);
            fact = bySubject[tier] || bySubject.medium || Object.values(bySubject)[0] || fallbackFact;
          }
          if (!fact) return;

          const subjectLabel = fmt.escHtml(fact.subject);
          const topicLabel = fact.topic ? ` · ${fmt.escHtml(fact.topic)}` : '';

          const msg = `💡 <b>Did You Know?</b>\n\n${fmt.escHtml(fact.fact_text)}\n\n<i>📚 ${subjectLabel}${topicLabel}</i>`;
          if (!(await outreach.claimBudget(user.telegram_id))) return;
          claimed = true;
          await bot.telegram.sendMessage(user.telegram_id, msg, { parse_mode: 'HTML' });
          usedFactIds.add(fact.id);
          sentUserIds.push(user.id);
          sent++;
        } catch (err) {
          if (claimed) await outreach.refundBudget(user.telegram_id);
          await outreach.noteSendFailure(user.telegram_id, err);
        }
      }));
      if (i + BATCH_SIZE < users.length) await new Promise(r => setTimeout(r, 1000));
    }

    await db.markFactsSent([...usedFactIds]);
    if (sentUserIds.length) {
      await db.query(`UPDATE users SET last_dyk_sent_at = NOW() WHERE id = ANY($1)`, [sentUserIds]);
    }
    console.log(`[CRON] Did You Know sent to ${sent}/${users.length} users`);
  });

  // ── Daily 2pm UTC (3pm WAT) — 3-day inactivity nudge ────────────────────
  // Anyone 3 to 10 days inactive who hasn't been nudged since they were last active.
  // A range (not "exactly 3 days ago") so a skipped run (redeploy at 3pm, daily cap
  // already used) is picked up the next day instead of losing the user for good.
  // The 10-day ceiling stops it reaching long-dormant accounts.
  safeCron('0 14 * * *', 'inactivity-nudge', async () => {
    const watNow = new Date(Date.now() + 60 * 60 * 1000);
    const daysAgoWAT = (n: number) => new Date(watNow.getTime() - n * 86400000).toISOString().split('T')[0];

    const { rows: users } = await db.query(
      `SELECT telegram_id, first_name, streak, last_active_date::text AS last_active_date
       FROM users
       WHERE notifications_enabled = TRUE AND blocked_at IS NULL
         AND last_active_date BETWEEN $2 AND $1
         AND (inactivity_nudge_sent_at IS NULL
              OR (inactivity_nudge_sent_at AT TIME ZONE 'Africa/Lagos')::date <= last_active_date)`,
      [daysAgoWAT(3), daysAgoWAT(10)]
    );

    let sent = 0;
    const BATCH_SIZE = 20;
    for (let i = 0; i < users.length; i += BATCH_SIZE) {
      const batch = users.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(batch.map(async (user) => {
        let claimed = false;
        try {
          if (!(await outreach.claimBudget(user.telegram_id))) return;
          claimed = true;
          const days = Math.round((Date.parse(watNow.toISOString().split('T')[0]) - Date.parse(user.last_active_date)) / 86400000);
          const streakWarn = (user.streak || 0) > 0
            ? `\n\n⚠️ Your <b>${user.streak}-day streak</b> is at risk!` : '';
          await bot.telegram.sendMessage(
            user.telegram_id,
            `👋 <b>Miss us, ${fmt.escHtml(user.first_name)}?</b>\n\nYou haven't practised in ${days} days. Even 5 questions today keeps you on track for your exam.${streakWarn}\n\n📚 /practice`,
            { parse_mode: 'HTML' }
          );
          await db.query('UPDATE users SET inactivity_nudge_sent_at = NOW() WHERE telegram_id = $1', [user.telegram_id]);
          sent++;
        } catch (err) {
          if (claimed) await outreach.refundBudget(user.telegram_id);
          await outreach.noteSendFailure(user.telegram_id, err);
        }
      }));
      if (i + BATCH_SIZE < users.length) await new Promise(r => setTimeout(r, 1000));
    }
    console.log(`[CRON] 3-day inactivity nudge sent to ${sent}/${users.length} users`);
  });

  // ── Hourly — daily auto-challenge ────────────────────────────────────────
  safeCron('0 * * * *', 'auto-challenge', async () => {
    const watHour = new Date(Date.now() + 60 * 60 * 1000).getUTCHours();
    const watToday = new Date(Date.now() + 60 * 60 * 1000).toISOString().split('T')[0];

    // Skips anyone who already practised today. Stops after 14 quiet days (or 14 days
    // after joining for someone who never practised) so a student who has left is not
    // messaged every day forever; the 3-day inactivity nudge covers that window too.
    const { rows: users } = await db.query(
      `SELECT telegram_id, first_name, exam_type, subjects, id, target_year, joined_at,
              focus_subject, focus_topic
       FROM users
       WHERE notifications_enabled = TRUE AND blocked_at IS NULL
         AND daily_reminder_hour = $1
         AND (last_active_date IS NULL OR last_active_date < $2)
         AND (last_active_date >= ($2::date - 14) OR (last_active_date IS NULL AND joined_at > NOW() - INTERVAL '14 days'))
         AND exam_type IS NOT NULL
         AND array_length(subjects, 1) > 0`,
      [watHour, watToday]
    );

    const namedTopic = (t: string | null | undefined) => {
      const v = (t || '').trim();
      return v && !/^general/i.test(v) ? v : null;
    };

    let sent = 0;
    const BATCH_SIZE = 20;
    for (let i = 0; i < users.length; i += BATCH_SIZE) {
      const batch = users.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(batch.map(async (user) => {
        try {
          const subjects: string[] = user.subjects || [];
          const examType = user.exam_type;
          // First week: stay on the check-up subject so the plan it gave is what arrives.
          // After that, rotate through all their subjects.
          const firstWeek = Date.now() - new Date(user.joined_at).getTime() < 7 * 86400000;
          const subject = firstWeek && user.focus_subject && subjects.includes(user.focus_subject)
            ? user.focus_subject
            : subjects[Math.floor(Math.random() * subjects.length)];

          // Weakest topic from their history; the check-up's saved topic until there is enough history.
          const weak = await db.getWeakTopics(user.id, subject, examType).catch(() => []);
          let topic: string | null = weak.map((w: any) => namedTopic(w.topic)).find(Boolean) || null;
          if (!topic && user.focus_subject === subject) topic = namedTopic(user.focus_topic);

          let q = topic ? await db.getRandomQuestion(examType, subject, [], null, topic, user.id) : null;
          if (!q) { topic = null; q = await db.getRandomQuestion(examType, subject, [], null, null, user.id); }

          await outreach.claimBudget(user.telegram_id); // counts toward the daily cap, never skipped: the student's own reminder

          const countdown = fmt.examCountdown(examType, user.target_year ?? null);
          const focusLine = topic
            ? `Today: 5 questions on <b>${fmt.escHtml(topic)}</b> (${fmt.escHtml(SUBJECT_MAP[subject] || subject)}).`
            : `Today: 5 quick ${fmt.escHtml(SUBJECT_MAP[subject] || subject)} questions.`;
          const header = `⏰ <b>Daily Challenge, ${fmt.escHtml(user.first_name)}!</b>\n${focusLine}${countdown ? `\n${countdown}` : ''}\n\n`;

          if (!q) {
            // Fall back to plain text reminder
            await bot.telegram.sendMessage(
              user.telegram_id,
              `${header}Time to practise! Even 5 questions keeps the momentum going.\n\n📚 /practice`,
              { parse_mode: 'HTML' }
            );
            sent++;
            return;
          }

          const msgText = header
            + fmt.formatQuestion(q, 1, 5, 'practice')
            + fmt.answerOptions(q);

          const sessionId = uuidv4();
          await sendQuestionToChat(
            bot.telegram,
            user.telegram_id,
            q.image_url,
            msgText,
            fmt.answerKeyboard(!!q.option_e),
            'cron:daily-challenge'
          );

          // Store session so the user can answer and continue (same topic for all 5)
          await redis.setSession(user.telegram_id, {
            mode: 'practice',
            subject,
            examType,
            sessionId,
            qNum: 1,
            correct: 0,
            total: 0,
            currentQuestion: q,
            startTime: Date.now(),
            usedIds: [q.id],
            topic: topic || undefined,
            autoChallenge: true,
            autoTotal: 5,
          });

          sent++;
        } catch (err) {
          await outreach.noteSendFailure(user.telegram_id, err);
        }
      }));
      if (i + BATCH_SIZE < users.length) await new Promise(r => setTimeout(r, 1000));
    }
    if (users.length > 0) console.log(`[CRON] Daily challenge sent to ${sent}/${users.length} users at WAT ${watHour}:00`);
  });

  // ── Friday 6pm UTC (7pm WAT) — mid-week nudge ────────────────────────────
  safeCron('0 18 * * 5', 'friday-nudge', async () => {
    console.log('[CRON] Friday nudge...');
    const { rows: users } = await db.query(
      `SELECT u.id, u.telegram_id, u.first_name, u.streak,
              COUNT(a.id) as week_attempts,
              ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0), 1) as week_accuracy
       FROM users u
       JOIN attempts a ON a.user_id = u.id
       WHERE a.attempted_at > NOW() - INTERVAL '7 days'
         AND u.notifications_enabled = TRUE AND blocked_at IS NULL
       GROUP BY u.id`
    );

    let sent = 0;
    const BATCH_SIZE = 20;
    for (let i = 0; i < users.length; i += BATCH_SIZE) {
      const batch = users.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(batch.map(async (user) => {
        let claimed = false;
        try {
          if (!(await outreach.claimBudget(user.telegram_id))) return;
          claimed = true;
          const attempts = parseInt(user.week_attempts || '0');
          const accuracy = parseFloat(user.week_accuracy || '0');
          const streakLine = (user.streak || 0) > 0
            ? `🔥 Keep your ${user.streak}-day streak alive`
            : '🔥 Start a new streak';
          const msg = `📚 <b>Weekend's here, ${fmt.escHtml(user.first_name)}!</b>

You've done <b>${attempts} questions</b> this week at <b>${accuracy}%</b> accuracy — the exam doesn't take weekends off 😤

${streakLine} → /practice`;
          await bot.telegram.sendMessage(user.telegram_id, msg, { parse_mode: 'HTML' });
          sent++;
        } catch (err) {
          if (claimed) await outreach.refundBudget(user.telegram_id);
          await outreach.noteSendFailure(user.telegram_id, err);
        }
      }));
      if (i + BATCH_SIZE < users.length) await new Promise(r => setTimeout(r, 1000));
    }
    console.log(`[CRON] Friday nudge sent to ${sent}/${users.length} users`);
  });

  // ── 1st of every month — NDPA data retention: purge inactive accounts ───────
  // Deletes free-plan users with no activity for 24+ months (data minimisation).
  // Premium/trial users are excluded — they have an active commercial relationship.
  safeCron('0 2 1 * *', 'ndpa-retention', async () => {
    console.log('[CRON] NDPA retention: purging long-inactive accounts...');
    const { rows } = await db.query(
      `SELECT telegram_id FROM users
       WHERE plan = 'free'
         AND (last_active_date IS NULL OR last_active_date < CURRENT_DATE - INTERVAL '24 months')
         AND (joined_at < NOW() - INTERVAL '24 months')
         AND NOT EXISTS (
           SELECT 1 FROM subscriptions s WHERE s.user_id = users.id
         )`
    );
    let purged = 0;
    for (const user of rows) {
      try {
        if (await deleteAccount(user.telegram_id)) purged++;
      } catch (e: any) {
        console.error(`[CRON] retention purge error for ${user.telegram_id}:`, e.message);
      }
    }
    console.log(`[CRON] NDPA retention: purged ${purged}/${rows.length} inactive accounts`);
  });

  // ── Daily 5:30am UTC (6:30am WAT) — Exam Day Companion ────────────────────
  // On the morning a user's own exam is actually sitting, replace the usual QOTD noise
  // with one calm, subject-specific message instead — checked here, ahead of QOTD below,
  // so the QOTD cron can skip anyone who already got this.
  safeCron('30 5 * * *', 'exam-day-companion', async () => {
    const { todaysExamSubjects } = await import('../bot/handlers/timetable');
    // subject slugs that don't map 1:1 onto a /formula sheet key
    const FORMULA_ALIAS: Record<string, string> = { math: 'maths' };
    const FORMULA_SHEETS = new Set([
      'physics', 'chemistry', 'maths', 'further-math', 'biology', 'economics', 'government',
      'english', 'geography', 'literature', 'accounts', 'agric', 'commerce', 'computer', 'crk', 'irk',
    ]);

    const { rows: users } = await db.query(
      `SELECT telegram_id, first_name, exam_type, subjects FROM users
       WHERE notifications_enabled = TRUE AND blocked_at IS NULL AND exam_type IS NOT NULL`
    );

    let sent = 0;
    for (const user of users) {
      try {
        const subjectsToday: string[] = todaysExamSubjects(user.exam_type, user.subjects || []);
        if (subjectsToday.length === 0) continue;

        const isJamb = subjectsToday[0] === 'ALL';
        const subjectLine = isJamb ? 'JAMB UTME' : `${user.exam_type} ${subjectsToday.map(s => SUBJECT_MAP[s] || s).join(' & ')}`;
        const msg = `🍀 <b>Today's the day, ${fmt.escHtml(user.first_name)}!</b>\n\nYour ${subjectLine} exam is today. Stay calm, trust your practice, and take it one question at a time. You've got this.`;

        const formulaSlug = !isJamb ? (FORMULA_ALIAS[subjectsToday[0]] || subjectsToday[0]) : null;
        const keyboard = formulaSlug && FORMULA_SHEETS.has(formulaSlug)
          ? { inline_keyboard: [[{ text: `📐 Quick ${SUBJECT_MAP[subjectsToday[0]] || subjectsToday[0]} Formula Check`, callback_data: `formula:${formulaSlug}` }]] }
          : { inline_keyboard: [[{ text: '📚 One Last Practice Round', callback_data: 'practice:pick' }]] };

        await bot.telegram.sendMessage(user.telegram_id, msg, { parse_mode: 'HTML', reply_markup: keyboard });
        sent++;
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (sent > 0) console.log(`[CRON] Exam-day companion sent to ${sent} users`);
  });

  // ── Daily 4pm UTC (5pm WAT) — Question of the Day broadcast ──────────────
  safeCron('0 16 * * *', 'question-of-the-day', async () => {
    console.log('[CRON] Sending Question of the Day...');
    const { todaysExamSubjects } = await import('../bot/handlers/timetable');
    const date = new Date(Date.now() + 3600_000).toISOString().split('T')[0]; // WAT date

    // Pick one question per exam type and cache it for the day. 'ALL' covers users
    // whose exam_type is 'ALL' or 'BOTH' (practice-any-board) — examTypeFilter of
    // null means no exam_type restriction.
    const examTypes: { key: string; examTypeFilter: string | null }[] = [
      { key: 'WAEC', examTypeFilter: 'WAEC' },
      { key: 'JAMB', examTypeFilter: 'JAMB' },
      { key: 'NECO', examTypeFilter: 'NECO' },
      { key: 'ALL', examTypeFilter: null },
    ];
    const qotdMap: Record<string, any> = {};
    for (const { key, examTypeFilter } of examTypes) {
      let qId: number | null = await redis.getQOTDQuestion(date, key);
      if (!qId) {
        // Prefer a well-attempted question, but with only a small user base most
        // questions never reach a high attempt count — cascade the threshold down
        // rather than going silent for whole exam types on any given day.
        // Exclude recently-served ones so the same question doesn't repeat day after day.
        const recentIds = await redis.getQOTDHistory(`shared:${key}`);
        for (const minAttempts of [5, 3, 1, 0]) {
          const params: any[] = [minAttempts];
          let examClause = '';
          if (examTypeFilter) { params.push(examTypeFilter); examClause = `AND q.exam_type = $${params.length}`; }
          let excludeClause = '';
          if (recentIds.length) { params.push(recentIds); excludeClause = `AND q.id != ALL($${params.length})`; }
          const { rows } = await db.query(
            `SELECT q.id FROM questions q
             LEFT JOIN attempts a ON a.question_id = q.id
             WHERE q.is_active = TRUE
               AND q.explanation IS NOT NULL
               AND length(q.explanation) > 20
               ${examClause}
               ${excludeClause}
             GROUP BY q.id
             HAVING COUNT(a.id) >= $1
             ORDER BY RANDOM() LIMIT 1`,
            params
          );
          if (rows[0]) { qId = rows[0].id as number; break; }
        }
        if (!qId) continue;
        await redis.setQOTDQuestion(date, key, qId);
        await redis.addQOTDHistory(`shared:${key}`, qId);
      }
      const q = await db.getQuestionById(qId as number);
      if (q) qotdMap[key] = q;
    }

    const { rows: users } = await db.query(
      `SELECT id, telegram_id, first_name, exam_type, subjects FROM users
       WHERE notifications_enabled = TRUE AND blocked_at IS NULL
         AND exam_type IS NOT NULL`
    );

    let sent = 0;
    let personalized = 0;
    let noQuestion = 0;
    // "sent" alone can't tell an incident from a normal day — 56 eligible - 47 sent could
    // mean 9 legitimate skips (exam-day, already-answered) or 9 real delivery failures, and
    // the old code lumped all of it into one undifferentiated gap with a bare `catch {}`
    // that dropped the actual Telegram error on the floor. These track each path separately
    // so a spike in real failures is visible instead of hiding inside routine attrition.
    let examDaySkip = 0;
    let alreadyAnswered = 0;
    let capped = 0;
    let sendFailed = 0;
    const failReasons: Record<string, number> = {};
    const sentUserIds: number[] = [];
    const BATCH_SIZE = 25;
    for (let i = 0; i < users.length; i += BATCH_SIZE) {
      const batch = users.slice(i, i + BATCH_SIZE);
      await Promise.allSettled(batch.map(async (user) => {
        // Anyone sitting their own exam today already got the calm, subject-specific Exam
        // Day Companion message above — don't also land an unrelated QOTD on top of it.
        if (todaysExamSubjects(user.exam_type, user.subjects || []).length > 0) { examDaySkip++; return; }

        const bucketKey = ['ALL', 'BOTH'].includes(user.exam_type) ? 'ALL' : user.exam_type;
        const examTypeFilter = bucketKey === 'ALL' ? null : user.exam_type;

        // Try a question from one of the user's own weak topics (last 7 days of
        // attempts) before falling back to the shared per-exam-type pick — new
        // users or ones without enough attempt history won't have any yet.
        let personalizedQId: number | null = await redis.getQOTDQuestion(date, `user:${user.telegram_id}`);
        if (!personalizedQId) {
          const recentIds = await redis.getQOTDHistory(`user:${user.telegram_id}`);
          personalizedQId = await pickWeakTopicQuestion(user.id, user.subjects || [], examTypeFilter, recentIds);
          if (personalizedQId) {
            await redis.setQOTDQuestion(date, `user:${user.telegram_id}`, personalizedQId);
            await redis.addQOTDHistory(`user:${user.telegram_id}`, personalizedQId);
          }
        }

        const q = personalizedQId ? await db.getQuestionById(personalizedQId) : qotdMap[bucketKey];
        if (!q) { noQuestion++; return; }

        // Skip if user already answered today's QOTD
        if (await redis.getQOTDAnswered(user.telegram_id, date)) { alreadyAnswered++; return; }

        const msgText = fmt.formatQuestion(q, 1, 1, 'qotd', !!personalizedQId) + fmt.answerOptions(q);

        const keyboard = {
          inline_keyboard: [
            ['A', 'B', 'C', 'D', 'E'].filter(opt => q[`option_${opt.toLowerCase()}`]).map(opt => ({
              text: opt,
              callback_data: `qotd:answer:${q.id}:${opt}`,
            })),
          ],
        };

        // Already had today's share of unprompted messages — don't pile on.
        if (!(await outreach.claimBudget(user.telegram_id))) { capped++; return; }

        try {
          await sendQuestionToChat(
            bot.telegram,
            user.telegram_id,
            q.image_url,
            msgText,
            keyboard,
            'cron:qotd'
          );
          sent++;
          sentUserIds.push(user.id);
          if (personalizedQId) personalized++;
        } catch (err: any) {
          sendFailed++;
          await outreach.refundBudget(user.telegram_id);
          await outreach.noteSendFailure(user.telegram_id, err);
          // Telegraf surfaces the actual Telegram API rejection in err.response.description
          // (e.g. "Forbidden: bot was blocked by the user", "Bad Request: chat not found") —
          // bucket by that so the summary log shows a breakdown instead of one opaque count,
          // and a routine blocked-bot rate is visually distinguishable from a new failure mode.
          const reason = err?.response?.description || err?.message || 'unknown error';
          failReasons[reason] = (failReasons[reason] || 0) + 1;
        }
      }));
      if (i + BATCH_SIZE < users.length) await new Promise(r => setTimeout(r, 1000));
    }
    if (sentUserIds.length) {
      await db.query(`UPDATE users SET last_qotd_sent_at = NOW() WHERE id = ANY($1)`, [sentUserIds]);
    }
    const failBreakdown = Object.entries(failReasons)
      .map(([reason, count]) => `${count}x "${reason}"`)
      .join(', ');
    console.log(
      `[CRON] QOTD sent to ${sent}/${users.length} users (${personalized} personalized) — ` +
      `skipped: ${examDaySkip} exam-day, ${alreadyAnswered} already-answered, ${capped} daily-cap, ${noQuestion} no-question — ` +
      `failed: ${sendFailed}${failBreakdown ? ` (${failBreakdown})` : ''}`
    );

    // A blocked-bot rate of a few users a day is normal attrition, not an incident — only
    // alert when failures unrelated to "the user blocked us" show up, since that's the
    // signal for an actual delivery bug (rate limit, malformed request, bad image URL).
    const unexpectedFailures = Object.entries(failReasons)
      .filter(([reason]) => !/blocked by the user|chat not found|user is deactivated/i.test(reason))
      .reduce((sum, [, count]) => sum + count, 0);
    if (unexpectedFailures > 0) {
      await db.createAlert(
        'qotd_cron',
        `QOTD: ${unexpectedFailures} send failure(s) not explained by a blocked/deleted chat — ${failBreakdown}`,
        'warning'
      );
    }

    if (users.length > 0 && sent === 0) {
      await db.createAlert(
        'qotd_cron',
        `QOTD sent to 0/${users.length} eligible users — check bot connectivity or candidate-question availability.`,
        'critical'
      );
    } else if (noQuestion > 0) {
      await db.createAlert(
        'qotd_cron',
        `QOTD: ${noQuestion}/${users.length} eligible user(s) had no matching question (no personalized pick and no shared fallback for their exam type).`,
        'warning'
      );
    }
  });

  // ── Daily 7am WAT (6am UTC) — Exam timetable reminders (1, 3, 7 days out) ──
  // Only fires for official dates in EXAM_SEASON; silent while the timetable is unpublished.
  safeCron('5 6 * * *', 'exam-timetable-reminders', async () => {
    const { EXAM_SEASON, examTable } = await import('../bot/handlers/timetable');
    const botUsername = process.env.BOT_USERNAME || 'ExamBuddieBot';
    const todayMs = Date.parse(`${watToday()}T00:00:00Z`);

    function daysUntil(iso: string): number {
      return Math.round((Date.parse(`${iso}T00:00:00Z`) - todayMs) / 86400000);
    }

    const MILESTONES = [1, 3, 7];

    const { rows: users } = await db.query(
      `SELECT telegram_id, first_name, exam_type, subjects FROM users
       WHERE notifications_enabled = TRUE AND blocked_at IS NULL AND exam_type IS NOT NULL`
    );

    let sent = 0;
    for (const user of users) {
      try {
        const userSubjects: string[] = user.subjects || [];
        const reminders: string[] = [];

        if (user.exam_type === 'JAMB') {
          const days = EXAM_SEASON.jamb ? daysUntil(EXAM_SEASON.jamb) : null;
          if (days !== null && MILESTONES.includes(days)) {
            reminders.push(`🎯 <b>JAMB UTME</b> is in <b>${days} day${days !== 1 ? 's' : ''}!</b>`);
          }
        } else {
          const table = examTable(user.exam_type);
          for (const subject of userSubjects) {
            const iso = table[subject];
            if (!iso) continue;
            const days = daysUntil(iso);
            if (MILESTONES.includes(days)) {
              const name = SUBJECT_MAP[subject] || subject;
              reminders.push(`${SUBJECT_EMOJI[subject] || '📖'} <b>${name}</b> in <b>${days} day${days !== 1 ? 's' : ''}!</b>`);
            }
          }
        }

        if (reminders.length === 0) continue;

        const msg = `⏰ <b>Exam Alert, ${fmt.escHtml(user.first_name)}!</b>\n\n${reminders.join('\n')}\n\n📚 <a href="https://t.me/${botUsername}?start=practice">Practise now</a>`;
        await bot.telegram.sendMessage(user.telegram_id, msg, { parse_mode: 'HTML' });
        sent++;
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }
    if (sent > 0) console.log(`[CRON] Timetable reminders sent to ${sent} users`);
  });

  // ── Every 4 minutes — ping the landing site to prevent Railway idle sleep ──
  // A cold start on the landing service can take 6-7s, long enough for Googlebot
  // to log it as a server error (seen in Search Console for the homepage).
  setInterval(async () => {
    try {
      await axios.get(process.env.LANDING_URL || 'https://exambuddie.app', { timeout: 10_000 });
    } catch (e: any) {
      console.error('[CRON] Landing keep-alive ping failed:', e.message);
    }
  }, 4 * 60 * 1000);

  console.log('⏰ Cron jobs started');
}

function watToday(): string {
  return new Date(Date.now() + 3600000).toISOString().split('T')[0];
}

function buildWeeklyPremiumMsg(user: any, report: db.WeeklyReport): { msg: string; keyboard?: any } {
  const { thisWeek, lastWeek, subjectBreakdown, weakTopics, bestSubject, coverageStats, percentileRank } = report;

  const delta = lastWeek.attempts > 0 ? thisWeek.accuracy - lastWeek.accuracy : null;
  const deltaStr = delta !== null
    ? (delta >= 0 ? ` ↑ +${delta.toFixed(1)}%` : ` ↓ ${delta.toFixed(1)}%`)
    : '';

  const streakAtRisk = (user.streak || 0) > 0 && user.last_active_date !== watToday();

  if (thisWeek.attempts < 5) {
    const streakWarn = streakAtRisk
      ? `\n\n⚡ <b>Practice today to protect your ${user.streak}-day streak!</b>` : '';
    return { msg: `💎 <b>Slow week, ${fmt.escHtml(user.first_name)}</b>

Only ${thisWeek.attempts} questions this week. Even 10 more today makes a real difference.
🎯 Accuracy: ${thisWeek.accuracy}%${deltaStr}
🔥 Streak: ${user.streak || 0} days${streakWarn}

Back on track? /practice` };
  }

  const subjectLines = subjectBreakdown.map((s) => {
    const name = SUBJECT_MAP[s.subject] || s.subject;
    const emoji = SUBJECT_EMOJI[s.subject] || '📖';
    const warn = s.accuracy < 50 ? ' ⚠️' : '';
    return `  ${emoji} ${name}: ${s.accuracy}% (${s.attempts} questions)${warn}`;
  }).join('\n');

  const weakLines = weakTopics.map((t) => {
    const subjectName = SUBJECT_MAP[t.subject] || t.subject;
    return `  • ${fmt.escHtml(t.topic)} <i>(${subjectName})</i> — ${t.accuracy}%`;
  }).join('\n');

  const drillCallbackData = (subject: string, topic: string) => {
    const prefix = `drill:topic:${subject}:`;
    let t = topic;
    while (Buffer.byteLength(prefix + t, 'utf8') > 64 && t.length > 1) t = t.slice(0, -1);
    return prefix + t;
  };
  const weakButtons = weakTopics.map((t) => ([{
    text: `🎯 Drill ${t.topic}`,
    callback_data: drillCallbackData(t.subject, t.topic),
  }]));

  const bestLine = bestSubject
    ? `\n🌟 Best subject: ${SUBJECT_MAP[bestSubject.subject] || bestSubject.subject} at ${bestSubject.accuracy}%`
    : '';

  const percentileLine = percentileRank !== null
    ? `\n🏅 You're in the top ${Math.max(1, 100 - percentileRank)}% of students this week`
    : '';

  const coverageLines = coverageStats
    .filter(c => subjectBreakdown.some(s => s.subject === c.subject))
    .slice(0, 2)
    .map(c => {
      const pct = Math.round((c.seen / c.total) * 100);
      const name = SUBJECT_MAP[c.subject] || c.subject;
      return `  📊 ${name}: ${pct}% of question bank explored (${c.seen}/${c.total})`;
    }).join('\n');

  const streakWarn = streakAtRisk
    ? `\n\n⚡ <b>Practice today to protect your ${user.streak}-day streak!</b>` : '';

  const countdown = examCountdown(user.exam_type || null, user.target_year || null);
  const msg = `💎 <b>Your Weekly Report, ${fmt.escHtml(user.first_name)}!</b>${countdown ? `\n${countdown}` : ''}

📅 <b>This Week:</b>
📝 Questions answered: ${thisWeek.attempts}
🎯 Accuracy: ${thisWeek.accuracy}%${deltaStr}
🔥 Streak: ${user.streak || 0} days${bestLine}${percentileLine}${subjectBreakdown.length > 0 ? `

📚 <b>Subject Breakdown:</b>
${subjectLines}` : ''}${coverageLines ? `

📈 <b>Progress:</b>
${coverageLines}` : ''}${weakTopics.length > 0 ? `

⚠️ <b>Focus Areas:</b>
${weakLines}` : '\n\n✅ No weak topics this week — great work!'}${streakWarn}

Consistency wins exams. 💪 /practice`;

  return weakTopics.length > 0
    ? { msg, keyboard: { inline_keyboard: weakButtons } }
    : { msg };
}

async function buildFreeMsg(user: any): Promise<string> {
  const subjects: string[] = user.subjects || [];
  const streakAtRisk = (user.streak || 0) > 0 && user.last_active_date !== watToday();

  const [accRes, weakTopics] = await Promise.all([
    db.query(
      `SELECT COUNT(*) as attempts,
              ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as acc
       FROM attempts WHERE user_id = $1 AND attempted_at > NOW() - INTERVAL '7 days'`,
      [user.id]
    ),
    db.getWeakTopicsAllSubjects(user.id, subjects),
  ]);

  const weeklyAttempts = parseInt(accRes.rows[0]?.attempts || '0');
  const weeklyAccuracy = parseFloat(accRes.rows[0]?.acc || '0');

  const streakWarn = streakAtRisk
    ? `\n⚡ <b>Practice today to protect your ${user.streak}-day streak!</b>` : '';

  const weakSection = weakTopics.length > 0
    ? `\n\n⚠️ <b>Weak Topics:</b>\n${weakTopics.map(t => `  • ${fmt.escHtml(t.topic)}: ${t.accuracy}% accuracy`).join('\n')}`
    : '';

  const blurredBreakdown = subjects.length > 0
    ? `\n\n💎 <b>Subject Breakdown</b> <i>(Premium)</i>\n${subjects.slice(0, 3).map(s => {
        const name = SUBJECT_MAP[s] || s;
        const emoji = SUBJECT_EMOJI[s] || '📖';
        return `  ${emoji} ${name}: ████████`;
      }).join('\n')}\n<i>Unlock your full breakdown + drill suggestions:</i> /subscribe`
    : `\n\n💎 <i>Upgrade to Premium for subject breakdowns, week-over-week tracking, and drill suggestions.</i> /subscribe`;

  if (weeklyAttempts < 5) {
    return `📊 <b>Slow week, ${fmt.escHtml(user.first_name)}</b>

Only ${weeklyAttempts} questions this week — that's okay, let's pick it up.
🔥 Streak: ${user.streak || 0} days${streakWarn}

Even 10 questions today puts you back on track → /practice${blurredBreakdown}`;
  }

  return `📊 <b>Your Week in Review, ${fmt.escHtml(user.first_name)}!</b>

🎯 Accuracy: ${weeklyAccuracy}%
📝 Questions: ${weeklyAttempts}
🔥 Streak: ${user.streak || 0} days${streakWarn}${weakSection}${blurredBreakdown}

Ready? /practice`;
}

async function sendWeeklySummaries(users: any[], bot: any, waveName: string): Promise<void> {
  const BATCH_SIZE = 20;
  let sent = 0;
  const sentIds: number[] = [];

  for (let i = 0; i < users.length; i += BATCH_SIZE) {
    const batch = users.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(batch.map(async (user) => {
      try {
        let msg: string;
        let keyboard: any;
        if (user.plan === 'premium') {
          const report = await db.getWeeklyReport(user.id);
          ({ msg, keyboard } = buildWeeklyPremiumMsg(user, report));
        } else {
          msg = await buildFreeMsg(user);
        }
        await outreach.claimBudget(user.telegram_id); // counts toward the daily cap, never skipped
        await bot.telegram.sendMessage(user.telegram_id, msg, { parse_mode: 'HTML', reply_markup: keyboard });
        sentIds.push(user.id);
        sent++;
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }));
    if (i + BATCH_SIZE < users.length) await new Promise(r => setTimeout(r, 1000));
  }

  await db.markWeeklyReportSent(sentIds);
  console.log(`[CRON] Weekly summaries (${waveName}): sent ${sent}/${users.length}`);
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
}

// Everything about this week's ranking that's the same for every recipient, worked
// out once so building each message doesn't rescan the whole user list.
interface WeeklyRankContext {
  outOf: string;
  podium: string;
  climbers: string;
  rankAt10: number;
  corrects: number[];                 // distinct correct counts, highest first
  rankOf: Map<number, number>;        // correct count -> rank of that group
  groupSize: Map<number, number>;     // correct count -> users with that count
}

function buildWeeklyRankContext(ranks: db.WeeklyRankRow[]): WeeklyRankContext {
  const medals = ['🥇', '🥈', '🥉'];
  const rankOf = new Map<number, number>();
  const groupSize = new Map<number, number>();
  for (const r of ranks) {
    if (!rankOf.has(r.correct)) rankOf.set(r.correct, r.rank);
    groupSize.set(r.correct, (groupSize.get(r.correct) || 0) + 1);
  }
  return {
    outOf: ranks.length.toLocaleString('en-US'),
    podium: ranks.filter(r => r.correct > 0).slice(0, 3)
      .map(r => `${medals[r.rank - 1] || `#${r.rank}`} ${fmt.escHtml(r.first_name || 'A student')} · ${r.correct} correct`)
      .join('\n'),
    climbers: ranks.filter(r => r.correct > 0).length.toLocaleString('en-US'),
    rankAt10: 1 + ranks.filter(r => r.correct > 10).length,
    corrects: [...rankOf.keys()],
    rankOf,
    groupSize,
  };
}

function buildWeeklyRankMsg(user: db.WeeklyRankRow, ctx: WeeklyRankContext): string {
  const header = `🏆 <b>Weekly leaderboard, ${fmt.escHtml(user.first_name || 'there')}!</b>`;

  if (user.correct === 0) {
    return `${header}

${ctx.climbers} students have got questions right this week. You're at <b>#${user.rank}</b> out of ${ctx.outOf}, tied with everyone who hasn't got one right yet.

${ctx.podium}

Just 10 correct answers before midnight would put you at <b>#${ctx.rankAt10}</b> 👉 /practice`;
  }

  const tied = (ctx.groupSize.get(user.correct) || 1) - 1;
  const tiedNote = tied > 0 ? ` (tied with ${plural(tied, 'other')})` : '';

  let nextStep: string;
  if (user.rank === 1) {
    nextStep = `👑 You're top of the whole leaderboard. Hold on until midnight!`;
  } else {
    // The group just above: matching their count would have tied you at their rank.
    const above = ctx.corrects[ctx.corrects.indexOf(user.correct) - 1];
    const gap = above - user.correct;
    nextStep = `📈 ${plural(gap, 'more correct answer')} before midnight would move you up to #${ctx.rankOf.get(above)}.`;
  }

  return `${header}

You're <b>#${user.rank}</b> out of ${ctx.outOf} students this week${tiedNote}.
✅ ${plural(user.correct, 'correct answer')} (${plural(user.total, 'question')})

${ctx.podium}

${nextStep}

The board resets at midnight 👉 /practice`;
}

export async function sendWeeklyRanks(bot: any): Promise<void> {
  const weekStart = await db.rankThisWeek();
  const ranks = await db.getWeeklyRanks(weekStart);
  // Nobody practised at all: a podium of nobody isn't worth a message.
  if (!ranks.some(r => r.correct > 0)) return;

  const ctx = buildWeeklyRankContext(ranks);
  const pending = ranks.filter(r => r.sendable && !r.sent);
  const BATCH_SIZE = 20;
  let sent = 0;
  const sentIds: number[] = [];

  for (let i = 0; i < pending.length; i += BATCH_SIZE) {
    const batch = pending.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(batch.map(async (user) => {
      try {
        await outreach.claimBudget(user.telegram_id); // counts toward the daily cap, never skipped
        await bot.telegram.sendMessage(user.telegram_id, buildWeeklyRankMsg(user, ctx), { parse_mode: 'HTML' });
        sentIds.push(user.user_id);
        sent++;
      } catch (err) {
        await outreach.noteSendFailure(user.telegram_id, err);
      }
    }));
    if (i + BATCH_SIZE < pending.length) await new Promise(r => setTimeout(r, 1000));
  }

  await db.markWeeklyRanksSent(weekStart, sentIds);
  console.log(`[CRON] Weekly rank (${weekStart}): sent ${sent}/${pending.length}`);
}
