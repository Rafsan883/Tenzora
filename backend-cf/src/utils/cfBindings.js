// Cloudflare bindings (D1 / KV) handed from worker.js to the Express app.
//
// The Durable Object in worker.js owns `this.env`; Express controllers have
// no access to it. worker.js calls setCfBindings() once at boot, before the
// app is imported, and controllers read the bindings through getCfBindings().
//
// Outside Cloudflare (Render rollback, local `node src/server.js`, tests
// that do not inject fakes) nothing is ever set, every binding reads as
// undefined, and callers must fall back to their original non-Cloudflare
// behaviour. That is deliberate: this file must never make the Render
// deployment depend on Cloudflare.

let bindings = {};

export function setCfBindings(env = {}) {
  bindings = {
    DB: env.DB || undefined,
    ANIKO_CACHE: env.ANIKO_CACHE || undefined,
  };
  return bindings;
}

export function getCfBindings() {
  return bindings;
}

// Test hook only: restore the "not on Cloudflare" state.
export function clearCfBindings() {
  bindings = {};
}
