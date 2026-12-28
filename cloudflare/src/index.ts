// Kids Guardian on Cloudflare Workers: one run a day from a Cron Trigger.
// Replaces main_guardian.py's `while True: sleep(86400)` loop on Fly.io.
import { runCleaner } from "./cleaner";
import { runEducator } from "./educator";
import { isDryRun, requireWriteApproval, type SafetyEnv } from "./safety";
import { Budget, getAccessToken, YouTube, type OAuthEnv } from "./youtube";

export interface Env extends SafetyEnv, OAuthEnv {
  YT_PLAYLIST_ID?: string;
}

export async function runDaily(env: Env, now: Date, fetchFn: typeof fetch = fetch) {
  const dryRun = isDryRun(env);
  requireWriteApproval(env, dryRun);
  const budget = new Budget();
  const startedAt = now.toISOString();
  const token = await getAccessToken(env, budget, fetchFn);
  const yt = new YouTube(token, budget, fetchFn);
  const cleaner = await runCleaner(yt, env, dryRun);
  const educator = await runEducator(yt, env, dryRun, now);
  return {
    startedAt,
    mode: dryRun ? "DRY_RUN" : "LIVE APPROVED",
    subrequestsUsed: budget.used,
    cleaner,
    educator,
  };
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runDaily(env, new Date(controller.scheduledTime)).then(
        (report) => console.log(JSON.stringify({ event: "kids_guardian_daily", ...report })),
        (err: Error) => {
          console.error(JSON.stringify({ event: "kids_guardian_failed", error: err.message }));
          throw err;
        },
      ),
    );
  },

  async fetch(): Promise<Response> {
    return new Response("Kids Guardian runs on a daily schedule only.\n", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
