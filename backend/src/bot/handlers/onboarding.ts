// src/bot/handlers/onboarding.ts
import * as db from '../../db';
import * as redis from '../../services/redis';
import * as fmt from '../formatter';
import * as practice from './practice';
import * as quiz from './quiz';
import { maybeAskPhone } from './phone';
import { TRIAL_LABEL } from '../../services/trial';
import { hasValidConsent } from '../../services/consent';
import { deleteAccount, BillingNotCancelledError } from '../../services/accountDeletion';

export async function handleStart(ctx: any): Promise<void> {
  const user = await db.upsertUser(ctx);

  // Onboarded before the age question existed (or an under-18 still waiting on a
  // guardian): ask once before the normal greeting.
  if (user.exam_type && user.subjects && user.subjects.length > 0 && !hasValidConsent(user)) {
    await ctx.reply(fmt.ageCheckPrompt(user.first_name), {
      parse_mode: 'HTML',
      reply_markup: fmt.consentKeyboard(),
    });
    return;
  }

  if (user.exam_type && user.subjects && user.subjects.length > 0) {
    await redis.clearSession(ctx.from.id);
    const stats = await db.getUserStats(user.id);
    const total = Number(stats.total_attempts);
    const accuracy = total > 0 ? `${Math.round((Number(stats.correct) / total) * 100)}%` : null;
    const streakLine = user.streak > 0 ? `🔥 ${user.streak}-day streak` : null;
    const statsLine = total > 0
      ? `📊 ${total.toLocaleString()} questions answered${accuracy ? ` · ${accuracy} accuracy` : ''}`
      : null;
    const subLines = [streakLine, statsLine].filter(Boolean).join('\n');
    const body = subLines ? `\n\n${subLines}` : '';
    await ctx.reply(
      `👋 <b>${fmt.timeGreeting()}, ${fmt.escHtml(user.first_name)}!</b>${body}\n\nReady to practise?`,
      { parse_mode: 'HTML', reply_markup: fmt.persistentMenuKeyboard() }
    );

    // Optional phone ask, only once they have answered enough questions to care
    await maybeAskPhone(ctx, user, total);
    return;
  }

  // New user — show consent screen before onboarding starts
  await redis.setSession(ctx.from.id, { step: 'consent', selectedSubjects: [] });
  const trialAvailable = !user.trial_used && !(await db.hasHadTrial(ctx.from.id));
  await ctx.reply(fmt.consentPrompt(user.first_name, trialAvailable), {
    parse_mode: 'HTML',
    reply_markup: fmt.consentKeyboard(),
  });
}

// After consent: existing users go back to their normal greeting, new users start setup
async function continueAfterConsent(ctx: any): Promise<void> {
  await ctx.editMessageText('✅ <b>Thanks — you\'re all set.</b> You\'ve agreed to our Terms of Use and Privacy Policy.', {
    parse_mode: 'HTML',
  });

  const user = await db.getUser(ctx.from.id);
  if (user?.exam_type && user.subjects && user.subjects.length > 0) {
    return handleStart(ctx);
  }

  await redis.updateSession(ctx.from.id, { step: 'year' });
  await ctx.reply(fmt.welcome(), {
    parse_mode: 'HTML',
    reply_markup: fmt.onboardYearKeyboard(),
  });
}

// Step 0 — Age answered on the consent screen
export async function handleOnboardConsent(ctx: any): Promise<void> {
  const choice = ctx.callbackQuery.data.split(':')[2]; // 'adult' | 'under18' | legacy 'agree'
  await ctx.answerCbQuery();

  if (choice === 'adult') {
    // Awaited, not fire-and-forget: continueAfterConsent re-reads the user row
    await db.updateUser(ctx.from.id, {
      age_group: 'adult',
      consent_given_at: new Date().toISOString(),
    } as any);
    return continueAfterConsent(ctx);
  }

  if (choice === 'under18') {
    await db.updateUser(ctx.from.id, { age_group: 'under18' } as any);
    await ctx.editMessageText(fmt.guardianConsentPrompt(), {
      parse_mode: 'HTML',
      reply_markup: fmt.guardianConsentKeyboard(),
    });
    return;
  }

  // Old single "I Agree" button still sitting in someone's chat: it never asked their
  // age, so swap it for the current prompt instead of recording consent.
  await ctx.editMessageText(fmt.consentPrompt(ctx.from.first_name || 'there'), {
    parse_mode: 'HTML',
    reply_markup: fmt.consentKeyboard(),
  });
}

// Step 0b — Under-18: parent/guardian answer
export async function handleGuardianConsent(ctx: any): Promise<void> {
  const answer = ctx.callbackQuery.data.split(':')[2]; // 'yes' | 'no'
  await ctx.answerCbQuery();

  if (answer === 'yes') {
    const now = new Date().toISOString();
    await db.updateUser(ctx.from.id, {
      age_group: 'under18',
      consent_given_at: now,
      guardian_consent_at: now,
    } as any);
    return continueAfterConsent(ctx);
  }

  await ctx.editMessageText(fmt.guardianNotYet(), { parse_mode: 'HTML' });
}

// Step 1 — Year selected → move to exam type
export async function handleOnboardYear(ctx: any): Promise<void> {
  const raw = ctx.callbackQuery.data.split(':')[2]; // 'any' or '2024'
  const year = raw === 'any' ? null : parseInt(raw, 10);
  await ctx.answerCbQuery();

  await redis.updateSession(ctx.from.id, {
    step: 'exam_type',
    targetYear: year,
    selectedSubjects: ['english'],
  });

  await ctx.editMessageText(fmt.askExamType(year), {
    parse_mode: 'HTML',
    reply_markup: fmt.examTypeKeyboard(),
  });
}

const VALID_EXAM_TYPES = new Set(['WAEC', 'JAMB', 'NECO', 'ALL']);

// Step 2 — Exam type selected → move to subjects
export async function handleExamType(ctx: any): Promise<void> {
  const examType = ctx.callbackQuery.data.split(':')[2];
  if (!VALID_EXAM_TYPES.has(examType)) {
    await ctx.answerCbQuery('Invalid exam type.', { show_alert: true });
    return;
  }
  await ctx.answerCbQuery();

  // Settings → "Change Exam Type" reuses this same callback data, but an existing user
  // switching boards shouldn't lose their subjects or target year the way a brand-new
  // user's first-time picks get built up — carry over whatever of their current subjects
  // still has content for the new board instead of resetting to just English, and leave
  // target_year alone entirely (this session never went through the year-selection step,
  // so saving session.targetYear here would silently null it out).
  const session = await redis.getSession(ctx.from.id);
  if (session?.step === 'change_exam') {
    const user = await db.getUser(ctx.from.id);
    if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }

    const allowedSubjects = await db.getSubjectsWithQuestions(examType);
    const carriedOver = (user.subjects || []).filter((s) => allowedSubjects.includes(s));
    const subjects = carriedOver.includes('english') ? carriedOver : ['english', ...carriedOver];
    const dropped = (user.subjects || []).filter((s) => s !== 'english' && !allowedSubjects.includes(s));

    await db.updateUser(ctx.from.id, { exam_type: examType as any, subjects });
    await redis.clearSession(ctx.from.id);

    const droppedLine = dropped.length
      ? `\n\n⚠️ These subjects aren't offered for ${examType}, so they were removed: ${dropped.map((s) => fmt.SUBJECT_MAP[s] || s).join(', ')}`
      : '';
    await ctx.editMessageText(
      `✅ <b>Switched to ${examType}.</b>\n\nYour subjects carried over where possible.${droppedLine}\n\nUse Settings → Edit Subjects to fine-tune your list.`,
      { parse_mode: 'HTML' }
    );
    return;
  }

  // English is always compulsory — pre-select it
  const allowedSubjects = await db.getSubjectsWithQuestions(examType);
  await redis.updateSession(ctx.from.id, {
    step: 'subjects',
    examType,
    selectedSubjects: ['english'],
    allowedSubjects,
  });

  await ctx.editMessageText(fmt.askSubjects(examType), {
    parse_mode: 'HTML',
    reply_markup: fmt.subjectKeyboard(['english'], allowedSubjects, true),
  });
}

// Toggle subject selection
export async function handleSubjectToggle(ctx: any): Promise<void> {
  const subject = ctx.callbackQuery.data.split(':')[2];
  if (!subject || !Object.hasOwn(fmt.SUBJECT_MAP, subject)) {
    await ctx.answerCbQuery('Invalid subject.', { show_alert: true });
    return;
  }

  // English is compulsory — cannot be deselected
  if (subject === 'english') {
    await ctx.answerCbQuery('English is compulsory and always included ✅', { show_alert: true });
    return;
  }

  const session = (await redis.getSession(ctx.from.id)) || { selectedSubjects: ['english'] };
  let selected: string[] = session.selectedSubjects || ['english'];

  // Always keep English in the list
  if (!selected.includes('english')) selected = ['english', ...selected];

  // Premium subscribers get unlimited subjects — this is a paid benefit, not just a higher
  // number, so the cap has to be skipped entirely for them, not just raised. Also unlimited
  // during fresh onboarding (session.step === 'subjects'): the Premium welcome trial is
  // granted right after this step completes (handleSubjectsDone), so a brand-new user is
  // still on the free plan *during* this exact pick — capping them here would be enforcing
  // a free-plan limit on someone who's seconds away from Premium.
  const isFreshOnboarding = session.step === 'subjects';
  const user = isFreshOnboarding ? null : await db.getUser(ctx.from.id);
  const unlimited = isFreshOnboarding || user?.plan === 'premium';

  if (selected.includes(subject)) {
    selected = selected.filter((s: string) => s !== subject);
  } else {
    if (!unlimited && selected.length >= fmt.MAX_SUBJECTS) {
      await ctx.answerCbQuery(
        `Maximum ${fmt.MAX_SUBJECTS} subjects (English + ${fmt.MAX_SUBJECTS - 1} others) — go Premium for unlimited subjects!`,
        { show_alert: true }
      );
      return;
    }
    selected = [...selected, subject];
  }

  await ctx.answerCbQuery();
  await redis.updateSession(ctx.from.id, { selectedSubjects: selected });
  await ctx.editMessageReplyMarkup(fmt.subjectKeyboard(selected, session.allowedSubjects, unlimited));
}

// Step 3 — Subjects done → save everything, show main menu
export async function handleSubjectsDone(ctx: any): Promise<void> {
  const session = await redis.getSession(ctx.from.id);

  if (!session || !session.selectedSubjects || session.selectedSubjects.length === 0) {
    await ctx.answerCbQuery('Please select at least one subject!', { show_alert: true });
    return;
  }
  await ctx.answerCbQuery();

  const { examType, selectedSubjects, targetYear } = session;

  // English is always compulsory
  const subjects: string[] = selectedSubjects.includes('english')
    ? selectedSubjects
    : ['english', ...selectedSubjects];

  // Save all three fields to DB
  const user = await db.updateUser(ctx.from.id, {
    exam_type: examType as any,
    subjects,
    target_year: targetYear ?? null,
  });

  await redis.clearSession(ctx.from.id);

  // Settings → "Change Subjects" lands here too: just confirm and hand the menu back.
  if (session.step !== 'subjects') {
    await ctx.editMessageText(fmt.profileComplete(user), { parse_mode: 'HTML' });
    await ctx.reply('✅ Subjects updated.', { reply_markup: fmt.persistentMenuKeyboard() });
    return;
  }

  // ── First-time signup: get them answering straight away ─────────────────────
  // The old flow stopped here to ask for a phone number and list every command, leaving
  // the student to find Practice on their own. Now the first question arrives right
  // after the welcome, and the phone ask waits until they have used the bot (phone.ts).
  await ctx.editMessageText(fmt.profileComplete(user, "Let's get you started 👇"), { parse_mode: 'HTML' });

  // Grant the Premium welcome trial to new users completing onboarding for the first time
  let current = user;
  let welcome = `✅ <b>You're in!</b>\n\nLet's see where you stand 👇`;
  if (!user.trial_used && user.plan === 'free') {
    const trialUser = await db.grantTrial(ctx.from.id);
    // null means this telegram_id already had its one trial (e.g. deleted and rejoined):
    // keep the plain welcome rather than announcing a gift they aren't getting.
    if (trialUser) {
      current = trialUser;
      const expiryLine = trialUser.plan_expires_at
        ? ` (until <b>${new Date(trialUser.plan_expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}</b>)`
        : '';
      welcome = `🎁 <b>Welcome gift: ${TRIAL_LABEL} of Premium, free</b>${expiryLine}\n\n✅ Unlimited questions\n✅ Quiz mode &amp; topic drills\n✅ Progress tracking &amp; weekly reports\n\nLet's see where you stand 👇`;
    }
  }
  await ctx.reply(welcome, { parse_mode: 'HTML', reply_markup: fmt.persistentMenuKeyboard() });

  await maybeSendBeatYourInviter(ctx, current);

  // Start with a subject they chose themselves where possible; English is always there
  // as the fallback. A 10-question check-up across topics gives a brand-new student a
  // result (score + topics to work on) in their first session; most students used to
  // answer 2 or 3 questions and leave. Plain practice is the fallback when a subject
  // has too few questions for a check-up.
  const firstSubject = subjects.find((sub) => sub !== 'english') || 'english';
  try {
    const started = await quiz.startDiagnostic(ctx, current, firstSubject);
    if (!started) {
      await practice.startPractice(ctx, current, firstSubject, null, 0, current.exam_type || undefined, '__all__');
    }
  } catch (err) {
    console.error(`[onboarding] could not start first question for ${ctx.from.id}:`, (err as Error).message);
    await ctx.reply('Tap 📚 Practice below to answer your first question.').catch(() => {});
  }
}

async function maybeSendBeatYourInviter(ctx: any, user: any): Promise<void> {
  if (!user.referred_by) return;
  try {
    const referrer = await db.getUserById(user.referred_by);
    if (!referrer) return;
    const stats = await db.getUserStats(referrer.id);
    const accuracy = Number(stats.accuracy) || 0;
    const attempts = Number(stats.total_attempts) || 0;
    if (attempts < 5) return; // referrer hasn't done enough to show off
    const streakLine = (referrer.streak || 0) > 0 ? ` a <b>${referrer.streak}-day streak</b> and` : '';
    await ctx.reply(
      `👀 <b>${fmt.escHtml(referrer.first_name)} invited you.</b>\n\nThey have${streakLine} <b>${accuracy}% accuracy</b> across ${attempts.toLocaleString()} questions.\n\nThink you can beat them? 💪\n\n📚 /practice`,
      { parse_mode: 'HTML' }
    );
  } catch { /* non-critical */ }
}

export async function handleContact(ctx: any): Promise<void> {
  const contact = ctx.message?.contact;
  const phone = contact?.phone_number;
  if (!phone) return;
  if (contact.user_id && contact.user_id !== ctx.from.id) {
    await ctx.reply('Please use the button to share your own phone number.');
    return;
  }

  if (!(await redis.getPhonePending(ctx.from.id))) return;

  await db.updateUser(ctx.from.id, { phone_number: phone });
  await redis.clearPhonePending(ctx.from.id);
  await redis.markPhoneNudgeSent(ctx.from.id);

  await ctx.reply('✅ Phone number saved!', {
    reply_markup: fmt.persistentMenuKeyboard(),
  });
}

export async function handlePhoneSkip(ctx: any): Promise<void> {
  await redis.clearPhonePending(ctx.from.id);
  await redis.snoozePhoneNudge(ctx.from.id); // re-show after 7 days

  await ctx.reply('No problem! You can always add it later in Settings.', {
    reply_markup: fmt.persistentMenuKeyboard(),
  });
}

// /settings command
function settingsKeyboard(notificationsEnabled: boolean, hasPhone: boolean, isPremium: boolean, reminderHour?: number | null) {
  const notifLabel = notificationsEnabled ? '🔔 Bot Messages: ON' : '🔕 Bot Messages: OFF';
  const phoneLabel = hasPhone ? '📱 Update Phone Number' : '📱 Add Phone Number';
  const reminderLabel = reminderHour != null ? `⏰ Daily Reminder: ${String(reminderHour).padStart(2, '0')}:00 WAT` : '⏰ Set Daily Reminder';
  return {
    inline_keyboard: [
      ...(isPremium ? [
        [{ text: '📊 Weekly Report', callback_data: 'settings:weekly_report' }],
        [{ text: '🛡️ Freeze Streak', callback_data: 'settings:freeze_streak' }],
      ] : []),
      [{ text: '📋 Change Exam Type', callback_data: 'settings:exam' }],
      [{ text: '📚 Change Subjects', callback_data: 'settings:subjects' }],
      [{ text: '📅 Change Target Year', callback_data: 'settings:year' }],
      [{ text: phoneLabel, callback_data: 'settings:phone' }],
      [{ text: reminderLabel, callback_data: 'settings:reminder' }],
      [{ text: notifLabel, callback_data: 'settings:notifications' }],
      [{ text: '📄 Terms & Privacy', url: 'https://exambuddie.app/terms' }],
      [{ text: '📦 Download My Data', callback_data: 'settings:export' }],
      [{ text: '🗑️ Delete Account', callback_data: 'settings:delete' }],
      [{ text: '❌ Cancel', callback_data: 'menu:main' }],
    ],
  };
}

export async function handleSettings(ctx: any): Promise<void> {
  const user = await db.getUser(ctx.from.id);
  if (!user) {
    await ctx.reply('Please use /start first.');
    return;
  }

  await ctx.reply(`⚙️ <b>Settings</b>\n\nWhat would you like to change?`, {
    parse_mode: 'HTML',
    reply_markup: settingsKeyboard(user.notifications_enabled, !!user.phone_number, user.plan === 'premium', user.daily_reminder_hour),
  });
}

export async function handleSettingsExam(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  await redis.setSession(ctx.from.id, { step: 'change_exam', selectedSubjects: [] });
  await ctx.editMessageText('Which exam would you like to switch to?', {
    reply_markup: fmt.examTypeKeyboard(),
  });
}

export async function handleSettingsSubjects(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }
  // Always ensure English is in the selection
  const current = user.subjects?.includes('english')
    ? user.subjects
    : ['english', ...(user.subjects || [])];
  const allowedSubjects = await db.getSubjectsWithQuestions(user.exam_type || '');
  await redis.setSession(ctx.from.id, {
    step: 'change_subjects',
    selectedSubjects: current,
    allowedSubjects,
  });
  const unlimited = user.plan === 'premium';
  const limitLine = unlimited
    ? 'English is compulsory. As a Premium subscriber, you can select unlimited subjects.'
    : `English is compulsory. You can select up to ${fmt.MAX_SUBJECTS} subjects total.`;
  await ctx.editMessageText(
    `📚 <b>Edit Subjects</b>\n\n${limitLine}`,
    { parse_mode: 'HTML', reply_markup: fmt.subjectKeyboard(current, allowedSubjects, unlimited) }
  );
}

export async function handleSettingsNotifications(ctx: any): Promise<void> {
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }
  const newVal = !user.notifications_enabled;
  await db.updateUser(ctx.from.id, { notifications_enabled: newVal });
  await ctx.editMessageReplyMarkup(settingsKeyboard(newVal, !!user.phone_number, user.plan === 'premium', user.daily_reminder_hour));
  await ctx.answerCbQuery(
    newVal
      ? "Bot messages enabled ✅"
      : "Bot messages disabled 🔕",
    { show_alert: false }
  );
}

// Sends the student a JSON file of everything we store about them (NDPA right of access
// and portability). Self-serve, so they don't have to email and wait up to 30 days.
export async function handleDataExport(ctx: any): Promise<void> {
  const telegramId = ctx.from.id;
  if (!(await redis.claimDataExport(telegramId))) {
    await ctx.answerCbQuery('You downloaded your data recently. Please try again in an hour.', { show_alert: true });
    return;
  }
  await ctx.answerCbQuery('Preparing your data…');
  try {
    const data = await db.exportUserData(telegramId);
    if (!data) {
      await redis.releaseDataExport(telegramId);
      await ctx.reply('Please use /start first.');
      return;
    }
    const day = new Date().toISOString().slice(0, 10);
    await ctx.replyWithDocument(
      { source: Buffer.from(JSON.stringify(data, null, 2), 'utf8'), filename: `exambuddie-my-data-${day}.json` },
      {
        caption:
          '📦 <b>Your ExamBuddie data</b>\n\nThis file has everything we store about you: your profile, every answer, ' +
          'sessions, bookmarks, payments and messages we sent you.\n\n' +
          'To correct something, use /support. To erase it all, use 🗑️ Delete Account in Settings.',
        parse_mode: 'HTML',
      }
    );
  } catch (err) {
    await redis.releaseDataExport(telegramId).catch(() => {});
    console.error(`[export] data export failed for ${telegramId}:`, (err as Error).message);
    await ctx.reply('Sorry, we could not prepare your data just now. Please try again in a few minutes.').catch(() => {});
  }
}

export async function handleSettingsDelete(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  await ctx.editMessageText(
    `🗑️ <b>Delete Account</b>\n\n⚠️ This will permanently delete your account and all your data:\n\n• Practice history & stats\n• Progress tracking\n• Subscription info\n• Any Premium time you have left\n\nIf your plan renews automatically, we'll cancel that first so you won't be charged again.\n\nThis cannot be undone.`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⚠️ Yes, delete everything', callback_data: 'settings:delete:confirm' }],
          [{ text: '← Back to Settings', callback_data: 'settings:back' }],
        ],
      },
    }
  );
}

export async function handleSettingsDeleteConfirm(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  try {
    await deleteAccount(ctx.from.id);
  } catch (err) {
    if (!(err instanceof BillingNotCancelledError)) throw err;
    await ctx.editMessageText(
      `⚠️ <b>Your account hasn't been deleted yet.</b>\n\nWe couldn't confirm that your automatic payments have been cancelled. We kept your account so we can make sure you aren't charged after it's deleted.\n\nPlease try again in a few minutes. Our team has been alerted too. If it still doesn't work, email <a href="mailto:hello@exambuddie.app">hello@exambuddie.app</a>.`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔄 Try Again', callback_data: 'settings:delete:confirm' }],
            [{ text: '← Back to Settings', callback_data: 'settings:back' }],
          ],
        },
      }
    );
    return;
  }
  await ctx.editMessageText(
    `✅ <b>Account deleted.</b>\n\nAll your data has been permanently removed. Use /start anytime to create a new account.`,
    { parse_mode: 'HTML' }
  );
}

export async function handleSettingsYear(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }
  const current = user.target_year ? `Currently: <b>${user.target_year}</b>` : 'Currently: <b>Any Year</b>';
  await ctx.editMessageText(
    `📅 <b>Change Target Year</b>\n\n${current}\n\nSelect the year you're preparing for, or choose Any Year to practice all years.`,
    { parse_mode: 'HTML', reply_markup: fmt.settingsYearKeyboard() }
  );
}

export async function handleSettingsYearPick(ctx: any): Promise<void> {
  const raw = ctx.callbackQuery.data.split(':')[2];
  const year = raw === 'any' ? null : parseInt(raw, 10);
  await db.updateUser(ctx.from.id, { target_year: year });
  const label = year ? `${year}` : 'Any Year';
  await ctx.answerCbQuery(`Target year set to ${label} ✅`, { show_alert: false });
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }
  await ctx.editMessageText(`⚙️ <b>Settings</b>\n\nWhat would you like to change?`, {
    parse_mode: 'HTML',
    reply_markup: settingsKeyboard(user.notifications_enabled, !!user.phone_number, user.plan === 'premium', user.daily_reminder_hour),
  });
}

export async function handleSettingsBack(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }
  await ctx.editMessageText(`⚙️ <b>Settings</b>\n\nWhat would you like to change?`, {
    parse_mode: 'HTML',
    reply_markup: settingsKeyboard(user.notifications_enabled, !!user.phone_number, user.plan === 'premium', user.daily_reminder_hour),
  });
}

export async function handleStreakFreeze(ctx: any): Promise<void> {
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.answerCbQuery(); return; }

  if (user.plan !== 'premium') {
    await ctx.answerCbQuery('Streak freeze is a Premium feature!', { show_alert: true });
    return;
  }
  if ((user.streak || 0) === 0) {
    await ctx.answerCbQuery('No active streak to protect! Start practising first.', { show_alert: true });
    return;
  }
  // All dates in WAT (UTC+1), matching last_active_date and the midnight-WAT cron.
  const watDate = (offsetDays = 0) =>
    new Date(Date.now() + 60 * 60 * 1000 + offsetDays * 86400000).toISOString().split('T')[0];
  const today = watDate();
  const lastActive = user.last_active_date ? String(user.last_active_date).slice(0, 10) : null;
  if (lastActive === today) {
    await ctx.answerCbQuery("You've already practised today, so your streak is safe. Save your freeze for a day you can't practise!", { show_alert: true });
    return;
  }
  // Once per 7 days
  const freezeDate = user.streak_freeze_used_at ? String(user.streak_freeze_used_at).slice(0, 10) : null;
  if (freezeDate && freezeDate >= watDate(-6)) {
    await ctx.answerCbQuery('You can only freeze your streak once per week!', { show_alert: true });
    return;
  }
  await db.updateUser(ctx.from.id, { streak_freeze_used_at: today as any });
  await ctx.answerCbQuery(
    `🛡️ Streak frozen! Your ${user.streak}-day streak is protected for today.`,
    { show_alert: true }
  );
  await ctx.editMessageText('⚙️ <b>Settings</b>\n\nWhat would you like to change?', {
    parse_mode: 'HTML',
    reply_markup: settingsKeyboard(user.notifications_enabled, !!user.phone_number, true, user.daily_reminder_hour),
  });
}

export async function handleSettingsPhone(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }

  await redis.setPhonePending(ctx.from.id);

  const prompt = user.phone_number
    ? `📱 <b>Update Phone Number</b>\n\nCurrent: <code>${fmt.escHtml(user.phone_number)}</code>\n\nTap the button below to share your updated number.`
    : '📱 <b>Add Phone Number</b>\n\nTap the button below to share your phone number.';

  await ctx.reply(prompt, {
    parse_mode: 'HTML',
    reply_markup: {
      keyboard: [
        [{ text: '📱 Share Phone Number', request_contact: true }],
        [{ text: 'Skip for now →' }],
      ],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
}

export async function handleSettingsReminder(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong. Please try /start.'); return; }

  const hours = [6, 7, 8, 9, 10, 14, 16, 18, 20, 21];
  const keyboard = {
    inline_keyboard: [
      ...hours.map(h => ([{ text: `${String(h).padStart(2, '0')}:00 WAT`, callback_data: `settings:reminder:set:${h}` }])),
      [{ text: '🔕 Turn Off Reminder', callback_data: 'settings:reminder:off' }],
      [{ text: '← Back', callback_data: 'settings:back' }],
    ],
  };
  const current = user.daily_reminder_hour != null
    ? `Current: <b>${String(user.daily_reminder_hour).padStart(2, '0')}:00 WAT</b>\n\n`
    : '';
  await ctx.reply(
    `⏰ <b>Daily Practice Reminder</b>\n\n${current}Pick what time you want a daily nudge to practise. We'll skip it on days you already studied.`,
    { parse_mode: 'HTML', reply_markup: keyboard }
  );
}

export async function handleReminderSet(ctx: any): Promise<void> {
  await ctx.answerCbQuery();
  const parts = ctx.callbackQuery.data.split(':');
  const isOff = parts[2] === 'off' || parts[3] === 'off';
  const hour = isOff ? null : parseInt(parts[3], 10);
  if (hour !== null && (!Number.isInteger(hour) || hour < 0 || hour > 23)) {
    await ctx.reply('Invalid reminder hour. Please pick a time from the menu.');
    return;
  }
  const user = await db.getUser(ctx.from.id);
  if (!user) { await ctx.reply('Something went wrong.'); return; }

  await db.updateUser(ctx.from.id, { daily_reminder_hour: hour } as any);

  if (hour === null) {
    await ctx.reply('🔕 Daily reminder turned off.');
  } else {
    await ctx.reply(`✅ Reminder set for <b>${String(hour).padStart(2, '0')}:00 WAT</b> every day. We'll skip it when you've already practised.`, { parse_mode: 'HTML' });
  }
}

