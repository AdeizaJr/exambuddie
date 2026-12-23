// src/services/broadcast.ts — shared admin broadcast execution logic
import * as db from '../db';
import * as outreach from './outreach';
import { getPricing } from './pricing';

export const VALID_BROADCAST_TARGETS = [
  'all',
  'waec',
  'jamb',
  'neco',
  'premium',
  'free',
  'expired_premium',
  'inactive_7d',
  'no_exam_type',
] as const;
export type BroadcastTarget = (typeof VALID_BROADCAST_TARGETS)[number];

export const VALID_BROADCAST_CTAS = ['none', 'subscribe_passes', 'subscribe_all'] as const;
export type BroadcastCta = (typeof VALID_BROADCAST_CTAS)[number];

export function isValidBroadcastTarget(target: unknown): target is BroadcastTarget {
  return typeof target === 'string' && (VALID_BROADCAST_TARGETS as readonly string[]).includes(target);
}

export function isValidBroadcastCta(cta: unknown): cta is BroadcastCta {
  return typeof cta === 'string' && (VALID_BROADCAST_CTAS as readonly string[]).includes(cta);
}

export function buildBroadcastKeyboard(cta: BroadcastCta = 'none') {
  if (cta === 'subscribe_passes') {
    const p = getPricing();
    return {
      inline_keyboard: [
        [
          { text: `⚡ 24h Day Pass — ₦${p.daily_ngn.toLocaleString()}`, callback_data: 'subscribe:daily' },
          { text: `🗓️ Weekly (7d) — ₦${p.weekly_ngn.toLocaleString()}`, callback_data: 'subscribe:weekly' },
        ],
        [{ text: '💎 See All Plans', callback_data: 'menu:subscribe' }],
      ],
    };
  }
  if (cta === 'subscribe_all') {
    return {
      inline_keyboard: [[{ text: '💎 Subscribe / Upgrade to Premium', callback_data: 'menu:subscribe' }]],
    };
  }
  return undefined;
}

function targetWhereClause(target: BroadcastTarget): string {
  const base = 'WHERE notifications_enabled = true AND blocked_at IS NULL';
  switch (target) {
    case 'waec':
      return `${base} AND exam_type = 'WAEC'`;
    case 'jamb':
      return `${base} AND exam_type = 'JAMB'`;
    case 'neco':
      return `${base} AND exam_type = 'NECO'`;
    case 'premium':
      return `${base} AND plan = 'premium'`;
    case 'free':
      return `${base} AND plan = 'free'`;
    case 'expired_premium':
      return `${base} AND plan = 'free' AND EXISTS (
        SELECT 1 FROM subscriptions s WHERE s.user_id = users.id AND s.status IN ('expired', 'cancelled')
      )`;
    case 'inactive_7d':
      return `${base} AND (last_active_date IS NULL OR last_active_date < (NOW() AT TIME ZONE 'Africa/Lagos')::date - 7)`;
    case 'no_exam_type':
      return `${base} AND exam_type IS NULL`;
    default:
      return base;
  }
}

async function sendWith429Retry(
  bot: any,
  telegramId: number | string,
  message: string,
  extra: Record<string, any>
): Promise<void> {
  const maxRetries = 2;
  for (let attempt = 0; ; attempt++) {
    try {
      await bot.telegram.sendMessage(telegramId, message, extra);
      return;
    } catch (err: any) {
      const retryAfter = err?.response?.parameters?.retry_after;
      const is429 = err?.response?.error_code === 429 && typeof retryAfter === 'number';
      if (is429 && attempt < maxRetries) {
        const waitMs = Math.min(Math.max(retryAfter, 1), 60) * 1000 + 250;
        console.warn(`[Broadcast] 429 rate limit; waiting ${waitMs}ms before retry...`);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Send an HTML broadcast message to all eligible users matching `target`,
 * record per-recipient results in `admin_message_log`, and write an audit entry.
 */
export async function sendBroadcast(
  bot: any,
  message: string,
  target: BroadcastTarget,
  adminUsername: string,
  ip?: string,
  cta: BroadcastCta = 'none'
): Promise<{ sent: number; failed: number; total: number }> {
  const { rows: users } = await db.query(`SELECT telegram_id FROM users ${targetWhereClause(target)}`);

  const replyMarkup = buildBroadcastKeyboard(cta);
  const extra: Record<string, any> = {
    parse_mode: 'HTML',
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  };

  let sent = 0;
  let failed = 0;
  const total = users.length;
  const results: db.AdminMessageResult[] = [];

  for (const user of users) {
    try {
      await sendWith429Retry(bot, user.telegram_id, message, extra);
      sent++;
      results.push({ telegram_id: user.telegram_id, ok: true });
    } catch (err: any) {
      console.error(`[Broadcast] Failed to send to ${user.telegram_id}:`, err.message);
      await outreach.noteSendFailure(user.telegram_id, err);
      failed++;
      results.push({ telegram_id: user.telegram_id, ok: false, error: err.message });
    }
    // ~28 msgs/sec base pace (safely under Telegram's 30 msgs/sec global limit)
    await new Promise((resolve) => setTimeout(resolve, 35));
  }

  await db
    .logAdminMessage('broadcast', message, adminUsername, results, target)
    .catch((err) => console.error('[Broadcast] Failed to log message:', err.message));
  await db
    .logAudit(adminUsername, 'broadcast.send', { details: { target, cta, sent, failed, total }, ip })
    .catch(() => {});

  return { sent, failed, total };
}
