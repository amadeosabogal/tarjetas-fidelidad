# Imagen de producción. Se construye desde la raíz del repositorio:
#   docker build -t tarjetas-fidelidad .
FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

# Dependencias primero, para aprovechar la caché de capas
COPY service/package.json service/package-lock.json ./service/
RUN cd service && npm ci --omit=dev

COPY service ./service
COPY client ./client

WORKDIR /app/service

# La base de datos (SQLite) debe vivir en un volumen persistente montado en /data
ENV PORT=8080 \
    DB_PATH=/data/app.db
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

RUN mkdir -p /data

# Nota: corre como root porque los volúmenes de la mayoría de hostings se montan con dueño root.
# Si tu hosting lo permite, se puede endurecer con USER node y un volumen con permisos de escritura.
CMD ["node", "src/server.js"]
