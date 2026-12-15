// TenZora backend-core on Cloudflare: thin Worker -> single Durable Object
// running the original Express app unchanged (src/app.js).
// Data stays in MongoDB Atlas; DO keeps the Mongoose connection warm.
import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { setCfBindings } from './src/utils/cfBindings.js';

const PORT = 5001;

export class BackendCore extends DurableObject {
  boot() {
    for (const [key, value] of Object.entries(this.env)) {
      if (typeof value === 'string') process.env[key] ??= value;
    }
    process.env.CF_WORKER = 'true';
    // D1 (tenzora-seo catalogue) + KV (ANIKO_CACHE) are objects, not strings,
    // so the process.env loop above cannot carry them. Hand them to the
    // Express app before it is imported; controllers read them through
    // src/utils/cfBindings.js and fall back to their original behaviour when
    // a binding is absent. Bindings are declared in wrangler.jsonc.
    setCfBindings(this.env);
    this.ready ??= (async () => {
      const [{ default: app }, { default: connectDB }] = await Promise.all([
        import('./src/app.js'),
        import('./src/config/db.js'),
      ]);
      // DB connect is lazy per-request in app.js too; warm it here but do not
      // block boot forever if Atlas is slow (app middleware retries).
      connectDB().catch((err) => console.error('warm connect failed:', err.message));
      await new Promise((resolve, reject) => {
        const srv = app.listen(PORT, resolve);
        srv.once('error', (err) => {
          // DO restart in same isolate: previous instance's server may still
          // hold the port. That server serves the same app, so reuse it
          // instead of crashing every request with EADDRINUSE (1101).
          if (err && err.code === 'EADDRINUSE') { console.warn('port already bound, reusing existing server'); resolve(); }
          else reject(err);
        });
        this.server = srv;
      });
    })().catch((err) => { this.ready = null; throw err; });
    return this.ready;
  }

  async fetch(request) {
    await this.boot();
    return handleAsNodeRequest(PORT, request);
  }

  // Cron triggers forward to the existing ai-bot cron routes inside Express,
  // same paths the old anixo-worker cron proxy called on Render.
  async alarm() {}
}

const backend = (env) =>
  env.BACKEND.get(env.BACKEND.idFromName('backend-core'), {
    locationHint: env.LOCATION_HINT || 'apac',
  });

export default {
  fetch: (request, env) => backend(env).fetch(request),
  async scheduled(event, env, ctx) {
    const path = event.cron === '*/10 * * * *'
      ? '/ai-bot/cron/reply'
      : event.cron === '*/15 * * * *'
        ? '/ai-bot/cron/episode-comment'
        : null;
    if (!path) return;
    ctx.waitUntil(
      backend(env).fetch(new Request(`https://backend.internal${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.CRON_SECRET || ''}` },
      })).then((r) => console.log('cron', path, r.status)),
    );
  },
};
