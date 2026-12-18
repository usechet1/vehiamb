require("./database/init");

const express = require("express");
const cors = require("cors");
const path = require("path");

const env = require("./config/env");
const errorHandler = require("./middlewares/error-handler");
const notFound = require("./middlewares/not-found");
const requireAuth = require("./middlewares/require-auth");
const authRoutes = require("./routes/auth.routes");
const vehiculosRoutes = require("./routes/vehiculos.routes");
const mantenimientosRoutes = require("./routes/mantenimientos.routes");
const documentosRoutes = require("./routes/documentos.routes");
const usuariosRoutes = require("./routes/usuarios.routes");
const notificacionesRoutes = require("./routes/notificaciones.routes");
const importacionesRoutes = require("./routes/importaciones.routes");
const costosRoutes = require("./routes/costos.routes");
const repuestosRoutes = require("./routes/repuestos.routes");
const stockImportacionesRoutes = require("./routes/stock-importaciones.routes");
const configImportRoutes = require("./routes/config-import.routes");
const simitRoutes = require("./routes/simit.routes");
const inspeccionesRoutes = require("./routes/inspecciones.routes");
const preoperacionalesRoutes = require("./routes/preoperacionales.routes");
const viajesRoutes = require("./routes/viajes.routes");
const empresasRoutes = require("./routes/empresas.routes");
const conductoresRoutes = require("./routes/conductores.routes");
const entregasRecibidasRoutes = require("./routes/entregas-recibidas.routes");
const asignacionesRoutes = require("./routes/asignaciones.routes");
const adminLogsRoutes = require("./routes/admin-logs.routes");
const seguridadRoutes = require("./routes/seguridad.routes");
const gpsRoutes = require("./routes/gps.routes");
const novedadesRoutes = require("./routes/novedades.routes");
const automationRoutes = require("./routes/automation.routes");
const { apiLimiter } = require("./middlewares/rate-limit");
const { ipReal } = require("./middlewares/ip-real");

const app = express();

// Sin esto, req.ip resuelve la IP del proxy en produccion, no la del cliente
// real -- necesario para que logs_acceso/logs_errores (panel admin) guarden
// una IP util y para que el rate limiter cuente por usuario. En produccion
// hay DOS saltos locales (cloudflared y nginx, ambos en 127.0.0.1): con
// "trust proxy 1" req.ip quedaba siempre en 127.0.0.1. "loopback" confia en
// todos los saltos locales y se detiene en la primera IP externa. Ver
// middlewares/ip-real.js.
app.set("trust proxy", "loopback");
app.use(ipReal);

app.use(cors({ origin: env.corsOrigin }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", apiLimiter);
// nosniff evita que el navegador reinterprete un archivo por su contenido
// real si el Content-Type declarado no coincide -- mitigacion adicional a la
// validacion de magic bytes en validate-upload.js. No se fuerza
// Content-Disposition: attachment aqui porque romperia el "Ver adjunto" que
// abre PDFs/fotos inline en pestana nueva (documentos.js, mantenimientos.js).
// Para bajar el archivo se pide con ?descargar=<nombre>: solo entonces va como
// attachment. Hace falta del lado del servidor porque en el celular el
// atributo download del enlace se ignora y el navegador abre la vista previa.
function contentDispositionDescarga(nombre) {
  const limpio = String(nombre).replace(/[\r\n"\\/:*?<>|]+/g, "").trim().slice(0, 150) || "archivo";
  const ascii = limpio.normalize("NFD").replace(/[^\x20-\x7e]/g, "");
  return `attachment; filename="${ascii || "archivo"}"; filename*=UTF-8''${encodeURIComponent(limpio)}`;
}

app.use(
  "/uploads",
  express.static(path.resolve(__dirname, "..", "uploads"), {
    setHeaders(res) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      const descargar = res.req?.query?.descargar;
      if (typeof descargar === "string" && descargar) {
        res.setHeader("Content-Disposition", contentDispositionDescarga(descargar));
      }
    }
  })
);

const frontendDir = path.resolve(__dirname, "..", "..", "frontend");
app.use(express.static(frontendDir));

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "vehiamb-api",
    dbClient: env.dbClient
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/vehiculos", requireAuth, vehiculosRoutes);
app.use("/api/mantenimientos", requireAuth, mantenimientosRoutes);
app.use("/api/documentos", requireAuth, documentosRoutes);
app.use("/api/usuarios", requireAuth, usuariosRoutes);
app.use("/api/notificaciones", requireAuth, notificacionesRoutes);
app.use("/api/importaciones", requireAuth, importacionesRoutes);
app.use("/api/costos", requireAuth, costosRoutes);
app.use("/api/repuestos", requireAuth, repuestosRoutes);
app.use("/api/stock-importaciones", requireAuth, stockImportacionesRoutes);
app.use("/api/config-import", requireAuth, configImportRoutes);
app.use("/api/simit", requireAuth, simitRoutes);
app.use("/api/inspecciones", requireAuth, inspeccionesRoutes);
app.use("/api/preoperacionales", requireAuth, preoperacionalesRoutes);
app.use("/api/viajes", requireAuth, viajesRoutes);
app.use("/api/empresas", requireAuth, empresasRoutes);
app.use("/api/conductores", requireAuth, conductoresRoutes);
app.use("/api/entregas-recibidas", requireAuth, entregasRecibidasRoutes);
app.use("/api/asignaciones", requireAuth, asignacionesRoutes);
app.use("/api/admin-logs", requireAuth, adminLogsRoutes);
app.use("/api/seguridad", requireAuth, seguridadRoutes);
app.use("/api/gps", requireAuth, gpsRoutes);
app.use("/api/novedades", requireAuth, novedadesRoutes);
// Sin requireAuth: la autenticacion completa de esta rama es
// requireAutomationKey (montado dentro de automation.routes.js) -- no hay
// sesion humana en este flujo, lo usa n8n.
app.use("/api/automation", automationRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
