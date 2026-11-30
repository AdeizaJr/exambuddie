// The one way to delete a student's account. Used by the student (bot), admins and the
// monthly inactive-account cleanup. Don't call db.deleteUser directly: it doesn't stop
// Paystack charging the student's card.
import * as db from '../db';
import * as redis from './redis';
import * as payments from './payments';

const ALERT_SOURCE = 'account-deletion';

// Billing couldn't be confirmed as stopped, so the account was not deleted.
export class BillingNotCancelledError extends Error {}

// Identical every time, so repeat failures raise one alert and it can be found again later
function billingAlert(telegramId: number | string): string {
  return `Couldn't confirm Paystack billing is cancelled for telegram_id ${telegramId}, so their account was NOT deleted. Cancel their subscription in Paystack, then delete the account again. Deletion requests must be completed within 14 days.`;
}

// Stops billing first, then deletes. If billing can't be confirmed as stopped, nothing is
// deleted: once the account is gone, we can't tell whose card is still being charged.
// Safe to repeat. Returns false if there was no account.
export async function deleteAccount(telegramId: number | string): Promise<boolean> {
  // Not db.getUser: that can return a cached copy of an account that's already gone
  const { rows } = await db.query('SELECT id FROM users WHERE telegram_id = $1', [telegramId]);
  if (!rows[0]) return false;

  try {
    await payments.cancelAllBilling(rows[0].id, telegramId);
  } catch (err: any) {
    // Message only: Axios errors include the Paystack key
    console.error(`[deletion] billing not cancelled for ${telegramId}:`, err.message);
    await db.createAlertOnce(ALERT_SOURCE, billingAlert(telegramId), 'critical').catch(() => {});
    throw new BillingNotCancelledError('Billing could not be cancelled');
  }

  await db.deleteUser(telegramId);

  // The account is gone, so a failure below must not be reported as a failed deletion.
  await redis
    .deleteUserData(telegramId)
    .catch((err) => console.error('[deletion] Redis cleanup failed:', err.message));
  // An alert from an earlier failed try contains their Telegram ID, so it goes too
  await db
    .query('DELETE FROM system_alerts WHERE source = $1 AND message = $2', [ALERT_SOURCE, billingAlert(telegramId)])
    .catch((err) => console.error('[deletion] alert cleanup failed:', err.message));
  return true;
}
