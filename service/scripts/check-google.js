// Verifica que las credenciales de Google Wallet estén bien configuradas.
// Uso: npm run google:check
import { JWT } from 'google-auth-library';
import { buildConfig } from '../src/config.js';

const config = buildConfig();
const g = config.google;
const ok = (m) => console.log(`✅ ${m}`);
const fail = (m, hint) => { console.error(`❌ ${m}${hint ? `\n   → ${hint}` : ''}`); process.exitCode = 1; };

if (!g.issuerId) fail('Falta GOOGLE_ISSUER_ID en .env', 'Lo ves en la consola de Google Pay & Wallet, arriba a la derecha.');
else ok(`Issuer ID: ${g.issuerId}`);

if (!g.creds) fail('No se pudo leer la cuenta de servicio', 'Pon el JSON en service/certs/service-account.json o en GOOGLE_SERVICE_ACCOUNT_JSON.');
else if (!g.creds.client_email || !g.creds.private_key) fail('El JSON no parece una clave de cuenta de servicio (faltan client_email / private_key)');
else ok(`Cuenta de servicio: ${g.creds.client_email}`);

if (process.exitCode) process.exit();

const client = new JWT({
  email: g.creds.client_email,
  key: g.creds.private_key,
  scopes: ['https://www.googleapis.com/auth/wallet_object.issuer'],
});

try {
  const res = await client.request({
    url: `https://walletobjects.googleapis.com/walletobjects/v1/loyaltyClass?issuerId=${encodeURIComponent(g.issuerId)}`,
    validateStatus: () => true,
  });
  if (res.status === 200) {
    ok(`Conexión con la API correcta (${res.data?.resources?.length ?? 0} clases existentes)`);
  } else if (res.status === 403 || res.status === 401) {
    fail(`Google rechazó el acceso (${res.status}): ${res.data?.error?.message ?? ''}`,
      'Agrega el email de la cuenta de servicio como usuario en la consola de Google Pay & Wallet → Usuarios, y verifica que la Google Wallet API esté activada en el proyecto de Cloud.');
  } else if (res.status === 404) {
    fail('Google no encontró ese Issuer ID', 'Revisa que GOOGLE_ISSUER_ID sea el número correcto.');
  } else {
    fail(`Respuesta inesperada de Google (${res.status}): ${JSON.stringify(res.data)}`);
  }
} catch (e) {
  fail(`No se pudo autenticar con Google: ${e.message}`, 'Revisa que el JSON sea el de la cuenta de servicio correcta y que la clave no esté eliminada.');
}

const pub = config.publicUrl;
if (!config.isHttps) console.warn(`⚠️  PUBLIC_URL (${pub}) no es HTTPS: Google no podrá mostrar las imágenes de la tarjeta. Usa un túnel o tu dominio.`);
else ok(`PUBLIC_URL: ${pub}`);
