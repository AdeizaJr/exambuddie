// Opens the built mini app in headless Chrome with simulated data (npm run test:screens).
const { ROOT } = require('./setup');
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  { execFile, execFileSync } = require('child_process');
const express = require('express');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'exambuddie-screens-')),
  D = path.join(TMP, 'app'),
  CHROME = process.env.CHROME_PATH || 'google-chrome';
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 }));
execFileSync('npx', ['--no-install', 'vite', 'build', '--outDir', D], {
  cwd: path.join(ROOT, '../miniapp'),
  stdio: 'ignore',
});
const app = express();
app.use(express.json());
let plan = 'free',
  answerFails = false,
  saves = 0;
const Q = (id, x = {}) => ({
  id,
  exam_type: 'WAEC',
  subject: 'physics',
  year: 2020,
  question_text: 'Audit question ' + id,
  option_a: 'one',
  option_b: 'two',
  option_c: 'three',
  option_d: 'four',
  ...x,
});
const api = express.Router();
api.get('/me', (q, r) =>
  r.json({
    id: 1,
    telegram_id: 1,
    first_name: 'Audit',
    exam_type: 'WAEC',
    subjects: ['english', 'physics'],
    plan,
    streak: 0,
  })
);
api.put('/me', (q, r) => {
  saves++;
  r.status(403).json({ error: 'The free plan allows 5 subjects, including English.' });
});
api.get('/topics', (q, r) => r.json([]));
api.get('/weak-topics', (q, r) => r.json([{ topic: 'Waves', accuracy: 30 }]));
api.get('/question', (q, r) => r.json(Q(7)));
api.post('/answer', (q, r) =>
  answerFails
    ? r.status(429).json({ error: "You've used your 5 free Physics questions." })
    : r.json({ ok: true, isCorrect: true, correct: 'A', explanation: 'x', explanation_html: 'x' })
);
api.get('/bookmarks', (q, r) =>
  r.json([
    Q(1, {
      answered: true,
      correct_option: 'B',
      explanation: 'Because',
      explanation_html: 'Because',
    }),
    Q(2, { answered: false }),
  ])
);
api.get('/bookmarks/:id/check', (q, r) => r.json({ bookmarked: false }));
app.use('/api/miniapp', api);
// Scripted taps: click the first button whose text matches each step, in order
const script = (steps) =>
  `<script>(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms));await w(700);for(const t of ${JSON.stringify(steps)}){const b=[...document.querySelectorAll('button')].find(x=>new RegExp(t).test(x.textContent));document.body.setAttribute('data-log',(document.body.getAttribute('data-log')||'')+(b?'clicked ':'MISSING ')+t+'; ');if(b)b.click();await w(500)}})()</script>`;
app.use('/app/assets', express.static(D + '/assets'));
app.get('/app*', (q, r) => {
  const steps = q.query.steps ? JSON.parse(q.query.steps) : [];
  let h = fs
    .readFileSync(D + '/index.html', 'utf8')
    .replace(/<script[^>]*telegram[^>]*><\/script>/g, '');
  r.send(h.replace('</body>', script(steps) + '</body>'));
});
const dom = (route, steps = []) =>
  new Promise((res) =>
    execFile(
      CHROME,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--user-data-dir=' + path.join(TMP, 'profile'),
        '--window-size=420,900',
        '--virtual-time-budget=9000',
        '--dump-dom',
        `http://127.0.0.1:38921/app${route}${route.includes('?') ? '&' : '?'}steps=${encodeURIComponent(JSON.stringify(steps))}`,
      ],
      { maxBuffer: 2e7, timeout: 40000 },
      (e, o) => res(o || '')
    )
  );
const text = (h) =>
  h
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
const log = (h) => (h.match(/data-log="([^"]*)"/) || [])[1] || '';
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}  ${c ? '' : x}`);
};
const srv = app.listen(38921, '127.0.0.1', async () => {
  let h, t;
  h = await dom('/bookmarks');
  t = text(h);
  ok(
    'bookmarks: shows one answer, hides the other',
    (t.match(/correct answer/g) || []).length === 1 &&
      (t.match(/Try this question first/g) || []).length === 1 &&
      (t.match(/Show explanation/g) || []).length === 1,
    t.slice(0, 300)
  );
  h = await dom('/practice?mode=drill');
  t = text(h);
  ok(
    'free student sees the drill paywall',
    /Drills are a Premium feature/.test(t) && !/Choose a subject/.test(t),
    t.slice(0, 300)
  );
  plan = 'premium';
  h = await dom('/practice?mode=drill', ['Physics']);
  t = text(h);
  ok(
    'Premium student sees their weak topics',
    /Waves/.test(t) && !/Premium feature/.test(t),
    log(h) + t.slice(0, 300)
  );
  plan = 'free';
  h = await dom('/practice', ['Physics', 'one']);
  t = text(h);
  ok(
    'a normal answer still works',
    !/MISSING/.test(log(h)) && !/Start again/.test(t) && /Next/.test(t),
    log(h) + t.slice(0, 300)
  );
  answerFails = true;
  h = await dom('/practice', ['Physics', 'one']);
  t = text(h);
  ok(
    'limit reached: says why, and no score is shown',
    !/MISSING/.test(log(h)) &&
      /You've used your 5 free Physics questions/.test(t) &&
      !/of \d+ correct/.test(t),
    log(h) + t.slice(0, 300)
  );
  h = await dom('/settings', ['Chemistry']);
  t = text(h);
  ok(
    'settings: a refused change shows why',
    saves === 1 && /The free plan allows 5 subjects/.test(t),
    log(h) + `saves=${saves} ` + t.slice(0, 300)
  );
  console.log(bad ? bad + ' FAILED' : 'ALL 6 PASSED');
  srv.close();
  process.exit(bad ? 1 : 0);
});
