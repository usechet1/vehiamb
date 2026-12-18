const adminLogsService = require("../services/admin-logs.service");
const saludSistemaService = require("../services/salud-sistema.service");
const respaldosService = require("../services/respaldos.service");

function parsePage(query) {
  return {
    page: Math.max(1, Number.parseInt(query.page, 10) || 1),
    limit: Math.min(200, Math.max(1, Number.parseInt(query.limit, 10) || 20))
  };
}

exports.getAccesos = async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const resultado = await adminLogsService.listAccesos(
    { page, limit, resultado: req.query.resultado, desde: req.query.desde, hasta: req.query.hasta, search: req.query.search },
    req.empresaId
  );
  res.json(resultado);
};

exports.getRegistro = async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const resultado = await adminLogsService.listRegistro(
    { page, limit, evento: req.query.evento, desde: req.query.desde, hasta: req.query.hasta, search: req.query.search },
    req.empresaId
  );
  res.json(resultado);
};

exports.getErrores = async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const resultado = await adminLogsService.listErrores(
    {
      page,
      limit,
      status_code: req.query.status_code ? Number(req.query.status_code) : undefined,
      desde: req.query.desde,
      hasta: req.query.hasta,
      search: req.query.search
    },
    req.empresaId
  );
  res.json(resultado);
};

exports.getNotificaciones = async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const resultado = await adminLogsService.listNotificaciones(
    {
      page,
      limit,
      categoria: req.query.categoria,
      prioridad: req.query.prioridad,
      estado: req.query.estado,
      desde: req.query.desde,
      hasta: req.query.hasta,
      search: req.query.search
    },
    req.empresaId
  );
  res.json(resultado);
};

exports.getMetricas = async (req, res) => {
  const metricas = await adminLogsService.getMetricas(
    { desde: req.query.desde, hasta: req.query.hasta },
    { empresaId: req.empresaId, permisos: req.user?.permisos || [] }
  );
  res.json(metricas);
};

// ── Salud del sistema ──────────────────────────────────────────────────
exports.getSalud = async (req, res) => {
  res.json(await saludSistemaService.getSalud());
};

// La copia y la prueba se lanzan en segundo plano (pueden tardar mas de lo
// que el proxy deja abierta una peticion): responde 202 y la pantalla
// consulta GET /salud hasta que termine.
exports.lanzarRespaldo = async (req, res) => {
  res.status(202).json(respaldosService.lanzarEnSegundoPlano("backup", { origen: "manual", usuarioId: req.user?.id || null }));
};

exports.lanzarPruebaRestauracion = async (req, res) => {
  res.status(202).json(respaldosService.lanzarEnSegundoPlano("restauracion", { origen: "manual", usuarioId: req.user?.id || null }));
};
