// Imprime el JSON de una tarjeta de ejemplo, listo para pegar en la pestaña "Validar"
// de la consola de Google Pay & Wallet. No incluye claves privadas.
// Uso: npm run google:payload
import fs from 'node:fs';
import path from 'node:path';
import { buildConfig } from '../src/config.js';
import { makeGoogle } from '../src/wallet/google.js';

const config = buildConfig();
if (!config.google.enabled) {
  console.error('Falta configurar Google (GOOGLE_ISSUER_ID y la cuenta de servicio). Corre primero: npm run google:check');
  process.exit(1);
}
const { jwtClaims, classBody } = makeGoogle({ config });

const merchant = { id: 1, name: 'Café de Prueba', goal: 10, reward: 'Un café gratis', color: 'c2410c' };
const customer = { token: 'a'.repeat(32), name: 'Ana García', stamps: 4, redeemed: 1 };

const claims = { ...jwtClaims(customer, merchant), iat: Math.floor(Date.now() / 1000) };
const out = path.resolve('data/google-payload.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(claims, null, 2));
console.log(`JSON guardado en ${out}`);
console.log('Ábrelo, copia todo su contenido y pégalo en Validar → "Valida la string JSON de la API".\n');
console.log(JSON.stringify(claims, null, 2));
