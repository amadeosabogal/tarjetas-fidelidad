import crypto from 'node:crypto';

export const newToken = () => crypto.randomBytes(16).toString('hex');

/** Acepta el token suelto o la URL completa del QR (…/c/<token>). */
export function parseCode(code) {
  const s = String(code || '').trim();
  const m = s.match(/\/c\/([0-9a-f]{32})(?:[/?#]|$)/i) || s.match(/^([0-9a-f]{32})$/i);
  return m ? m[1].toLowerCase() : null;
}

export function makeStore(db, config) {
  const getMerchant = (id) => db.prepare('SELECT * FROM merchants WHERE id = ?').get(id);
  const getCustomer = (id) => db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  const getCustomerByToken = (t) => db.prepare('SELECT * FROM customers WHERE token = ?').get(t);

  const program = (m) => ({ name: m.name, goal: m.goal, reward: m.reward, color: m.color, emoji: m.emoji });

  const customerJson = (c) => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    stamps: c.stamps,
    redeemed: c.redeemed,
    createdAt: c.created_at,
    token: c.token,
    link: `${config.publicUrl}/c/${c.token}`,
  });

  const history = (customerId, limit = 8) =>
    db.prepare('SELECT type, at FROM events WHERE customer_id = ? ORDER BY id DESC LIMIT ?').all(customerId, limit)
      .map((e) => ({ type: e.type, at: e.at }));

  return { getMerchant, getCustomer, getCustomerByToken, program, customerJson, history };
}
