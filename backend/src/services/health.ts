// Checks that Postgres and Redis are answering, for GET /health. The endpoint is public,
// so each one has at most one check running at a time however many requests come in, and
// error details are never returned.
import * as db from '../db';
import * as redis from './redis';

const TIMEOUT_MS = 2000;

type Status = 'ok' | 'down';

// Requests that arrive during a check share it. One that's still stuck after the time
// limit counts as down, and no new check starts until it finishes.
function createProbe(check: () => Promise<unknown>): () => Promise<Status> {
  let running: Promise<Status> | null = null;

  return async () => {
    if (!running) {
      running = check()
        .then(
          (): Status => 'ok',
          (): Status => 'down'
        )
        .finally(() => {
          running = null;
        });
    }
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<Status>((resolve) => {
      timer = setTimeout(() => resolve('down'), TIMEOUT_MS);
    });
    try {
      return await Promise.race([running, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  };
}

// query_timeout makes a stuck query fail, so its connection is closed and replaced
// instead of being lost from the pool. pg supports it per query, but its types don't.
const pingQuery = { text: 'SELECT 1', query_timeout: TIMEOUT_MS };

const probeDatabase = createProbe(() => db.pool.query(pingQuery));
const probeRedis = createProbe(redis.ping);

export async function checkHealth(): Promise<{ healthy: boolean; checks: { database: Status; redis: Status } }> {
  const [database, redisStatus] = await Promise.all([probeDatabase(), probeRedis()]);
  return {
    healthy: database === 'ok' && redisStatus === 'ok',
    checks: { database, redis: redisStatus },
  };
}
