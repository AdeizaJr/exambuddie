# Backend tests

These tests run the compiled backend against your **local** Postgres and Redis. Paystack and
Telegram are simulated.

```bash
cd backend
npm run migrate          # if the database isn't up to date
npm test                 # build, then run everything (takes a few minutes)
npm test -- challenge    # only files with "challenge" in their name
npm run test:screens     # mini app screens, needs Chrome (set CHROME_PATH if it isn't found)
```

Before you start:

- `DATABASE_URL` and `REDIS_URL` in `backend/.env` must point to this computer.
- The database needs imported questions (including WAEC physics and chemistry), at least one
  user, one admin and one answered question.
- For the screen tests, run `npm install` in `miniapp/` first.
- Don't run two copies at once. They use the same test users and ports.

## Safety

The tests add and delete real rows, so every file loads `setup.js` first. It:

- refuses to run unless both addresses are local, or if it looks like production or Railway
- replaces the Paystack and Telegram keys with fake ones, and removes the other service keys
- blocks every connection from the tests that isn't to this computer

`safety.test.js` checks this before anything else runs. If it fails, nothing else does.

**Never run these through a tunnel or proxy to the live database or Redis.** The address would
look local, so the safety check can't detect it.

Test users have Telegram IDs starting with `90000000000000`. A test stops if its users already
exist, and removes its data when it finishes. If you stop a test partway through, you may need
to delete its leftover users from your local database before running it again.

## Adding a test

Create `something.test.js` here with `require('./setup')` as its first line of code. Use Telegram
IDs no other test uses, clean up in a `finally` block, and exit with code 1 if anything fails.
When fixing a bug, check that the new test fails without the fix.
