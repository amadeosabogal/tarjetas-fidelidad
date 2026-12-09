import path from 'node:path';
import express from 'express';
import { makeAuth } from './auth.js';
import { makeStore } from './store.js';
import { makeApple } from './wallet/apple.js';
import { makeGoogle } from './wallet/google.js';
import { apiRouter } from './routes/api.js';
import { publicRouter } from './routes/public.js';
import { appleWebService } from './routes/appleWebService.js';

export function createApp({ config, db }) {
  const auth = makeAuth(config.secret);
  const store = makeStore(db, config);
  const apple = makeApple({ config, db, auth });
  const google = makeGoogle({ config });

  /** Tras cada cambio, avisa a Apple y Google en segundo plano (no demora la respuesta al comercio). */
  const notify = (customerId) => {
    setImmediate(async () => {
      try {
        const c = store.getCustomer(customerId);
        if (!c) return;
        const m = store.getMerchant(c.merchant_id);
        const results = await Promise.allSettled([apple.pushUpdates(c.id), google.patchObject(c, m)]);
        for (const x of results) if (x.status === 'rejected') console.warn('[wallet]', x.reason?.message || x.reason);
      } catch (e) {
        console.warn('[wallet]', e.message);
      }
    });
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '50kb' }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    next();
  });

  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.use('/apple', appleWebService({ config, db, auth, store, apple }));
  // Las rutas públicas van antes que /api, porque /api exige sesión de comercio en todo lo que captura
  app.use(publicRouter({ config, store, apple, google }));
  app.use('/api', apiRouter({ config, db, auth, store, notify }));
  app.use(express.static(config.clientDir));

  // Errores: nunca se filtra el detalle interno al cliente
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  });

  return { app, store, apple, google, auth, notify };
}
