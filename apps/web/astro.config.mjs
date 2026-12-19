// @ts-check
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

// The one script written straight into every page (see BaseLayout.astro).
const firstTheme = readFileSync(
  new URL("./src/lib/client/first-theme.js", import.meta.url),
);

export default defineConfig({
  site: "https://memoria.kyletranfaglia.top",
  // Almost every page sits behind sign-in, so render on demand by default.
  // A page can opt back into prerendering with `export const prerender = true`.
  output: "server",
  // Photos are resized on the phone and PC and served from R2, so the
  // Cloudflare Images binding isn't needed.
  adapter: cloudflare({ imageService: "passthrough" }),
  // Sign-in sessions are stored in D1 by the auth library (Phase 1), so turn
  // off Astro's default KV-backed sessions; otherwise a KV namespace is added.
  session: false,
  integrations: [react()],
  trailingSlash: "never",
  // Content Security Policy: the browser runs only Memoria's own scripts and
  // loads only from Memoria, so text that slipped into a page as code would do
  // nothing. Astro adds a fingerprint of each script it writes into a page.
  // Sent by builds only: `pnpm dev` has no policy, so try a new kind of
  // resource with `pnpm preview`.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        // blob: is a photo or video picked on this device, before it uploads.
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        // The HEIC converter runs in a worker made from a blob.
        "worker-src 'self' blob:",
        "object-src 'none'",
        "frame-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ],
      scriptDirective: {
        resources: ["'self'"],
        hashes: [
          `sha256-${createHash("sha256").update(firstTheme).digest("base64")}`,
        ],
      },
      styleDirective: {
        // style="…" positions things all over the site, and can't run code.
        resources: [
          "'self'",
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  vite: {
    plugins: [tailwindcss()],
    // The version (scripts/version.ts) and commit the deploy workflow built;
    // "dev" anywhere else.
    define: {
      __MEMORIA_VERSION__: JSON.stringify(process.env.MEMORIA_VERSION ?? "dev"),
      __MEMORIA_COMMIT__: JSON.stringify(
        (process.env.GITHUB_SHA ?? "").slice(0, 7),
      ),
    },
  },
});
