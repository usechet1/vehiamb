const path = require("path");

require("dotenv").config({ quiet: true });

const DEFAULT_DEV_AUTH_SECRET = "vehiamb-dev-secret";
const DEFAULT_DEV_ADMIN_PASSWORD = "Admin123*";
const DEFAULT_DEV_AUTOMATION_KEY = "vehiamb-automation-dev-key";
const nodeEnv = process.env.NODE_ENV || "development";

// En produccion no se acepta el secreto/clave de desarrollo: ambos son
// publicos en el repo (.env.example), asi que quedarse con el default fuera
// de "development" permite forjar tokens validos para cualquier usuario o
// entrar con la clave del admin semilla. Falla rapido en el arranque en vez
// de exponer un bypass de autenticacion silencioso.
if (nodeEnv === "production") {
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET === DEFAULT_DEV_AUTH_SECRET) {
    throw new Error(
      "AUTH_SECRET debe definirse en produccion con un valor propio (no el de .env.example). " +
      "Generar uno con: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }

  if (!process.env.SEED_ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD === DEFAULT_DEV_ADMIN_PASSWORD) {
    throw new Error("SEED_ADMIN_PASSWORD debe definirse en produccion con un valor propio (no el de .env.example).");
  }

  if (!process.env.AUTOMATION_API_KEY || process.env.AUTOMATION_API_KEY === DEFAULT_DEV_AUTOMATION_KEY) {
    throw new Error(
      "AUTOMATION_API_KEY debe definirse en produccion con un valor propio (no el de .env.example). " +
      "Generar uno con: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\""
    );
  }
}

// A diferencia de AUTH_SECRET/SEED_ADMIN_PASSWORD (un valor invalido es un
// hueco de seguridad, solo se revisa en produccion), un AUTOMATION_EMPRESA_ID
// invalido rompe silenciosamente cada request de automatizacion sin importar
// el entorno -- se valida siempre.
const automationEmpresaId = Number(process.env.AUTOMATION_EMPRESA_ID || 1);
if (!Number.isInteger(automationEmpresaId) || automationEmpresaId <= 0) {
  throw new Error("AUTOMATION_EMPRESA_ID debe ser un entero positivo");
}

const env = {
  port: Number(process.env.PORT || 3000),
  corsOrigin: process.env.CORS_ORIGIN || "*",
  dbClient: process.env.DB_CLIENT || "postgres",
  databaseUrl: process.env.DATABASE_URL || "postgres://vehiamb:vehiamb_dev@localhost:5432/vehiamb",
  authSecret: process.env.AUTH_SECRET || DEFAULT_DEV_AUTH_SECRET,
  authTokenHours: Number(process.env.AUTH_TOKEN_HOURS || 12),
  seedAdminName: process.env.SEED_ADMIN_NAME || "Administrador VehiAmb",
  seedAdminEmail: process.env.SEED_ADMIN_EMAIL || "admin@vehiamb.local",
  seedAdminPassword: process.env.SEED_ADMIN_PASSWORD || DEFAULT_DEV_ADMIN_PASSWORD,
  seedAdminRole: process.env.SEED_ADMIN_ROLE || "Administrador",

  // Autenticacion maquina-a-maquina para el endpoint de automatizacion de
  // documentos (ver require-automation-key.js) -- separado del login humano
  // porque n8n corre desatendido y no deberia tener que re-loguearse cada
  // ~12h como una persona.
  automationApiKey: process.env.AUTOMATION_API_KEY || DEFAULT_DEV_AUTOMATION_KEY,
  automationEmpresaId,
  excelFilePath: process.env.EXCEL_FILE_PATH || "",
  excelRetryAttempts: Number(process.env.EXCEL_RETRY_ATTEMPTS || 3),
  excelRetryDelayMs: Number(process.env.EXCEL_RETRY_DELAY || 5000),
  importSchedule: process.env.IMPORT_SCHEDULE || "0 2 * * *",
  importTimezone: process.env.IMPORT_TIMEZONE || "America/Bogota",
  gastosSyncSchedule: process.env.GASTOS_SYNC_SCHEDULE || "0 6 * * *",
  stockExcelFilePath: process.env.STOCK_EXCEL_FILE_PATH || "",
  stockImportSchedule: process.env.STOCK_IMPORT_SCHEDULE || "0 3 * * *",
  stockImportTimezone: process.env.STOCK_IMPORT_TIMEZONE || process.env.IMPORT_TIMEZONE || "America/Bogota",
  configExcelFilePath: process.env.CONFIG_EXCEL_FILE_PATH || "",
  configSyncSchedule: process.env.CONFIG_SYNC_SCHEDULE || "0 4 * * *",
  documentCheckIntervalMs: Number(process.env.DOCUMENT_CHECK_INTERVAL_MS || 6 * 60 * 60 * 1000),
  documentCheckTimezone: process.env.DOCUMENT_CHECK_TIMEZONE || "America/Bogota",

  // Canal de email para notificaciones (ver notificaciones-email.channel.js).
  // Se activa solo si SMTP_HOST esta definido; sin eso el canal queda
  // silenciosamente inactivo (no rompe nada en dev/local sin SMTP).
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT || 587),
  smtpSecure: process.env.SMTP_SECURE === "true",
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || "VehiAmb <notificaciones@vehiamb.local>",
  // Prioridad minima que dispara email (critica/alta/media/informativa). Por
  // defecto solo critica y alta: evita saturar el correo con avisos de baja
  // urgencia que ya se ven en el centro de notificaciones in-app.
  emailAlertPrioridadMinima: process.env.EMAIL_ALERT_PRIORIDAD_MINIMA || "alta",
  // Base para armar enlaces "Ver en VehiAmb" dentro del correo (sin / final).
  appBaseUrl: process.env.APP_BASE_URL || "http://localhost:8080",

  // Canal de WhatsApp para notificaciones (ver notificaciones-whatsapp.channel.js).
  // Se activa solo si whatsappToken/whatsappPhoneNumberId estan definidos.
  whatsappToken: process.env.WHATSAPP_ACCESS_TOKEN || "",
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "",
  whatsappApiVersion: process.env.WHATSAPP_API_VERSION || "v21.0",
  // Plantilla especifica de SIMIT (7 variables, encabezado fijo "Nuevo
  // comparendo detectado en SIMIT") -- solo para simit_multa_detectada /
  // simit_estado_cambiado.
  whatsappTemplateName: process.env.WHATSAPP_TEMPLATE_NAME || "simit_comparendo_v1",
  whatsappTemplateLang: process.env.WHATSAPP_TEMPLATE_LANG || "en",
  // Plantilla generica (3 variables: nombre, titulo, mensaje) para el resto
  // de tipos de notificacion (documentos, mantenimientos, inspecciones, etc.).
  whatsappTemplateNameGenerico: process.env.WHATSAPP_TEMPLATE_NAME_GENERICO || "notify_v2",
  whatsappTemplateLangGenerico: process.env.WHATSAPP_TEMPLATE_LANG_GENERICO || "es",
  whatsappAlertPrioridadMinima: process.env.WHATSAPP_ALERT_PRIORIDAD_MINIMA || "alta",

  // Backup automatico (pg_dump + espejo de uploads/) -- ver backup.job.js.
  // BACKUP_DIR deberia apuntar a un disco/recurso de red DISTINTO al del
  // servidor que corre la app: un backup en el mismo disco no protege contra
  // una falla de ese disco. PG_DUMP_PATH solo hace falta si pg_dump no esta
  // en el PATH del sistema (tipico en Windows: viene con la instalacion de
  // PostgreSQL pero su carpeta "bin" no se agrega al PATH automaticamente).
  backupSchedule: process.env.BACKUP_SCHEDULE || "0 1 * * *",
  backupDir: process.env.BACKUP_DIR || path.resolve(__dirname, "..", "..", "backups"),
  backupRetencionDias: Number(process.env.BACKUP_RETENCION_DIAS || 14),
  pgDumpPath: process.env.PG_DUMP_PATH || "pg_dump",

  // Prueba de restauracion semanal (ver respaldos.service.js): carga la
  // ultima copia en una base aparte, cuenta tablas y filas, y la vacia otra
  // vez. Esa base la crea una sola vez el superusuario de Postgres
  // (CREATE DATABASE vehiamb_prueba_restauracion OWNER <usuario de la app>)
  // para no tener que darle permiso CREATEDB al usuario de la app.
  // PSQL_PATH vacio = el psql que esta en la misma carpeta que PG_DUMP_PATH.
  pruebaRestauracionSchedule: process.env.PRUEBA_RESTAURACION_SCHEDULE || "0 5 * * 0",
  pruebaRestauracionDb: process.env.PRUEBA_RESTAURACION_DB || "vehiamb_prueba_restauracion",
  psqlPath: process.env.PSQL_PATH || "",

  // Salud del sistema: dominio publico cuyo certificado SSL se revisa. Vacio
  // = el de APP_BASE_URL (si es https).
  saludSslHost: process.env.SALUD_SSL_HOST || "",

  // Compresion de PDFs adjuntos (documentos, soportes de mantenimiento, etc.
  // -- ver middlewares/compress-image.js). Ghostscript no viene con Node, es
  // un binario aparte que hay que instalar en el servidor; si GHOSTSCRIPT_PATH
  // no resuelve a un ejecutable valido, la compresion de PDF simplemente se
  // omite (el archivo se guarda tal cual), mismo criterio que smtpHost vacio
  // para el canal de email. En Windows el ejecutable de consola se llama
  // "gswin64c.exe" (no "gs"), tipicamente en
  // "C:\Program Files\gs\gs<version>\bin\gswin64c.exe" -- esa carpeta no se
  // agrega automaticamente al PATH, hay que apuntar GHOSTSCRIPT_PATH ahi
  // directo (mismo caso que PG_DUMP_PATH arriba). En Linux/Docker el paquete
  // ghostscript expone "gs" directo en el PATH.
  ghostscriptPath: process.env.GHOSTSCRIPT_PATH || "gs",

  // Rastreo GPS (ver providers/traccar-client.js): Traccar auto-hospedado es
  // la unica capa que habla el protocolo del tracker Suntech -- VehiAmb solo
  // consume su API REST (puerto 8082, interno, nunca expuesto). Sin
  // TRACCAR_URL definido, gps.service.js trata la integracion como
  // desactivada (mismo criterio que smtpHost vacio para el canal de email).
  traccarUrl: process.env.TRACCAR_URL || "",
  traccarUser: process.env.TRACCAR_USER || "",
  traccarPassword: process.env.TRACCAR_PASSWORD || "",
  // Cada cuanto se sincronizan alarmas/eventos desde Traccar hacia
  // gps_eventos (ver gps-eventos-sync.job.js) -- posicion/velocidad no se
  // sincroniza por cron, se consulta en vivo cuando alguien abre el mapa.
  gpsEventosSyncSchedule: process.env.GPS_EVENTOS_SYNC_SCHEDULE || "* * * * *"
};

module.exports = env;
