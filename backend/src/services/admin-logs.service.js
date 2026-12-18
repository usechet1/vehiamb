const db = require("../database/query");
const logsAccesoRepository = require("../repositories/logs-acceso.repository");
const { ubicarIp } = require("../utils/geoip");
const logsRegistroRepository = require("../repositories/logs-registro.repository");
const logsErroresRepository = require("../repositories/logs-errores.repository");
const importacionesRepository = require("../repositories/importaciones.repository");
const notificacionesRepository = require("../repositories/notificaciones.repository");
const HttpError = require("../errors/http-error");
const { hoyIso } = require("../utils/fecha-negocio");

const PERMISO_SUPER_ADMIN = "empresas.switch";

// Modulos cuyo timestamp de creacion ya existe en sus propias tablas -- no se
// loguea cada request HTTP para calcular "mas usados", se agregan estas
// columnas que ya existen (ver init.js). tabla -> { columnaFecha }.
const MODULOS_ACTIVIDAD = [
  { modulo: "mantenimientos", tabla: "mantenimientos", columnaFecha: "created_at" },
  { modulo: "documentos", tabla: "documentos", columnaFecha: "created_at" },
  { modulo: "viajes", tabla: "viajes", columnaFecha: "creado_en" },
  { modulo: "entregas_recibidas", tabla: "entregas_recibidas", columnaFecha: "creado_en" },
  { modulo: "asignaciones_ruta", tabla: "asignaciones_ruta", columnaFecha: "creado_en" },
  { modulo: "inspecciones_preventivas", tabla: "inspecciones_preventivas", columnaFecha: "creado_en" },
  { modulo: "preoperacionales", tabla: "preoperacionales", columnaFecha: "creado_en" },
  { modulo: "simit_consultas", tabla: "simit_consultas", columnaFecha: "created_at" }
];

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const DIAS_POR_DEFECTO = 30;
const DIAS_MAXIMOS = 366;

function sumarDias(fechaIso, dias) {
  const fecha = new Date(`${fechaIso}T00:00:00Z`);
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}

function diasEntre(desde, hasta) {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
}

// Sin filtros: los ultimos 30 dias hasta hoy (calendario de Bogota). Antes el
// frontend mandaba "desde = hoy" y la grafica mostraba un solo punto.
function rangoPorDefecto(filters = {}) {
  [filters.desde, filters.hasta].forEach((fecha) => {
    if (fecha && (!FECHA_ISO.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`)))) throw new HttpError(400, "Formato de fecha inválido (se espera AAAA-MM-DD)");
  });
  const hasta = filters.hasta || hoyIso();
  let desde = filters.desde || sumarDias(hasta, -(DIAS_POR_DEFECTO - 1));
  if (desde > hasta) throw new HttpError(400, "La fecha 'Desde' no puede ser posterior a 'Hasta'");
  if (diasEntre(desde, hasta) + 1 > DIAS_MAXIMOS) desde = sumarDias(hasta, -(DIAS_MAXIMOS - 1));
  return { desde, hasta };
}

// Periodo inmediatamente anterior, de la misma cantidad de dias (para
// comparar: "30 dias" contra los 30 dias previos).
function rangoAnterior({ desde, hasta }) {
  const dias = diasEntre(desde, hasta) + 1;
  return { desde: sumarDias(desde, -dias), hasta: sumarDias(desde, -1) };
}

// Una fila por dia del rango, con 0 en los dias sin registros (antes los
// dias vacios simplemente no venian y la grafica unia puntos lejanos).
function serieDiaria(filas, { desde, hasta }) {
  const porFecha = new Map(filas.map((fila) => [String(fila.fecha).slice(0, 10), Number(fila.total || 0)]));
  const serie = [];
  for (let fecha = desde; fecha <= hasta; fecha = sumarDias(fecha, 1)) {
    serie.push({ fecha, total: porFecha.get(fecha) || 0 });
  }
  return serie;
}

const sumar = (serie) => serie.reduce((total, fila) => total + fila.total, 0);

// Cada acceso sale con "ubicacion" lista para mostrar. Si la fila no la
// guardo (accesos anteriores a la base GeoIP), se calcula al vuelo con la
// base local -- es una busqueda en memoria, no una llamada externa.
async function listAccesos(filters, empresaId) {
  const resultado = await logsAccesoRepository.findAll(filters, empresaId);
  const items = await Promise.all(
    resultado.items.map(async (item) => {
      const guardada = item.pais || item.ciudad
        ? { ciudad: item.ciudad, region: item.region, pais: item.pais, pais_codigo: item.pais_codigo }
        : null;
      const ubicacion = guardada || (await ubicarIp(item.ip).catch(() => null));
      return { ...item, ubicacion };
    })
  );
  return { ...resultado, items };
}

async function listRegistro(filters, empresaId) {
  return logsRegistroRepository.findAll(filters, empresaId);
}

async function listErrores(filters, empresaId) {
  return logsErroresRepository.findAll(filters, empresaId);
}

async function listNotificaciones(filters, empresaId) {
  return notificacionesRepository.findAllEmpresa(filters, empresaId);
}

async function modulosMasUsados(desde, hasta, empresaId) {
  const consultas = MODULOS_ACTIVIDAD.map(
    ({ modulo, tabla, columnaFecha }) => `
      SELECT '${modulo}' AS modulo, COUNT(*) AS total
      FROM ${tabla}
      WHERE empresa_id = ? AND ${columnaFecha} >= ? AND ${columnaFecha} < (?::date + INTERVAL '1 day')
    `
  );

  const values = MODULOS_ACTIVIDAD.flatMap(() => [empresaId, desde, hasta]);

  const filas = await db.all(`${consultas.join(" UNION ALL ")} ORDER BY total DESC`, values);
  return filas.map((fila) => ({ modulo: fila.modulo, total: Number(fila.total || 0) }));
}

async function getMetricas(filters, { empresaId, permisos = [] } = {}) {
  const rango = rangoPorDefecto(filters);
  const { desde, hasta } = rango;
  const anterior = rangoAnterior(rango);

  const [
    loginsPorDia, usuariosActivos, erroresPorDia, modulos, ultimasImportaciones,
    loginsAnterior, usuariosActivosAnterior, erroresAnterior
  ] = await Promise.all([
    logsAccesoRepository.contarLoginsPorDia(desde, hasta, empresaId),
    logsAccesoRepository.contarUsuariosActivos(desde, hasta, empresaId),
    logsErroresRepository.contarErroresPorDia(desde, hasta, empresaId),
    modulosMasUsados(desde, hasta, empresaId),
    importacionesRepository.findAll({ page: 1, limit: 5 }, empresaId),
    logsAccesoRepository.contarLoginsPorDia(anterior.desde, anterior.hasta, empresaId),
    logsAccesoRepository.contarUsuariosActivos(anterior.desde, anterior.hasta, empresaId),
    logsErroresRepository.contarErroresPorDia(anterior.desde, anterior.hasta, empresaId)
  ]);

  const serieLogins = serieDiaria(loginsPorDia, rango);
  const serieErrores = serieDiaria(erroresPorDia, rango);
  const serieLoginsAnterior = serieDiaria(loginsAnterior, anterior);
  const serieErroresAnterior = serieDiaria(erroresAnterior, anterior);

  const metricas = {
    rango: { desde, hasta, dias: serieLogins.length },
    rango_anterior: anterior,
    uso: {
      logins_por_dia: serieLogins,
      logins_por_dia_anterior: serieLoginsAnterior,
      usuarios_activos: usuariosActivos,
      modulos_mas_usados: modulos
    },
    salud: {
      errores_por_dia: serieErrores,
      errores_por_dia_anterior: serieErroresAnterior,
      ultimas_sincronizaciones: ultimasImportaciones.items
    },
    // Totales del periodo anterior (misma cantidad de dias) para mostrar la
    // variacion en las tarjetas.
    comparacion: {
      logins: sumar(serieLoginsAnterior),
      usuarios_activos: usuariosActivosAnterior,
      errores: sumar(serieErroresAnterior)
    }
  };

  if (permisos.includes(PERMISO_SUPER_ADMIN)) {
    const row = await db.get("SELECT COUNT(*) AS total FROM empresas WHERE activo = TRUE");
    metricas.empresas_activas = Number(row?.total || 0);
  }

  return metricas;
}

module.exports = { listAccesos, listRegistro, listErrores, listNotificaciones, getMetricas };
