// Genera certificados FALSOS solo para probar que el servidor arma y firma el .pkpass.
// Apple los rechazará: para un pase real necesitas los certificados de tu cuenta de desarrollador (ver README).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function generateDevCerts(dir = 'certs') {
  fs.mkdirSync(dir, { recursive: true });
  const p = (f) => path.join(dir, f);
  const sh = (...args) => execFileSync('openssl', args, { stdio: 'pipe' });

  sh('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=Dev WWDR', '-keyout', p('wwdr.key'), '-out', p('wwdr.pem'));
  sh('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=Dev Pass Signer', '-keyout', p('signerKey.pem'), '-out', p('signer.csr'));
  sh('x509', '-req', '-in', p('signer.csr'), '-CA', p('wwdr.pem'), '-CAkey', p('wwdr.key'), '-CAcreateserial', '-days', '30', '-out', p('signerCert.pem'));
  for (const f of ['wwdr.key', 'signer.csr', 'wwdr.srl']) fs.rmSync(p(f), { force: true });
  return { wwdr: p('wwdr.pem'), cert: p('signerCert.pem'), key: p('signerKey.pem') };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = generateDevCerts(process.argv[2] || 'certs');
  console.log('Certificados de PRUEBA creados:', out);
}
