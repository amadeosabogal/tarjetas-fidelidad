# Tarjetas de Fidelidad

Tarjetas de sellos para comercios, con soporte para **Apple Wallet** y **Google Wallet**.

```
client/    Front (HTML/CSS/JS sin build): app del comercio y página pública de la tarjeta
service/   Backend Node.js: API, base de datos SQLite, generación de pases, web service de Apple
```

## Cómo funciona

1. El comercio se registra, configura su programa (premio, cantidad de sellos, color) y crea clientes.
2. Cada cliente tiene un link/QR único: `https://tu-dominio/c/<token>`.
3. El cliente abre el link y toca **Agregar a Apple Wallet** o **Agregar a Google Wallet**.
4. En el local, el comercio **escanea el QR** de la tarjeta (o la busca por nombre) y suma el sello.
5. El servidor avisa a Apple (APNs) y Google (API) y el pase se actualiza solo en el teléfono.

El QR contiene solo un identificador opaco: no da permiso para sumar sellos. Eso solo lo puede hacer un comercio con sesión iniciada.

## Probar en local (sin wallets)

Requiere Node 22.5 o superior.

```bash
cd service
npm install
npm start          # http://localhost:3000
npm test           # tests de API, pases y web service
```

Abre http://localhost:3000, crea la cuenta del negocio y prueba. Los botones de wallet aparecen recién cuando configuras las credenciales.

## Probar con teléfonos reales

Apple y Google necesitan una **URL pública con HTTPS** (Apple para actualizar pases, Google para bajar las imágenes). En desarrollo usa un túnel:

```bash
cloudflared tunnel --url http://localhost:3000     # o: ngrok http 3000
```

Copia `service/.env.example` a `service/.env` y pon esa URL en `PUBLIC_URL`.

## Apple Wallet

Necesitás una cuenta de **Apple Developer Program** (USD 99/año).

1. En [developer.apple.com](https://developer.apple.com/account) → *Certificates, Identifiers & Profiles* → **Identifiers** → crear un **Pass Type ID** (ej. `pass.com.tuempresa.fidelidad`).
2. En ese Pass Type ID → **Create Certificate**. Sube un CSR creado con Keychain Access y descarga el `.cer`.
3. Convierte a PEM:
   ```bash
   openssl x509 -inform der -in pass.cer -out service/certs/signerCert.pem
   # clave privada exportada desde Keychain como .p12:
   openssl pkcs12 -in Certificates.p12 -nocerts -out service/certs/signerKey.pem
   ```
4. Descarga el **WWDR G4** desde [apple.com/certificateauthority](https://www.apple.com/certificateauthority/) y conviértelo a `service/certs/wwdr.pem`.
5. En `.env`: `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID` (está en *Membership*), las tres rutas y `APPLE_KEY_PASSPHRASE` si pusiste contraseña.

> `npm run certs:dev` genera certificados **falsos** solo para probar que el servidor arma y firma el `.pkpass`. Un iPhone los rechaza.

## Google Wallet

No tiene costo.

1. Abre la [consola de Google Pay & Wallet](https://pay.google.com/business/console) y crea una cuenta de **emisor**. Anota el **Issuer ID**.
2. En [Google Cloud](https://console.cloud.google.com): crea un proyecto, activa la **Google Wallet API**, crea una **cuenta de servicio** y descarga su clave JSON.
3. En la consola de Wallet → *Usuarios* → agrega el email de esa cuenta de servicio con permiso de **Desarrollador**.
4. En `.env`: `GOOGLE_ISSUER_ID` y `GOOGLE_SERVICE_ACCOUNT_PATH` (o el JSON completo en `GOOGLE_SERVICE_ACCOUNT_JSON`).
5. Mientras el emisor está en **modo demo**, solo ven las tarjetas los usuarios de prueba que agregues en la consola. Para público general hay que pedir la aprobación en la misma consola.

## Producción

- Pon `NODE_ENV=production` y un `SESSION_SECRET` largo y aleatorio (`openssl rand -hex 32`). Si cambia, los pases de Apple ya instalados dejan de poder actualizarse.
- Hacé backup periódico de `service/data/app.db` (SQLite).
- Pon `ALLOW_SIGNUP=false` cuando ya hayas creado los comercios, si no quieres registros abiertos.
- Servilo detrás de HTTPS (Cloud Run, Fly.io, un VPS con Caddy, etc.).

## Desplegar en un hosting con tu dominio

El repositorio incluye un `Dockerfile` (en la raíz) que sirve para casi cualquier hosting: Fly.io, Railway, Render, un VPS, etc. Lo que necesita el hosting:

1. **Un volumen persistente montado en `/data`.** Ahí vive la base de datos SQLite. Sin volumen, se pierden los clientes en cada reinicio.
2. **Variables de entorno:**

   | Variable | Valor |
   |---|---|
   | `NODE_ENV` | `production` |
   | `PUBLIC_URL` | La dirección definitiva, con `https://` (ej. `https://tarjetas.tudominio.com`). **No la cambies después**: queda guardada en los QR y en las tarjetas. |
   | `SESSION_SECRET` | Texto largo aleatorio (`openssl rand -hex 32`). Guárdalo: si cambia, los pases de Apple instalados dejan de actualizarse. |
   | `ALLOW_SIGNUP` | `true` mientras creas comercios; luego `false`. |
   | `GOOGLE_ISSUER_ID` | Tu Issuer ID. |
   | `GOOGLE_SERVICE_ACCOUNT_JSON` | El contenido completo del JSON de la cuenta de servicio. |
   | `APPLE_*` | Cuando tengas Apple: `APPLE_PASS_TYPE_ID`, `APPLE_TEAM_ID` y los certificados en base64 en `APPLE_WWDR_BASE64`, `APPLE_CERT_BASE64`, `APPLE_KEY_BASE64`. |

3. **Tu dominio apuntando al hosting** (registro `CNAME` o `A`, según indique el proveedor). El HTTPS lo suele emitir el propio hosting.
4. Tras desplegar, comprueba `https://tu-dominio/healthz` (debe responder `{"ok":true}`) y corre `npm run google:check` apuntando a esa configuración.

En producción el servidor **no arranca** si falta `SESSION_SECRET` o si `PUBLIC_URL` no es `https://`.

## Desplegar en tu propio VPS (Ubuntu + nginx)

La app corre con Node bajo `pm2`, escuchando solo en `127.0.0.1`, y nginx la publica con HTTPS. Archivos de ejemplo en `deploy/`.

1. **DNS:** si ya tienes un registro comodín `*.woditek.com` apuntando al VPS, `tarjetas.woditek.com` ya resuelve solo: no hace falta crear nada. Compruébalo con `dig +short tarjetas.woditek.com`.
2. **Código:** sube el proyecto a un repositorio **privado** de GitHub y clónalo en el VPS (por ejemplo en `/var/www/tarjetas-fidelidad`). `.env`, `certs/` y `data/` ya están excluidos por `.gitignore`.
3. **Node 22.13 o superior** en el VPS (`node -v`). Luego:
   ```bash
   cd /var/www/tarjetas-fidelidad/service && npm ci --omit=dev
   ```
4. **Configuración:** copia `deploy/env.example` a `/etc/tarjetas-fidelidad.env` y completa `SESSION_SECRET` y `GOOGLE_ISSUER_ID`. Sube la clave JSON de Google a `/etc/tarjetas-fidelidad-google.json`. Ambos archivos con dueño root y permisos `600`.
5. **Datos:** `sudo mkdir -p /var/lib/tarjetas-fidelidad` (ahí queda la base de datos).
6. **Proceso con pm2:** desde la carpeta del repositorio:
   ```bash
   pm2 start deploy/ecosystem.config.cjs && pm2 save
   curl http://127.0.0.1:3100/healthz
   ```
   Si clonaste en otra ruta, ajusta `cwd` en `deploy/ecosystem.config.cjs`.
7. **nginx:** agrega el bloque de `deploy/nginx-tarjetas.conf` a tu configuración (reusa el certificado de Cloudflare de `*.woditek.com`, no hace falta `certbot`) y ejecuta `sudo nginx -t && sudo systemctl reload nginx`.
8. **Verificar:** `curl https://tarjetas.woditek.com/healthz` debe responder `{"ok":true}`.

Para actualizar: `git pull && cd service && npm ci --omit=dev && pm2 restart tarjetas-fidelidad`. Haz copias de `/var/lib/tarjetas-fidelidad/app.db`.

## Pendiente / ideas

- Subir el logo propio de cada comercio (hoy se genera un ícono con su color).
- Recuperar contraseña por email.
- Varios empleados por comercio, con permisos.
- Notificación por ubicación y recordatorios (Apple y Google lo permiten).
- Migrar a Postgres si crecen a muchos comercios.
