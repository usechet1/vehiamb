const db = require("../database/query");

const CREATE_FIELDS = ["usuario_id", "empresa_id", "email_intentado", "resultado", "ip", "user_agent", "ciudad", "region", "pais", "pais_codigo"];

async function registrar(log) {
  const values = CREATE_FIELDS.map((field) => log[field] ?? null);
  const placeholders = CREATE_FIELDS.map(() => "?").join(", ");

  return db.run(`INSERT INTO logs_acceso (${CREATE_FIELDS.join(", ")}) VALUES (${placeholders})`, values);
}

// Inicios de sesion exitosos del usuario desde un pais en las ultimas N
// horas (incluye el que se acaba de registrar).
async function contarExitososDesdePais(usuarioId, paisCodigo, horas) {
  const row = await db.get(
    `
      SELECT COUNT(*) AS total
      FROM logs_acceso
      WHERE usuario_id = ? AND resultado = 'exitoso' AND pais_codigo = ?
        AND creado_en >= NOW() - (? * INTERVAL '1 hour')
    `,
    [usuarioId, paisCodigo, horas]
  );
  return Number(row?.total || 0);
}

// Intentos con contrasena incorrecta sobre la cuenta en los ultimos N
// minutos (incluye el que se acaba de registrar).
async function contarFallidosRecientes(usuarioId, minutos) {
  const row = await db.get(
    `
      SELECT COUNT(*) AS total
      FROM logs_acceso
      WHERE usuario_id = ? AND resultado = 'credenciales_invalidas'
        AND creado_en >= NOW() - (? * INTERVAL '1 minute')
    `,
    [usuarioId, minutos]
  );
  return Number(row?.total || 0);
}

async function findAll({ page = 1, limit = 20, resultado, desde, hasta, search } = {}, empresaId) {
  const conditions = ["l.empresa_id = ?"];
  const values = [empresaId];

  if (resultado) {
    conditions.push("l.resultado = ?");
    values.push(resultado);
  }

  if (desde) {
    conditions.push("l.creado_en >= ?");
    values.push(desde);
  }

  if (hasta) {
    conditions.push("l.creado_en < (?::date + INTERVAL '1 day')");
    values.push(hasta);
  }

  if (search) {
    conditions.push("(l.email_intentado ILIKE ? OR u.nombre ILIKE ?)");
    values.push(`%${search}%`, `%${search}%`);
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;
  const offset = (Math.max(1, page) - 1) * limit;
  const joinClause = "FROM logs_acceso l LEFT JOIN usuarios u ON u.id = l.usuario_id";

  const rowsPromise = db.all(
    `
      SELECT l.*, u.nombre AS usuario_nombre
      ${joinClause}
      ${whereClause}
      ORDER BY l.creado_en DESC, l.id DESC
      LIMIT ? OFFSET ?
    `,
    [...values, limit, offset]
  );

  const totalPromise = db.get(`SELECT COUNT(*) AS total ${joinClause} ${whereClause}`, values);

  const [rows, totalRow] = await Promise.all([rowsPromise, totalPromise]);

  return {
    items: rows,
    page,
    limit,
    total: Number(totalRow?.total || 0),
    totalPages: Math.max(1, Math.ceil(Number(totalRow?.total || 0) / limit))
  };
}

// Metricas del panel admin: los dias se cuentan segun el calendario de
// Bogota, no el del servidor (un login a las 8 pm de Bogota ya es "manana"
// en UTC). fecha sale como texto AAAA-MM-DD para no depender de la zona
// horaria al convertirla en JS.
const DIA_BOGOTA = "(creado_en AT TIME ZONE 'America/Bogota')::date";
const RANGO_BOGOTA = `creado_en >= (?::date)::timestamp AT TIME ZONE 'America/Bogota'
        AND creado_en < (?::date + 1)::timestamp AT TIME ZONE 'America/Bogota'`;

async function contarLoginsPorDia(desde, hasta, empresaId) {
  return db.all(
    `
      SELECT to_char(${DIA_BOGOTA}, 'YYYY-MM-DD') AS fecha, COUNT(*) AS total
      FROM logs_acceso
      WHERE empresa_id = ? AND resultado = 'exitoso' AND ${RANGO_BOGOTA}
      GROUP BY 1
      ORDER BY 1 ASC
    `,
    [empresaId, desde, hasta]
  );
}

async function contarUsuariosActivos(desde, hasta, empresaId) {
  const row = await db.get(
    `
      SELECT COUNT(DISTINCT usuario_id) AS total
      FROM logs_acceso
      WHERE empresa_id = ? AND resultado = 'exitoso' AND usuario_id IS NOT NULL
        AND ${RANGO_BOGOTA}
    `,
    [empresaId, desde, hasta]
  );
  return Number(row?.total || 0);
}

module.exports = { registrar, findAll, contarLoginsPorDia, contarUsuariosActivos, contarExitososDesdePais, contarFallidosRecientes };
