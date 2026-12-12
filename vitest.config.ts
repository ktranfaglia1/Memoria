import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Only the Worker runtime has this module; tests get an empty env.
      "cloudflare:workers": fileURLToPath(
        new URL("apps/web/src/test/cloudflare-workers.ts", import.meta.url),
      ),
    },
  },
});
