import http2 from 'node:http2';
import { PKPass } from 'passkit-generator';
import { renderStrip, renderIcon } from './images.js';

const rgb = (hex) => `rgb(${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')})`;

export function makeApple({ config, db, auth }) {
  const a = config.apple;
  const cardUrl = (token) => `${config.publicUrl}/c/${token}`;

  /** Genera el .pkpass firmado de un cliente. */
  async function buildPass(customer, merchant) {
    if (!a.enabled) throw new Error('Apple Wallet no está configurado');
    const color = merchant.color;
    const goal = merchant.goal;
    const n = Math.min(customer.stamps, goal);

    const [icon1, icon2, icon3, s1, s2, s3] = await Promise.all([
      renderIcon({ color, size: 29 }),
      renderIcon({ color, size: 58 }),
      renderIcon({ color, size: 87 }),
      renderStrip({ goal, stamps: n, color, width: 375 }),
      renderStrip({ goal, stamps: n, color, width: 750 }),
      renderStrip({ goal, stamps: n, color, width: 1125 }),
    ]);

    const props = {
      formatVersion: 1,
      passTypeIdentifier: a.passTypeId,
      teamIdentifier: a.teamId,
      organizationName: merchant.name,
      description: `Tarjeta de fidelidad de ${merchant.name}`,
      serialNumber: customer.token,
      logoText: merchant.name,
      backgroundColor: rgb(color),
      foregroundColor: 'rgb(255,255,255)',
      labelColor: 'rgb(255,255,255)',
    };
    // Apple exige HTTPS para el web service que mantiene el pase actualizado.
    if (config.isHttps) {
      props.webServiceURL = `${config.publicUrl}/apple`;
      props.authenticationToken = auth.appleAuthToken(customer.token);
    }

    const pass = new PKPass(
      {
        'icon.png': icon1, 'icon@2x.png': icon2, 'icon@3x.png': icon3,
        'strip.png': s1, 'strip@2x.png': s2, 'strip@3x.png': s3,
      },
      { wwdr: a.wwdr, signerCert: a.cert, signerKey: a.key, signerKeyPassphrase: a.passphrase },
      props,
    );
    pass.type = 'storeCard';
    pass.setBarcodes({ message: cardUrl(customer.token), format: 'PKBarcodeFormatQR', messageEncoding: 'iso-8859-1' });

    pass.headerFields.push({
      key: 'stamps', label: 'SELLOS', value: `${n}/${goal}`,
      changeMessage: customer.stamps >= goal ? '¡Tarjeta completa! Canjea tu premio 🎁' : 'Llevas %@ sellos',
    });
    pass.secondaryFields.push(
      { key: 'name', label: 'CLIENTE', value: customer.name },
      { key: 'reward', label: 'PREMIO', value: merchant.reward, textAlignment: 'PKTextAlignmentRight' },
    );
    pass.backFields.push(
      { key: 'how', label: 'Cómo funciona', value: `Muestra este código en cada compra. Al juntar ${goal} sellos ganas: ${merchant.reward}.` },
      { key: 'redeemed', label: 'Premios canjeados', value: String(customer.redeemed) },
    );
    return pass.getAsBuffer();
  }

  /** Avisa a los iPhones registrados que el pase cambió (push vacío; el iPhone vuelve a pedir el pase). */
  function pushUpdates(customerId) {
    if (!a.enabled || !config.isHttps) return Promise.resolve();
    const regs = db.prepare('SELECT device_id, push_token FROM apple_registrations WHERE customer_id = ?').all(customerId);
    if (!regs.length) return Promise.resolve();

    return new Promise((resolve) => {
      const client = http2.connect('https://api.push.apple.com', { cert: a.cert, key: a.key, passphrase: a.passphrase });
      client.on('error', (e) => { console.warn('[apns] error de conexión:', e.message); resolve(); });
      let pending = regs.length;
      const done = () => { if (--pending === 0) { client.close(); resolve(); } };

      for (const r of regs) {
        const req = client.request({ ':method': 'POST', ':path': `/3/device/${r.push_token}`, 'apns-topic': a.passTypeId });
        let status = 0;
        req.on('response', (h) => { status = h[':status']; });
        req.on('end', () => {
          // 410 = el pase se eliminó del dispositivo
          if (status === 410) db.prepare('DELETE FROM apple_registrations WHERE device_id = ? AND customer_id = ?').run(r.device_id, customerId);
          else if (status !== 200) console.warn(`[apns] respuesta ${status} para ${r.device_id}`);
          done();
        });
        req.on('error', () => done());
        req.end('{}');
      }
    });
  }

  return { buildPass, pushUpdates };
}
