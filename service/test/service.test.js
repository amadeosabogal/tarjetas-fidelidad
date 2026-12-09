import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { buildConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { generateDevCerts } from '../scripts/dev-certs.js';

let server, base, tmp, merchantToken, ctx;
const api = async (method, url, body, token = merchantToken) => {
  const res = await fetch(base + url, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  return { status: res.status, headers: res.headers, body: ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
};

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fid-'));
  const certs = generateDevCerts(path.join(tmp, 'certs'));
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  Object.assign(process.env, {
    SESSION_SECRET: 'test-secret',
    PUBLIC_URL: 'https://fidelidad.test',
    APPLE_PASS_TYPE_ID: 'pass.test.fidelidad', APPLE_TEAM_ID: 'TEAM123456',
    APPLE_WWDR_PATH: certs.wwdr, APPLE_CERT_PATH: certs.cert, APPLE_KEY_PATH: certs.key,
    GOOGLE_ISSUER_ID: '3388000000000000001',
    GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: 'wallet@test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }),
  });
  const config = buildConfig();
  const db = openDb(':memory:');
  ctx = createApp({ config, db });
  await new Promise((r) => { server = ctx.app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('registro, login y rutas protegidas', async () => {
  assert.equal((await api('GET', '/api/customers', null, null)).status, 401);
  assert.equal((await api('POST', '/api/auth/register', { email: 'x', password: '12345678', name: 'N' }, null)).status, 400);
  const reg = await api('POST', '/api/auth/register', { email: 'duena@cafe.com', password: 'clave-segura-1', name: 'Café Test' }, null);
  assert.equal(reg.status, 201);
  assert.equal((await api('POST', '/api/auth/register', { email: 'duena@cafe.com', password: 'clave-segura-1', name: 'Otro' }, null)).status, 409);
  assert.equal((await api('POST', '/api/auth/login', { email: 'duena@cafe.com', password: 'mala' }, null)).status, 401);
  const login = await api('POST', '/api/auth/login', { email: 'duena@cafe.com', password: 'clave-segura-1' }, null);
  assert.equal(login.status, 200);
  merchantToken = login.body.token;
  assert.equal((await api('GET', '/api/me')).status, 200);
});

let customer;
test('sellos: sumar hasta completar, bloquear exceso, canjear', async () => {
  await api('PUT', '/api/program', { goal: 3, reward: 'Café gratis' });
  const c = await api('POST', '/api/customers', { name: 'Ana', phone: '999 123 456' });
  assert.equal(c.status, 201);
  customer = c.body.customer;
  assert.match(customer.link, /^https:\/\/fidelidad\.test\/c\/[0-9a-f]{32}$/);

  assert.equal((await api('POST', `/api/customers/${customer.id}/redeem`)).status, 409);
  for (let i = 1; i <= 3; i++) assert.equal((await api('POST', `/api/customers/${customer.id}/stamp`)).body.customer.stamps, i);
  assert.equal((await api('POST', `/api/customers/${customer.id}/stamp`)).status, 409);
  const red = await api('POST', `/api/customers/${customer.id}/redeem`);
  assert.equal(red.body.customer.stamps, 0);
  assert.equal(red.body.customer.redeemed, 1);
  assert.equal((await api('POST', `/api/customers/${customer.id}/undo`)).status, 409);

  const stats = await api('GET', '/api/stats');
  assert.deepEqual([stats.body.customers, stats.body.stamps, stats.body.redeemed], [1, 3, 1]);
});

test('lookup por URL del QR y aislamiento entre comercios', async () => {
  const ok = await api('GET', `/api/customers/lookup?code=${encodeURIComponent(customer.link)}`);
  assert.equal(ok.body.customer.name, 'Ana');
  const other = await api('POST', '/api/auth/register', { email: 'otro@x.com', password: 'clave-segura-2', name: 'Otro' }, null);
  assert.equal((await api('GET', `/api/customers/lookup?code=${customer.token}`, null, other.body.token)).status, 404);
  assert.equal((await api('POST', `/api/customers/${customer.id}/stamp`, null, other.body.token)).status, 404);
});

test('página pública y datos de la tarjeta', async () => {
  const data = await api('GET', `/api/cards/${customer.token}`, null, null);
  assert.equal(data.status, 200);
  assert.deepEqual([data.body.name, data.body.program.goal, data.body.wallets.apple, data.body.wallets.google], ['Ana', 3, true, true]);
  assert.equal((await api('GET', '/api/cards/' + 'a'.repeat(32), null, null)).status, 404);
  const qr = await fetch(`${base}/api/cards/${customer.token}/qr.svg`);
  assert.match(await qr.text(), /<svg/);
});

test('imágenes de sellos son PNG y validan parámetros', async () => {
  const ok = await api('GET', '/img/strip/10/4/c2410c/750.png', null, null);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.equal(ok.body.subarray(1, 4).toString(), 'PNG');
  assert.equal((await api('GET', '/img/strip/10/11/c2410c/750.png', null, null)).status, 404);
  assert.equal((await api('GET', '/img/strip/10/4/zzzzzz/750.png', null, null)).status, 404);
  assert.equal((await api('GET', '/img/icon/c2410c/660.png', null, null)).headers.get('content-type'), 'image/png');
});

test('Apple: genera .pkpass firmado con el contenido correcto', async () => {
  const res = await api('GET', `/wallet/apple/${customer.token}.pkpass`, null, null);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/vnd.apple.pkpass');
  const zip = res.body; // ZIP: buscamos los nombres de archivo y el pass.json (sin comprimir en passkit-generator si es pequeño)
  assert.equal(zip.subarray(0, 2).toString(), 'PK');
  for (const f of ['pass.json', 'manifest.json', 'signature', 'icon.png', 'strip@2x.png']) assert.ok(zip.includes(f), `falta ${f}`);
});

test('Apple web service: registro, listado, descarga con auth y 304', async () => {
  const auth = `ApplePass ${ctx.auth.appleAuthToken(customer.token)}`;
  const reg = `/apple/v1/devices/dev1/registrations/pass.test.fidelidad/${customer.token}`;
  const call = (m, u, h = {}, b) => fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...h }, body: b && JSON.stringify(b) });

  assert.equal((await call('POST', reg, {}, { pushToken: 'abc' })).status, 401);
  assert.equal((await call('POST', reg, { authorization: auth }, { pushToken: 'abc' })).status, 201);
  assert.equal((await call('POST', reg, { authorization: auth }, { pushToken: 'abc' })).status, 200);

  const list = await call('GET', '/apple/v1/devices/dev1/registrations/pass.test.fidelidad?passesUpdatedSince=0');
  assert.deepEqual((await list.json()).serialNumbers, [customer.token]);
  assert.equal((await call('GET', '/apple/v1/devices/dev1/registrations/pass.test.fidelidad?passesUpdatedSince=' + Date.now() + 1000)).status, 204);

  const pass = `/apple/v1/passes/pass.test.fidelidad/${customer.token}`;
  assert.equal((await call('GET', pass)).status, 401);
  const got = await call('GET', pass, { authorization: auth });
  assert.equal(got.status, 200);
  assert.equal((await call('GET', pass, { authorization: auth, 'if-modified-since': got.headers.get('last-modified') })).status, 304);

  assert.equal((await call('DELETE', reg, { authorization: auth })).status, 200);
});

test('Google: el link de guardado es un JWT válido con el objeto de lealtad', async () => {
  // saveUrl() consulta la API de Google (necesita credenciales reales); acá se prueba el JWT, que se firma localmente.
  const merchant = ctx.store.getMerchant(1);
  const url = ctx.google.signSaveUrl(ctx.store.getCustomer(customer.id), merchant);
  assert.ok(url.startsWith('https://pay.google.com/gp/v/save/'));
  const claims = jwt.decode(url.split('/save/')[1]);
  assert.equal(claims.iss, 'wallet@test.iam.gserviceaccount.com');
  assert.equal(claims.typ, 'savetowallet');
  const obj = claims.payload.loyaltyObjects[0];
  assert.equal(obj.id, `3388000000000000001.${customer.token}`);
  assert.equal(obj.classId, '3388000000000000001.merchant_1');
  assert.equal(obj.barcode.value, customer.link);
  assert.match(obj.heroImage.sourceUri.uri, /^https:\/\/fidelidad\.test\/img\/strip\/3\/0\/c2410c\/1032\.png$/);
});
