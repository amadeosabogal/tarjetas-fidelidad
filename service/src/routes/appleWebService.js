import crypto from 'node:crypto';
import { Router } from 'express';

/**
 * Web service que Apple Wallet usa para mantener actualizados los pases instalados.
 * Se monta en /apple (webServiceURL del pase); Apple agrega /v1/...
 * Spec: https://developer.apple.com/documentation/walletpasses/adding-a-web-service-to-update-passes
 */
export function appleWebService({ config, db, auth, store, apple }) {
  const r = Router();

  const authorized = (req, serial) => {
    const m = /^ApplePass (.+)$/.exec(req.headers.authorization || '');
    if (!m) return false;
    const a = Buffer.from(m[1]), b = Buffer.from(auth.appleAuthToken(serial));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const samePassType = (req) => req.params.passTypeId === config.apple.passTypeId;

  // Registrar un dispositivo para recibir avisos de un pase
  r.post('/v1/devices/:deviceId/registrations/:passTypeId/:serial', (req, res) => {
    const { deviceId, serial } = req.params;
    if (!samePassType(req)) return res.sendStatus(404);
    if (!authorized(req, serial)) return res.sendStatus(401);
    const c = store.getCustomerByToken(serial);
    const pushToken = req.body?.pushToken;
    if (!c || typeof pushToken !== 'string') return res.sendStatus(c ? 400 : 404);
    const existed = db.prepare('SELECT 1 FROM apple_registrations WHERE device_id = ? AND customer_id = ?').get(deviceId, c.id);
    db.prepare(`INSERT INTO apple_registrations (device_id, push_token, customer_id) VALUES (?,?,?)
      ON CONFLICT(device_id, customer_id) DO UPDATE SET push_token = excluded.push_token`).run(deviceId, pushToken, c.id);
    res.sendStatus(existed ? 200 : 201);
  });

  // Quitar el registro (el usuario borró el pase)
  r.delete('/v1/devices/:deviceId/registrations/:passTypeId/:serial', (req, res) => {
    const { deviceId, serial } = req.params;
    if (!samePassType(req)) return res.sendStatus(404);
    if (!authorized(req, serial)) return res.sendStatus(401);
    const c = store.getCustomerByToken(serial);
    if (c) db.prepare('DELETE FROM apple_registrations WHERE device_id = ? AND customer_id = ?').run(deviceId, c.id);
    res.sendStatus(200);
  });

  // ¿Qué pases de este dispositivo cambiaron desde la última vez?
  r.get('/v1/devices/:deviceId/registrations/:passTypeId', (req, res) => {
    if (!samePassType(req)) return res.sendStatus(404);
    const since = Number(req.query.passesUpdatedSince) || 0;
    const rows = db.prepare(`SELECT c.token, c.updated_at FROM apple_registrations a
      JOIN customers c ON c.id = a.customer_id WHERE a.device_id = ? AND c.updated_at > ?`).all(req.params.deviceId, since);
    if (!rows.length) return res.sendStatus(204);
    res.json({
      serialNumbers: rows.map((x) => x.token),
      lastUpdated: String(Math.max(...rows.map((x) => x.updated_at))),
    });
  });

  // Descargar la última versión del pase
  r.get('/v1/passes/:passTypeId/:serial', async (req, res) => {
    const { serial } = req.params;
    if (!samePassType(req)) return res.sendStatus(404);
    if (!authorized(req, serial)) return res.sendStatus(401);
    const c = store.getCustomerByToken(serial);
    if (!c) return res.sendStatus(404);
    const ims = Date.parse(req.headers['if-modified-since'] || '');
    if (!Number.isNaN(ims) && Math.floor(c.updated_at / 1000) <= Math.floor(ims / 1000)) return res.sendStatus(304);
    const buf = await apple.buildPass(c, store.getMerchant(c.merchant_id));
    res.set({ 'Content-Type': 'application/vnd.apple.pkpass', 'Last-Modified': new Date(c.updated_at).toUTCString() }).send(buf);
  });

  // Apple envía errores de los dispositivos acá
  r.post('/v1/log', (req, res) => {
    console.warn('[apple log]', JSON.stringify(req.body?.logs ?? req.body));
    res.sendStatus(200);
  });

  return r;
}
