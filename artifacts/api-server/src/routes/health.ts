import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import {
  probeRuntimePersistence,
  usesPostgresPersistence,
} from "../../imported/src/lib/db/runtime-persistence";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

/**
 * Lightweight Anti-Pause Keep-Alive endpoint (/api/health).
 * Queries Supabase so a free cron service (e.g. cron-job.org every 3 days)
 * keeps the Supabase Free Tier project active and prevents 7-day auto-pause.
 */
router.get("/health", async (_req, res) => {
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
  res.status(200).json({
    status: "ok",
    keepAlive: true,
    database: {
      mode: usesPostgresPersistence() ? "postgres" : "json",
      configured: persistence.configured || Boolean(supabaseUrl && anonKey),
      active: dbActive,
      readMs:
        persistence.readMs ?? Math.round(performance.now() - started),
    },
    checkedAt: new Date().toISOString(),
  });
});

export default router;

