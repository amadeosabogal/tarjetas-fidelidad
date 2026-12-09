import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const env = process.env;
const readIf = (p) => (p && fs.existsSync(p) ? fs.readFileSync(p) : null);
/** Lee un archivo, o lo decodifica de una variable de entorno en base64 (útil en hostings sin disco para secretos). */
const fileOrB64 = (pathVar, b64Var) => readIf(env[pathVar]) ?? (env[b64Var] ? Buffer.from(env[b64Var], 'base64') : null);

function loadSecret() {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET es obligatorio en producción');
  }
  // Desarrollo: se genera una vez y se guarda para que no se invaliden sesiones ni pases instalados.
  const file = path.resolve('data/.secret');
  try {
    if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, s, { mode: 0o600 });
    return s;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

function loadGoogleCreds() {
  try {
    if (env.GOOGLE_SERVICE_ACCOUNT_JSON) return JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
    const buf = readIf(env.GOOGLE_SERVICE_ACCOUNT_PATH);
    return buf ? JSON.parse(buf.toString()) : null;
  } catch (e) {
    console.warn('[google] No se pudo leer la cuenta de servicio:', e.message);
    return null;
  }
}

export function buildConfig() {
  const publicUrl = (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/+$/, '');
  if (env.NODE_ENV === 'production' && !publicUrl.startsWith('https://')) {
    // Los QR y las tarjetas guardan esta URL: si fuera http o un túnel, se rompen para siempre.
    throw new Error('En producción PUBLIC_URL debe ser la dirección https:// definitiva (ej. https://app.tudominio.com)');
  }

  const apple = {
    passTypeId: env.APPLE_PASS_TYPE_ID || '',
    teamId: env.APPLE_TEAM_ID || '',
    wwdr: fileOrB64('APPLE_WWDR_PATH', 'APPLE_WWDR_BASE64'),
    cert: fileOrB64('APPLE_CERT_PATH', 'APPLE_CERT_BASE64'),
    key: fileOrB64('APPLE_KEY_PATH', 'APPLE_KEY_BASE64'),
    passphrase: env.APPLE_KEY_PASSPHRASE || undefined,
  };
  apple.enabled = !!(apple.passTypeId && apple.teamId && apple.wwdr && apple.cert && apple.key);

  const creds = loadGoogleCreds();
  const google = {
    issuerId: env.GOOGLE_ISSUER_ID || '',
    creds,
  };
  google.enabled = !!(google.issuerId && creds?.client_email && creds?.private_key);

  return {
    port: Number(env.PORT || 3000),
    publicUrl,
    isHttps: publicUrl.startsWith('https://'),
    dbPath: env.DB_PATH || './data/app.db',
    // El front vive en ../client (carpeta hermana de service/)
    clientDir: env.CLIENT_DIR || fileURLToPath(new URL('../../client', import.meta.url)),
    secret: loadSecret(),
    allowSignup: (env.ALLOW_SIGNUP ?? 'true') !== 'false',
    apple,
    google,
  };
}
