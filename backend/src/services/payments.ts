// src/services/payments.ts
import axios from 'axios';
import { PoolClient } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import * as db from '../db';
import { User } from '../types';
import * as crypto from 'crypto';
import { getPricing } from './pricing';
import { setCachedUser } from './redis';

const PAYSTACK_BASE = 'https://api.paystack.co';

function headers() {
  return { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` };
}

export interface PlanDetails {
  amount: number;
  label: string;
  duration: number;
  recurring: boolean;
}

export function getPlans(): Record<string, PlanDetails> {
  const p = getPricing();
  return {
    daily: {
      amount: p.daily_ngn,
      label: `₦${p.daily_ngn.toLocaleString()} / 24h Day Pass (one-off)`,
      duration: 1,
      recurring: false,
    },
    weekly: {
      amount: p.weekly_ngn,
      label: `₦${p.weekly_ngn.toLocaleString()}/week (7 days)`,
      duration: 7,
      recurring: true,
    },
    monthly: {
      amount: p.monthly_ngn,
      label: `₦${p.monthly_ngn.toLocaleString()}/month`,
      duration: 30,
      recurring: true,
    },
    term: {
      amount: p.term_ngn,
      label: `₦${p.term_ngn.toLocaleString()} / 3 months (save ₦${(p.monthly_ngn * 3 - p.term_ngn).toLocaleString()})`,
      duration: 90,
      recurring: true,
    },
    yearly: {
      amount: p.yearly_ngn,
      label: `₦${p.yearly_ngn.toLocaleString()}/year (save ₦${(p.monthly_ngn * 12 - p.yearly_ngn).toLocaleString()})`,
      duration: 365,
      recurring: true,
    },
  };
}

// ── Paystack Plans (recurring billing) ───────────────────────────────────────
// One Paystack Plan per tier, created lazily and cached in `settings`. The plan
// code stays stable across price edits — syncPaystackPlanPrice() updates the
// amount on the existing plan instead of creating a new one.
const PAYSTACK_INTERVAL: Record<string, string> = {
  weekly: 'weekly',
  monthly: 'monthly',
  term: 'quarterly',
  yearly: 'annually',
};

async function getSetting(key: string): Promise<string | null> {
  const { rows } = await db.query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}

async function setSetting(key: string, value: string): Promise<void> {
  await db.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
    [key, value]
  );
}

export async function getOrCreatePaystackPlan(planType: string): Promise<string> {
  const settingKey = `paystack_plan_code_${planType}`;
  const existing = await getSetting(settingKey);
  if (existing) return existing;

  const plan = getPlans()[planType];
  if (!plan || !plan.recurring || !PAYSTACK_INTERVAL[planType]) {
    throw new Error(`Invalid recurring plan: ${planType}`);
  }

  const res = await axios.post(
    `${PAYSTACK_BASE}/plan`,
    {
      name: `ExamBuddie ${planType[0].toUpperCase()}${planType.slice(1)}`,
      amount: plan.amount * 100,
      interval: PAYSTACK_INTERVAL[planType],
      currency: 'NGN',
    },
    { headers: headers() }
  );
  if (!res.data.status) throw new Error(`Paystack plan creation error: ${res.data.message}`);

  const planCode = res.data.data.plan_code;
  await setSetting(settingKey, planCode);
  return planCode;
}

// Pushes a price change onto the live Paystack plan immediately, including
// currently-active subscribers (applies on their next billing cycle).
export async function syncPaystackPlanPrice(planType: string, amountNgn: number): Promise<void> {
  const planCode = await getSetting(`paystack_plan_code_${planType}`);
  if (!planCode) return; // no plan created yet — it'll be created with the current price on first subscribe

  await axios.put(
    `${PAYSTACK_BASE}/plan/${planCode}`,
    { amount: amountNgn * 100, update_existing_subscriptions: true },
    { headers: headers() }
  );
}

export async function createPaymentLink(
  user: User,
  planType: string
): Promise<{ link: string; txRef: string }> {
  const plan = getPlans()[planType];
  if (!plan) throw new Error(`Invalid plan: ${planType}`);

  // One-off passes (e.g. 24h Day Pass) omit Paystack `plan` so Paystack never creates
  // a recurring subscription or auto-debits the student on subsequent days.
  const planCode = plan.recurring ? await getOrCreatePaystackPlan(planType) : null;
  const txRef = `exambuddie-${user.telegram_id}-${Date.now()}-${uuidv4().slice(0, 8)}`;

  // Save pending subscription to DB
  await db.query(
    `INSERT INTO subscriptions (user_id, plan, amount_ngn, paystack_tx_ref, paystack_plan_code, status)
     VALUES ($1, $2, $3, $4, $5, 'pending')`,
    [user.id, planType, plan.amount, txRef, planCode]
  );

  const payload: Record<string, any> = {
    email: `${user.telegram_id}@exambuddie.bot`,
    amount: plan.amount * 100, // required even with `plan` set — Paystack rejects the request without it
    currency: 'NGN',
    reference: txRef,
    callback_url: `${process.env.APP_URL}/payment/callback`,
    metadata: {
      telegram_id: user.telegram_id,
      plan: planType,
      tx_ref: txRef,
      custom_fields: [
        { display_name: 'Plan', variable_name: 'plan', value: plan.label },
      ],
    },
  };
  if (planCode) {
    // Attaching `plan` auto-subscribes the customer on success, if their card supports recurring charges.
    payload.plan = planCode;
  }

  const res = await axios.post(`${PAYSTACK_BASE}/transaction/initialize`, payload, {
    headers: headers(),
  });

  if (!res.data.status) {
    throw new Error(`Paystack error: ${res.data.message}`);
  }

  return { link: res.data.data.authorization_url, txRef };
}

export async function verifyPayment(txRef: string): Promise<any> {
  const res = await axios.get(`${PAYSTACK_BASE}/transaction/verify/${encodeURIComponent(txRef)}`, {
    headers: headers(),
  });
  return res.data.data;
}

// Runs fn in one transaction: either everything it writes is saved, or nothing is.
async function inTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Locks the student's row and works out when Premium ends once `days` are added. Time left
// on the current plan is kept: the new days start from its expiry, not from now. The lock
// makes two payments (or a payment and a referral reward) take turns, so neither
// overwrites the other's days.
async function lockUserAndExtend(client: PoolClient, userId: number, days: number): Promise<Date> {
  const { rows } = await client.query('SELECT plan_expires_at FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (!rows[0]) throw new Error(`User ${userId} not found`);
  const current = rows[0].plan_expires_at ? new Date(rows[0].plan_expires_at) : null;
  const expiresAt = current && current > new Date() ? new Date(current) : new Date();
  expiresAt.setDate(expiresAt.getDate() + days);
  return expiresAt;
}

async function setPremium(client: PoolClient, userId: number, expiresAt: Date): Promise<User> {
  const { rows } = await client.query<User>(
    `UPDATE users SET plan = 'premium', plan_expires_at = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
    [userId, expiresAt.toISOString()]
  );
  return rows[0];
}

// Called by both the browser redirect (/payment/callback) and the charge.success webhook,
// often within moments of each other, and again whenever Paystack resends the webhook.
// Safe to repeat: only the call that moves the row to 'active' adds days. Throws if
// anything fails, with nothing saved, so a later call can finish the job.
export async function activateSubscription(
  txRef: string
): Promise<{ user: User; expiresAt: Date; planType: string; alreadyActive: boolean }> {
  // Checked before asking Paystack. A resent renewal also lands here (its row exists by
  // then), and renewals have none of our metadata, so it must stop at "already active".
  const { rows: found } = await db.query('SELECT status FROM subscriptions WHERE paystack_tx_ref = $1', [txRef]);
  if (!found[0]) throw new Error('Unknown payment reference');

  const txData = found[0].status === 'active' ? null : await verifyPayment(txRef);
  if (txData && txData.status !== 'success') {
    throw new Error(`Payment not successful: ${txData.status}`);
  }

  const result = await inTransaction(async (client) => {
    // The plan and student come from the row we saved at checkout. The lock makes
    // simultaneous calls for the same payment take turns.
    const { rows } = await client.query(
      'SELECT id, user_id, plan, amount_ngn, status FROM subscriptions WHERE paystack_tx_ref = $1 FOR UPDATE',
      [txRef]
    );
    const sub = rows[0];
    if (!sub?.user_id) throw new Error('No student linked to this payment');

    if (sub.status === 'active' || !txData) {
      const { rows: users } = await client.query<User>('SELECT * FROM users WHERE id = $1', [sub.user_id]);
      return { user: users[0], planType: sub.plan as string, alreadyActive: true };
    }

    // Defense-in-depth: confirm Paystack charged at least the expected NGN amount
    const expectedKobo = Number(sub.amount_ngn) * 100;
    if (typeof txData.amount !== 'number' || txData.amount < expectedKobo) {
      throw new Error(`Payment amount mismatch: expected ${expectedKobo}, got ${txData.amount}`);
    }
    if (txData.currency && txData.currency !== 'NGN') {
      throw new Error(`Unexpected payment currency: ${txData.currency}`);
    }

    const plan = getPlans()[sub.plan];
    if (!plan) throw new Error(`Invalid plan: ${sub.plan}`);
    const expiresAt = await lockUserAndExtend(client, sub.user_id, plan.duration);

    // customer_code is only present once Paystack has processed the charge. It's needed to
    // match renewal charges (which carry no telegram_id/plan metadata) back to this student.
    await client.query(
      `UPDATE subscriptions
       SET status = 'active', paystack_tx_id = $1, started_at = NOW(), expires_at = $2, paystack_customer_code = $3
       WHERE id = $4`,
      [txData.id, expiresAt.toISOString(), txData.customer?.customer_code ?? null, sub.id]
    );
    return { user: await setPremium(client, sub.user_id, expiresAt), planType: sub.plan as string, alreadyActive: false };
  });

  setCachedUser(result.user.telegram_id, result.user).catch(() => {});
  return {
    ...result,
    expiresAt: result.user.plan_expires_at ? new Date(result.user.plan_expires_at) : new Date(),
  };
}

// Handles a `subscription.create` webhook — links the subscription_code/email_token
// Paystack generated back onto the subscription row created by the original charge.
export async function handleSubscriptionCreate(data: any): Promise<void> {
  const customerCode = data.customer?.customer_code;
  const planCode = data.plan?.plan_code;
  const subscriptionCode = data.subscription_code;
  const emailToken = data.email_token;
  if (!customerCode || !planCode || !subscriptionCode) return;

  // Already linked, so this is a resend. Without this check, the fallback below would put
  // the same code on a second row.
  const { rows: linked } = await db.query(
    'SELECT 1 FROM subscriptions WHERE paystack_subscription_code = $1 LIMIT 1',
    [subscriptionCode]
  );
  if (linked.length) return;

  // Precise match: most_recent_invoice.transaction is the same internal Paystack
  // transaction id we stored as paystack_tx_id in activateSubscription(). This avoids
  // mis-linking when a customer has more than one row for the same customer+plan
  // (e.g. they tried subscribing more than once).
  const txId = data.most_recent_invoice?.transaction;
  if (txId) {
    const { rowCount } = await db.query(
      `UPDATE subscriptions SET paystack_subscription_code = $1, email_token = $2, is_recurring = TRUE
       WHERE paystack_tx_id = $3`,
      [subscriptionCode, emailToken, String(txId)]
    );
    if (rowCount && rowCount > 0) return;
  }

  // Fallback (if most_recent_invoice is ever absent from the webhook payload):
  // oldest unlinked row for this customer+plan — the first successful charge is
  // what actually creates the subscription, so it's the better guess than newest.
  // Renewal rows never have a code and are already is_recurring, so they're left out.
  const { rowCount: matched } = await db.query(
    `UPDATE subscriptions SET paystack_subscription_code = $1, email_token = $2, is_recurring = TRUE
     WHERE id = (
       SELECT id FROM subscriptions
       WHERE paystack_customer_code = $3 AND paystack_plan_code = $4 AND paystack_subscription_code IS NULL
         AND is_recurring = FALSE
       ORDER BY started_at ASC LIMIT 1
     )`,
    [subscriptionCode, emailToken, customerCode, planCode]
  );
  if (matched) return;

  // Nothing to link yet. If it's one of our plans, the payment itself probably hasn't been
  // processed yet, so fail and let Paystack resend this later. Dropping it would leave a
  // student who is billed automatically but can't cancel from /billing.
  const { rows: ours } = await db.query(
    'SELECT 1 FROM subscriptions WHERE paystack_plan_code = $1 LIMIT 1',
    [planCode]
  );
  if (ours.length) throw new Error(`No payment to link subscription ${subscriptionCode} to yet`);
}

export type RenewalResult =
  | { outcome: 'renewed'; user: User; expiresAt: Date; planType: string }
  | { outcome: 'duplicate' } // Paystack resent one we've already handled
  | { outcome: 'ignored' } // not a subscription charge
  | { outcome: 'unmatched' }; // money taken, but no student to give Premium to

// Handles a recurring `charge.success` webhook: a charge Paystack made itself on a
// subscription's billing cycle, not one we started with createPaymentLink(). The caller
// knows because no row has this reference yet. Throws with nothing saved if it fails.
export async function handleRecurringCharge(data: any): Promise<RenewalResult> {
  const customerCode = data.customer?.customer_code;
  const planCode = data.plan?.plan_code;
  if (!customerCode || !planCode) return { outcome: 'ignored' };

  const result = await inTransaction<RenewalResult>(async (client) => {
    const { rows } = await client.query(
      `SELECT s.plan, s.user_id
       FROM subscriptions s
       JOIN users u ON s.user_id = u.id
       WHERE s.paystack_customer_code = $1 AND s.paystack_plan_code = $2
       ORDER BY s.started_at DESC LIMIT 1`,
      [customerCode, planCode]
    );
    const match = rows[0];
    const plan = match && getPlans()[match.plan];
    if (!plan) return { outcome: 'unmatched' }; // don't guess whose payment it is

    const expiresAt = await lockUserAndExtend(client, match.user_id, plan.duration);
    const amountNgn = typeof data.amount === 'number' ? data.amount / 100 : plan.amount;

    // Each renewal gets its own row so revenue history stays accurate. Paystack can send
    // the same charge more than once; the unique tx_ref lets only the first add days.
    const { rowCount } = await client.query(
      `INSERT INTO subscriptions
         (user_id, plan, amount_ngn, paystack_tx_ref, paystack_plan_code, paystack_customer_code, status, started_at, expires_at, is_recurring)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), $7, TRUE)
       ON CONFLICT (paystack_tx_ref) DO NOTHING`,
      [match.user_id, match.plan, amountNgn, data.reference, planCode, customerCode, expiresAt.toISOString()]
    );
    if (!rowCount) return { outcome: 'duplicate' };

    const user = await setPremium(client, match.user_id, expiresAt);
    return { outcome: 'renewed', user, expiresAt, planType: match.plan };
  });

  if (result.outcome === 'renewed') setCachedUser(result.user.telegram_id, result.user).catch(() => {});
  return result;
}

// Handles `subscription.disable` / `subscription.not_renew` — just marks cancellation.
// Access is NOT revoked here; the existing plan_expires_at (and the hourly cron) still
// govern when the user actually loses Premium, same as a manual non-renewing purchase.
export async function handleSubscriptionCancelled(data: any): Promise<void> {
  const subscriptionCode = data.subscription_code;
  if (!subscriptionCode) return;
  await db.query(
    `UPDATE subscriptions SET cancelled_at = NOW() WHERE paystack_subscription_code = $1`,
    [subscriptionCode]
  );
}

export async function getActiveRecurringSubscription(
  userId: number
): Promise<{ subscriptionCode: string; plan: string } | null> {
  const { rows } = await db.query(
    `SELECT paystack_subscription_code, plan FROM subscriptions
     WHERE user_id = $1 AND is_recurring = TRUE AND cancelled_at IS NULL AND paystack_subscription_code IS NOT NULL
     ORDER BY started_at DESC LIMIT 1`,
    [userId]
  );
  const row = rows[0];
  return row ? { subscriptionCode: row.paystack_subscription_code, plan: row.plan } : null;
}

// One-off payers can renew this many days before their Premium ends. Matches the
// "Renew now" reminder in cron.ts, so nobody is told to renew and then refused.
export const RENEWAL_WINDOW_DAYS = 3;

export function isActivePremium(user: Pick<User, 'plan' | 'plan_expires_at'>): boolean {
  return user.plan === 'premium' && !!user.plan_expires_at && new Date(user.plan_expires_at) > new Date();
}

export interface CheckoutBlock {
  autoRenews: boolean;
  paidUntil: Date;
  renewFrom: Date;
}

// Decides whether a student should be stopped from paying, so nobody pays twice by
// mistake. Returns null when checkout is fine. users.plan alone can't decide this: trial,
// gifted and referral Premium are all 'premium' too, and those students must be able to
// pay (activateSubscription adds the paid time after what they have left).
// Only Premium they paid for, that is still running, can block:
//   - it auto-renews: nothing to pay
//   - it doesn't: blocked until RENEWAL_WINDOW_DAYS before it ends. This also covers the
//     minutes after paying, before Paystack's subscription.create webhook arrives.
//   - they cancelled auto-renewal after their last payment: not blocked, since cancelling
//     and paying again is how they switch plans
export async function getCheckoutBlock(user: User): Promise<CheckoutBlock | null> {
  if (!isActivePremium(user)) return null;

  // Renewal charges add their own row without a subscription code, so the code and the
  // cancellation stay on the first payment's row even after that row's expires_at passes.
  const { rows } = await db.query(
    `WITH live AS (
       SELECT MAX(expires_at) AS paid_until, MAX(started_at) AS last_paid_at
       FROM subscriptions
       WHERE user_id = $1 AND status = 'active' AND expires_at > NOW()
     ),
     latest AS (
       SELECT started_at, expires_at
       FROM subscriptions
       WHERE user_id = $1 AND status = 'active' AND expires_at > NOW()
       ORDER BY started_at DESC NULLS LAST, expires_at DESC
       LIMIT 1
     )
     SELECT live.paid_until,
            EXTRACT(EPOCH FROM (latest.expires_at - latest.started_at)) * 1000 AS latest_duration_ms,
            EXISTS (
              SELECT 1 FROM subscriptions s
              WHERE s.user_id = $1 AND s.status = 'active' AND s.is_recurring = TRUE
                AND s.cancelled_at IS NULL AND s.paystack_subscription_code IS NOT NULL
            ) AS auto_renews,
            EXISTS (
              SELECT 1 FROM subscriptions s
              WHERE s.user_id = $1 AND s.cancelled_at > live.last_paid_at
            ) AS cancelled_since_paying
     FROM live
     LEFT JOIN latest ON TRUE`,
    [user.id]
  );
  const row = rows[0];
  if (!row?.paid_until) return null; // trial, gift or referral days: nothing paid is running

  const paidUntil = new Date(Math.min(new Date(row.paid_until).getTime(), new Date(user.plan_expires_at!).getTime()));
  const defaultWindowMs = RENEWAL_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const latestDurMs = Number(row.latest_duration_ms);
  // Short one-off passes (e.g. 24h Day Pass) would always fall inside a 3-day window,
  // so cap the renewal window to 25% of the active pass (6h for a 24h pass).
  const windowMs = latestDurMs > 0 && latestDurMs < defaultWindowMs * 2
    ? Math.min(defaultWindowMs, Math.round(latestDurMs * 0.25))
    : defaultWindowMs;
  const renewFrom = new Date(paidUntil.getTime() - windowMs);
  if (row.auto_renews) return { autoRenews: true, paidUntil, renewFrom };
  if (row.cancelled_since_paying || renewFrom <= new Date()) return null;
  return { autoRenews: false, paidUntil, renewFrom };
}

export async function getManageLink(subscriptionCode: string): Promise<string> {
  const res = await axios.get(`${PAYSTACK_BASE}/subscription/${subscriptionCode}/manage/link`, {
    headers: headers(),
  });
  if (!res.data.status) throw new Error(`Paystack error: ${res.data.message}`);
  return res.data.data.link;
}

// Subscriptions in these states won't charge again. Anything else, including a status we
// don't recognise, is treated as still able to charge ('attention' means the last charge
// failed and Paystack may try again).
const BILLING_STOPPED = new Set(['non-renewing', 'cancelled', 'completed']);
const BILLING_TIMEOUT_MS = 10_000;

async function paystackGet(path: string, params?: Record<string, unknown>): Promise<any> {
  const res = await axios.get(`${PAYSTACK_BASE}${path}`, { headers: headers(), params, timeout: BILLING_TIMEOUT_MS });
  if (!res.data?.status) throw new Error(`Paystack error: ${res.data?.message}`);
  return res.data;
}

// Returns null only when Paystack says there's no such customer. Any other failure throws.
async function findCustomer(emailOrCode: string): Promise<{ id: number; customer_code: string } | null> {
  try {
    const { data } = await paystackGet(`/customer/${encodeURIComponent(emailOrCode)}`);
    if (!data?.id || !data.customer_code) throw new Error('Paystack customer is missing its id');
    return data;
  } catch (err: any) {
    // Not just any 404: an unrelated one must not look like "nothing to cancel"
    if (err.response?.status === 404 && err.response.data?.code === 'customer_not_found') return null;
    throw err;
  }
}

async function listSubscriptions(customer: { id: number; customer_code: string }): Promise<any[]> {
  const mine: any[] = [];
  for (let page = 1, pageCount = 1; page <= pageCount; page++) {
    const { data, meta } = await paystackGet('/subscription', { customer: customer.id, perPage: 100, page });
    if (!Array.isArray(data)) throw new Error('Unexpected subscription list from Paystack');
    for (const sub of data) {
      // Never rely on the filter alone: if it were ignored, this would be every student's
      // subscription. Skip other customers', and stop if we can't tell whose one is.
      const owner = sub.customer?.customer_code;
      if (!owner || !sub.subscription_code) throw new Error('Paystack subscription is missing its owner or code');
      if (owner === customer.customer_code) mine.push(sub);
    }
    pageCount = Number(meta?.pageCount) || (data.length === 100 ? page + 1 : page);
  }
  return mine;
}

async function disableSubscription(sub: any): Promise<void> {
  const path = `/subscription/${encodeURIComponent(sub.subscription_code)}`;
  try {
    const token = sub.email_token || (await paystackGet(path)).data?.email_token;
    const res = await axios.post(
      `${PAYSTACK_BASE}/subscription/disable`,
      { code: sub.subscription_code, token },
      { headers: headers(), timeout: BILLING_TIMEOUT_MS }
    );
    if (!res.data?.status) throw new Error(`Paystack error: ${res.data?.message}`);
  } catch (err) {
    // It may have been cancelled already, e.g. by the student or a request that timed out
    const { data } = await paystackGet(path);
    if (!BILLING_STOPPED.has(data?.status)) throw err;
  }
}

// Makes sure Paystack won't charge this student again. Throws unless that's certain. Only
// account deletion uses this. Asks Paystack for all their subscriptions instead of relying
// on our saved codes, which are missing if a subscription.create webhook was ever lost.
export async function cancelAllBilling(userId: number, telegramId: number | string): Promise<void> {
  // Includes records from an account this person deleted before: deleteUser unlinks those
  // and adds "deleted_" to the reference, which still contains their Telegram ID.
  const { rows } = await db.query(
    `SELECT paystack_customer_code, paystack_subscription_code, cancelled_at
     FROM subscriptions
     WHERE (user_id = $1 AND (paystack_tx_ref IS NOT NULL OR paystack_customer_code IS NOT NULL))
        OR starts_with(paystack_tx_ref, $2)`,
    [userId, `deleted_exambuddie-${telegramId}-`]
  );
  if (!rows.length) return; // never reached Paystack checkout, so there's nothing to cancel

  // The email is the one createPaymentLink uses for every checkout. It finds the customer
  // even if their payment was never activated, so we never saved their customer code.
  const customers = new Map<string, { id: number; customer_code: string }>();
  const byEmail = await findCustomer(`${telegramId}@exambuddie.bot`);
  if (byEmail) customers.set(byEmail.customer_code, byEmail);
  for (const code of new Set<string>(rows.map((r) => r.paystack_customer_code).filter(Boolean))) {
    if (customers.has(code)) continue;
    const customer = await findCustomer(code);
    if (!customer) throw new Error(`Saved customer ${code} not found at Paystack`);
    customers.set(customer.customer_code, customer);
  }

  const subs: any[] = [];
  for (const customer of customers.values()) subs.push(...(await listSubscriptions(customer)));

  // Anything we know about but can't see at Paystack needs a person to check it
  const seen = new Set(subs.map((s) => s.subscription_code));
  const missing = rows.find((r) => r.paystack_subscription_code && !r.cancelled_at && !seen.has(r.paystack_subscription_code));
  if (missing) throw new Error(`Saved subscription ${missing.paystack_subscription_code} not found at Paystack`);

  for (const sub of subs) {
    if (!BILLING_STOPPED.has(sub.status)) await disableSubscription(sub);
  }

  if (seen.size) {
    await db.query(
      `UPDATE subscriptions SET cancelled_at = NOW()
       WHERE paystack_subscription_code = ANY($1::text[]) AND cancelled_at IS NULL`,
      [[...seen]]
    );
  }
}

// Verify Paystack webhook signature (HMAC-SHA512 over raw body, signed with the secret key)
export function verifyWebhook(signature: string | string[] | undefined, rawBody: string | Buffer | undefined): boolean {
  // rawBody is only captured for JSON requests, so it's missing when there's no JSON body.
  // Paystack always sends one.
  if (!signature || !rawBody) return false;
  const secret = process.env.PAYSTACK_SECRET_KEY;
  // Without this, an unset secret would compute the HMAC with an empty key — a value
  // anyone could reproduce — instead of failing closed.
  if (!secret) return false;
  const sigStr = Array.isArray(signature) ? signature[0] : signature;
  const hash = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  // timingSafeEqual requires equal-length buffers; a length mismatch already means the
  // signatures differ, so short-circuit before it throws.
  const hashBuf = Buffer.from(hash, 'hex');
  const sigBuf = Buffer.from(sigStr, 'hex');
  return hashBuf.length === sigBuf.length && crypto.timingSafeEqual(hashBuf, sigBuf);
}

export async function checkExpiredSubscriptions(): Promise<any[]> {
  // Called by cron — downgrades users whose subscriptions expired
  const { rows } = await db.query(
    `UPDATE users SET plan = 'free'
     WHERE plan = 'premium' AND plan_expires_at < NOW()
     RETURNING telegram_id, first_name, notifications_enabled, blocked_at,
               (${db.ON_TRIAL_SQL}) AS was_trial`
  );
  return rows;
}
