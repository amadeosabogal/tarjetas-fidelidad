import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 30 * 24 * 3600 * 1000;

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(pw, stored) {
  const [saltHex, keyHex] = String(stored).split(':');
  if (!saltHex || !keyHex) return false;
  const key = await scrypt(pw, Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(keyHex, 'hex');
  return expected.length === key.length && crypto.timingSafeEqual(key, expected);
}

const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

export function makeAuth(secret) {
  const signSession = (merchantId) => {
    const p = `${merchantId}.${Date.now() + SESSION_MS}`;
    return `${p}.${hmac(secret, p)}`;
  };

  const readSession = (token) => {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const [id, exp, sig] = parts;
    const expected = hmac(secret, `${id}.${exp}`);
    const a = Buffer.from(sig), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    if (Number(exp) < Date.now()) return null;
    return Number(id);
  };

  const requireAuth = (req, res, next) => {
    const h = req.headers.authorization || '';
    const id = h.startsWith('Bearer ') ? readSession(h.slice(7)) : null;
    if (!id) return res.status(401).json({ error: 'No autorizado' });
    req.merchantId = id;
    next();
  };

  /** Token que Apple devuelve en cada llamada del web service de un pase. */
  const appleAuthToken = (customerToken) =>
    crypto.createHmac('sha256', secret).update(`apple:${customerToken}`).digest('hex').slice(0, 32);

  return { signSession, readSession, requireAuth, appleAuthToken };
}

/** Limitador simple en memoria (por IP) para login/registro. */
export function rateLimit({ windowMs = 60_000, max = 10 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const k = req.ip;
    const arr = (hits.get(k) || []).filter((t) => now - t < windowMs);
    if (arr.length >= max) return res.status(429).json({ error: 'Demasiados intentos. Prueba en un minuto.' });
    arr.push(now);
    hits.set(k, arr);
    if (hits.size > 5000) hits.clear();
    next();
  };
}
