// Last line of defence for errors nothing else caught. After one of these the process may
// be in a bad state, so it does not carry on: it logs, raises an admin alert, cleans up
// and exits with code 1 for the host to restart. Request errors should never get this far
// (see api/asyncErrors.ts).
const ALERT_TIMEOUT_MS = 3000;

interface GuardOptions {
  alert: (message: string) => Promise<unknown>;
  cleanup: () => void;
}

export function installProcessGuards({ alert, cleanup }: GuardOptions): void {
  let exiting = false;

  const fatal = async (kind: string, err: unknown) => {
    // Stack only, never the whole error object: Axios errors include the Paystack key
    console.error(`[FATAL] ${kind}:`, err instanceof Error ? err.stack : String(err));
    if (exiting) return;
    exiting = true;

    // Exits even if the alert hangs, e.g. because the database is what failed
    const forceExit = setTimeout(() => process.exit(1), ALERT_TIMEOUT_MS);
    try {
      cleanup();
    } catch (e) {
      console.error('[FATAL] cleanup failed:', (e as Error).message);
    }
    try {
      await alert(`${kind}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500));
    } catch (e) {
      console.error('[FATAL] could not save alert:', (e as Error).message);
    }
    clearTimeout(forceExit);
    process.exit(1);
  };

  process.on('unhandledRejection', (reason) => void fatal('Unhandled rejection', reason));
  process.on('uncaughtException', (err) => void fatal('Uncaught exception', err));
}
