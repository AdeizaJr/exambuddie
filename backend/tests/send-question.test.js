require('./setup');
const assert = require('assert');
const {
  resolveQuestionImageUrl,
  sendQuestionWithCtx,
  sendQuestionToChat,
} = require('../dist/src/bot/sendQuestion');
const { formatExplanation } = require('../dist/src/bot/formatter');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}: ${err.stack || err.message}`);
  }
}

(async () => {
  await test('resolveQuestionImageUrl resolves relative and absolute URLs', () => {
    const prev = process.env.APP_URL;
    process.env.APP_URL = 'https://example.test';
    try {
      assert.strictEqual(resolveQuestionImageUrl(null), null);
      assert.strictEqual(resolveQuestionImageUrl(''), null);
      assert.strictEqual(resolveQuestionImageUrl('/diagrams/q1.png'), 'https://example.test/diagrams/q1.png');
      assert.strictEqual(resolveQuestionImageUrl('https://cdn.test/a.png'), 'https://cdn.test/a.png');
    } finally {
      if (prev === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prev;
    }
  });

  await test('sendQuestionWithCtx sends text only when no image_url', async () => {
    const calls = [];
    const ctx = {
      reply: async (text, extra) => { calls.push(['reply', text, extra]); return { message_id: 10 }; },
      replyWithPhoto: async () => { throw new Error('should not be called'); },
    };
    const kb = { inline_keyboard: [[{ text: 'A', callback_data: 'answer:A' }]] };
    const res = await sendQuestionWithCtx(ctx, null, 'Short question', kb, 'test');
    assert.strictEqual(res.sentAsPhoto, false);
    assert.strictEqual(res.resolvedImageUrl, null);
    assert.strictEqual(res.message.message_id, 10);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0][2].reply_markup, kb);
  });

  await test('sendQuestionWithCtx sends single photo+caption when <= 1024 plain chars', async () => {
    const calls = [];
    const ctx = {
      reply: async () => { throw new Error('should not fall back'); },
      replyWithPhoto: async (url, extra) => { calls.push(['photo', url, extra]); return { message_id: 20 }; },
    };
    const kb = { inline_keyboard: [[{ text: 'A', callback_data: 'answer:A' }]] };
    const res = await sendQuestionWithCtx(ctx, 'https://img.test/q.png', '<b>Q1.</b> What is X?', kb, 'test');
    assert.strictEqual(res.sentAsPhoto, true);
    assert.strictEqual(res.resolvedImageUrl, 'https://img.test/q.png');
    assert.strictEqual(res.message.message_id, 20);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0][2].caption, '<b>Q1.</b> What is X?');
    assert.strictEqual(calls[0][2].reply_markup, kb);
  });

  await test('sendQuestionWithCtx splits diagram + text when > 1024 plain chars', async () => {
    const calls = [];
    const ctx = {
      replyWithPhoto: async (url, extra) => { calls.push(['photo', url, extra]); return { message_id: 30 }; },
      reply: async (text, extra) => { calls.push(['reply', text, extra]); return { message_id: 31 }; },
    };
    const longText = 'Q: ' + 'x'.repeat(1100);
    const kb = { inline_keyboard: [[{ text: 'A', callback_data: 'answer:A' }]] };
    const res = await sendQuestionWithCtx(ctx, 'https://img.test/q.png', longText, kb, 'test');
    assert.strictEqual(res.sentAsPhoto, false);
    assert.strictEqual(res.message.message_id, 31);
    assert.strictEqual(calls.length, 2);
    assert.strictEqual(calls[0][0], 'photo');
    assert.ok(calls[0][1].includes('q.png'));
    assert.strictEqual(calls[0][2].reply_markup, undefined);
    assert.strictEqual(calls[1][0], 'reply');
    assert.strictEqual(calls[1][1], longText);
    assert.strictEqual(calls[1][2].reply_markup, kb);
  });

  await test('sendQuestionWithCtx falls back to text when photo send fails', async () => {
    const calls = [];
    const ctx = {
      replyWithPhoto: async () => { throw new Error('Bad Request: wrong file identifier'); },
      reply: async (text, extra) => { calls.push(['reply', text, extra]); return { message_id: 40 }; },
    };
    const res = await sendQuestionWithCtx(ctx, 'https://img.test/broken.png', 'Question text', undefined, 'test');
    assert.strictEqual(res.sentAsPhoto, false);
    assert.strictEqual(res.message.message_id, 40);
    assert.strictEqual(calls.length, 1);
  });

  await test('sendQuestionToChat rethrows Telegram 403 blocked errors', async () => {
    const telegram = {
      sendPhoto: async () => {
        const err = new Error('Forbidden: bot was blocked by the user');
        err.response = { error_code: 403, description: 'Forbidden: bot was blocked by the user' };
        throw err;
      },
      sendMessage: async () => { throw new Error('should not fall back on 403'); },
    };
    await assert.rejects(
      () => sendQuestionToChat(telegram, 12345, 'https://img.test/q.png', 'Question text', undefined, 'test'),
      /blocked by the user/
    );
  });

  await test('formatExplanation preserves math/fraction formatting after regex lint fixes', () => {
    const out = formatExplanation('Since e^- and 2/5x and (a + b)/2 and x^2 - 4 = 0 x = 2', 'math');
    assert.ok(out.includes('e⁻'), `expected e⁻ in ${out}`);
    assert.ok(out.includes('⅖x'), `expected ⅖x in ${out}`);
    assert.ok(out.includes('⁄2'), `expected ⁄2 in ${out}`);
  });

  console.log(`${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
