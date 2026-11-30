// src/index.ts — ExamBuddie Bot Entry Point
import dotenv from 'dotenv';
import crypto from 'crypto';
dotenv.config();

import { Telegraf } from 'telegraf';
import * as db from './db';
import * as redis from './services/redis';
import * as fmt from './bot/formatter';

import * as onboarding from './bot/handlers/onboarding';
import * as practice from './bot/handlers/practice';
import * as theory from './bot/handlers/theory';
import * as quiz from './bot/handlers/quiz';
import * as stats from './bot/handlers/stats';
import * as leaderboard from './bot/handlers/leaderboard';
import * as challenge from './bot/handlers/challenge';
import * as invite from './bot/handlers/invite';
import * as support from './bot/handlers/support';
import * as revision from './bot/handlers/revision';
import * as bookmarks from './bot/handlers/bookmarks';
import * as sr from './bot/handlers/spaced_repetition';
import * as achievements from './bot/handlers/achievements';
import * as formula from './bot/handlers/formula';
import * as qotd from './bot/handlers/qotd';
import * as timetable from './bot/handlers/timetable';

import createServer from './api/server';
import startCrons from './services/cron';
import { hashPassword } from './services/auth';
import { initPricing } from './services/pricing';
import { installProcessGuards } from './services/processGuard';

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN || '');

// ── Middleware: dev-mode allowlist ─────────────────────────────────────────────
const DEV_ALLOWED = process.env.DEV_ALLOWED_IDS
  ? new Set(process.env.DEV_ALLOWED_IDS.split(',').map(s => Number(s.trim())))
  : null;

bot.use(async (ctx, next) => {
  if (DEV_ALLOWED && ctx.from && !DEV_ALLOWED.has(ctx.from.id)) {
    return; // silently drop — bot is in dev mode
  }
  return next();
});

// ── Middleware: log + burst protection ─────────────────────────────────────────
bot.use(async (ctx, next) => {
  const id = ctx.from?.id;
  if (id) {
    const burst = await redis.checkBurst(id).catch(() => 'ok' as const);
    if (burst !== 'ok') {
      // Tell them once why nothing is happening — otherwise a dropped tap just looks
      // like the bot froze. Later taps in the same window are dropped quietly.
      if (burst === 'first_over') {
        const note = 'Easy there, one tap at a time 🙂 Give it a second and try again.';
        if (ctx.callbackQuery) await ctx.answerCbQuery(note, { show_alert: false }).catch(() => {});
        else await ctx.reply(note).catch(() => {});
      }
      return;
    }
  }
  return next();
});

// ── Block / unblock tracking ───────────────────────────────────────────────────
// Telegram sends my_chat_member when a user blocks ("kicked") or unblocks ("member")
// the bot in a private chat. Recording it lets the crons skip people who have left
// and gives admin a real churn number.
bot.on('my_chat_member', async (ctx: any) => {
  const update = ctx.myChatMember;
  if (update?.chat?.type !== 'private') return;
  const status = update.new_chat_member?.status;
  if (status === 'kicked') await db.markUserBlocked(update.chat.id).catch(() => {});
  else if (status === 'member') await db.clearUserBlocked(update.chat.id).catch(() => {});
});

// ── Commands ───────────────────────────────────────────────────────────────────
// Where a brand-new user came from, read off the /start deep-link payload. Landing
// pages send from_<page> (from_landing, from_blog, from_waec_mathematics, ...).
function joinSourceFromPayload(payload: string | undefined): string {
  if (!payload) return 'direct';
  if (payload.startsWith('ref_')) return 'referral';
  if (payload.startsWith('room_')) return 'challenge';
  if (payload.startsWith('subscribe_')) return 'pricing';
  if (payload.startsWith('from_')) {
    const page = payload.slice(5).toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 50);
    if (page) return page;
  }
  return 'other';
}

async function handleStartPayload(ctx: any, payload: string | undefined) {
  if (payload?.startsWith('room_')) {
    const code = payload.slice(5);
    return challenge.handleChallengeJoin(ctx, code);
  }
  if (payload?.startsWith('ref_')) {
    const refCode = payload.slice(4);
    const referrer = await db.getUserByReferralCode(refCode);
    const newUser = await db.upsertUser(ctx);
    if (referrer && referrer.id !== newUser.id) {
      await db.setReferredBy(newUser.id, referrer.id);
    }
    return onboarding.handleStart(ctx);
  }
  if (payload?.startsWith('subscribe_')) {
    const plan = payload.slice('subscribe_'.length); // 'monthly' | 'term' | 'yearly'
    return stats.handleSubscribeDeepLink(ctx, plan);
  }
  return onboarding.handleStart(ctx);
}

bot.start(async (ctx: any) => {
  const payload = ctx.startPayload as string | undefined;
  await handleStartPayload(ctx, payload);
  // After the handler so the user row exists. Only sticks for a just-created account,
  // an existing user tapping a landing link later must not be re-attributed to it.
  await db.tagJoinSourceIfNew(ctx.from.id, joinSourceFromPayload(payload)).catch(() => {});
});
bot.command('help', (ctx) => ctx.reply(fmt.helpMessage(), { parse_mode: 'HTML' }));
bot.command('settings', onboarding.handleSettings);
bot.command('stats', stats.handleStats);
bot.command('subscribe', stats.handleSubscribe);
bot.command('billing', stats.handleBilling);
bot.command('practice', practice.handlePractice);
bot.command('theory', theory.handleTheory);
bot.command('quiz', quiz.handleQuiz);
bot.command('drill', (ctx) => practice.handleDrill(ctx));
bot.command('leaderboard', leaderboard.handleLeaderboard);
bot.command('challenge', challenge.handleChallenge);
bot.command('invite', invite.handleInvite);
bot.command('support', support.handleSupport);
bot.command('progress', stats.handleProgress);
bot.command('revision', revision.handleRevision);
bot.command('bookmarks', bookmarks.handleBookmarks);
bot.command('review', sr.handleSRMenu);
bot.command('mock', quiz.handleMockExam);
bot.command('badges', achievements.handleBadges);
bot.command('formula', formula.handleFormula);
bot.command('timetable', timetable.handleTimetable);
bot.command('app', async (ctx) => {
  const APP_URL = process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`;
  await ctx.reply('Open the ExamBuddie app 🎓', {
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: '📱 Open ExamBuddie App',
            web_app: { url: `${APP_URL}/app` },
          },
        ],
      ],
    },
  });
});
bot.command('stop', async (ctx) => {
  const session = await redis.getSession(ctx.from.id);
  if (!session) {
    await ctx.reply('No active session.');
    return;
  }
  if (session.mode === 'theory_attempt') return theory.handleTheoryStop(ctx);
  if (session.mode === 'quiz') {
    const quizState = await redis.getQuizState(ctx.from.id);
    if (quizState) await quiz.endQuiz(ctx, quizState, 'stopped');
  } else {
    await practice.handleStop(ctx);
  }
});

// ── Callback query router ──────────────────────────────────────────────────────
bot.on('callback_query', async (ctx: any) => {
  const data = ctx.callbackQuery.data;
  if (!data) return;

  // Onboarding
  if (data.startsWith('onboard:consent:')) return onboarding.handleOnboardConsent(ctx);
  if (data.startsWith('onboard:guardian:')) return onboarding.handleGuardianConsent(ctx);
  if (data.startsWith('onboard:year:')) return onboarding.handleOnboardYear(ctx);
  if (data.startsWith('onboard:exam:')) return onboarding.handleExamType(ctx);
  if (data.startsWith('onboard:subject:')) return onboarding.handleSubjectToggle(ctx);
  if (data === 'onboard:subjects:done') return onboarding.handleSubjectsDone(ctx);
  if (data === 'onboard:resume') {
    await ctx.answerCbQuery().catch(() => {});
    return onboarding.handleStart(ctx);
  }

  // Settings
  if (data === 'settings:exam') return onboarding.handleSettingsExam(ctx);
  if (data === 'settings:subjects') return onboarding.handleSettingsSubjects(ctx);
  if (data === 'settings:year') return onboarding.handleSettingsYear(ctx);
  if (data.startsWith('settings:year:')) return onboarding.handleSettingsYearPick(ctx);
  if (data === 'settings:phone') return onboarding.handleSettingsPhone(ctx);
  if (data === 'settings:notifications') return onboarding.handleSettingsNotifications(ctx);
  if (data === 'settings:export') return onboarding.handleDataExport(ctx);
  if (data === 'settings:delete') return onboarding.handleSettingsDelete(ctx);
  if (data === 'settings:delete:confirm') return onboarding.handleSettingsDeleteConfirm(ctx);
  if (data === 'settings:back') return onboarding.handleSettingsBack(ctx);
  if (data === 'settings:weekly_report') return stats.handleWeeklyReport(ctx);
  if (data === 'settings:freeze_streak') return onboarding.handleStreakFreeze(ctx);
  if (data === 'settings:reminder') return onboarding.handleSettingsReminder(ctx);
  if (data.startsWith('settings:reminder:')) return onboarding.handleReminderSet(ctx);

  // Challenge
  if (data === 'challenge:pick') return challenge.handleChallenge(ctx);
  if (data === 'challenge:create') return challenge.handleChallengeCreate(ctx);
  if (data === 'challenge:search') return challenge.handleChallengeSearch(ctx);
  if (data === 'challenge:duel') return challenge.handleDuel(ctx);
  if (data.startsWith('challenge:subject:')) return challenge.handleChallengeSubject(ctx);
  if (data.startsWith('challenge:examtype:')) return challenge.handleChallengeExamType(ctx);
  if (data.startsWith('challenge:year:')) return challenge.handleChallengeYear(ctx);
  if (data.startsWith('challenge:count:')) return challenge.handleChallengeCount(ctx);
  if (data.startsWith('challenge:timer:')) return challenge.handleChallengeTimer(ctx);
  if (data.startsWith('challenge:expected:')) return challenge.handleChallengeExpected(ctx);
  if (data.startsWith('challenge:copylink:')) return challenge.handleChallengeCopyLink(ctx);
  if (data.startsWith('challenge:start_now:')) return challenge.handleChallengeStartNow(ctx);
  if (data.startsWith('challenge:ready:')) return challenge.handleChallengeReady(ctx);
  if (data.startsWith('challenge:leave:')) return challenge.handleChallengeLeave(ctx);
  if (data === 'challenge:next') return challenge.handleChallengeNext(ctx);
  if (data === 'challenge:finish') return challenge.handleChallengeFinish(ctx);
  if (data === 'challenge:share') return challenge.handleChallengeShare(ctx);

  // Practice
  if (data === 'practice:pick') return practice.handlePractice(ctx);
  if (data.startsWith('practice:multisubject:toggle:'))
    return practice.handleMultiSubjectToggle(ctx);
  if (data === 'practice:multisubject:start') return practice.handleMultiSubjectStart(ctx);
  if (data.startsWith('practice:subject:')) return practice.handleSubjectPick(ctx);
  if (data.startsWith('practice:mode_obj:')) return practice.handleObjectiveModePick(ctx);

  // Theory
  if (data === 'theory:pick') return theory.handleTheory(ctx);
  if (data.startsWith('theory:subject:')) return theory.handleTheorySubject(ctx);
  if (data.startsWith('theory:year:')) return theory.handleTheoryYear(ctx);
  if (data === 'theory:reveal') return theory.handleTheoryReveal(ctx);
  if (data === 'theory:next' || data === 'theory:skip') return theory.handleTheoryNext(ctx);
  if (data === 'theory:stop') return theory.handleTheoryStop(ctx);
  if (data.startsWith('practice:flow_year:')) return practice.handlePracticeFlowYear(ctx);
  if (data.startsWith('practice:year:')) return practice.handleYearPick(ctx);
  if (data.startsWith('practice:start:')) {
    const parts = data.split(':');
    const subject = parts[2];
    const yearStr = parts[3];
    const year = yearStr && yearStr !== 'any' ? parseInt(yearStr, 10) : null;
    const user = await db.getUser(ctx.from.id);
    await ctx.answerCbQuery();
    return practice.startPractice(ctx, user, subject, year);
  }
  if (data.startsWith('practice:avail:')) return practice.handlePracticeAvail(ctx);
  if (data.startsWith('practice:examtype:')) return practice.handlePracticeExamTypePick(ctx);
  if (data.startsWith('practice:topic:')) return practice.handlePracticeTopicPick(ctx);
  if (data.startsWith('practice:timer:')) return practice.handlePracticeTimerPick(ctx);
  if (data === 'practice:next') return practice.handleNext(ctx);
  if (data === 'practice:skip') return practice.handleSkip(ctx);
  if (data === 'practice:stop') return practice.handleStop(ctx);
  if (data === 'practice:change_subject') return practice.handleChangeSubject(ctx);
  if (data === 'practice:add_subject') return onboarding.handleSettingsSubjects(ctx);
  if (data === 'practice:change_exam') return onboarding.handleSettingsExam(ctx);

  // Answer (shared by practice + quiz + challenge + sr_review)
  if (data.startsWith('answer:')) {
    const session = await redis.getSession(ctx.from.id);
    if (session?.mode === 'challenge') return challenge.handleChallengeAnswer(ctx);
    if (session?.mode === 'quiz') return quiz.handleQuizAnswer(ctx);
    if (session?.mode === 'sr_review') {
      const selected = data.split(':')[1];
      return sr.handleSRAnswer(ctx, selected);
    }
    return practice.handleAnswer(ctx);
  }

  // Quiz
  // Mock exam
  if (data === 'mock:pick') return quiz.handleMockExam(ctx);
  if (data === 'mock:start') return quiz.handleMockStart(ctx);

  // Explanation feedback
  if (data.startsWith('feedback:')) return quiz.handleExplanationFeedback(ctx);

  // Achievements
  if (data === 'badges:show') return achievements.handleBadges(ctx);

  if (data === 'quiz:pick') return quiz.handleQuiz(ctx);
  if (data.startsWith('quiz:subject:')) return quiz.handleQuizSubjectPick(ctx);
  if (data.startsWith('quiz:flow_year:')) return quiz.handleQuizFlowYear(ctx);
  if (data.startsWith('quiz:start:')) {
    const subject = data.split(':')[2];
    const user = await db.getUser(ctx.from.id);
    await ctx.answerCbQuery();
    return quiz.startQuiz(ctx, user, subject);
  }
  if (data.startsWith('quiz:avail:')) return quiz.handleQuizAvail(ctx);
  if (data.startsWith('quiz:examtype:')) return quiz.handleQuizExamTypePick(ctx);
  if (data.startsWith('quiz:timer:')) return quiz.handleQuizTimerPick(ctx);
  if (data === 'quiz:next') return quiz.handleQuizNext(ctx);
  if (data === 'quiz:history') return stats.handleQuizHistory(ctx);
  if (data === 'quiz:stop') return quiz.handleQuizStop(ctx);
  if (data === 'quiz:stop:confirm') return quiz.handleQuizStopConfirm(ctx);
  if (data === 'quiz:stop:cancel') return quiz.handleQuizStopCancel(ctx);
  if (data === 'quiz:share') return quiz.handleQuizShare(ctx);
  if (data === 'quiz:review_wrong') return quiz.handleQuizReviewWrong(ctx);
  if (data.startsWith('quiz:review_next:')) return quiz.handleQuizReviewNext(ctx, data.split(':')[2]);
  if (data === 'quiz:review_done') return quiz.handleQuizReviewDone(ctx);
  if (data === 'quiz:add_to_sr') return quiz.handleQuizAddToSR(ctx);
  if (data === 'quiz:add_to_sr_final') return quiz.handleQuizAddToSRFinal(ctx);

  // Spaced repetition
  if (data === 'sr:show') return sr.handleSRMenu(ctx);
  if (data === 'sr:start') return sr.handleSRStart(ctx);
  if (data === 'sr:next') return sr.handleSRNext(ctx);
  if (data === 'sr:done') return sr.handleSRDone(ctx);

  // Drill
  if (data.startsWith('drill:auto:')) return practice.handleAutoDrill(ctx);
  if (data.startsWith('drill:topic:')) return practice.handleDrillTopic(ctx);

  // Stats
  if (data === 'stats:show') return stats.handleStats(ctx);
  if (data === 'stats:progress') return stats.handleProgress(ctx);
  if (data === 'stats:share') return stats.handleShareProgress(ctx);
  if (data.startsWith('stats:filter:')) return stats.handleStatsFilter(ctx);
  if (data === 'stats:topic_mastery') return stats.handleTopicMastery(ctx);
  if (data.startsWith('stats:topic_mastery:')) return stats.handleTopicMasterySubject(ctx);

  // Subscribe
  if (data === 'menu:subscribe') return stats.handleSubscribe(ctx);
  if (data.startsWith('subscribe:')) return stats.handleSubscribePlan(ctx);

  // Invite
  if (data === 'invite:link') return invite.handleInvite(ctx);
  if (data === 'invite:leaderboard') return invite.handleReferralLeaderboard(ctx);
  if (data === 'leaderboard:lastweek') return leaderboard.handleLastWeekLeaderboard(ctx);
  if (data === 'leaderboard:current') return leaderboard.handleCurrentLeaderboard(ctx);
  if (data.startsWith('invite:copy:')) {
    const link = data.slice('invite:copy:'.length);
    await ctx.answerCbQuery(link, { show_alert: true });
    return;
  }

  // Support
  if (data === 'support:menu') return support.handleSupport(ctx);
  if (data === 'support:bug') return support.handleSupportBug(ctx);
  if (data === 'support:data') return support.handleSupportData(ctx);
  if (data === 'support:delete') return onboarding.handleSettingsDelete(ctx);
  if (data === 'support:other') return support.handleSupportOther(ctx);

  // Revision
  if (data === 'revision:start') return revision.handleRevisionStart(ctx);
  if (data === 'revision:start_fresh') return revision.handleRevision(ctx);

  // Bookmarks
  if (data.startsWith('bookmark:toggle:')) return bookmarks.handleBookmarkToggle(ctx);
  if (data === 'bookmark:practice') return bookmarks.handleBookmarkPractice(ctx);
  if (data === 'bookmark:clear') return bookmarks.handleBookmarkClear(ctx);
  if (data === 'bookmarks:show') return bookmarks.handleBookmarks(ctx);

  // Formula sheet
  if (data === 'formula:pick') return formula.handleFormula(ctx);
  if (data.startsWith('formula:')) return formula.handleFormulaSubject(ctx, data.slice('formula:'.length));

  // Timetable
  if (data === 'timetable:show') return timetable.handleTimetable(ctx);

  // Question of the Day
  if (data.startsWith('qotd:answer:')) {
    const parts = data.split(':');
    return qotd.handleQOTDAnswer(ctx, parts[2], parts[3]);
  }

  // Flag
  if (data === 'flag:question') return stats.handleFlagQuestion(ctx);
  if (data.startsWith('flag:qotd:')) return stats.handleFlagQuestion(ctx, data.slice('flag:qotd:'.length));
  if (data === 'flag:underline') return stats.handleFlagUnderline(ctx);
  if (data.startsWith('flag:qotd_underline:')) return stats.handleFlagUnderline(ctx, data.slice('flag:qotd_underline:'.length));
  if (data.startsWith('flag:reason:')) return stats.handleFlagReason(ctx, data.slice('flag:reason:'.length));
  if (data === 'flag:cancel') return stats.handleFlagCancel(ctx);
  if (data === 'flag:note_skip') return stats.handleFlagNoteSkip(ctx);

  // "More" menu entries that have no callback route of their own
  if (data === 'more:mock') return quiz.handleMockExam(ctx); // answers the query itself
  if (data.startsWith('more:')) {
    await ctx.answerCbQuery().catch(() => {});
    if (data === 'more:leaderboard') return leaderboard.handleLeaderboard(ctx);
    if (data === 'more:settings') return onboarding.handleSettings(ctx);
    if (data === 'more:help') return ctx.reply(fmt.helpMessage(), { parse_mode: 'HTML' });
    return;
  }

  // Main menu
  if (data === 'menu:main') {
    await ctx.answerCbQuery();
    const user = await db.getUser(ctx.from.id);
    if (!user) return;
    await ctx.reply(`🏠 <b>Main Menu</b>\n\nWhat would you like to do, ${fmt.escHtml(user.first_name)}?`, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '📚 Practice', callback_data: 'practice:pick' },
            { text: '📋 Quiz', callback_data: 'quiz:pick' },
          ],
          [
            { text: '🔄 Revise Mistakes', callback_data: 'revision:start_fresh' },
            { text: '⭐ Bookmarks', callback_data: 'bookmarks:show' },
          ],
          [
            { text: '📊 Stats', callback_data: 'stats:show' },
            ...(user.plan === 'premium' ? [] : [{ text: '💎 Subscribe', callback_data: 'menu:subscribe' }]),
          ],
        ],
      },
    });
    return;
  }

  // Session resume
  if (data === 'session:resume') {
    await ctx.answerCbQuery();
    const session = await redis.getSession(ctx.from.id);
    const q = session?.currentQuestion;
    if (!q) {
      await ctx.reply('No active session found. Tap /start to begin again.');
      return;
    }
    const qNum = session.qNum || 1;
    const total = session.total || '?';
    const mode = session.mode || 'practice';
    const imageUrl = q.image_url?.startsWith('/')
      ? `${process.env.APP_URL || ''}${q.image_url}`
      : q.image_url;
    const text = fmt.formatQuestion(q, qNum, total, mode) + fmt.answerOptions(q);
    const keyboard = fmt.answerKeyboard(!!q.option_e);
    try {
      if (imageUrl) {
        await ctx.replyWithPhoto(imageUrl, { caption: text, parse_mode: 'HTML', reply_markup: keyboard });
      } else {
        await ctx.reply(text, { parse_mode: 'HTML', reply_markup: keyboard });
      }
    } catch {
      await ctx.reply(text, { parse_mode: 'HTML', reply_markup: keyboard });
    }
    return;
  }

  // Fallback
  await ctx.answerCbQuery('Something went wrong. Please try again.', { show_alert: false });
});

// ── Contact handler (phone number shared during onboarding) ───────────────────
bot.on('message', async (ctx: any, next: any) => {
  if (ctx.message?.contact) return onboarding.handleContact(ctx);
  // Screenshot for a bug report — only while the user is in the Report a Bug flow
  if (support.bugScreenshot(ctx.message)) {
    const step = await redis.getSupportStep(ctx.from.id);
    if (step === 'bug' || step?.startsWith('bug_photo:')) return support.handleBugPhoto(ctx, bot, step);
  }
  return next();
});

// ── Free-text handler — keeps conversation alive ───────────────────────────────
bot.on('text', async (ctx: any) => {
  const text: string = ctx.message?.text?.trim() || '';
  const user = await db.getUser(ctx.from.id);

  if (!user?.exam_type) return onboarding.handleStart(ctx);

  // Typed note for a question just flagged as "Other". Checked before the menu buttons
  // and the mid-session ignore below, since flags usually happen during practice.
  const flagNoteId = await redis.getFlagNotePending(ctx.from.id);
  if (flagNoteId && (await stats.handleFlagNote(ctx, flagNoteId))) return;

  // Stats, Settings, and Leaderboard always work, even mid-session
  if (text === '📊 My Stats') return stats.handleStats(ctx);
  if (text === '⚙️ Settings') return onboarding.handleSettings(ctx);
  if (text === '🏆 Leaderboard') return leaderboard.handleLeaderboard(ctx);
  if (text === '🎯 Challenge') return challenge.handleChallenge(ctx);
  if (text === '📐 Formulas') return formula.handleFormula(ctx);
  if (text === fmt.MORE_BUTTON) {
    await ctx.reply('☰ <b>More</b>\n\nEverything else lives here:', {
      parse_mode: 'HTML',
      reply_markup: fmt.moreMenuKeyboard(user.plan === 'premium'),
    });
    return;
  }

  const session = await redis.getSession(ctx.from.id);

  // Challenge room code input
  if (session?.step === 'challenge_enter_code') return challenge.handleChallengeCodeInput(ctx);

  // Duel opponent username input
  if (session?.step === 'duel_opponent') return challenge.handleDuelOpponentInput(ctx);

  // Support bug report awaiting user text
  const supportStep = await redis.getSupportStep(ctx.from.id);
  if (supportStep === 'bug') return support.handleBugReport(ctx, bot);

  // Phone nudge skip
  if (text === 'Skip for now →' && (await redis.getPhonePending(ctx.from.id))) {
    return onboarding.handlePhoneSkip(ctx);
  }
  // Theory question waiting for a typed answer. A main-menu button tap ends the
  // theory session instead of being saved as the student's answer.
  if (session?.mode === 'theory_attempt' && session.step === 'theory_answer') {
    const menuButtons = ['📚 Practice', '📋 CBT', '📖 Review', '🎓 Mock Exam', '🏅 Badges'];
    if (!menuButtons.includes(text) && !text.startsWith('/')) return theory.handleTheoryAnswer(ctx);
    await redis.clearSession(ctx.from.id);
  }

  const activeSession =
    session?.mode === 'practice' || session?.mode === 'quiz' || session?.mode === 'drill';

  if (activeSession && (text === '📚 Practice' || text === '📋 CBT')) {
    await ctx.reply(
      `You have an active ${session.mode} session running.\n\nEnd it first to start a new one.`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '⏹ Stop Session', callback_data: 'practice:stop' }],
          ],
        },
      }
    );
    return;
  }

  if (activeSession) return; // mid-session free text — ignore

  if (text === '📚 Practice') return practice.handlePractice(ctx);
  if (text === '📋 CBT') return quiz.handleQuiz(ctx);
  if (text === '📖 Review') return sr.handleSRMenu(ctx);
  if (text === '🎓 Mock Exam') return quiz.handleMockExam(ctx);
  if (text === '🏅 Badges') return achievements.handleBadges(ctx);

  await ctx.reply(`${fmt.timeGreeting()}, ${fmt.escHtml(user.first_name)}! What would you like to do?`, {
    parse_mode: 'HTML',
    reply_markup: fmt.persistentMenuKeyboard(),
  });
});

// ── Error handler ──────────────────────────────────────────────────────────────
bot.catch(async (err: any, ctx: any) => {
  const msg: string = err.message || '';
  // Stale callback queries and transient network blips are not actionable
  if (msg.includes('query is too old') || msg.includes('query ID is invalid')) return;
  if (msg.includes('request to') && msg.includes('failed, reason:')) return;
  // User blocked the bot or deleted their account — nothing to recover
  if (msg.includes('bot was blocked') || msg.includes('user is deactivated') || msg.includes('chat not found')) return;
  // Stale message edits — harmless, user deleted or already modified the message
  if (msg.includes('message to edit not found') || msg.includes('message is not modified')) return;
  // Invalid emoji in replyWithDice — guard against future invalid calls
  if (msg.includes('EMOTICON_INVALID')) return;
  // Message too long — content issue, not a crash worth alarming the user over
  if (msg.includes('message is too long')) return;
  console.error(
    `[Bot Error] update=${ctx.update.update_id} user=${ctx.from?.id ?? 'unknown'}:`,
    err.stack || msg
  );

  try {
    const session = ctx.from?.id ? await redis.getSession(ctx.from.id) : null;
    const mode = session?.mode;
    const hasQuestion = !!session?.currentQuestion;

    if (mode === 'challenge') {
      await ctx.reply(
        '⚠️ <b>We hit a snag!</b>\n\nYour challenge session had an error. Use the room code to rejoin, or tap below to go home.',
        {
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '🏠 Main Menu', callback_data: 'menu:main' }]] },
        }
      );
    } else if ((mode === 'practice' || mode === 'quiz' || mode === 'drill' || mode === 'sr_review') && hasQuestion) {
      await ctx.reply(
        '⚠️ <b>We hit a snag!</b>\n\nYour session is still active. Tap below to resume where you left off.',
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '▶️ Resume Session', callback_data: 'session:resume' }],
              [{ text: '⏹ End Session', callback_data: 'practice:stop' }],
            ],
          },
        }
      );
    } else {
      await ctx.reply('⚠️ Oops! We hit a snag. Tap /start to get back on track.');
    }
  } catch {
    ctx.reply('⚠️ Oops! We hit a snag. Tap /start to get back on track.').catch(() => {});
  }
});

// ── Launch ─────────────────────────────────────────────────────────────────────
async function launchBot(attempt = 1): Promise<void> {
  const APP_URL = process.env.APP_URL;
  try {
    if (APP_URL && process.env.NODE_ENV === 'production') {
      const PORT = process.env.PORT || 3000;
      await bot.launch({
        webhook: { domain: APP_URL, port: Number(PORT), path: '/bot' },
      });
      console.log(`🤖 ExamBuddie Bot launched via webhook at ${APP_URL}/bot`);
    } else {
      await bot.launch();
      console.log('🤖 ExamBuddie Bot launched via long polling (dev mode)');
    }
    console.log(`
  ╔═══════════════════════════════════════╗
  ║         ExamBuddie Bot is live! 🎓       ║
  ║   WAEC & JAMB Prep — Nigeria          ║
  ╚═══════════════════════════════════════╝
    `);
  } catch (err: any) {
    const delay = Math.min(attempt * 15, 120); // 15s, 30s, 45s … cap at 120s
    console.error(`Failed to connect to Telegram (attempt ${attempt}): ${err.message}`);
    console.error(`Retrying in ${delay}s… (API server remains running)`);
    setTimeout(() => launchBot(attempt + 1), delay * 1000);
  }
}

async function seedAdminUser() {
  const { rows } = await db.query('SELECT COUNT(*) as count FROM admin_users');
  if (parseInt(rows[0].count) > 0) return;

  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) return;

  const hash = await hashPassword(password);
  await db.query('INSERT INTO admin_users (username, password_hash) VALUES ($1, $2)', [
    username,
    hash,
  ]);
  console.log(`[Admin] Seeded admin user: ${username}`);
}

let httpServer: import('http').Server | undefined;

async function launch() {
  const PORT = process.env.PORT || 3000;
  const APP_URL = process.env.APP_URL;

  await seedAdminUser();
  await initPricing();
  const app = createServer(bot);

  if (APP_URL && process.env.NODE_ENV === 'production') {
    // Without a secret token, anyone who knows the webhook URL can POST a hand-crafted
    // Telegram Update — every handler trusts ctx.from.id as identity, so that's full
    // impersonation of any existing user. Telegraf verifies the
    // X-Telegram-Bot-Api-Secret-Token header against this value on every request.
    // Generated fresh at boot rather than requiring an env var: setWebhook is called
    // on every launch anyway, so registration and validation always agree within a
    // process's lifetime — no cross-restart persistence needed for a single instance.
    const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');
    const webhookHandler = await bot.createWebhook({ domain: APP_URL, path: '/bot', secret_token: webhookSecret });
    app.use(webhookHandler);
    console.log(`🤖 ExamBuddie Bot launched via webhook at ${APP_URL}/bot`);
    console.log(`
  ╔═══════════════════════════════════════╗
  ║         ExamBuddie Bot is live! 🎓       ║
  ║   WAEC & JAMB Prep — Nigeria          ║
  ╚═══════════════════════════════════════╝
    `);
  }

  httpServer = app.listen(Number(PORT), '0.0.0.0', 1024, () => console.log(`🌐 API server listening on port ${PORT}`));

  startCrons(bot);

  if (!(APP_URL && process.env.NODE_ENV === 'production')) {
    launchBot();
  }
}

// Graceful shutdown — must actually exit, otherwise the process lingers and
// holds the port for the next `npm run dev` (cron intervals keep the event loop alive)
function stopServices(reason: string) {
  try {
    bot.stop(reason);
  } catch {
    // Telegraf throws "Bot is not running!" when it runs through createWebhook (as it does
    // in production) because it has no polling loop or server of its own to stop.
  }
  httpServer?.close();
}

function shutdown(signal: string) {
  console.log(`\n${signal} received, shutting down...`);
  stopServices(signal);
  process.exit(0);
}
process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

installProcessGuards({
  alert: (message) => db.createAlert('process', message, 'critical'),
  cleanup: () => stopServices('fatal error'),
});

launch().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
