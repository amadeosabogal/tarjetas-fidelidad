// Levanta un túnel HTTPS temporal (Cloudflare Quick Tunnel) hacia el servidor local y
// arranca el servidor con PUBLIC_URL apuntando a ese túnel.
// Uso: npm run dev:tunnel   (Ctrl+C para cortar ambos)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const port = process.env.PORT || '3000';
const bin = path.resolve('tools/cloudflared');
if (!fs.existsSync(bin)) {
  console.error('No encuentro tools/cloudflared. Descargalo desde https://github.com/cloudflare/cloudflared/releases');
  process.exit(1);
}

let server;
const tunnel = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });

const stop = () => { tunnel.kill(); server?.kill(); };
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
tunnel.on('exit', (code) => { if (!server) { console.error(`cloudflared terminó (${code}) antes de dar una URL.`); process.exit(1); } });

let started = false;
const onData = (buf) => {
  const m = !started && buf.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (!m) return;
  started = true;
  const publicUrl = m[0];
  console.log(`\n🌐 Túnel listo: ${publicUrl}`);
  console.log(`   Abre esta URL desde el celular. Cambia cada vez que reinicias este comando.\n`);
  server = spawn(process.execPath, ['--env-file-if-exists=.env', 'src/server.js'], {
    stdio: 'inherit',
    env: { ...process.env, PUBLIC_URL: publicUrl, PORT: port },
  });
  server.on('exit', (code) => { tunnel.kill(); process.exit(code ?? 0); });
};
tunnel.stdout.on('data', onData);
tunnel.stderr.on('data', onData); // cloudflared escribe sus logs por stderr
