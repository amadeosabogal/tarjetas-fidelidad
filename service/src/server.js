import { buildConfig } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';

const config = buildConfig();
const db = openDb(config.dbPath);
const { app } = createApp({ config, db });

// HOST=127.0.0.1 en un VPS con proxy inverso (Caddy): así el puerto de la app no queda expuesto a internet.
app.listen(config.port, process.env.HOST || undefined, () => {
  const on = (b) => (b ? 'activo' : 'sin configurar');
  console.log(`Tarjetas de Fidelidad en ${config.publicUrl} (puerto ${config.port})`);
  console.log(`  Apple Wallet : ${on(config.apple.enabled)}${config.apple.enabled && !config.isHttps ? ' (pero PUBLIC_URL no es HTTPS: los pases no se actualizarán solos)' : ''}`);
  console.log(`  Google Wallet: ${on(config.google.enabled)}`);
  if (!config.isHttps) console.log('  Aviso: PUBLIC_URL no es HTTPS. Para probar con teléfonos reales usa un túnel (ver README).');
});
