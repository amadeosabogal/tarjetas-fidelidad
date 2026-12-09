import path from 'node:path';
import { Router } from 'express';
import QRCode from 'qrcode';
import { renderStrip, renderIcon, STRIP_WIDTHS, ICON_SIZES } from '../wallet/images.js';

const HEX6 = /^[0-9a-f]{6}$/i;
const TOKEN = /^[0-9a-f]{32}$/;

export function publicRouter({ config, store, apple, google }) {
  const r = Router();

  // Página de la tarjeta del cliente (la HTML vive en client/card.html)
  r.get('/c/:token', (req, res) => {
    res.sendFile(path.join(config.clientDir, 'card.html'));
  });

  r.get('/api/cards/:token', (req, res) => {
    const c = TOKEN.test(req.params.token) && store.getCustomerByToken(req.params.token);
    if (!c) return res.status(404).json({ error: 'Tarjeta no encontrada' });
    const m = store.getMerchant(c.merchant_id);
    res.set('Cache-Control', 'no-store');
    res.json({
      name: c.name,
      stamps: Math.min(c.stamps, m.goal),
      redeemed: c.redeemed,
      program: store.program(m),
      wallets: { apple: config.apple.enabled && config.isHttps, google: config.google.enabled },
    });
  });

  r.get('/api/cards/:token/qr.svg', async (req, res) => {
    if (!TOKEN.test(req.params.token)) return res.status(404).end();
    const svg = await QRCode.toString(`${config.publicUrl}/c/${req.params.token}`, { type: 'svg', margin: 1, width: 280 });
    res.type('image/svg+xml').send(svg);
  });

  /* ---------- Pases ---------- */
  r.get('/wallet/apple/:file', async (req, res) => {
    const token = req.params.file.replace(/\.pkpass$/, '');
    const c = TOKEN.test(token) && store.getCustomerByToken(token);
    if (!c) return res.status(404).send('Tarjeta no encontrada');
    if (!config.apple.enabled) return res.status(501).send('Apple Wallet no está configurado en este servidor');
    const buf = await apple.buildPass(c, store.getMerchant(c.merchant_id));
    res.set({
      'Content-Type': 'application/vnd.apple.pkpass',
      'Content-Disposition': `attachment; filename="tarjeta.pkpass"`,
      'Last-Modified': new Date(c.updated_at).toUTCString(),
    }).send(buf);
  });

  r.get('/wallet/google/:token', async (req, res) => {
    const c = TOKEN.test(req.params.token) && store.getCustomerByToken(req.params.token);
    if (!c) return res.status(404).send('Tarjeta no encontrada');
    if (!config.google.enabled) return res.status(501).send('Google Wallet no está configurado en este servidor');
    res.redirect(302, await google.saveUrl(c, store.getMerchant(c.merchant_id)));
  });

  /* ---------- Imágenes (las pide Google por URL pública) ---------- */
  const png = (res, buf) => res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }).send(buf);

  r.get('/img/strip/:goal/:stamps/:color/:file', async (req, res) => {
    const goal = Number(req.params.goal), stamps = Number(req.params.stamps);
    const width = Number(req.params.file.replace(/\.png$/, ''));
    const { color } = req.params;
    if (!(Number.isInteger(goal) && goal >= 3 && goal <= 20 && Number.isInteger(stamps) && stamps >= 0 && stamps <= goal
      && HEX6.test(color) && STRIP_WIDTHS.includes(width))) return res.status(404).end();
    png(res, await renderStrip({ goal, stamps, color: color.toLowerCase(), width }));
  });

  r.get('/img/icon/:color/:file', async (req, res) => {
    const size = Number(req.params.file.replace(/\.png$/, ''));
    if (!HEX6.test(req.params.color) || !ICON_SIZES.includes(size)) return res.status(404).end();
    png(res, await renderIcon({ color: req.params.color.toLowerCase(), size }));
  });

  return r;
}
