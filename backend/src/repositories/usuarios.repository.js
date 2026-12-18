const db = require("../database/query");

// El join a conductores (1:1 via conductores.usuario_id) es para exponer
// conductor_cedula: el panel de Usuarios necesita mostrarla/editarla cuando
// el rol es Conductor (ver usuarios.service.js#sincronizarFichaConductor),
// sin obligar a cada pantalla que hoy usa findById/findByEmail a saber que
// existe conductores -- si el usuario no es Conductor o no tiene ficha
// vinculada, la columna simplemente llega en null.
const USER_SELECT = `
  SELECT
    u.id,
    u.nombre,
    u.email,
    u.password_hash,
    u.rol,
    u.role_id,
    u.activo,
    u.foto_url,
    u.foto_posicion,
    u.celular,
    u.empresa_id,
    u.created_at,
    u.debe_cambiar_password,
    u.vehiculo_asignado_id,
    r.nombre AS role_nombre,
    e.nombre AS empresa_nombre,
    e.logo_url AS empresa_logo_url,
    e.modulos_deshabilitados AS empresa_modulos_deshabilitados,
    c.cedula AS conductor_cedula,
    va.placa AS vehiculo_asignado_placa
  FROM usuarios u
  LEFT JOIN roles r ON r.id = u.role_id
  LEFT JOIN empresas e ON e.id = u.empresa_id
  LEFT JOIN conductores c ON c.usuario_id = u.id
  LEFT JOIN vehiculos va ON va.id = u.vehiculo_asignado_id
`;

// findByEmail NO se filtra por empresa: el email es unico en toda la
// plataforma (una cuenta = una empresa), y el login todavia no sabe a que
// empresa pertenece el usuario hasta despues de encontrarlo por email.
async function findByEmail(email) {
  if (!email) return null;
  return db.get(`${USER_SELECT} WHERE LOWER(u.email) = ?`, [email.toLowerCase()]);
}

// findById SI se filtra por empresa cuando se llama para gestion admin
// (ver/editar/desactivar OTRO usuario). Cuando empresaId es null se usa para
// resolver el usuario autenticado a partir del token (getCurrentUser), donde
// todavia no hace falta filtrar porque es siempre "a mi mismo".
async function findById(id, empresaId = null) {
  if (empresaId === null) {
    return db.get(`${USER_SELECT} WHERE u.id = ?`, [id]);
  }
  return db.get(`${USER_SELECT} WHERE u.id = ? AND u.empresa_id = ?`, [id, empresaId]);
}

// Version liviana para selectores (ej. "quien entrega"/"quien recibe" del
// acta de entrega y recibida): solo lo minimo para mostrar en un <select>,
// nunca password_hash u otros datos sensibles que si trae findAll (pensado
// para el panel de administracion de usuarios, permiso users.manage).
async function findAllActivosSimplificado(empresaId) {
  return db.all(
    `
      SELECT id, nombre, email
      FROM usuarios
      WHERE empresa_id = ? AND activo = TRUE
      ORDER BY nombre ASC
    `,
    [empresaId]
  );
}

async function findAll(empresaId) {
  return db.all(
    `
    ${USER_SELECT}
    WHERE u.empresa_id = ?
    ORDER BY u.created_at DESC, u.id DESC
  `,
    [empresaId]
  );
}

// debe_cambiar_password nace en TRUE: la contrasena la eligio el
// Administrador al crear la cuenta, asi que es temporal por definicion --
// el dueno real la reemplaza en su primer login (ver auth.service.js).
async function create(user) {
  const result = await db.get(
    `
      INSERT INTO usuarios (nombre, email, password_hash, rol, role_id, activo, foto_url, foto_posicion, celular, empresa_id, vehiculo_asignado_id, debe_cambiar_password)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)
      RETURNING id
    `,
    [
      user.nombre,
      user.email,
      user.password_hash,
      user.rol,
      user.role_id,
      user.activo,
      user.foto_url ?? null,
      user.foto_posicion || "50% 50%",
      user.celular ?? null,
      user.empresa_id,
      user.vehiculo_asignado_id ?? null
    ]
  );

  return findById(result.id);
}

async function update(id, user, empresaId) {
  const assignments = [
    "nombre = ?",
    "email = ?",
    "rol = ?",
    "role_id = ?",
    "activo = ?",
    "foto_url = ?",
    "foto_posicion = ?",
    "celular = ?",
    "vehiculo_asignado_id = ?"
  ];
  const values = [
    user.nombre,
    user.email,
    user.rol,
    user.role_id,
    user.activo,
    user.foto_url ?? null,
    user.foto_posicion || "50% 50%",
    user.celular ?? null,
    user.vehiculo_asignado_id ?? null
  ];

  if (user.password_hash) {
    // Misma logica que en create(): si el Administrador le puso una nueva
    // contrasena a otro usuario desde este formulario, tambien es temporal.
    assignments.push("password_hash = ?", "debe_cambiar_password = TRUE");
    values.push(user.password_hash);
  }

  values.push(id, empresaId);

  await db.run(
    `
      UPDATE usuarios
      SET ${assignments.join(", ")}
      WHERE id = ? AND empresa_id = ?
    `,
    values
  );

  return findById(id, empresaId);
}

async function setActive(id, active, empresaId) {
  await db.run("UPDATE usuarios SET activo = ? WHERE id = ? AND empresa_id = ?", [active, id, empresaId]);
  return findById(id, empresaId);
}

// Usado por "cambiar mi contrasena" (forzado en el primer login o
// voluntario) y por "restablecer por token" -- en ambos casos el propio
// usuario acaba de fijar una contrasena que el ya conoce, asi que
// debe_cambiar_password se apaga.
async function setPassword(id, passwordHash) {
  await db.run(
    "UPDATE usuarios SET password_hash = ?, debe_cambiar_password = FALSE WHERE id = ?",
    [passwordHash, id]
  );
  return findById(id);
}

async function findPermissionsByUserId(userId) {
  const permissions = await db.all(
    `
      SELECT DISTINCT p.codigo
      FROM usuarios u
      INNER JOIN roles r ON r.id = u.role_id
      INNER JOIN roles_permisos rp ON rp.role_id = r.id
      INNER JOIN permisos p ON p.id = rp.permiso_id
      WHERE u.id = ?
        AND u.activo = TRUE
        AND r.activo = TRUE
      ORDER BY p.codigo
    `,
    [userId]
  );

  return permissions.map((permission) => permission.codigo);
}

async function findByPermission(permissionCode, empresaId) {
  return db.all(
    `
      SELECT DISTINCT u.id, u.nombre, u.email, r.nombre AS rol
      FROM usuarios u
      INNER JOIN roles r ON r.id = u.role_id
      INNER JOIN roles_permisos rp ON rp.role_id = r.id
      INNER JOIN permisos p ON p.id = rp.permiso_id
      WHERE p.codigo = ?
        AND u.activo = TRUE
        AND r.activo = TRUE
        AND u.empresa_id = ?
    `,
    [permissionCode, empresaId]
  );
}

// Usuarios activos de la empresa con un rol puntual (por nombre). Se usa
// para las alertas de seguridad, que van SOLO a Administradores y no a
// quien tenga cierto permiso (ver alertas-acceso.service.js). role_nombre es
// el nombre vigente en la tabla roles; u.rol es la columna heredada.
async function findActivosPorRol(rolNombre, empresaId) {
  return db.all(
    `
      SELECT u.id, u.nombre, u.email, COALESCE(r.nombre, u.rol) AS rol
      FROM usuarios u
      LEFT JOIN roles r ON r.id = u.role_id
      WHERE u.activo = TRUE
        AND u.empresa_id = ?
        AND COALESCE(r.nombre, u.rol) = ?
    `,
    [empresaId, rolNombre]
  );
}

module.exports = {
  findActivosPorRol,
  findByEmail,
  findById,
  findAll,
  findAllActivosSimplificado,
  create,
  update,
  setActive,
  setPassword,
  findPermissionsByUserId,
  findByPermission
};
