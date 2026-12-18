const db = require("../database/query");

// Historial de copias de seguridad ("backup") y pruebas de restauracion
// ("restauracion"). Ver respaldos.service.js.

const COLUMNAS = `
  r.id, r.tipo, r.origen, r.estado, r.iniciado_en, r.finalizado_en, r.duracion_ms,
  r.archivo, r.tamano_bytes, r.detalle, r.error, r.usuario_id,
  u.nombre AS usuario_nombre
`;

async function iniciar({ tipo, origen, usuario_id = null }) {
  const row = await db.get(
    `
      INSERT INTO respaldos_ejecuciones (tipo, origen, estado, usuario_id)
      VALUES (?, ?, 'en_curso', ?)
      RETURNING id
    `,
    [tipo, origen, usuario_id]
  );
  return row.id;
}

async function finalizar(id, { estado, archivo = null, tamano_bytes = null, detalle = null, error = null }) {
  await db.run(
    `
      UPDATE respaldos_ejecuciones
      SET estado = ?,
          finalizado_en = NOW(),
          duracion_ms = (EXTRACT(EPOCH FROM (NOW() - iniciado_en)) * 1000)::int,
          archivo = ?,
          tamano_bytes = ?,
          detalle = ?,
          error = ?
      WHERE id = ?
    `,
    [estado, archivo, tamano_bytes, detalle ? JSON.stringify(detalle) : null, error, id]
  );
}

// Si el backend se reinicia a mitad de una copia, la fila quedaria "en curso"
// para siempre. Al arrancar, lo que siga en curso desde antes del arranque se
// marca como interrumpido (ya no puede estar corriendo de verdad).
async function marcarInterrumpidas(antesDe) {
  const result = await db.run(
    `
      UPDATE respaldos_ejecuciones
      SET estado = 'fallido',
          finalizado_en = NOW(),
          duracion_ms = (EXTRACT(EPOCH FROM (NOW() - iniciado_en)) * 1000)::int,
          error = 'Interrumpida: el servidor se reinició mientras se ejecutaba'
      WHERE estado = 'en_curso' AND iniciado_en < ?
    `,
    [antesDe]
  );
  return result.changes;
}

async function listarRecientes(limit = 15) {
  return db.all(
    `
      SELECT ${COLUMNAS}
      FROM respaldos_ejecuciones r
      LEFT JOIN usuarios u ON u.id = r.usuario_id
      ORDER BY r.iniciado_en DESC
      LIMIT ?
    `,
    [limit]
  );
}

async function ultima(tipo) {
  return db.get(
    `
      SELECT ${COLUMNAS}
      FROM respaldos_ejecuciones r
      LEFT JOIN usuarios u ON u.id = r.usuario_id
      WHERE r.tipo = ?
      ORDER BY r.iniciado_en DESC
      LIMIT 1
    `,
    [tipo]
  );
}

async function ultimaExitosa(tipo) {
  return db.get(
    `
      SELECT ${COLUMNAS}
      FROM respaldos_ejecuciones r
      LEFT JOIN usuarios u ON u.id = r.usuario_id
      WHERE r.tipo = ? AND r.estado = 'exitoso'
      ORDER BY r.iniciado_en DESC
      LIMIT 1
    `,
    [tipo]
  );
}

module.exports = {
  iniciar,
  finalizar,
  marcarInterrumpidas,
  listarRecientes,
  ultima,
  ultimaExitosa
};
