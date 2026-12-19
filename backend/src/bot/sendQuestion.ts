// src/bot/sendQuestion.ts — Shared diagram-safe question delivery for bot handlers & crons
import * as outreach from '../services/outreach';

// Telegram caps photo captions at 1,024 characters (after HTML entity/tag parsing).
// Checking plain-text length avoids sending oversized captions that Telegram rejects —
// which previously caused fallback paths to drop the diagram image entirely.
const TELEGRAM_CAPTION_LIMIT = 1024;

export interface SendQuestionResult {
  message: any;
  sentAsPhoto: boolean;
  resolvedImageUrl: string | null;
}

export function resolveQuestionImageUrl(imageUrl?: string | null): string | null {
  if (!imageUrl) return null;
  return imageUrl.startsWith('/') ? `${process.env.APP_URL || ''}${imageUrl}` : imageUrl;
}

function plainTextLength(html: string): number {
  return html.replace(/<[^>]+>/g, '').length;
}

async function deliverQuestion(
  sendPhoto: (url: string, extra: Record<string, any>) => Promise<any>,
  sendText: (text: string, extra: Record<string, any>) => Promise<any>,
  imageUrl: string | null | undefined,
  text: string,
  keyboard?: any,
  logLabel = 'sendQuestion'
): Promise<SendQuestionResult> {
  const resolved = resolveQuestionImageUrl(imageUrl);
  const textExtra: Record<string, any> = { parse_mode: 'HTML' };
  if (keyboard) textExtra.reply_markup = keyboard;

  if (!resolved) {
    const message = await sendText(text, textExtra);
    return { message, sentAsPhoto: false, resolvedImageUrl: null };
  }

  // If the question + options exceed Telegram's 1,024-char caption limit, send the
  // diagram first and the full question text + buttons right below it so neither
  // the diagram nor the text gets dropped.
  if (plainTextLength(text) > TELEGRAM_CAPTION_LIMIT) {
    try {
      await sendPhoto(resolved, {
        caption: '📊 <i>Diagram for the question below</i>',
        parse_mode: 'HTML',
      });
    } catch (err: any) {
      if (outreach.isBlockedError(err)) throw err;
      console.error(`[${logLabel}] failed to send diagram photo:`, err?.message || err);
    }
    const message = await sendText(text, textExtra);
    return { message, sentAsPhoto: false, resolvedImageUrl: resolved };
  }

  try {
    const photoExtra: Record<string, any> = { caption: text, parse_mode: 'HTML' };
    if (keyboard) photoExtra.reply_markup = keyboard;
    const message = await sendPhoto(resolved, photoExtra);
    return { message, sentAsPhoto: true, resolvedImageUrl: resolved };
  } catch (err: any) {
    if (outreach.isBlockedError(err)) throw err;
    console.error(`[${logLabel}] failed to send question photo, falling back to text:`, err?.message || err);
    const message = await sendText(text, textExtra);
    return { message, sentAsPhoto: false, resolvedImageUrl: resolved };
  }
}

export async function sendQuestionWithCtx(
  ctx: any,
  imageUrl: string | null | undefined,
  text: string,
  keyboard?: any,
  logLabel = 'sendQuestion'
): Promise<SendQuestionResult> {
  return deliverQuestion(
    (url, extra) => ctx.replyWithPhoto(url, extra),
    (msg, extra) => ctx.reply(msg, extra),
    imageUrl,
    text,
    keyboard,
    logLabel
  );
}

export async function sendQuestionToChat(
  telegram: any,
  chatId: number | string,
  imageUrl: string | null | undefined,
  text: string,
  keyboard?: any,
  logLabel = 'sendQuestion'
): Promise<SendQuestionResult> {
  return deliverQuestion(
    (url, extra) => telegram.sendPhoto(chatId, url, extra),
    (msg, extra) => telegram.sendMessage(chatId, msg, extra),
    imageUrl,
    text,
    keyboard,
    logLabel
  );
}
