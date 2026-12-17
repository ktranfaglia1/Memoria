/**
 * What a visitor may do in the public demo (see demo.ts). Checked by the
 * middleware before any route runs. Kept apart from demo.ts, which reads the
 * Worker's env, so it can be tested on its own.
 */

/**
 * The hour (UTC) the demo is put back the way it started: the cron trigger in
 * wrangler.jsonc.
 */
export const DEMO_RESET_HOUR = 8;

/** Requests that change things and that a demo visitor may make. */
const DEMO_WRITES: { method: string; path: RegExp }[] = [
  { method: "POST", path: /^\/api\/auth\/(sign-in\/anonymous|sign-out)$/ },
  { method: "PUT", path: /^\/api\/photos\/[a-z2-7]{16}\/favorite$/ },
  { method: "DELETE", path: /^\/api\/photos\/[a-z2-7]{16}\/favorite$/ },
  { method: "POST", path: /^\/api\/photos\/[a-z2-7]{16}\/comments$/ },
  { method: "DELETE", path: /^\/api\/comments\/[a-z2-7]{16}$/ },
  { method: "POST", path: /^\/api\/photos\/trash$/ },
  { method: "POST", path: /^\/api\/photos\/favorites$/ },
  { method: "POST", path: /^\/api\/albums$/ },
  { method: "PATCH", path: /^\/api\/albums\/[a-z2-7]{16}$/ },
  { method: "DELETE", path: /^\/api\/albums\/[a-z2-7]{16}$/ },
  { method: "POST", path: /^\/api\/albums\/[a-z2-7]{16}\/photos$/ },
  { method: "POST", path: /^\/api\/client-events$/ },
];

/**
 * Parts of the site that need the home PC, email or an admin: gone in the
 * demo. The Admin and Upload pages themselves stay, as a show: Admin with
 * made-up data (demo-sample.ts), Upload stopping in the browser before
 * anything is sent. Every API behind them is gone, and their own form posts
 * are blocked.
 */
const DEMO_GONE = [/^\/admin\//, /^\/api\/(admin|agent|pc|uploads)(\/|$)/];

/**
 * What the demo does with a request: "gone" (404), "blocked" (a change the
 * demo doesn't allow) or "ok".
 */
export function demoRule(
  method: string,
  pathname: string,
): "ok" | "gone" | "blocked" {
  if (DEMO_GONE.some((path) => path.test(pathname))) return "gone";
  if (method === "GET" || method === "HEAD" || method === "OPTIONS")
    return "ok";
  return DEMO_WRITES.some((w) => w.method === method && w.path.test(pathname))
    ? "ok"
    : "blocked";
}
