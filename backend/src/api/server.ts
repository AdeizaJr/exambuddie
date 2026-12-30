// src/api/server.ts
import path from 'path';
import fs from 'fs';
import express, { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import * as payments from '../services/payments';
import * as db from '../db';
import * as redis from '../services/redis';
import * as outreach from '../services/outreach';
import { deleteAccount, BillingNotCancelledError } from '../services/accountDeletion';
import { checkHealth } from '../services/health';
import * as fmt from '../bot/formatter';
import { sendQuestionToChat } from '../bot/sendQuestion';
import miniappRouter from './miniapp';
import { catchAsyncErrors, apiErrorHandler } from './asyncErrors';
import { comparePassword, DUMMY_PASSWORD_HASH, hashPassword, signToken, verifyToken } from '../services/auth';
import { getPricing, updatePricing, getPricingHistory, PricingSettings } from '../services/pricing';
import {
  sendBroadcast,
  isValidBroadcastTarget,
  isValidBroadcastCta,
  VALID_BROADCAST_TARGETS,
  VALID_BROADCAST_CTAS,
} from '../services/broadcast';

// process.cwd() is always backend/ (npm always cwd's into the package.json directory),
// unlike __dirname-relative math which differs between ts-node (src/api) and the
// compiled build (dist/src/api) — using __dirname here previously meant this only
// resolved correctly under one of the two run modes at a time.
const diagramsDir = path.join(process.cwd(), 'public/diagrams');
if (!fs.existsSync(diagramsDir)) fs.mkdirSync(diagramsDir, { recursive: true });

// Rejects a non-numeric :id before multer ever touches the filesystem. Without this,
// req.params.id flows unsanitized into the saved filename below — Express decodes a
// URL-encoded "%2f" in a route param back into a literal "/", and multer's disk-storage
// resolves the resulting ".." segments via path.join, escaping the diagrams directory
// entirely (verified locally).
const requireNumericId = (req: Request, res: Response, next: NextFunction) => {
  if (!/^\d+$/.test(String(req.params.id))) return res.status(400).json({ error: 'Invalid question id' });
  next();
};

const ALLOWED_IMAGE_EXT: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp',
};

const MAX_BUG_PHOTO_BYTES = 5 * 1024 * 1024;

// Verifies the file header bytes match the claimed image mimetype rather than trusting
// the client-supplied Content-Type alone.
function hasValidImageMagicBytes(filePath: string, mimetype: string): boolean {
  const buf = Buffer.alloc(12);
  const fd = fs.openSync(filePath, 'r');
  let bytesRead: number;
  try {
    bytesRead = fs.readSync(fd, buf, 0, 12, 0);
  } finally {
    fs.closeSync(fd);
  }
  if (bytesRead < 4) return false;
  if (mimetype === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mimetype === 'image/png') {
    return bytesRead >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
      && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  }
  if (mimetype === 'image/gif') {
    const hdr = buf.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (mimetype === 'image/webp') {
    return bytesRead >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF'
      && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  return false;
}

const diagramUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, diagramsDir),
    filename: (req, file, cb) => {
      // Extension is derived from the verified mimetype, not the client-supplied
      // originalname, so a mismatched filename/Content-Type pair can't smuggle an
      // attacker-chosen extension (e.g. ".html") past the mimetype check below.
      const ext = ALLOWED_IMAGE_EXT[file.mimetype] || '.jpg';
      cb(null, `q${req.params.id}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, /image\/(jpeg|png|gif|webp)/.test(file.mimetype));
  },
});

export default function createServer(bot: any) {
  // ── "Your report was fixed" DMs ──────────────────────────────────────────────
  // Sent after the admin response so a slow or blocked Telegram chat never stalls
  // the dashboard. Each report/flag is claimed once in the DB, so no repeat messages.
  const snippet = (text: string, max = 80) => {
    const flat = text.replace(/\s+/g, ' ').trim();
    return fmt.escHtml(flat.length > max ? flat.slice(0, max - 1) + '…' : flat);
  };

  async function notifyBugReportFixed(id: number) {
    try {
      const report = await db.claimBugReportFixedNotice(id);
      if (!report) return;
      const quote = report.message ? `\n\n<i>"${snippet(report.message)}"</i>` : '';
      await bot.telegram.sendMessage(
        report.telegram_id,
        `✅ <b>Fixed!</b> The bug you reported has been resolved.${quote}\n\nThanks for helping us make ExamBuddie better. Keep the reports coming!`,
        { parse_mode: 'HTML' }
      );
    } catch (err: any) {
      console.error(`Bug report ${id} fixed-notice failed:`, err.message); // user may have blocked the bot
    }
  }

  async function notifyFlagFixed(id: number) {
    try {
      const flag = await db.claimFlagFixedNotice(id);
      if (!flag) return;
      await bot.telegram.sendMessage(
        flag.telegram_id,
        `✅ <b>Fixed!</b> We reviewed the ${fmt.escHtml(fmt.SUBJECT_MAP[flag.subject] ?? flag.subject)} question you flagged and corrected it:\n\n<i>"${snippet(flag.question_text)}"</i>\n\nThanks for looking out for other students!`,
        { parse_mode: 'HTML' }
      );
    } catch (err: any) {
      console.error(`Flag ${id} fixed-notice failed:`, err.message); // user may have blocked the bot
    }
  }

  const app = catchAsyncErrors(express());

  // Railway's edge proxy sits in front of us (one hop). Without this, req.ip is the proxy's
  // address, so every user shares one rate-limit bucket and audit logs record Railway's IP.
  app.set('trust proxy', 1);

  // Standard hardening headers (HSTS, nosniff, no X-Powered-By, ...). The ones left off
  // would break real features: a strict CSP or X-Frame-Options would stop Telegram Web
  // (web.telegram.org) showing the mini app in its iframe, and a same-origin
  // Cross-Origin-Resource-Policy would stop admin-ui (another origin) loading diagrams.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
    })
  );
  // Only Telegram (and ourselves) may frame our pages, which blocks clickjacking elsewhere,
  // while restricting scripts/objects on backend-served HTML pages (/app, /payment/callback).
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://telegram.org 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https:; object-src 'none'; base-uri 'self'; frame-ancestors 'self' https://web.telegram.org https://*.telegram.org"
    );
    next();
  });

  // CORS — allow admin-ui and miniapp origins
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/track') return next();
    const origin = req.headers.origin || '';
    if (allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // Capture raw body for Paystack webhook signature verification
  app.use(
    express.json({
      verify: (req: Request, _res: Response, buf: Buffer) => {
        (req as any).rawBody = buf;
      },
    })
  );

  // Rate limiting — 300 req/min per IP on API routes, 20 req/min on admin login
  app.use('/api/', rateLimit({ windowMs: 60_000, max: 300, standardHeaders: true, legacyHeaders: false }));
  app.use('/api/admin/login', rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false }));

  // Mini App API routes
  app.locals.telegram = bot.telegram; // lets the mini app router message users (referral rewards)
  app.use('/api/miniapp', miniappRouter);

  // Serve question diagrams
  app.use('/images', express.static(path.join(process.cwd(), 'public')));

  // Serve miniapp static files (built to backend/dist/miniapp/)
  const miniappDir = path.join(__dirname, '../../miniapp');
  app.use('/app', express.static(miniappDir));
  app.get('/app/*', (_req: Request, res: Response) => {
    res.sendFile(path.join(miniappDir, 'index.html'));
  });

  // ── Health check ────────────────────────────────────────────────────────────
  // For uptime monitors: 503 when Postgres or Redis isn't answering. Railway only calls a
  // health check while deploying, and none is set. Don't use this to restart the app: a
  // restart can't fix Postgres or Redis, and a short drop recovers by itself.
  app.get('/health', async (_req: Request, res: Response) => {
    const { healthy, checks } = await checkHealth();
    res.set('Cache-Control', 'no-store');
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'ExamBuddie Bot',
      ts: new Date().toISOString(),
      checks,
    });
  });

  // ── Public pricing (consumed by the landing site) ────────────────────────────
  app.get('/api/pricing', (_req: Request, res: Response) => {
    res.json(getPricing());
  });

  // ── Public pageview tracking beacon (consumed by the landing site) ──────────
  // Open CORS regardless of ALLOWED_ORIGINS — this is an unauthenticated, no-cookie
  // beacon meant to receive from arbitrary public site visitors, not just the admin/miniapp
  // origins the rest of the API is locked to.
  const TRACK_BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegrambot|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot|bingpreview|headlesschrome|curl\/|wget\/|python-requests/i;

  app.options('/api/track', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.sendStatus(204);
  });

  app.post('/api/track', async (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    try {
      const ua = String(req.headers['user-agent'] || '');
      if (TRACK_BOT_UA.test(ua)) return res.sendStatus(204);

      const { path: p, referrer, utmSource, utmMedium, utmCampaign, visitorId } = req.body || {};
      if (!p || !visitorId) return res.sendStatus(400);

      await db.logPageView({
        path: String(p).slice(0, 500),
        referrer: referrer ? String(referrer).slice(0, 500) : null,
        utmSource: utmSource ? String(utmSource).slice(0, 100) : null,
        utmMedium: utmMedium ? String(utmMedium).slice(0, 100) : null,
        utmCampaign: utmCampaign ? String(utmCampaign).slice(0, 100) : null,
        visitorId: String(visitorId).slice(0, 100),
      });
      res.sendStatus(204);
    } catch (err) {
      // A broken tracking beacon should never surface an error to a real site visitor.
      console.error('[track] error:', (err as Error).message);
      res.sendStatus(204);
    }
  });

  // ── Paystack payment callback (redirect after payment) ──────────────────────
  const BOT_USERNAME = process.env.BOT_USERNAME || 'ExamBuddieBot';
  const TELEGRAM_RETURN_URL = `https://t.me/${BOT_USERNAME}`;

  app.get('/payment/callback', async (req: Request, res: Response) => {
    const reference = (req.query.reference || req.query.trxref) as string | undefined;

    if (!reference) {
      return res.send(`
        <html><body style="font-family:sans-serif;text-align:center;padding:40px">
        <h2>❌ Payment not completed</h2>
        <p>Please try again or contact support.</p>
        <p>Return to <a href="${TELEGRAM_RETURN_URL}">ExamBuddie on Telegram</a></p>
        </body></html>
      `);
    }

    try {
      const { user, expiresAt, planType, alreadyActive } = await payments.activateSubscription(reference);

      // Only notify and resume practice on the first activation; browser refreshes or
      // replayed callback URLs must not spam Telegram DMs or advance a practice session.
      if (!alreadyActive) {
        let resumeQuestion: any = null;
        let resumeQNum = 0;
        try {
          const session = await redis.getSession(user.telegram_id);
          if (session?.subject && session.mode === 'practice') {
            let q = session.currentQuestion;
            let qNum = session.qNum || 1;
            let usedIds = session.usedIds || [];
            if (session.awaitingNext) {
              // They'd already answered and were blocked before seeing the next question
              q = await db.getRandomQuestion(
                session.examType || user.exam_type || '',
                session.subject,
                usedIds,
                session.year,
                session.topic,
                user.id,
                session.diagramOnly
              );
              qNum = qNum + 1;
              if (q) usedIds = [...usedIds, q.id];
            }
            if (q) {
              await redis.updateSession(user.telegram_id, {
                qNum,
                currentQuestion: q,
                usedIds,
                awaitingNext: false,
                lastQuestionTime: Date.now(),
              });
              resumeQuestion = q;
              resumeQNum = qNum;
            }
          }
        } catch (e: any) {
          console.error('[payment] session resume lookup failed:', e.message);
        }

        // Notify user on Telegram
        try {
          const PLAN_LABELS: Record<string, string> = {
            daily: '24h Day Pass (one-off)',
            weekly: 'Weekly (7 days)',
            monthly: 'Monthly',
            term: 'Term (3 months)',
            yearly: 'Annual',
          };
          const expiry = planType === 'daily'
            ? new Date(expiresAt).toLocaleString('en-NG', {
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
                timeZone: 'Africa/Lagos',
              })
            : new Date(expiresAt).toLocaleDateString('en-NG');
          await bot.telegram.sendMessage(
            user.telegram_id,
            `🎉 <b>Payment confirmed! Welcome to Premium, ${fmt.escHtml(user.first_name)}!</b>\n\n` +
              `✅ Plan: ${PLAN_LABELS[planType] || planType}\n` +
              `📅 Expires: ${expiry}\n\n` +
              `You now have <b>unlimited questions</b>, quiz mode, topic drills, and progress tracking.\n\n` +
              (resumeQuestion ? `Continuing your practice session below 👇` : `Start now: /practice`),
            { parse_mode: 'HTML' }
          );
        } catch (e: any) {
          console.error('Could not notify user:', e.message);
        }

        if (resumeQuestion) {
          try {
            const baseText = fmt.formatQuestion(resumeQuestion, resumeQNum, '?', 'practice') + fmt.answerOptions(resumeQuestion);
            const keyboard = fmt.answerKeyboard(!!resumeQuestion.option_e);
            await sendQuestionToChat(bot.telegram, user.telegram_id, resumeQuestion.image_url, baseText, keyboard, 'payment:resume');
          } catch (e: any) {
            console.error(`[payment] failed to resend question ${resumeQuestion.id} to ${user.telegram_id}:`, e.message);
          }
        }
      }

      res.send(`
        <html><head>
        <meta http-equiv="refresh" content="2;url=${TELEGRAM_RETURN_URL}">
        </head><body style="font-family:sans-serif;text-align:center;padding:40px;background:#f0fff8">
        <h2 style="color:#1A7A4A">🎉 Payment Successful!</h2>
        <p>Your ExamBuddie Premium is now active.</p>
        <p>Redirecting you back to Telegram…</p>
        <p>Return to <a href="${TELEGRAM_RETURN_URL}">Telegram to start practising →</a></p>
        <script>setTimeout(function(){ window.location.href = ${JSON.stringify(TELEGRAM_RETURN_URL)}; }, 1500);</script>
        </body></html>
      `);
    } catch (err: any) {
      console.error('Payment activation error:', err.message);
      res.status(400).send('Payment verification failed. Contact support with your reference.');
    }
  });

  // ── Paystack webhook (server-to-server) ──────────────────────────────────────
  app.post('/webhooks/paystack', async (req: Request, res: Response) => {
    const signature = req.headers['x-paystack-signature'];
    const rawBody = (req as any).rawBody;

    if (!payments.verifyWebhook(signature, rawBody)) {
      return res.status(401).json({ error: 'Invalid signature' });
    }

    const { event, data } = req.body;

    // Any failure returns 500 so Paystack knows to send the event again. This used to
    // return 200 no matter what, so a failed payment or renewal was never retried. Every
    // step below is safe to repeat.
    try {
      await handlePaystackEvent(event, data);
    } catch (err: any) {
      const ref = data?.reference || data?.subscription_code || 'no reference';
      console.error(`[Webhook] ${event} failed (${ref}):`, err.message);
      // No error text in the alert: it must be identical each time to be raised only once
      await db
        .createAlertOnce('paystack-webhook', `${event} failed for ${ref}. Paystack was asked to resend it. Check that it went through.`, 'critical')
        .catch(() => {});
      return res.status(500).json({ error: 'Processing failed' });
    }

    res.json({ status: 'ok' });
  });

  async function handlePaystackEvent(event: string, data: any): Promise<void> {
    if (event === 'charge.success' && data?.status === 'success') {
      // A row with this reference means we started the charge (createPaymentLink), or it's
      // a renewal we've already saved. Otherwise it's a new charge Paystack made itself.
      const { rows } = await db.query('SELECT 1 FROM subscriptions WHERE paystack_tx_ref = $1', [data.reference]);
      if (rows.length > 0) {
        await payments.activateSubscription(data.reference);
        console.log(`[Webhook] Activated subscription for tx: ${data.reference}`);
        return;
      }

      const result = await payments.handleRecurringCharge(data);
      if (result.outcome === 'unmatched') {
        // Resending can't fix this, so accept it and have a person look at it
        console.error(`[Webhook] Charge ${data.reference} matches no student`);
        await db.createAlertOnce(
          'paystack-webhook',
          `Charge ${data.reference} succeeded but matches no student (their account may be deleted). Check it in Paystack: refund it or cancel the subscription if needed.`,
          'critical'
        );
      }
      if (result.outcome !== 'renewed') return;

      console.log(`[Webhook] Renewed subscription for tx: ${data.reference}`);
      const expiry = new Date(result.expiresAt).toLocaleDateString('en-NG');
      await bot.telegram
        .sendMessage(
          result.user.telegram_id,
          `🔄 <b>Premium renewed!</b>\n\nYour ${result.planType} plan renewed automatically.\n📅 Next renewal: ${expiry}\n\nUse /billing to manage or cancel anytime.`,
          { parse_mode: 'HTML' }
        )
        .catch(() => {}); // user may have blocked the bot
    } else if (event === 'subscription.create') {
      await payments.handleSubscriptionCreate(data);
    } else if (event === 'subscription.disable' || event === 'subscription.not_renew') {
      await payments.handleSubscriptionCancelled(data);
    } else if (event === 'invoice.payment_failed') {
      const customerCode = data.customer?.customer_code || data.subscription?.customer?.customer_code;
      if (!customerCode) return;
      const { rows: userRows } = await db.query(
        `SELECT u.telegram_id FROM subscriptions s JOIN users u ON s.user_id = u.id
         WHERE s.paystack_customer_code = $1 ORDER BY s.started_at DESC LIMIT 1`,
        [customerCode]
      );
      if (!userRows[0]) return;
      await bot.telegram
        .sendMessage(
          userRows[0].telegram_id,
          `⚠️ <b>Renewal payment failed</b>\n\nWe couldn't charge your card for your Premium renewal. Use /billing to update your payment method before your current access ends.`,
          { parse_mode: 'HTML' }
        )
        .catch(() => {});
    }
  }

  // ── POST /api/admin/login ───────────────────────────────────────────────────
  app.post('/api/admin/login', async (req: Request, res: Response) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'username and password are required' });
    }
    // Postgres text can't hold a NUL character, so no real username contains one
    if (username.includes('\0')) return res.status(400).json({ error: 'Invalid username' });

    if (await redis.isAdminLoginLocked(username, req.ip)) {
      await db.logAudit(username, 'admin.login_locked', { ip: req.ip }).catch(() => {});
      return res.status(429).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
    }

    const { rows } = await db.query(
      'SELECT id, username, password_hash FROM admin_users WHERE username = $1',
      [username]
    );
    const admin = rows[0];
    // Always run bcrypt comparison so missing usernames don't return faster than real ones.
    const matched = await comparePassword(password, admin ? admin.password_hash : DUMMY_PASSWORD_HASH);
    const valid = Boolean(admin && matched);
    if (!valid) {
      await redis.noteAdminLoginFailure(username, req.ip).catch(() => {});
      await db.logAudit(username, 'admin.login_failed', { ip: req.ip }).catch(() => {});
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    await redis.clearAdminLoginFailures(username, req.ip).catch(() => {});

    await db.logAudit(admin.username, 'admin.login', { ip: req.ip }).catch(() => {});
    const token = signToken({ id: admin.id, username: admin.username });
    res.json({ token, expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
  });

  // ── Admin auth middleware ────────────────────────────────────────────────────
  // A signed token alone isn't enough: it must also belong to an admin that still exists
  // and be issued after that admin's last password change, so changing the password
  // logs out every other session (e.g. a stolen token) instead of leaving it valid for
  // up to 8h. The lookup is cached for 30s per admin to keep it off every request;
  // the password endpoint clears its own entry so the change takes effect at once.
  const ADMIN_STATE_TTL_MS = 30_000;
  const adminStateCache = new Map<number, { exists: boolean; changedAtSec: number; fetchedAt: number }>();
  async function getAdminState(id: number) {
    const hit = adminStateCache.get(id);
    if (hit && Date.now() - hit.fetchedAt < ADMIN_STATE_TTL_MS) return hit;
    const { rows } = await db.query(
      `SELECT FLOOR(EXTRACT(EPOCH FROM password_changed_at))::bigint AS changed FROM admin_users WHERE id = $1`,
      [id]
    );
    const state = { exists: rows.length > 0, changedAtSec: Number(rows[0]?.changed ?? 0), fetchedAt: Date.now() };
    adminStateCache.set(id, state);
    return state;
  }

  const adminAuth = async (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'No token provided' });
    let payload: ReturnType<typeof verifyToken> & { iat?: number };
    try {
      payload = verifyToken(token);
    } catch (err: any) {
      const expired = err.name === 'TokenExpiredError';
      return res.status(401).json({ error: expired ? 'Token expired' : 'Invalid token' });
    }
    try {
      if (payload.jti && (await redis.isAdminTokenRevoked(payload.jti))) {
        return res.status(401).json({ error: 'Session ended, please log in again' });
      }
      const state = await getAdminState(payload.id);
      if (!state.exists || (payload.iat ?? 0) < state.changedAtSec) {
        return res.status(401).json({ error: 'Session ended, please log in again' });
      }
    } catch (err: any) {
      console.error('[adminAuth] admin lookup failed:', err.message);
      return res.status(503).json({ error: 'Auth check unavailable, try again' });
    }
    (req as any).admin = payload;
    next();
  };

  // ── POST /api/admin/logout ──────────────────────────────────────────────────
  app.post('/api/admin/logout', adminAuth, async (req: Request, res: Response) => {
    const admin = (req as any).admin;
    const remainingSecs = admin.exp ? Math.max(1, admin.exp - Math.floor(Date.now() / 1000)) : 8 * 3600;
    if (admin.jti) {
      await redis.revokeAdminToken(admin.jti, remainingSecs);
    }
    await db.logAudit(admin.username, 'admin.logout', { ip: req.ip }).catch(() => {});
    res.json({ ok: true });
  });

  // ── PUT /api/admin/password ─────────────────────────────────────────────────
  app.put('/api/admin/password', adminAuth, async (req: Request, res: Response) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
      return res.status(400).json({ error: 'currentPassword and newPassword are required' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters' });
    }

    const adminId = (req as any).admin.id;
    const { rows } = await db.query('SELECT password_hash FROM admin_users WHERE id = $1', [
      adminId,
    ]);
    if (rows.length === 0) return res.status(404).json({ error: 'Admin not found' });

    const valid = await comparePassword(currentPassword, rows[0].password_hash);
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });

    const newHash = await hashPassword(newPassword);
    await db.query(
      'UPDATE admin_users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2',
      [newHash, adminId]
    );
    adminStateCache.delete(adminId);

    await db.logAudit((req as any).admin.username, 'admin.password_change', { ip: req.ip }).catch(() => {});
    // Every token issued before now is revoked, including this one, so hand back a fresh
    // token for the session that made the change.
    const token = signToken({ id: adminId, username: (req as any).admin.username });
    res.json({ ok: true, token });
  });

  // ── GET /api/admin/pricing ──────────────────────────────────────────────────
  app.get('/api/admin/pricing', adminAuth, (_req: Request, res: Response) => {
    res.json(getPricing());
  });

  // ── PUT /api/admin/pricing ──────────────────────────────────────────────────
  const PRICING_KEYS: (keyof PricingSettings)[] = [
    'daily_ngn',
    'weekly_ngn',
    'monthly_ngn',
    'term_ngn',
    'yearly_ngn',
    'free_daily_limit',
  ];
  app.put('/api/admin/pricing', adminAuth, async (req: Request, res: Response) => {
    const changes: Partial<PricingSettings> = {};
    for (const key of PRICING_KEYS) {
      const value = req.body[key];
      if (value === undefined) continue;
      if (!Number.isInteger(value) || value <= 0) {
        return res.status(400).json({ error: `${key} must be a positive integer` });
      }
      changes[key] = value;
    }
    if (Object.keys(changes).length === 0) {
      return res.status(400).json({ error: 'No valid pricing fields provided' });
    }

    const adminUsername = (req as any).admin.username;
    const updated = await updatePricing(changes, adminUsername);
    await db.logAudit(adminUsername, 'pricing.update', { details: changes, ip: req.ip }).catch(() => {});

    // Push price changes onto the live Paystack plans — applies to existing
    // recurring subscribers on their next billing cycle, not just new ones.
    const PLAN_TYPE_BY_KEY: Record<string, string> = {
      weekly_ngn: 'weekly',
      monthly_ngn: 'monthly',
      term_ngn: 'term',
      yearly_ngn: 'yearly',
    };
    for (const key of Object.keys(changes)) {
      const planType = PLAN_TYPE_BY_KEY[key];
      if (!planType) continue;
      try {
        await payments.syncPaystackPlanPrice(planType, (changes as any)[key]);
      } catch (err: any) {
        console.error(`[Pricing] Failed to sync Paystack plan for ${planType}:`, err.message);
      }
    }

    res.json(updated);
  });

  // ── GET /api/admin/pricing/history ──────────────────────────────────────────
  app.get('/api/admin/pricing/history', adminAuth, async (_req: Request, res: Response) => {
    const history = await getPricingHistory();
    res.json(history);
  });

  // Which bucket a user really belongs to. users.plan alone only says free/premium, and
  // "premium" lumps together three very different people:
  //   paid   — has a live, paid subscription
  //   trial  — on the welcome trial (expiry still within that grant's trial_days)
  //   gifted — premium set by an admin, no payment behind it
  // Written against the bare `users` table name so it can be dropped into any query.
  const USER_TIER_SQL = `
    CASE
      WHEN users.plan <> 'premium' THEN 'free'
      WHEN EXISTS (
        SELECT 1 FROM subscriptions s
        WHERE s.user_id = users.id AND s.status = 'active' AND s.expires_at > NOW()
      ) THEN 'paid'
      WHEN EXISTS (
        SELECT 1 FROM trial_grants t
        WHERE t.telegram_id = users.telegram_id
          AND users.plan_expires_at <= t.granted_at + make_interval(days => t.trial_days, hours => 1)
      ) THEN 'trial'
      ELSE 'gifted'
    END`;

  // ── GET /api/admin/stats ────────────────────────────────────────────────────
  app.get('/api/admin/stats', adminAuth, async (_req: Request, res: Response) => {
    const cached = await redis.getCachedAdminStats();
    if (cached) return res.json(cached);

    const { rows } = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM users) as total_users,
        (SELECT COUNT(*) FROM users WHERE plan = 'premium') as premium_users,
        (SELECT COUNT(*) FROM users WHERE ${USER_TIER_SQL} = 'free') as free_users,
        (SELECT COUNT(*) FROM users WHERE ${USER_TIER_SQL} = 'trial') as trial_users,
        (SELECT COUNT(*) FROM users WHERE ${USER_TIER_SQL} = 'paid') as paid_users,
        (SELECT COUNT(*) FROM users WHERE ${USER_TIER_SQL} = 'gifted') as gifted_users,
        (SELECT COUNT(*) FROM users WHERE blocked_at IS NOT NULL) as blocked_users,
        (SELECT COUNT(*) FROM users WHERE joined_at > NOW() - INTERVAL '24 hours') as new_today,
        -- Challenge-room answers never hit the attempts table, only room_participants'
        -- per-player counter, so add them in. That counter has no per-answer timestamp;
        -- a room lasts minutes, so its created_at stands in for "today".
        (SELECT COUNT(*) FROM attempts WHERE attempted_at > NOW() - INTERVAL '24 hours')
          + (SELECT COALESCE(SUM(rp.total_answered), 0) FROM room_participants rp
             JOIN practice_rooms pr ON pr.id = rp.room_id
             WHERE pr.created_at > NOW() - INTERVAL '24 hours') as attempts_today,
        (SELECT COUNT(*) FROM attempts)
          + (SELECT COALESCE(SUM(total_answered), 0) FROM room_participants) as total_attempts,
        (SELECT COUNT(*) FROM questions WHERE is_active = TRUE) as total_questions,
        (SELECT COUNT(*) FROM flagged_explanations WHERE resolved = false) as pending_flags,
        (SELECT COALESCE(SUM(amount_ngn), 0) FROM subscriptions WHERE status = 'active') as total_revenue_ngn
    `);
    await redis.setCachedAdminStats(rows[0]);
    res.json(rows[0]);
  });

  // ── GET /api/admin/acquisition ───────────────────────────────────────────
  app.get('/api/admin/acquisition', adminAuth, async (_req: Request, res: Response) => {
    // NULL source = joined before the bot recorded where users came from
    const { rows } = await db.query(`
      SELECT source, COUNT(*)::int AS users,
             COUNT(*) FILTER (WHERE joined_at > NOW() - INTERVAL '7 days')::int AS last_7d
      FROM users GROUP BY source ORDER BY users DESC
    `);
    res.json(rows);
  });

  // ── GET /api/admin/flags/top-questions ────────────────────────────────────
  app.get('/api/admin/flags/top-questions', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`
      SELECT id, exam_type, subject, year, question_text, flag_count,
             (SELECT COUNT(*) FROM flagged_explanations f WHERE f.question_id = questions.id AND f.resolved = false) as open_flags
      FROM questions
      WHERE flag_count > 0
      ORDER BY flag_count DESC
      LIMIT 20
    `);
    res.json(rows);
  });

  // ── GET /api/admin/flags ────────────────────────────────────────────────────
  // ?status=unresolved (default) | resolved | all — lets the dashboard show what's
  // already been fixed, not just the open queue.
  app.get('/api/admin/flags', adminAuth, async (req: Request, res: Response) => {
    const status = req.query.status === 'resolved' || req.query.status === 'all'
      ? req.query.status
      : 'unresolved';
    const whereClause = status === 'all' ? '' : status === 'resolved' ? 'WHERE f.resolved = true' : 'WHERE f.resolved = false';
    const { rows } = await db.query(`
      SELECT f.id, f.flagged_at, f.reason, f.note, f.resolved,
             q.id as question_id, q.subject, q.question_text,
             q.correct_option, q.explanation, q.flag_count,
             u.first_name as user_first_name, u.telegram_id as user_telegram_id
      FROM flagged_explanations f
      JOIN questions q ON f.question_id = q.id
      LEFT JOIN users u ON f.user_id = u.id
      ${whereClause}
      ORDER BY f.flagged_at DESC LIMIT 50
    `);
    res.json(rows);
  });

  // ── POST /api/admin/flags/:id/resolve ──────────────────────────────────────
  app.post('/api/admin/flags/:id/resolve', adminAuth, async (req: Request, res: Response) => {
    const { explanation, question_text } = req.body;
    const { rows: flagRows } = await db.query(
      `SELECT question_id FROM flagged_explanations WHERE id = $1`,
      [req.params.id]
    );
    if (flagRows.length > 0) {
      const qid = flagRows[0].question_id;
      if (explanation !== undefined) {
        await db.query(
          `UPDATE questions SET explanation = $1, explanation_reviewed = true WHERE id = $2`,
          [explanation, qid]
        );
      }
      if (question_text !== undefined) {
        await db.query(`UPDATE questions SET question_text = $1 WHERE id = $2`, [question_text, qid]);
      }
    }
    await db.query(`UPDATE flagged_explanations SET resolved = true WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
    notifyFlagFixed(Number(req.params.id));
  });

  // ── GET /api/admin/alerts ────────────────────────────────────────────────────
  app.get('/api/admin/alerts', adminAuth, async (_req: Request, res: Response) => {
    const rows = await db.getUnresolvedAlerts();
    res.json(rows);
  });

  // ── POST /api/admin/alerts/:id/resolve ──────────────────────────────────────
  app.post('/api/admin/alerts/:id/resolve', adminAuth, async (req: Request, res: Response) => {
    await db.resolveAlert(Number(req.params.id));
    res.json({ ok: true });
  });

  // ── GET /api/admin/bug-reports?resolved=true|false ───────────────────────────
  app.get('/api/admin/bug-reports', adminAuth, async (req: Request, res: Response) => {
    const rows = await db.getBugReports(req.query.resolved === 'true');
    res.json(rows);
  });

  // ── GET /api/admin/bug-reports/:id/photos/:index ─────────────────────────────
  // Proxied, not redirected: Telegram's file URL embeds the bot token.
  app.get('/api/admin/bug-reports/:id/photos/:index', adminAuth, async (req: Request, res: Response) => {
    const index = Number(req.params.index);
    if (!Number.isInteger(index) || index < 0) return res.status(400).json({ error: 'Bad index' });
    const fileId = await db.getBugReportPhotoFileId(Number(req.params.id), index);
    if (!fileId) return res.status(404).json({ error: 'Not found' });
    try {
      const link = await bot.telegram.getFileLink(fileId);
      const upstream = await fetch(link.toString(), { signal: AbortSignal.timeout(15_000) });
      if (!upstream.ok) return res.status(502).json({ error: 'Telegram fetch failed' });
      const contentLength = Number(upstream.headers.get('content-length') || 0);
      if (contentLength > MAX_BUG_PHOTO_BYTES) {
        await upstream.body?.cancel().catch(() => {});
        return res.status(413).json({ error: 'Screenshot exceeds size limit' });
      }
      // Telegram serves files as application/octet-stream; derive the type from the path
      const ext = link.pathname.split('.').pop()?.toLowerCase();
      const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';

      // Read incrementally with a strict byte cap so an oversized file can't exhaust memory.
      const chunks: Buffer[] = [];
      let received = 0;
      if (upstream.body) {
        const reader = upstream.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          if (received > MAX_BUG_PHOTO_BYTES) {
            await reader.cancel().catch(() => {});
            return res.status(413).json({ error: 'Screenshot exceeds size limit' });
          }
          chunks.push(Buffer.from(value));
        }
      }
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.send(Buffer.concat(chunks));
    } catch (err: any) {
      console.error('Bug report photo fetch failed:', err.message);
      res.status(502).json({ error: 'Telegram fetch failed' });
    }
  });

  // ── POST /api/admin/bug-reports/:id/resolve  (body: { resolved?: boolean }) ─
  app.post('/api/admin/bug-reports/:id/resolve', adminAuth, async (req: Request, res: Response) => {
    const resolved = req.body?.resolved !== false;
    await db.setBugReportResolved(Number(req.params.id), resolved);
    await db.logAudit((req as any).admin.username, resolved ? 'bug_report.resolve' : 'bug_report.reopen', { targetType: 'bug_report', targetId: String(req.params.id), ip: req.ip }).catch(() => {});
    res.json({ ok: true });
    if (resolved) notifyBugReportFixed(Number(req.params.id));
  });

  // ── GET /api/admin/audit-logs ────────────────────────────────────────────────
  app.get('/api/admin/audit-logs', adminAuth, async (req: Request, res: Response) => {
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit as string) || 100));
    const offset = Math.max(0, parseInt(req.query.offset as string) || 0);
    const rows = await db.getAuditLogs(limit, offset);
    res.json(rows);
  });

  // ── GET /api/admin/questions ────────────────────────────────────────────────
  app.get('/api/admin/questions', adminAuth, async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];

    if (req.query.subject) {
      params.push(req.query.subject);
      conditions.push(`subject = $${params.length}`);
    }
    if (req.query.exam_type) {
      params.push(req.query.exam_type);
      conditions.push(`exam_type = $${params.length}`);
    }
    if (req.query.year) {
      params.push(parseInt(req.query.year as string));
      conditions.push(`year = $${params.length}`);
    }
    if (req.query.search) {
      const search = req.query.search as string;
      const asId = parseInt(search, 10);
      if (!isNaN(asId) && String(asId) === search.trim()) {
        params.push(asId);
        conditions.push(`id = $${params.length}`);
      } else {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(`(question_text ILIKE $${idx} OR source_id ILIKE $${idx})`);
      }
    }
    if (req.query.has_diagram !== undefined) {
      conditions.push(`has_diagram = ${req.query.has_diagram === 'true'}`);
    }
    if (req.query.missing_explanation === 'true') {
      conditions.push(`(explanation IS NULL OR explanation = '')`);
    }
    if (req.query.has_flags === 'true') {
      conditions.push(`flag_count > 0`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    params.push(limit);
    params.push(offset);

    const { rows } = await db.query(
      `SELECT id, exam_type, subject, year, question_text, option_a, option_b, option_c, option_d, option_e,
              correct_option, explanation, explanation_reviewed, flag_count, source_id, has_diagram, is_active, created_at
       FROM questions ${where}
       ORDER BY id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    const countParams = params.slice(0, params.length - 2);
    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) as total FROM questions ${where}`,
      countParams
    );

    res.json({
      // Same server-formatted HTML the mini app shows students, so the admin view matches.
      data: rows.map((r: any) => ({
        ...r,
        explanation_html: r.explanation ? fmt.formatExplanation(r.explanation, r.subject) : null,
      })),
      total: parseInt(countRows[0].total),
      page,
      limit,
      pages: Math.ceil(parseInt(countRows[0].total) / limit),
    });
  });

  // ── PUT /api/admin/questions/:id ────────────────────────────────────────────
  app.put('/api/admin/questions/:id', adminAuth, async (req: Request, res: Response) => {
    const {
      question_text,
      option_a,
      option_b,
      option_c,
      option_d,
      option_e,
      correct_option,
      explanation,
    } = req.body;
    const { rows } = await db.query(
      `UPDATE questions SET
         question_text = COALESCE($1, question_text),
         option_a = COALESCE($2, option_a),
         option_b = COALESCE($3, option_b),
         option_c = COALESCE($4, option_c),
         option_d = COALESCE($5, option_d),
         option_e = $6,
         correct_option = COALESCE($7, correct_option),
         explanation = COALESCE($8, explanation),
         explanation_reviewed = CASE WHEN $8 IS NOT NULL THEN true ELSE explanation_reviewed END
       WHERE id = $9
       RETURNING *`,
      [
        question_text,
        option_a,
        option_b,
        option_c,
        option_d,
        option_e ?? null,
        correct_option,
        explanation ?? null,
        req.params.id,
      ]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Question not found' });
    await db.logAudit((req as any).admin.username, 'question.edit', { targetType: 'question', targetId: String(req.params.id), ip: req.ip }).catch(() => {});
    res.json(rows[0]);
  });

  // ── PATCH /api/admin/questions/:id/active ──────────────────────────────────
  app.patch('/api/admin/questions/:id/active', adminAuth, requireNumericId, async (req: Request, res: Response) => {
    const { is_active } = req.body ?? {};
    if (typeof is_active !== 'boolean') return res.status(400).json({ error: 'is_active must be boolean' });
    const { rows } = await db.query(
      `UPDATE questions SET is_active = $1 WHERE id = $2 RETURNING id, is_active`,
      [is_active, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Question not found' });
    await db.logAudit((req as any).admin.username, 'question.active_toggle', { targetType: 'question', targetId: String(req.params.id), details: { is_active }, ip: req.ip }).catch(() => {});
    res.json(rows[0]);
  });

  // ── POST /api/admin/questions/:id/generate-explanation ───────────────────
  app.post('/api/admin/questions/:id/generate-explanation', adminAuth, requireNumericId, async (req: Request, res: Response) => {
    const { rows } = await db.query(`SELECT * FROM questions WHERE id = $1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Question not found' });
    const q = rows[0];

    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({ error: 'Explanation generation is not configured' });
    }

    const Anthropic = (await import('@anthropic-ai/sdk')).default;
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    const opts = [`A. ${q.option_a}`, `B. ${q.option_b}`, `C. ${q.option_c}`, `D. ${q.option_d}`];
    if (q.option_e) opts.push(`E. ${q.option_e}`);

    const message = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 400,
      system: `You are an expert Nigerian secondary school teacher preparing students for WAEC, NECO, and JAMB exams. Explain why the correct answer is right and briefly why each wrong option is incorrect. Write for a 16-18 year old student. 4-7 sentences. Step-by-step for maths/sciences. Never start with "The correct answer is". Refer to wrong options by letter only (e.g. "B is wrong because...") — never restate their full text, since the options are already shown to the student. Plain text only.`,
      messages: [{
        role: 'user',
        content: `Subject: ${q.exam_type} ${q.subject}${q.year ? ` ${q.year}` : ''}\n\nQuestion: ${q.question_text}\n\nOptions:\n${opts.join('\n')}\n\nCorrect answer: ${q.correct_option}\n\nExplain why ${q.correct_option} is correct and why the others are wrong.`,
      }],
    });

    const explanation = (message.content[0] as any).text.trim();
    await db.query(
      `UPDATE questions SET explanation = $1, explanation_reviewed = true WHERE id = $2`,
      [explanation, q.id]
    );
    res.json({ explanation });
  });

  // ── DELETE /api/admin/questions/:id ────────────────────────────────────────
  app.delete('/api/admin/questions/:id', adminAuth, requireNumericId, async (req: Request, res: Response) => {
    let rows: any[];
    try {
      ({ rows } = await db.query(`DELETE FROM questions WHERE id = $1 RETURNING id`, [req.params.id]));
    } catch (err: any) {
      // 23503 = other rows still point at it (student answers or flags). Deleting those
      // would rewrite students' history, so the question has to be deactivated instead.
      if (err.code !== '23503') throw err;
      return res.status(409).json({
        error: 'This question has student answers or reports, so it can\'t be deleted. Deactivate it instead.',
      });
    }
    if (rows.length === 0) return res.status(404).json({ error: 'Question not found' });
    await db.logAudit((req as any).admin.username, 'question.delete', { targetType: 'question', targetId: rows[0].id, ip: req.ip }).catch(() => {});
    res.json({ ok: true, deleted: rows[0].id });
  });

  // ── POST /api/admin/questions/:id/image ────────────────────────────────────
  app.post('/api/admin/questions/:id/image', adminAuth, requireNumericId, diagramUpload.single('image'), async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ error: 'No image file provided' });
    if (!hasValidImageMagicBytes(req.file.path, req.file.mimetype)) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Invalid image file content' });
    }
    const ext = ALLOWED_IMAGE_EXT[req.file.mimetype] || '.jpg';
    const imageUrl = `/images/diagrams/q${req.params.id}${ext}`;
    const { rows } = await db.query(
      `UPDATE questions SET image_url = $1, has_diagram = true WHERE id = $2 RETURNING *`,
      [imageUrl, req.params.id]
    );
    if (rows.length === 0) {
      fs.unlink(req.file.path, () => {});
      return res.status(404).json({ error: 'Question not found' });
    }
    await db.logAudit((req as any).admin.username, 'question.image_upload', { targetType: 'question', targetId: String(req.params.id), ip: req.ip }).catch(() => {});
    res.json(rows[0]);
  });

  // ── DELETE /api/admin/questions/:id/image ──────────────────────────────────
  app.delete('/api/admin/questions/:id/image', adminAuth, requireNumericId, async (req: Request, res: Response) => {
    const { rows } = await db.query(`SELECT image_url FROM questions WHERE id = $1`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Question not found' });
    const existing = rows[0].image_url as string | null;
    if (existing) {
      const resolvedDiagramsDir = path.resolve(diagramsDir);
      const filePath = path.resolve(process.cwd(), 'public', existing.replace(/^\/images\//, ''));
      if (filePath.startsWith(resolvedDiagramsDir + path.sep) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    await db.query(`UPDATE questions SET image_url = NULL WHERE id = $1`, [req.params.id]);
    await db.logAudit((req as any).admin.username, 'question.image_delete', { targetType: 'question', targetId: String(req.params.id), ip: req.ip }).catch(() => {});
    res.json({ ok: true });
  });

  // ── GET /api/admin/users ────────────────────────────────────────────────────
  app.get('/api/admin/users', adminAuth, async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];

    if (req.query.search) {
      params.push(`%${req.query.search}%`);
      const idx = params.length;
      conditions.push(
        `(first_name ILIKE $${idx} OR username ILIKE $${idx} OR CAST(telegram_id AS TEXT) ILIKE $${idx})`
      );
    }

    // The three tabs never overlap: Premium is paying + admin-gifted, Trial is the
    // welcome trial only, Free is everyone else.
    if (req.query.plan === 'premium') conditions.push(`(${USER_TIER_SQL}) IN ('paid', 'gifted')`);
    if (req.query.plan === 'free') conditions.push(`(${USER_TIER_SQL}) = 'free'`);
    if (req.query.plan === 'trial') conditions.push(`(${USER_TIER_SQL}) = 'trial'`);

    // Only users who have blocked the bot (or deleted their Telegram account)
    const blockedOnly = req.query.blocked === '1';
    if (blockedOnly) conditions.push(`blocked_at IS NOT NULL`);
    if (req.query.active === '1') conditions.push(`last_active_date IS NOT NULL`);

    // Filter by who received QOTD / Did You Know on a given day (defaults to today,
    // client always sends an explicit date so "today" means the client's today).
    if ((req.query.sent === 'qotd' || req.query.sent === 'dyk') && req.query.sentDate) {
      params.push(req.query.sentDate);
      const col = req.query.sent === 'qotd' ? 'last_qotd_sent_at' : 'last_dyk_sent_at';
      conditions.push(`${col}::date = $${params.length}::date`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy = req.query.sort === 'activity'
      ? 'last_active_date DESC NULLS LAST'
      : blockedOnly
        ? 'blocked_at DESC' // most recent leavers first
        : 'joined_at DESC';

    params.push(limit);
    params.push(offset);

    // streak is only zeroed for real by the midnight-WAT cron (cron.ts) — if that tick
    // gets skipped (e.g. a deploy restarts the process at that exact minute), the raw
    // column stays stale until the user's next answer. Compute the true current value
    // here instead of trusting the column, so the dashboard is never behind that cron.
    const liveStreakExpr = `
      CASE
        WHEN plan = 'premium' AND streak_freeze_used_at = (NOW() + INTERVAL '1 hour')::date THEN streak
        WHEN streak_freeze_used_at = ((NOW() + INTERVAL '1 hour')::date - 1)
             AND last_active_date = ((NOW() + INTERVAL '1 hour')::date - 2) THEN streak
        WHEN last_active_date IS NULL THEN 0
        WHEN last_active_date < ((NOW() + INTERVAL '1 hour')::date - INTERVAL '1 day') THEN 0
        ELSE streak
      END`;

    const { rows } = await db.query(
      `SELECT telegram_id, first_name, username, exam_type, subjects,
              plan, plan_expires_at, ${liveStreakExpr} AS streak, joined_at, daily_count,
              last_active_date, phone_number, last_qotd_sent_at, last_dyk_sent_at, blocked_at,
              ${USER_TIER_SQL} AS tier
       FROM users ${where}
       ORDER BY ${orderBy}
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );

    const countParams = params.slice(0, params.length - 2);
    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) as total FROM users ${where}`,
      countParams
    );

    // Whole-user-base tier counts for the tab labels (not narrowed by the filters above)
    const { rows: tierRows } = await db.query(
      `SELECT tier, COUNT(*)::int AS n FROM (SELECT ${USER_TIER_SQL} AS tier FROM users) t GROUP BY tier`
    );
    const tierCounts = { free: 0, trial: 0, paid: 0, gifted: 0 } as Record<string, number>;
    for (const r of tierRows) tierCounts[r.tier] = r.n;
    const { rows: blockedRows } = await db.query(
      `SELECT COUNT(*)::int AS n FROM users WHERE blocked_at IS NOT NULL`
    );

    res.json({
      data: rows,
      total: parseInt(countRows[0].total),
      page,
      limit,
      pages: Math.ceil(parseInt(countRows[0].total) / limit),
      tierCounts,
      blockedCount: blockedRows[0].n,
    });
  });

  // ── DELETE /api/admin/users ─────────────────────────────────────────────────
  // One at a time, and one failure doesn't stop the rest. Replies with who couldn't be
  // deleted and why. Only students who were actually deleted go in the audit log.
  async function deleteAccounts(telegramIds: (number | string)[], req: Request, res: Response, auditDetails: object) {
    const deleted: string[] = [];
    const failed: { telegram_id: string; error: string }[] = [];
    for (const id of telegramIds) {
      try {
        if (await deleteAccount(id)) deleted.push(String(id));
      } catch (err: any) {
        const billing = err instanceof BillingNotCancelledError;
        if (!billing) console.error(`[Admin] Failed to delete ${id}:`, err.message);
        failed.push({
          telegram_id: String(id),
          error: billing ? "Paystack billing couldn't be cancelled, so the account was kept. See Alerts." : 'Deletion failed',
        });
      }
    }
    if (deleted.length) {
      await db
        .logAudit((req as any).admin.username, 'user.delete', {
          details: { ...auditDetails, count: deleted.length, ids: deleted, failed: failed.length },
          ip: req.ip,
        })
        .catch(() => {});
    }
    if (!deleted.length && failed.length) {
      return res.status(502).json({ error: failed[0].error, deleted: 0, failed });
    }
    res.json({ ok: true, deleted: deleted.length, failed });
  }

  app.delete('/api/admin/users', adminAuth, async (req: Request, res: Response) => {
    const { ids, all, search, confirmAll } = req.body;

    if (all) {
      // Wiping the entire users table needs an explicit, unmistakable confirmation
      if (!search && confirmAll !== 'DELETE_ALL_USERS') {
        return res.status(400).json({
          error: 'Deleting all users with no search filter requires { confirmAll: "DELETE_ALL_USERS" } in the request body',
        });
      }
      const conditions: string[] = [];
      const params: any[] = [];
      if (search) {
        params.push(`%${search}%`);
        conditions.push(
          `(first_name ILIKE $1 OR username ILIKE $1 OR CAST(telegram_id AS TEXT) ILIKE $1)`
        );
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows: targets } = await db.query(`SELECT telegram_id FROM users ${where}`, params);
      return deleteAccounts(targets.map((r: any) => r.telegram_id), req, res, { all: true, search: search ?? null });
    }

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids must be a non-empty array' });
    }
    // Check every id before deleting anyone
    if (!ids.every((id: unknown) => /^\d{1,18}$/.test(String(id)))) {
      return res.status(400).json({ error: 'ids must be valid Telegram ids' });
    }
    return deleteAccounts([...new Set<string>(ids.map(String))], req, res, {});
  });

  // ── PUT /api/admin/users/:telegramId/plan ───────────────────────────────────
  app.put('/api/admin/users/:telegramId/plan', adminAuth, async (req: Request, res: Response) => {
    const { plan, months } = req.body;
    if (!['premium', 'free'].includes(plan)) {
      return res.status(400).json({ error: 'plan must be premium or free' });
    }

    // Grant length: `{ duration, unit }` (unit 'week' | 'month'), or legacy `{ months }`.
    const unit: 'week' | 'month' = req.body.unit === 'week' ? 'week' : 'month';
    const amount = parseInt(req.body.duration ?? months, 10) || 1;
    const maxAmount = unit === 'week' ? 52 : 24;
    if (plan === 'premium' && (amount < 1 || amount > maxAmount)) {
      return res.status(400).json({ error: `duration must be 1-${maxAmount} ${unit}s` });
    }

    // Premium grants stack: count from the user's current end date if they already
    // hold Premium that hasn't run out, otherwise from now. GREATEST skips NULLs.
    const { rows } = plan === 'premium'
      ? await db.query(
          `UPDATE users
              SET plan = 'premium',
                  plan_expires_at = GREATEST(NOW(), CASE WHEN plan = 'premium' THEN plan_expires_at END)
                                    + make_interval(weeks => $1, months => $2),
                  updated_at = NOW()
            WHERE telegram_id = $3
        RETURNING telegram_id, first_name, plan, plan_expires_at`,
          [unit === 'week' ? amount : 0, unit === 'month' ? amount : 0, req.params.telegramId]
        )
      : await db.query(
          `UPDATE users SET plan = 'free', plan_expires_at = NULL, updated_at = NOW()
            WHERE telegram_id = $1 RETURNING telegram_id, first_name, plan, plan_expires_at`,
          [req.params.telegramId]
        );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    const admin = (req as any).admin.username;
    await redis.clearCachedUser(rows[0].telegram_id).catch(() => {});
    await db.logAudit(admin, 'user.plan_change', { targetType: 'user', targetId: String(req.params.telegramId), details: plan === 'premium' ? { plan, duration: amount, unit } : { plan }, ip: req.ip }).catch(() => {});

    // Optional gift notice: tells the user what they got and how to earn more days by inviting.
    // The grant already happened, so a failed send is reported back, not turned into an error.
    let notified: boolean | undefined;
    if (plan === 'premium' && req.body.notify === true) {
      const u = rows[0];
      const text = fmt.premiumGiftMessage(u.first_name, amount, unit, u.plan_expires_at);
      let error: string | undefined;
      try {
        await bot.telegram.sendMessage(u.telegram_id, text, { parse_mode: 'HTML', reply_markup: fmt.inviteLinkKeyboard() });
        notified = true;
      } catch (err: any) {
        console.error(`[Gift] Failed to notify ${u.telegram_id}:`, err.message);
        await outreach.noteSendFailure(u.telegram_id, err);
        notified = false;
        error = err.message || 'Failed to send message';
      }
      await db.logAdminMessage('dm', text, admin, [{ telegram_id: Number(u.telegram_id), ok: notified, error }])
        .catch((err) => console.error('[Gift] Failed to log message:', err.message));
    }
    res.json({ ...rows[0], notified });
  });

  // ── GET /api/admin/users/:telegramId/activity ──────────────────────────────
  app.get('/api/admin/users/:telegramId/activity', adminAuth, async (req: Request, res: Response) => {
    const tid = parseInt(req.params.telegramId as string, 10);

    const [summaryRes, subjectsRes, recentRes, weakTopicsRes] = await Promise.all([
      db.query(`
        SELECT
          COUNT(*) as total_attempts,
          SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
          ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
        FROM attempts a
        JOIN users u ON a.user_id = u.id
        WHERE u.telegram_id = $1
      `, [tid]),
      db.query(`
        SELECT
          q.subject,
          COUNT(*) as attempts,
          SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
          ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
        FROM attempts a
        JOIN users u ON a.user_id = u.id
        JOIN questions q ON a.question_id = q.id
        WHERE u.telegram_id = $1
        GROUP BY q.subject
        ORDER BY attempts DESC
      `, [tid]),
      db.query(`
        SELECT
          a.question_id, a.is_correct, a.selected_option, a.attempted_at,
          q.subject, q.year, q.exam_type
        FROM attempts a
        JOIN users u ON a.user_id = u.id
        JOIN questions q ON a.question_id = q.id
        WHERE u.telegram_id = $1
        ORDER BY a.attempted_at DESC
        LIMIT 50
      `, [tid]),
      db.query(`
        SELECT
          q.subject,
          q.topic,
          COUNT(*) as attempts,
          SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
          ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
        FROM attempts a
        JOIN users u ON a.user_id = u.id
        JOIN questions q ON a.question_id = q.id
        WHERE u.telegram_id = $1
          AND q.topic IS NOT NULL AND q.topic != ''
        GROUP BY q.subject, q.topic
        HAVING COUNT(*) >= 3
        ORDER BY accuracy ASC
        LIMIT 15
      `, [tid]),
    ]);

    res.json({
      summary: summaryRes.rows[0] ?? { total_attempts: 0, correct: 0, accuracy: 0 },
      subjects: subjectsRes.rows,
      recent: recentRes.rows,
      weakTopics: weakTopicsRes.rows,
    });
  });

  // ── GET /api/admin/subscriptions ────────────────────────────────────────────
  app.get('/api/admin/subscriptions', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`
      SELECT s.id, s.plan, s.amount_ngn, s.status,
             s.started_at, s.expires_at, s.paystack_tx_ref, s.flutterwave_tx_ref,
             s.is_recurring, s.cancelled_at,
             u.first_name, u.username, u.telegram_id
      FROM subscriptions s
      JOIN users u ON s.user_id = u.id
      ORDER BY s.started_at DESC
      LIMIT 200
    `);
    res.json(rows);
  });

  // ── GET /api/admin/analytics ────────────────────────────────────────────────
  app.get('/api/admin/analytics', adminAuth, async (_req: Request, res: Response) => {
    const [dailyResult, subjectsResult, missingExpResult, flaggedResult, weakTopicsResult, dauResult] = await Promise.all([
      db.query(`
        SELECT
          DATE(attempted_at) as date,
          COUNT(*) as attempts,
          SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) as correct
        FROM attempts
        WHERE attempted_at >= NOW() - INTERVAL '14 days'
        GROUP BY DATE(attempted_at)
        ORDER BY date ASC
      `),
      db.query(`
        SELECT
          q.subject,
          COUNT(a.id) as attempts,
          SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
          ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0), 1) as accuracy
        FROM attempts a
        JOIN questions q ON a.question_id = q.id
        GROUP BY q.subject
        ORDER BY attempts DESC
      `),
      db.query(
        `SELECT COUNT(*) as count FROM questions WHERE (explanation IS NULL OR explanation = '') AND is_active = TRUE`
      ),
      db.query(`SELECT COUNT(*) as count FROM questions WHERE flag_count > 0`),
      db.query(`
        SELECT
          q.subject,
          q.topic,
          COUNT(a.id) as attempts,
          SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
          ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(a.id), 0), 1) as accuracy
        FROM attempts a
        JOIN questions q ON a.question_id = q.id
        WHERE q.topic IS NOT NULL AND q.topic != ''
        GROUP BY q.subject, q.topic
        HAVING COUNT(a.id) >= 10
        ORDER BY accuracy ASC
        LIMIT 20
      `),
      db.query(`
        SELECT
          COUNT(DISTINCT CASE WHEN attempted_at >= NOW() - INTERVAL '1 day' THEN user_id END) as dau,
          COUNT(DISTINCT CASE WHEN attempted_at >= NOW() - INTERVAL '7 days' THEN user_id END) as wau,
          COUNT(DISTINCT CASE WHEN attempted_at >= NOW() - INTERVAL '30 days' THEN user_id END) as mau
        FROM attempts
      `),
    ]);

    res.json({
      daily: dailyResult.rows,
      subjects: subjectsResult.rows,
      contentHealth: {
        missing_explanations: parseInt(missingExpResult.rows[0].count),
        flagged_questions: parseInt(flaggedResult.rows[0].count),
      },
      weakTopics: weakTopicsResult.rows,
      engagement: dauResult.rows[0],
    });
  });

  // ── GET /api/admin/analytics/pageviews — in-house landing analytics ────────
  app.get('/api/admin/analytics/pageviews', adminAuth, async (req: Request, res: Response) => {
    const days = parseInt(String(req.query.days || '30'), 10) || 30;
    const data = await db.getPageViewAnalytics(days);
    res.json(data);
  });

  // ── GET /api/admin/analytics/hard-questions ────────────────────────────────
  app.get('/api/admin/analytics/hard-questions', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`
      SELECT
        q.id,
        q.exam_type,
        q.subject,
        q.year,
        LEFT(q.question_text, 100) AS question_preview,
        q.correct_option,
        q.explanation IS NOT NULL AND length(q.explanation) > 10 AS has_explanation,
        q.flag_count,
        COUNT(a.id) AS attempts,
        SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) AS correct_count,
        ROUND(100.0 * (1 - SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END)::float / COUNT(a.id)), 1) AS wrong_rate
      FROM questions q
      JOIN attempts a ON a.question_id = q.id
      WHERE q.is_active = TRUE
      GROUP BY q.id
      HAVING COUNT(a.id) >= 10
        AND (1 - SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END)::float / COUNT(a.id)) >= 0.7
      ORDER BY wrong_rate DESC, attempts DESC
      LIMIT 50
    `);
    res.json({ questions: rows });
  });

  // ── GET /api/admin/leaderboard ──────────────────────────────────────────────
  app.get('/api/admin/leaderboard', adminAuth, async (req: Request, res: Response) => {
    const subject = req.query.subject as string | undefined;
    const [entries, { rows: countRows }] = await Promise.all([
      db.getLeaderboard(subject || undefined),
      db.query(
        `SELECT COUNT(DISTINCT a.user_id) as active_users
         FROM attempts a
         WHERE a.attempted_at >= NOW() - INTERVAL '7 days'`
      ),
    ]);
    res.json({ entries, active_users: parseInt(countRows[0].active_users) });
  });

  // ── GET /api/admin/leaderboard/weeks ───────────────────────────────────────
  app.get('/api/admin/leaderboard/weeks', adminAuth, async (_req: Request, res: Response) => {
    const weeks = await db.getSnapshotWeeks();
    res.json({ weeks });
  });

  // ── GET /api/admin/leaderboard/snapshot?week=YYYY-MM-DD ────────────────────
  app.get('/api/admin/leaderboard/snapshot', adminAuth, async (req: Request, res: Response) => {
    const week = req.query.week as string;
    if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(week)) {
      return res.status(400).json({ error: 'week param required (YYYY-MM-DD)' });
    }
    const entries = await db.getLeaderboardSnapshot(week);
    res.json({ entries });
  });

  // ── GET /api/admin/referrals ────────────────────────────────────────────────
  // Every user who joined through someone's invite link, grouped under their inviter.
  // "Practiced" mirrors creditReferrer: an invitee earns their inviter 1 Premium day
  // once they have answered at least one question.
  app.get('/api/admin/referrals', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(
      `SELECT ref.telegram_id AS referrer_telegram_id, ref.first_name AS referrer_first_name,
              ref.username AS referrer_username, ref.referral_code,
              ref.referral_days_granted AS days_earned,
              u.telegram_id, u.first_name, u.username, u.joined_at,
              EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id) AS practiced
       FROM users u
       JOIN users ref ON ref.id = u.referred_by
       ORDER BY u.joined_at DESC`
    );

    const byReferrer = new Map<string, any>();
    for (const r of rows) {
      const key = String(r.referrer_telegram_id);
      let entry = byReferrer.get(key);
      if (!entry) {
        entry = {
          telegram_id: r.referrer_telegram_id,
          first_name: r.referrer_first_name,
          username: r.referrer_username,
          referral_code: r.referral_code,
          days_earned: r.days_earned,
          referred_count: 0,
          practiced_count: 0,
          last_referral_at: r.joined_at, // rows are newest first
          referred: [],
        };
        byReferrer.set(key, entry);
      }
      entry.referred_count++;
      if (r.practiced) entry.practiced_count++;
      entry.referred.push({
        telegram_id: r.telegram_id,
        first_name: r.first_name,
        username: r.username,
        joined_at: r.joined_at,
        practiced: r.practiced,
      });
    }

    const referrers = [...byReferrer.values()].sort(
      (a, b) => b.referred_count - a.referred_count || b.practiced_count - a.practiced_count
    );
    res.json({
      summary: {
        total_referred: rows.length,
        total_practiced: rows.filter((r) => r.practiced).length,
        referrers: referrers.length,
        days_granted: referrers.reduce((sum, r) => sum + (r.days_earned || 0), 0),
      },
      referrers,
    });
  });

  // ── POST /api/admin/dm ──────────────────────────────────────────────────────
  const MAX_DM_RECIPIENTS = 5;
  app.post('/api/admin/dm', adminAuth, async (req: Request, res: Response) => {
    const { telegram_id, telegram_ids, message } = req.body;
    // Accepts a single telegram_id or a telegram_ids array (max MAX_DM_RECIPIENTS)
    const raw: unknown[] = Array.isArray(telegram_ids) ? telegram_ids : telegram_id ? [telegram_id] : [];
    const ids = [...new Set(raw.map(Number))];
    if (!ids.length || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'telegram_id(s) and message are required' });
    }
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      return res.status(400).json({ error: 'telegram_ids must be valid Telegram ids' });
    }
    if (ids.length > MAX_DM_RECIPIENTS) {
      return res.status(400).json({ error: `You can message at most ${MAX_DM_RECIPIENTS} users at once` });
    }

    const failed: { telegram_id: number; error: string }[] = [];
    const results: db.AdminMessageResult[] = [];
    for (const id of ids) {
      try {
        await bot.telegram.sendMessage(id, message, { parse_mode: 'HTML' });
        results.push({ telegram_id: id, ok: true });
      } catch (err: any) {
        console.error(`[DM] Failed to send to ${id}:`, err.message);
        await outreach.noteSendFailure(id, err);
        failed.push({ telegram_id: id, error: err.message || 'Failed to send message' });
        results.push({ telegram_id: id, ok: false, error: err.message || 'Failed to send message' });
      }
    }

    const admin = (req as any).admin.username;
    // Messages are already out, so a logging failure must not turn this into an error response
    await db.logAdminMessage('dm', message, admin, results).catch((err) => console.error('[DM] Failed to log message:', err.message));
    await db.logAudit(admin, 'dm.send', { details: { recipients: ids, failed: failed.length }, ip: req.ip }).catch(() => {});

    const sent = ids.length - failed.length;
    if (sent === 0) {
      return res.status(500).json({ error: failed[0].error, sent, failed });
    }
    res.json({ ok: true, sent, failed });
  });

  // ── POST /api/admin/broadcast ───────────────────────────────────────────────
  app.post('/api/admin/broadcast', adminAuth, async (req: Request, res: Response) => {
    const { message, target, cta = 'none' } = req.body;
    if (!message || typeof message !== 'string' || !message.trim() || !target) {
      return res.status(400).json({ error: 'message and target are required' });
    }

    if (!isValidBroadcastTarget(target)) {
      return res.status(400).json({ error: `target must be one of: ${VALID_BROADCAST_TARGETS.join(', ')}` });
    }
    if (!isValidBroadcastCta(cta)) {
      return res.status(400).json({ error: `cta must be one of: ${VALID_BROADCAST_CTAS.join(', ')}` });
    }

    const admin = (req as any).admin.username;
    const result = await sendBroadcast(bot, message.trim(), target, admin, req.ip, cta);
    res.json(result);
  });

  // ── GET /api/admin/broadcast/scheduled ─────────────────────────────────────
  app.get('/api/admin/broadcast/scheduled', adminAuth, async (_req: Request, res: Response) => {
    const scheduled = await db.getScheduledBroadcasts(50);
    res.json({ data: scheduled });
  });

  // ── POST /api/admin/broadcast/scheduled ────────────────────────────────────
  app.post('/api/admin/broadcast/scheduled', adminAuth, async (req: Request, res: Response) => {
    const { message, target, cta = 'none', scheduledFor } = req.body;
    if (!message || typeof message !== 'string' || !message.trim() || !target || !scheduledFor) {
      return res.status(400).json({ error: 'message, target, and scheduledFor are required' });
    }

    if (!isValidBroadcastTarget(target)) {
      return res.status(400).json({ error: `target must be one of: ${VALID_BROADCAST_TARGETS.join(', ')}` });
    }
    if (!isValidBroadcastCta(cta)) {
      return res.status(400).json({ error: `cta must be one of: ${VALID_BROADCAST_CTAS.join(', ')}` });
    }

    const scheduledDate = new Date(scheduledFor);
    if (Number.isNaN(scheduledDate.getTime())) {
      return res.status(400).json({ error: 'scheduledFor must be a valid date/time' });
    }
    if (scheduledDate.getTime() <= Date.now()) {
      return res.status(400).json({ error: 'scheduledFor must be in the future' });
    }

    const admin = (req as any).admin.username;
    const created = await db.createScheduledBroadcast({
      message: message.trim(),
      target,
      cta,
      scheduledFor: scheduledDate,
      createdBy: admin,
    });
    await db
      .logAudit(admin, 'broadcast.schedule', {
        details: { id: created.id, target, cta, scheduledFor: created.scheduled_for },
        ip: req.ip,
      })
      .catch(() => {});

    res.status(201).json(created);
  });

  // ── PATCH /api/admin/broadcast/scheduled/:id ───────────────────────────────
  app.patch('/api/admin/broadcast/scheduled/:id', adminAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid scheduled broadcast id' });
    }

    const { message, target, cta = 'none', scheduledFor } = req.body;
    if (!message || typeof message !== 'string' || !message.trim() || !target || !scheduledFor) {
      return res.status(400).json({ error: 'message, target, and scheduledFor are required' });
    }
    if (!isValidBroadcastTarget(target)) {
      return res.status(400).json({ error: `target must be one of: ${VALID_BROADCAST_TARGETS.join(', ')}` });
    }
    if (!isValidBroadcastCta(cta)) {
      return res.status(400).json({ error: `cta must be one of: ${VALID_BROADCAST_CTAS.join(', ')}` });
    }

    const scheduledDate = new Date(scheduledFor);
    if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
      return res.status(400).json({ error: 'scheduledFor must be a valid future date/time' });
    }

    const updated = await db.updateScheduledBroadcast(id, {
      message: message.trim(),
      target,
      cta,
      scheduledFor: scheduledDate,
    });
    if (!updated) {
      const existing = await db.getScheduledBroadcastById(id);
      if (!existing) return res.status(404).json({ error: 'Scheduled broadcast not found' });
      return res.status(409).json({ error: `Cannot edit broadcast with status '${existing.status}'` });
    }

    const admin = (req as any).admin.username;
    await db
      .logAudit(admin, 'broadcast.schedule.edit', {
        details: { id: updated.id, target, cta, scheduledFor: updated.scheduled_for },
        ip: req.ip,
      })
      .catch(() => {});

    res.json(updated);
  });

  // ── POST /api/admin/broadcast/scheduled/:id/send-now ───────────────────────
  app.post('/api/admin/broadcast/scheduled/:id/send-now', adminAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid scheduled broadcast id' });
    }

    const job = await db.claimScheduledBroadcastById(id);
    if (!job) {
      const existing = await db.getScheduledBroadcastById(id);
      if (!existing) return res.status(404).json({ error: 'Scheduled broadcast not found' });
      return res.status(409).json({ error: `Cannot send broadcast with status '${existing.status}'` });
    }

    const admin = (req as any).admin.username;
    try {
      if (!isValidBroadcastTarget(job.target)) {
        throw new Error(`Invalid target: ${job.target}`);
      }
      const cta = isValidBroadcastCta(job.cta) ? job.cta : 'none';
      const result = await sendBroadcast(bot, job.message, job.target, admin, req.ip, cta);
      await db.completeScheduledBroadcast(job.id, result);
      res.json({ ok: true, ...result });
    } catch (err: any) {
      const msg = err?.message || String(err);
      await db.failScheduledBroadcast(job.id, msg).catch(() => {});
      res.status(500).json({ error: msg });
    }
  });

  // ── DELETE /api/admin/broadcast/scheduled/:id ──────────────────────────────
  app.delete('/api/admin/broadcast/scheduled/:id', adminAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid scheduled broadcast id' });
    }

    const cancelled = await db.cancelScheduledBroadcast(id);
    if (!cancelled) {
      const existing = await db.getScheduledBroadcastById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Scheduled broadcast not found' });
      }
      return res.status(409).json({ error: `Cannot cancel broadcast with status '${existing.status}'` });
    }

    const admin = (req as any).admin.username;
    await db
      .logAudit(admin, 'broadcast.cancel', {
        details: { id: cancelled.id, target: cancelled.target },
        ip: req.ip,
      })
      .catch(() => {});

    res.json({ ok: true, broadcast: cancelled });
  });

  // ── Broadcast templates ────────────────────────────────────────────────────
  app.get('/api/admin/broadcast/templates', adminAuth, async (_req: Request, res: Response) => {
    const templates = await db.getBroadcastTemplates();
    res.json({ data: templates });
  });

  app.post('/api/admin/broadcast/templates', adminAuth, async (req: Request, res: Response) => {
    const { name, message, target = 'all', cta = 'none' } = req.body;
    if (!name || typeof name !== 'string' || !name.trim() || !message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'name and message are required' });
    }
    if (!isValidBroadcastTarget(target)) {
      return res.status(400).json({ error: `target must be one of: ${VALID_BROADCAST_TARGETS.join(', ')}` });
    }
    if (!isValidBroadcastCta(cta)) {
      return res.status(400).json({ error: `cta must be one of: ${VALID_BROADCAST_CTAS.join(', ')}` });
    }

    const admin = (req as any).admin.username;
    const template = await db.createBroadcastTemplate({
      name: name.trim().slice(0, 80),
      message: message.trim(),
      target,
      cta,
      createdBy: admin,
    });
    res.status(201).json(template);
  });

  app.delete('/api/admin/broadcast/templates/:id', adminAuth, async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const deleted = await db.deleteBroadcastTemplate(id);
    if (!deleted) return res.status(404).json({ error: 'Template not found' });
    res.json({ ok: true });
  });

  // ── GET /api/admin/messages ────────────────────────────────────────────────
  // History of admin-sent broadcasts and DMs, newest first
  app.get('/api/admin/messages', adminAuth, async (req: Request, res: Response) => {
    const kind = req.query.kind === 'broadcast' || req.query.kind === 'dm' ? req.query.kind : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 20));
    const { rows, total } = await db.getAdminMessages({ kind, search: search || undefined, limit, offset: (page - 1) * limit });
    res.json({ data: rows, total, page, limit, pages: Math.ceil(total / limit) });
  });

  // ── GET /api/admin/users/:telegramId/messages ──────────────────────────────
  app.get('/api/admin/users/:telegramId/messages', adminAuth, async (req: Request, res: Response) => {
    const tid = Number(req.params.telegramId);
    if (!Number.isSafeInteger(tid) || tid <= 0) {
      return res.status(400).json({ error: 'Invalid telegram id' });
    }
    res.json({ messages: await db.getUserAdminMessages(tid) });
  });

  // ── GET /api/admin/analytics/growth ────────────────────────────────────────
  app.get('/api/admin/analytics/growth', adminAuth, async (_req: Request, res: Response) => {
    const [usersResult, revenueResult, examBreakdownResult] = await Promise.all([
      db.query(`
        SELECT
          DATE(joined_at) as date,
          COUNT(*) as new_users,
          COUNT(CASE WHEN plan = 'premium' THEN 1 END) as new_premium
        FROM users
        WHERE joined_at >= NOW() - INTERVAL '30 days'
        GROUP BY DATE(joined_at)
        ORDER BY date ASC
      `),
      db.query(`
        SELECT
          DATE(started_at) as date,
          COUNT(*) as subs,
          SUM(amount_ngn) as revenue_ngn
        FROM subscriptions
        WHERE started_at >= NOW() - INTERVAL '30 days'
          AND status = 'active'
        GROUP BY DATE(started_at)
        ORDER BY date ASC
      `),
      db.query(`
        SELECT
          COALESCE(exam_type, 'unset') as exam_type,
          COUNT(*) as users,
          COUNT(CASE WHEN plan = 'premium' THEN 1 END) as premium
        FROM users
        GROUP BY exam_type
        ORDER BY users DESC
      `),
    ]);
    res.json({
      userGrowth: usersResult.rows,
      revenueGrowth: revenueResult.rows,
      examBreakdown: examBreakdownResult.rows,
    });
  });

  // ── GET /api/admin/analytics/retention ─────────────────────────────────────
  app.get('/api/admin/analytics/retention', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`
      WITH cohort AS (
        SELECT id, joined_at::date AS join_date FROM users
        WHERE joined_at >= NOW() - INTERVAL '60 days'
      ),
      activity AS (
        SELECT DISTINCT user_id, attempted_at::date AS active_date FROM attempts
      )
      SELECT
        COUNT(DISTINCT c.id) AS total_users,
        COUNT(DISTINCT CASE
          WHEN a1.active_date >= c.join_date + 1 AND a1.active_date <= c.join_date + 1 THEN c.id
        END) AS d1,
        COUNT(DISTINCT CASE
          WHEN a7.active_date >= c.join_date + 7 AND a7.active_date <= c.join_date + 7 THEN c.id
        END) AS d7,
        COUNT(DISTINCT CASE
          WHEN a30.active_date >= c.join_date + 30 AND a30.active_date <= c.join_date + 30 THEN c.id
        END) AS d30
      FROM cohort c
      LEFT JOIN activity a1 ON a1.user_id = c.id AND a1.active_date = c.join_date + 1
      LEFT JOIN activity a7 ON a7.user_id = c.id AND a7.active_date = c.join_date + 7
      LEFT JOIN activity a30 ON a30.user_id = c.id AND a30.active_date = c.join_date + 30
    `);
    const r = rows[0];
    const total = parseInt(r.total_users) || 1;
    res.json({
      total_users: parseInt(r.total_users),
      d1: parseInt(r.d1),
      d7: parseInt(r.d7),
      d30: parseInt(r.d30),
      d1_rate: Math.round((parseInt(r.d1) / total) * 100),
      d7_rate: Math.round((parseInt(r.d7) / total) * 100),
      d30_rate: Math.round((parseInt(r.d30) / total) * 100),
    });
  });

  // ── GET /api/admin/analytics/funnel ────────────────────────────────────────
  app.get('/api/admin/analytics/funnel', adminAuth, async (_req: Request, res: Response) => {
    // "Converted" means a live paid subscription. Counting plan = 'premium' here used to
    // include everyone on the automatic welcome trial, so conversion rose with signups
    // even when nobody paid.
    const LIVE_SUB = `s.status = 'active' AND s.expires_at > NOW()`;
    const { rows } = await db.query(`
      WITH tiers AS (
        SELECT users.id, users.telegram_id, users.last_active_date, ${USER_TIER_SQL} AS tier FROM users
      )
      SELECT
        (SELECT COUNT(*) FROM tiers) AS total_users,
        (SELECT COUNT(*) FROM tiers WHERE tier = 'paid') AS paid_users,
        (SELECT COUNT(*) FROM tiers WHERE tier = 'trial') AS trial_users,
        (SELECT COUNT(*) FROM tiers WHERE tier = 'gifted') AS gifted_users,
        (SELECT COUNT(*) FROM tiers WHERE tier = 'free') AS free_users,
        -- kept for older dashboards: paying + gifted, no longer includes trials
        (SELECT COUNT(*) FROM tiers WHERE tier IN ('paid', 'gifted')) AS premium_users,
        (SELECT COUNT(*) FROM tiers WHERE tier = 'free' AND last_active_date >= CURRENT_DATE - 7) AS active_free,
        (SELECT COUNT(*) FROM subscriptions s WHERE ${LIVE_SUB}) AS active_subs,

        -- Trial → paid: of the trials that have run their full length, how many of those
        -- people have ever paid. The honest test of whether the trial sells the product.
        (SELECT COUNT(*) FROM trial_grants t WHERE t.granted_at + make_interval(days => t.trial_days) < NOW()) AS trials_ended,
        (SELECT COUNT(*) FROM trial_grants t
          WHERE t.granted_at + make_interval(days => t.trial_days) < NOW()
            AND EXISTS (
              SELECT 1 FROM users u JOIN subscriptions s ON s.user_id = u.id
              WHERE u.telegram_id = t.telegram_id AND s.status IN ('active', 'expired')
            )) AS trials_converted,

        -- Opened a payment link but never completed any payment
        (SELECT COUNT(DISTINCT s.user_id) FROM subscriptions s
          WHERE s.status = 'pending'
            AND NOT EXISTS (
              SELECT 1 FROM subscriptions p WHERE p.user_id = s.user_id AND p.status IN ('active', 'expired')
            )) AS checkout_abandoned,

        -- A lapsed subscription only counts as churn if the user has not renewed
        (SELECT COUNT(DISTINCT s.user_id) FROM subscriptions s
          WHERE s.expires_at BETWEEN NOW() - INTERVAL '30 days' AND NOW()
            AND s.status IN ('active', 'expired')
            AND NOT EXISTS (
              SELECT 1 FROM subscriptions r WHERE r.user_id = s.user_id AND r.status = 'active' AND r.expires_at > NOW()
            )) AS churned_30d,

        -- Monthly recurring revenue: each live subscription spread over the months it
        -- covers, so a yearly plan counts as one twelfth per month, not the full amount.
        -- One-off 24h day passes are excluded so MRR doesn't spike and drop every 24h.
        (SELECT COALESCE(ROUND(SUM(
            s.amount_ngn::numeric / GREATEST(1, COALESCE(
              ROUND(EXTRACT(EPOCH FROM (s.expires_at - s.started_at)) / 2592000.0),
              CASE s.plan WHEN 'yearly' THEN 12 WHEN 'term' THEN 3 ELSE 1 END
            ))
          )), 0) FROM subscriptions s WHERE ${LIVE_SUB} AND s.plan <> 'daily') AS mrr
    `);
    res.json(rows[0]);
  });

  // ── GET /api/admin/users/export ─────────────────────────────────────────────
  app.get('/api/admin/users/export', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`
      SELECT telegram_id, first_name, username, exam_type, plan,
             CASE
               WHEN plan = 'premium' AND streak_freeze_used_at = (NOW() + INTERVAL '1 hour')::date THEN streak
               WHEN streak_freeze_used_at = ((NOW() + INTERVAL '1 hour')::date - 1)
                    AND last_active_date = ((NOW() + INTERVAL '1 hour')::date - 2) THEN streak
               WHEN last_active_date IS NULL THEN 0
               WHEN last_active_date < ((NOW() + INTERVAL '1 hour')::date - INTERVAL '1 day') THEN 0
               ELSE streak
             END AS streak,
             joined_at, last_active_date, daily_count,
             last_qotd_sent_at, last_dyk_sent_at
      FROM users ORDER BY joined_at DESC
    `);
    // Quote every text cell, and defuse cells starting with = + - @ (or tab/CR), which
    // Excel and Google Sheets would otherwise run as formulas. Names come from Telegram,
    // so any student controls what lands in them.
    const csvCell = (v: unknown) => {
      const s = v == null ? '' : String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const header = 'telegram_id,first_name,username,exam_type,plan,streak,joined_at,last_active_date,daily_count,last_qotd_sent_at,last_dyk_sent_at\n';
    const csv = rows.map(r =>
      [r.telegram_id, csvCell(r.first_name),
       csvCell(r.username), csvCell(r.exam_type), r.plan, r.streak,
       r.joined_at?.toISOString()||'', r.last_active_date||'', r.daily_count,
       r.last_qotd_sent_at?.toISOString()||'', r.last_dyk_sent_at?.toISOString()||''
      ].join(',')
    ).join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="users.csv"');
    res.send(header + csv);
  });

  // ── GET /api/admin/theory ───────────────────────────────────────────────────
  // Theory + practical (essay) questions for review. Not shown to students yet; is_active
  // and reviewed are both admin-only marks until the bot's theory feature ships.
  app.get('/api/admin/theory', adminAuth, async (req: Request, res: Response) => {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];
    const add = (sql: string, value: unknown) => { params.push(value); conditions.push(sql.replaceAll('?', `$${params.length}`)); };

    if (req.query.subject) add('subject = ?', String(req.query.subject));
    if (req.query.exam_type) add('exam_type = ?', String(req.query.exam_type));
    if (req.query.year) add('year = ?', parseInt(req.query.year as string) || 0);
    if (req.query.paper_type === 'theory' || req.query.paper_type === 'practical') add('paper_type = ?', req.query.paper_type);
    if (req.query.reviewed === 'true' || req.query.reviewed === 'false') add('reviewed = ?', req.query.reviewed === 'true');
    if (req.query.active === 'true' || req.query.active === 'false') add('is_active = ?', req.query.active === 'true');
    if (req.query.missing_answer === 'true') conditions.push(`(worked_solution IS NULL OR worked_solution = '')`);
    if (req.query.search) {
      const search = String(req.query.search).trim();
      if (/^\d+$/.test(search)) add('id = ?', parseInt(search, 10));
      else add('(question_text ILIKE ? OR source_id ILIKE ?)', `%${search}%`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const filterParams = [...params];

    const [{ rows }, { rows: countRows }, { rows: subjectRows }] = await Promise.all([
      db.query(
        `SELECT id, source_id, exam_type, subject, year, paper_type, sitting, question_number,
                question_text, worked_solution, image_urls, is_active, reviewed, created_at, updated_at
         FROM theory_questions ${where}
         ORDER BY year DESC, subject, sitting NULLS LAST, question_number NULLS LAST, id
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...filterParams, limit, offset]
      ),
      db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE reviewed)::int AS reviewed,
                COUNT(*) FILTER (WHERE is_active)::int AS active,
                COUNT(*) FILTER (WHERE worked_solution IS NULL OR worked_solution = '')::int AS missing_answer
         FROM theory_questions ${where}`,
        filterParams
      ),
      db.query(`SELECT DISTINCT subject FROM theory_questions ORDER BY subject`),
    ]);

    const total = countRows[0].total as number;
    res.json({
      data: rows,
      total,
      page,
      limit,
      pages: Math.ceil(total / limit),
      counts: countRows[0],
      subjects: subjectRows.map((r: any) => r.subject),
    });
  });

  // ── GET /api/admin/theory/stats ────────────────────────────────────────────
  app.get('/api/admin/theory/stats', adminAuth, async (_req: Request, res: Response) => {
    const [{ rows: summaryRows }, { rows: subjectRows }] = await Promise.all([
      db.query(
        `SELECT
           COUNT(*)::int AS total_attempts,
           COUNT(DISTINCT user_id)::int AS unique_students,
           COUNT(*) FILTER (WHERE user_answer IS NOT NULL)::int AS typed_answers,
           COUNT(*) FILTER (WHERE user_answer IS NULL)::int AS revealed_only,
           COUNT(*) FILTER (WHERE attempted_at >= NOW() - INTERVAL '7 days')::int AS attempts_7d,
           COUNT(DISTINCT user_id) FILTER (WHERE attempted_at >= NOW() - INTERVAL '7 days')::int AS students_7d
         FROM theory_attempts`
      ),
      db.query(
        `SELECT
           q.subject,
           COUNT(*)::int AS attempts,
           COUNT(DISTINCT t.user_id)::int AS students,
           COUNT(*) FILTER (WHERE t.user_answer IS NOT NULL)::int AS typed_answers
         FROM theory_attempts t
         JOIN theory_questions q ON q.id = t.question_id
         GROUP BY q.subject
         ORDER BY attempts DESC
         LIMIT 15`
      ),
    ]);

    res.json({
      summary: summaryRows[0],
      by_subject: subjectRows,
    });
  });

  // ── PUT /api/admin/theory/:id ───────────────────────────────────────────────
  app.put('/api/admin/theory/:id', adminAuth, requireNumericId, async (req: Request, res: Response) => {
    const { question_text, worked_solution } = req.body ?? {};
    if (question_text !== undefined && (typeof question_text !== 'string' || !question_text.trim())) {
      return res.status(400).json({ error: 'question_text must be non-empty text' });
    }
    if (worked_solution !== undefined && worked_solution !== null && typeof worked_solution !== 'string') {
      return res.status(400).json({ error: 'worked_solution must be text' });
    }
    const { rows } = await db.query(
      `UPDATE theory_questions SET
         question_text = COALESCE($1, question_text),
         worked_solution = CASE WHEN $2::boolean THEN $3 ELSE worked_solution END,
         updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [question_text ?? null, worked_solution !== undefined, worked_solution ?? null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Theory question not found' });
    await db.logAudit((req as any).admin.username, 'theory.edit', { targetType: 'theory_question', targetId: String(req.params.id), ip: req.ip }).catch(() => {});
    res.json(rows[0]);
  });

  // ── PATCH /api/admin/theory/:id/flags ───────────────────────────────────────
  // Body: { is_active?: boolean, reviewed?: boolean }
  app.patch('/api/admin/theory/:id/flags', adminAuth, requireNumericId, async (req: Request, res: Response) => {
    const { is_active, reviewed } = req.body ?? {};
    if (is_active !== undefined && typeof is_active !== 'boolean') return res.status(400).json({ error: 'is_active must be boolean' });
    if (reviewed !== undefined && typeof reviewed !== 'boolean') return res.status(400).json({ error: 'reviewed must be boolean' });
    if (is_active === undefined && reviewed === undefined) return res.status(400).json({ error: 'Nothing to change' });
    const { rows } = await db.query(
      `UPDATE theory_questions SET
         is_active = COALESCE($1, is_active),
         reviewed = COALESCE($2, reviewed),
         updated_at = NOW()
       WHERE id = $3
       RETURNING id, is_active, reviewed`,
      [is_active ?? null, reviewed ?? null, req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Theory question not found' });
    await db.logAudit((req as any).admin.username, 'theory.flags', { targetType: 'theory_question', targetId: String(req.params.id), details: { is_active, reviewed }, ip: req.ip }).catch(() => {});
    res.json(rows[0]);
  });

  // ── POST /api/admin/questions/bulk-import ───────────────────────────────────
  app.post('/api/admin/questions/bulk-import', adminAuth, async (req: Request, res: Response) => {
    const { questions } = req.body as { questions: any[] };
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'questions array required' });
    }
    if (questions.length > 500) {
      return res.status(400).json({ error: 'max 500 questions per import' });
    }

    const required = ['exam_type','subject','year','question_text','option_a','option_b','option_c','option_d','correct_option'];
    const validExams = ['WAEC','JAMB','NECO'];
    const validOpts = ['A','B','C','D','E'];

    let inserted = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const row = i + 1;

      const missing = required.filter(f => !q[f]);
      if (missing.length) { errors.push(`Row ${row}: missing ${missing.join(', ')}`); skipped++; continue; }
      if (!validExams.includes(q.exam_type)) { errors.push(`Row ${row}: invalid exam_type '${q.exam_type}'`); skipped++; continue; }
      if (!validOpts.includes(String(q.correct_option).toUpperCase())) { errors.push(`Row ${row}: invalid correct_option`); skipped++; continue; }
      const yr = parseInt(q.year);
      if (isNaN(yr) || yr < 1990 || yr > 2030) { errors.push(`Row ${row}: invalid year`); skipped++; continue; }

      try {
        await db.query(`
          INSERT INTO questions (exam_type, subject, year, topic, question_text, option_a, option_b, option_c, option_d, option_e, correct_option, explanation, is_active)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE)
        `, [
          q.exam_type.toUpperCase(), q.subject.toLowerCase(), yr,
          q.topic || null, q.question_text,
          q.option_a, q.option_b, q.option_c, q.option_d, q.option_e || null,
          String(q.correct_option).toUpperCase(), q.explanation || null,
        ]);
        inserted++;
      } catch (err: any) {
        errors.push(`Row ${row}: ${err.message}`);
        skipped++;
      }
    }

    await db.logAudit((req as any).admin.username, 'question.bulk_import', { details: { inserted, skipped }, ip: req.ip }).catch(() => {});
    res.json({ inserted, skipped, errors: errors.slice(0, 20) });
  });

  // ── GET /api/admin/qotd ─────────────────────────────────────────────────────
  app.get('/api/admin/qotd', adminAuth, async (_req: Request, res: Response) => {
    const date = new Date(Date.now() + 3600_000).toISOString().split('T')[0];

    const { rows: recentBroadcasts } = await db.query(
      `SELECT q.id, q.exam_type, q.subject, q.year,
              LEFT(q.question_text, 120) as question_preview, q.correct_option
       FROM questions q
       WHERE q.is_active = TRUE AND q.explanation IS NOT NULL AND length(q.explanation) > 20
       ORDER BY RANDOM() LIMIT 3`
    );

    res.json({ date, sample: recentBroadcasts });
  });

  // ── GET /api/admin/analytics/ranks ─────────────────────────────────────────
  app.get('/api/admin/analytics/ranks', adminAuth, async (_req: Request, res: Response) => {
    const { rows } = await db.query(`
      SELECT
        u.telegram_id,
        COUNT(a.id)::int as total_answered
      FROM users u
      LEFT JOIN attempts a ON a.user_id = u.id
      GROUP BY u.telegram_id
    `);

    const tierCounts: Record<string, number> = {
      'Rookie': 0, 'Hustler': 0, 'Grinder': 0,
      'Sharp Guy': 0, 'Odogwu': 0, 'Legend': 0,
    };
    const RANKS = [
      { tier: 'Rookie',    min: 0    }, { tier: 'Rookie',    min: 50   },
      { tier: 'Rookie',    min: 120  }, { tier: 'Rookie',    min: 200  },
      { tier: 'Rookie',    min: 300  }, { tier: 'Hustler',   min: 420  },
      { tier: 'Hustler',   min: 560  }, { tier: 'Hustler',   min: 720  },
      { tier: 'Hustler',   min: 900  }, { tier: 'Hustler',   min: 1100 },
      { tier: 'Grinder',   min: 1320 }, { tier: 'Grinder',   min: 1560 },
      { tier: 'Grinder',   min: 1820 }, { tier: 'Grinder',   min: 2100 },
      { tier: 'Grinder',   min: 2400 }, { tier: 'Sharp Guy', min: 2720 },
      { tier: 'Sharp Guy', min: 3060 }, { tier: 'Sharp Guy', min: 3420 },
      { tier: 'Sharp Guy', min: 3800 }, { tier: 'Sharp Guy', min: 4200 },
      { tier: 'Odogwu',    min: 4620 }, { tier: 'Odogwu',    min: 5060 },
      { tier: 'Odogwu',    min: 5520 }, { tier: 'Odogwu',    min: 6000 },
      { tier: 'Odogwu',    min: 6500 }, { tier: 'Legend',    min: 7020 },
      { tier: 'Legend',    min: 7560 }, { tier: 'Legend',    min: 8120 },
      { tier: 'Legend',    min: 8700 }, { tier: 'Legend',    min: 9300 },
    ];
    const getTier = (n: number) => {
      let t = RANKS[0].tier;
      for (const r of RANKS) { if (n >= r.min) t = r.tier; else break; }
      return t;
    };
    for (const row of rows) {
      const tier = getTier(Number(row.total_answered));
      tierCounts[tier] = (tierCounts[tier] || 0) + 1;
    }
    res.json({ distribution: tierCounts, total: rows.length });
  });

  // Must stay after every route above
  app.use(apiErrorHandler);

  return app;
}
