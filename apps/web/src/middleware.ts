import { defineMiddleware } from "astro:middleware";
import { auth } from "./lib/server/auth.ts";
import { isDemo } from "./lib/server/demo.ts";
import { db } from "./lib/server/db.ts";
import { overTotal, tooFast } from "./lib/server/demo-limits.ts";
import { demoRule } from "./lib/server/demo-rules.ts";
import { jsonError } from "./lib/server/http.ts";

/** Reachable without a browser session. The agent routes check their own token. */
const PUBLIC_PATHS = ["/sign-in", "/api/health"];
const PUBLIC_PREFIXES = ["/api/auth/", "/api/agent/"];

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Strict-Transport-Security": "max-age=31536000",
};

export const onRequest = defineMiddleware(async (context, next) => {
  context.locals.user = null;
  context.locals.session = null;
  // Prerendered pages are built ahead of time, with no request to check.
  if (context.isPrerendered) return next();

  const { pathname } = context.url;
  const isApi = pathname.startsWith("/api/");
  const { method } = context.request;
  const isChange = !["GET", "HEAD", "OPTIONS"].includes(method);

  if (isDemo) {
    // Checked before anything else runs: the demo has no home PC, uploads or
    // admin pages, and allows only the changes a guest can try.
    const rule = demoRule(method, pathname);
    if (rule === "gone") {
      return isApi ? jsonError(404, "Not found.") : context.redirect("/");
    }
    if (rule === "blocked") {
      return jsonError(403, "That's turned off in the demo.");
    }
    if (isChange && (await tooFast(context.request, pathname))) {
      return jsonError(429, "That's a lot at once. Try again in a minute.");
    }
  } else if (pathname.startsWith("/api/auth/sign-in/anonymous")) {
    // Guests exist only in the demo (the plugin isn't loaded here either).
    return jsonError(404, "Not found.");
  }

  const isPublic =
    PUBLIC_PATHS.includes(pathname) ||
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  if (!isPublic || pathname === "/sign-in") {
    const result = await auth.api.getSession({
      headers: context.request.headers,
    });
    if (result) {
      context.locals.user = result.user;
      context.locals.session = result.session;
    }
  }

  if (!isPublic && !context.locals.user) {
    if (isApi) return jsonError(401, "Sign in first.");
    return context.redirect("/sign-in");
  }

  if (isDemo && isChange) {
    const guestId = context.locals.user?.id ?? null;
    const full = await overTotal(db, method, pathname, guestId);
    if (full) return jsonError(429, full);
  }

  const response = await next();
  // A WebSocket handshake (the home PC's live connection) can't be changed.
  if (response.status === 101) return response;
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!response.headers.has(name)) response.headers.set(name, value);
  }
  return response;
});
