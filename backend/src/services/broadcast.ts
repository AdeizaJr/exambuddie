// src/services/broadcast.ts — shared admin broadcast execution logic
import * as db from '../db';
import * as outreach from './outreach';

export const VALID_BROADCAST_TARGETS = ['all', 'waec', 'jamb', 'neco', 'premium', 'free'] as const;
export type BroadcastTarget = (typeof VALID_BROADCAST_TARGETS)[number];

export function isValidBroadcastTarget(target: unknown): target is BroadcastTarget {
  return typeof target === 'string' && (VALID_BROADCAST_TARGETS as readonly string[]).includes(target);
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
  ip?: string
): Promise<{ sent: number; failed: number; total: number }> {
  let whereClause = 'WHERE notifications_enabled = true AND blocked_at IS NULL';
  if (target === 'waec') whereClause += ` AND exam_type = 'WAEC'`;
  else if (target === 'jamb') whereClause += ` AND exam_type = 'JAMB'`;
  else if (target === 'neco') whereClause += ` AND exam_type = 'NECO'`;
  else if (target === 'premium') whereClause += ` AND plan = 'premium'`;
  else if (target === 'free') whereClause += ` AND plan = 'free'`;

  const { rows: users } = await db.query(`SELECT telegram_id FROM users ${whereClause}`);

  let sent = 0;
  let failed = 0;
  const total = users.length;
  const results: db.AdminMessageResult[] = [];

  for (const user of users) {
    try {
      await bot.telegram.sendMessage(user.telegram_id, message, {
        parse_mode: 'HTML',
      });
      sent++;
      results.push({ telegram_id: user.telegram_id, ok: true });
    } catch (err: any) {
      console.error(`[Broadcast] Failed to send to ${user.telegram_id}:`, err.message);
      await outreach.noteSendFailure(user.telegram_id, err);
      failed++;
      results.push({ telegram_id: user.telegram_id, ok: false, error: err.message });
    }
    // Rate limit: 50ms delay between sends
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  await db
    .logAdminMessage('broadcast', message, adminUsername, results, target)
    .catch((err) => console.error('[Broadcast] Failed to log message:', err.message));
  await db
    .logAudit(adminUsername, 'broadcast.send', { details: { target, sent, failed, total }, ip })
    .catch(() => {});

  return { sent, failed, total };
}
