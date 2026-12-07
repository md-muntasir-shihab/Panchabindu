// Serverless-safe outbox for side effects that must finish BEFORE the invocation
// may freeze (Vercel kills fire-and-forget promises as soon as the response is sent).
// Callers start their work immediately (so direct service calls outside HTTP still run)
// and register the promise here; the backend route wrapper awaits the drain.

const pending: Promise<unknown>[] = [];

/** Register an already-started promise so the request lifecycle can await it. */
export function trackPostResponseTask(task: Promise<unknown>): void {
  pending.push(task);
}

/** Await every tracked task (tasks may enqueue more tasks) without ever throwing. */
export async function drainPostResponseTasks(): Promise<void> {
  for (;;) {
    const batch = pending.splice(0, pending.length);
    if (batch.length === 0) return;
    await Promise.allSettled(batch);
  }
}
