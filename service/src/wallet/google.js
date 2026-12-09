import jwt from 'jsonwebtoken';
import { JWT } from 'google-auth-library';

const API = 'https://walletobjects.googleapis.com/walletobjects/v1';

export function makeGoogle({ config }) {
  const g = config.google;
  let authClient;
  const client = () => (authClient ??= new JWT({
    email: g.creds.client_email,
    key: g.creds.private_key,
    scopes: ['https://www.googleapis.com/auth/wallet_object.issuer'],
  }));

  const classId = (merchant) => `${g.issuerId}.merchant_${merchant.id}`;
  const objectId = (customer) => `${g.issuerId}.${customer.token}`;
  const text = (value) => ({ defaultValue: { language: 'es', value } });

  function classBody(merchant) {
    return {
      id: classId(merchant),
      issuerName: merchant.name,
      programName: merchant.name,
      programLogo: {
        sourceUri: { uri: `${config.publicUrl}/img/icon/${merchant.color}/660.png` },
        contentDescription: text(`Logo de ${merchant.name}`),
      },
      hexBackgroundColor: `#${merchant.color}`,
      reviewStatus: 'UNDER_REVIEW',
    };
  }

  function objectBody(customer, merchant) {
    const n = Math.min(customer.stamps, merchant.goal);
    return {
      id: objectId(customer),
      classId: classId(merchant),
      state: 'ACTIVE',
      accountId: customer.token,
      accountName: customer.name,
      loyaltyPoints: { label: 'Sellos', balance: { string: `${n}/${merchant.goal}` } },
      secondaryLoyaltyPoints: { label: 'Premios canjeados', balance: { int: customer.redeemed } },
      barcode: { type: 'QR_CODE', value: `${config.publicUrl}/c/${customer.token}`, alternateText: '' },
      heroImage: {
        sourceUri: { uri: `${config.publicUrl}/img/strip/${merchant.goal}/${n}/${merchant.color}/1032.png` },
        contentDescription: text(`${n} de ${merchant.goal} sellos`),
      },
      textModulesData: [{ id: 'reward', header: 'Premio', body: merchant.reward }],
    };
  }

  /** Link "Agregar a Google Wallet": el objeto viaja firmado dentro del JWT, y se crea al guardarlo. */
  async function saveUrl(customer, merchant) {
    if (!g.enabled) throw new Error('Google Wallet no está configurado');
    await ensureClass(merchant);
    return signSaveUrl(customer, merchant);
  }

  /** Contenido del JWT (sin firmar). Es lo que acepta la pestaña "Validar" de la consola de Wallet. */
  function jwtClaims(customer, merchant) {
    return {
      iss: g.creds.client_email,
      aud: 'google',
      typ: 'savetowallet',
      origins: [config.publicUrl],
      payload: { loyaltyObjects: [objectBody(customer, merchant)] },
    };
  }

  function signSaveUrl(customer, merchant) {
    const token = jwt.sign(jwtClaims(customer, merchant), g.creds.private_key, { algorithm: 'RS256' });
    return `https://pay.google.com/gp/v/save/${token}`;
  }

  const ensured = new Map(); // merchantId -> JSON de la clase ya sincronizada
  async function ensureClass(merchant) {
    const body = classBody(merchant);
    const sig = JSON.stringify(body);
    if (ensured.get(merchant.id) === sig) return;
    const c = client();
    const url = `${API}/loyaltyClass/${encodeURIComponent(body.id)}`;
    const get = await c.request({ url, method: 'GET', validateStatus: () => true });
    if (get.status === 404) {
      const ins = await c.request({ url: `${API}/loyaltyClass`, method: 'POST', data: body, validateStatus: () => true });
      if (ins.status >= 300) throw new Error(`Google: no se pudo crear la clase (${ins.status}) ${JSON.stringify(ins.data)}`);
    } else if (get.status < 300) {
      const upd = await c.request({ url, method: 'PATCH', data: body, validateStatus: () => true });
      if (upd.status >= 300) throw new Error(`Google: no se pudo actualizar la clase (${upd.status}) ${JSON.stringify(upd.data)}`);
    } else {
      throw new Error(`Google: error al consultar la clase (${get.status}) ${JSON.stringify(get.data)}`);
    }
    ensured.set(merchant.id, sig);
  }

  /** Actualiza la tarjeta ya guardada en el teléfono. Si todavía no la guardaron (404), no pasa nada. */
  async function patchObject(customer, merchant) {
    if (!g.enabled) return;
    await ensureClass(merchant);
    const body = objectBody(customer, merchant);
    const res = await client().request({
      url: `${API}/loyaltyObject/${encodeURIComponent(body.id)}`,
      method: 'PATCH',
      data: body,
      validateStatus: () => true,
    });
    if (res.status >= 300 && res.status !== 404) console.warn(`[google] PATCH ${res.status}`, JSON.stringify(res.data));
  }

  return { saveUrl, signSaveUrl, jwtClaims, patchObject, objectBody, classBody };
}
