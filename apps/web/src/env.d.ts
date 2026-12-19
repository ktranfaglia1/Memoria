declare namespace App {
  interface Locals {
    /** Set by src/middleware.ts for signed-in requests. */
    user: import("better-auth").User | null;
    session: import("better-auth").Session | null;
  }
}

/** Memoria's version, stamped in by the deploy workflow ("dev" otherwise). */
declare const __MEMORIA_VERSION__: string;
/** The commit it was built from, short; empty outside the deploy workflow. */
declare const __MEMORIA_COMMIT__: string;
