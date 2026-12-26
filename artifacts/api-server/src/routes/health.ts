import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { probeRuntimePersistence } from "../../imported/src/lib/db/runtime-persistence";

const router: IRouter = Router();

router.get("/healthz", (req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.setHeader("cache-control", "no-store");
  if (req.method === "HEAD") {
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.status(200).end();
    return;
  }
  res.json(data);
});

/**
 * Lightweight Anti-Pause Keep-Alive endpoint (/api/health).
 * Queries Supabase on GET and HEAD so Uptime Bots (e.g. UptimeRobot, Better Stack, cron-job.org)
 * keep both the web runtime and Supabase Free Tier project active.
 */
router.get("/health", async (req, res) => {
  const started = performance.now();
  const persistence = await probeRuntimePersistence();
  let anonPingOk = false;

  // If service-role runtime state wasn't probed (e.g. anon-key standalone setup),
  // perform a lightweight read query against PostgREST to register project activity.
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ""
  ).trim();
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();

  if (
    !persistence.configured &&
    supabaseUrl &&
    anonKey &&
    !supabaseUrl.includes("your-project-ref")
  ) {
    try {
      const target = `${supabaseUrl.replace(/\/+$/, "")}/rest/v1/products?select=id&limit=1`;
      const pingRes = await fetch(target, {
        method: "GET",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        signal: AbortSignal.timeout(5_000),
      });
      anonPingOk = pingRes.ok || pingRes.status === 404;
    } catch {
      anonPingOk = false;
    }
  }

  const dbActive =
    (persistence.configured && persistence.error === null) || anonPingOk;

  res.setHeader("cache-control", "no-store");
  if (req.method === "HEAD") {
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.status(200).end();
    return;
  }
  res.status(200).json({
    status: "ok",
    keepAlive: true,
    database: {
      mode: dbActive ? "ready" : "unavailable",
      active: dbActive,
      readMs:
        persistence.readMs ?? Math.round(performance.now() - started),
    },
    checkedAt: new Date().toISOString(),
  });
});

export default router;

