import { Router } from 'express';
import { hashPassword, verifyPassword, rateLimit } from '../auth.js';
import { tx } from '../db.js';
import { newToken, parseCode } from '../store.js';

const HEX6 = /^[0-9a-f]{6}$/i;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });

export function apiRouter({ config, db, auth, store, notify }) {
  const r = Router();
  const limiter = rateLimit({ max: 15 });
  const now = () => Date.now();

  /* ---------- Cuenta del comercio ---------- */
  r.post('/auth/register', limiter, async (req, res) => {
    if (!config.allowSignup) return bad(res, 'El registro está deshabilitado', 403);
    const email = str(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const name = str(req.body?.name, 40);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad(res, 'Email inválido');
    if (password.length < 8) return bad(res, 'La contraseña debe tener al menos 8 caracteres');
    if (!name) return bad(res, 'Pon el nombre del negocio');
    if (db.prepare('SELECT 1 FROM merchants WHERE email = ?').get(email)) return bad(res, 'Ya existe una cuenta con ese email', 409);
    const info = db.prepare('INSERT INTO merchants (email, password_hash, name, created_at) VALUES (?,?,?,?)')
      .run(email, await hashPassword(password), name, now());
    const id = Number(info.lastInsertRowid);
    res.status(201).json({ token: auth.signSession(id), program: store.program(store.getMerchant(id)) });
  });

  r.post('/auth/login', limiter, async (req, res) => {
    const email = str(req.body?.email, 120).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const m = db.prepare('SELECT * FROM merchants WHERE email = ?').get(email);
    // Verifica siempre contra algún hash para no revelar si el email existe por tiempos de respuesta
    const ok = await verifyPassword(password, m?.password_hash ?? '00:00');
    if (!m || !ok) return bad(res, 'Email o contraseña incorrectos', 401);
    res.json({ token: auth.signSession(m.id), program: store.program(m) });
  });

  /* ---------- Todo lo de abajo requiere sesión ---------- */
  r.use(auth.requireAuth);

  r.get('/me', (req, res) => {
    res.json({
      program: store.program(store.getMerchant(req.merchantId)),
      wallets: { apple: config.apple.enabled && config.isHttps, google: config.google.enabled },
      publicUrl: config.publicUrl,
    });
  });

  r.put('/program', (req, res) => {
    const m = store.getMerchant(req.merchantId);
    const b = req.body || {};
    const name = b.name === undefined ? m.name : str(b.name, 40);
    const reward = b.reward === undefined ? m.reward : str(b.reward, 60);
    const goal = b.goal === undefined ? m.goal : Number(b.goal);
    const color = b.color === undefined ? m.color : String(b.color).replace('#', '').toLowerCase();
    const emoji = b.emoji === undefined ? m.emoji : str(b.emoji, 8);
    if (!name || !reward) return bad(res, 'El nombre y el premio no pueden estar vacíos');
    if (!Number.isInteger(goal) || goal < 3 || goal > 20) return bad(res, 'Los sellos deben ser entre 3 y 20');
    if (!HEX6.test(color)) return bad(res, 'Color inválido');
    db.prepare('UPDATE merchants SET name=?, reward=?, goal=?, color=?, emoji=? WHERE id=?')
      .run(name, reward, goal, color, emoji || m.emoji, m.id);
    // Todos los pases cambian de aspecto: se marcan como actualizados y se avisa a las wallets
    db.prepare('UPDATE customers SET updated_at = ? WHERE merchant_id = ?').run(now(), m.id);
    for (const c of db.prepare('SELECT id FROM customers WHERE merchant_id = ?').all(m.id)) notify(c.id);
    res.json({ program: store.program(store.getMerchant(m.id)) });
  });

  /* ---------- Clientes ---------- */
  const own = (req, res) => {
    const c = store.getCustomer(Number(req.params.id));
    if (!c || c.merchant_id !== req.merchantId) { bad(res, 'Cliente no encontrado', 404); return null; }
    return c;
  };

  r.get('/customers', (req, res) => {
    const rows = db.prepare('SELECT * FROM customers WHERE merchant_id = ? ORDER BY name COLLATE NOCASE').all(req.merchantId);
    res.json({ customers: rows.map(store.customerJson) });
  });

  r.post('/customers', (req, res) => {
    const name = str(req.body?.name, 60);
    if (!name) return bad(res, 'Falta el nombre');
    const t = now();
    const info = db.prepare('INSERT INTO customers (merchant_id, token, name, phone, created_at, updated_at) VALUES (?,?,?,?,?,?)')
      .run(req.merchantId, newToken(), name, str(req.body?.phone, 25), t, t);
    res.status(201).json({ customer: store.customerJson(store.getCustomer(Number(info.lastInsertRowid))), history: [] });
  });

  r.get('/customers/lookup', (req, res) => {
    const token = parseCode(req.query.code);
    const c = token && store.getCustomerByToken(token);
    if (!c || c.merchant_id !== req.merchantId) return bad(res, 'Ese código no pertenece a un cliente de tu negocio', 404);
    res.json({ customer: store.customerJson(c), history: store.history(c.id) });
  });

  r.get('/customers/:id', (req, res) => {
    const c = own(req, res); if (!c) return;
    res.json({ customer: store.customerJson(c), history: store.history(c.id) });
  });

  r.delete('/customers/:id', (req, res) => {
    const c = own(req, res); if (!c) return;
    db.prepare('DELETE FROM customers WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });

  /** Cambia los sellos dentro de una transacción para que dos escaneos simultáneos no se pisen. */
  const mutate = (type) => (req, res) => {
    const c0 = own(req, res); if (!c0) return;
    const goal = store.getMerchant(req.merchantId).goal;
    let error;
    tx(db, () => {
      const c = store.getCustomer(c0.id);
      let stamps = c.stamps, redeemed = c.redeemed;
      if (type === 'stamp') {
        if (stamps >= goal) { error = ['La tarjeta está completa: canjea el premio primero', 409]; return; }
        stamps += 1;
      } else if (type === 'undo') {
        if (stamps <= 0) { error = ['No hay sellos para quitar', 409]; return; }
        stamps -= 1;
      } else {
        if (stamps < goal) { error = ['Todavía no completó la tarjeta', 409]; return; }
        stamps -= goal; redeemed += 1;
      }
      const t = now();
      db.prepare('UPDATE customers SET stamps=?, redeemed=?, updated_at=? WHERE id=?').run(stamps, redeemed, t, c.id);
      db.prepare('INSERT INTO events (customer_id, type, at) VALUES (?,?,?)').run(c.id, type, t);
    });
    if (error) return bad(res, error[0], error[1]);
    notify(c0.id);
    const c = store.getCustomer(c0.id);
    res.json({ customer: store.customerJson(c), history: store.history(c.id) });
  };
  r.post('/customers/:id/stamp', mutate('stamp'));
  r.post('/customers/:id/undo', mutate('undo'));
  r.post('/customers/:id/redeem', mutate('redeem'));

  r.delete('/customers', (req, res) => {
    db.prepare('DELETE FROM customers WHERE merchant_id = ?').run(req.merchantId);
    res.json({ ok: true });
  });

  /* ---------- Resumen ---------- */
  r.get('/stats', (req, res) => {
    const m = store.getMerchant(req.merchantId);
    const one = (sql, ...p) => db.prepare(sql).get(...p);
    const customers = one('SELECT COUNT(*) n FROM customers WHERE merchant_id = ?', m.id).n;
    const stamps = one(`SELECT COUNT(*) n FROM events e JOIN customers c ON c.id = e.customer_id WHERE c.merchant_id = ? AND e.type = 'stamp'`, m.id).n;
    const redeemed = one('SELECT COALESCE(SUM(redeemed),0) n FROM customers WHERE merchant_id = ?', m.id).n;
    const pending = one('SELECT COUNT(*) n FROM customers WHERE merchant_id = ? AND stamps >= ?', m.id, m.goal).n;
    const top = db.prepare('SELECT name, stamps FROM customers WHERE merchant_id = ? AND stamps > 0 ORDER BY stamps DESC LIMIT 3').all(m.id);
    const recent = db.prepare(`SELECT c.name, e.type, e.at FROM events e JOIN customers c ON c.id = e.customer_id
      WHERE c.merchant_id = ? ORDER BY e.id DESC LIMIT 8`).all(m.id);
    res.json({ customers, stamps, redeemed, pending, top: top.map((x) => ({ ...x })), recent: recent.map((x) => ({ ...x })) });
  });

  return r;
}
