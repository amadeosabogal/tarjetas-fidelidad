// Configuración de pm2. Uso (en el VPS, desde la carpeta del repositorio):
//   pm2 start deploy/ecosystem.config.cjs && pm2 save
// Ajusta `cwd` si clonaste el repositorio en otra ruta.
module.exports = {
  apps: [
    {
      name: 'tarjetas-fidelidad',
      cwd: '/var/www/tarjetas-fidelidad/service',
      script: 'src/server.js',
      // Node lee las variables (SESSION_SECRET, PUBLIC_URL, etc.) de este archivo, fuera del repositorio
      node_args: '--env-file=/etc/tarjetas-fidelidad.env',
      max_memory_restart: '300M',
    },
  ],
};
