// Catálogo central del Centro de Notificaciones. Única fuente de verdad para
// categorías, prioridades y tipos: agregar un tipo nuevo solo requiere una
// entrada en TIPOS (categoría + prioridad + título por defecto), sin tocar
// el resto del sistema (repository, service, jobs, frontend).

const CATEGORIAS = {
  mantenimiento: { label: "Mantenimientos", icono: "🔧" },
  documentacion: { label: "Documentación", icono: "📄" },
  incidente: { label: "Incidentes", icono: "🚨" },
  usuario: { label: "Usuarios", icono: "👤" },
  sistema: { label: "Sistema", icono: "⚙️" },
  inventario: { label: "Inventario", icono: "📦" },
  inspeccion: { label: "Inspecciones", icono: "🔍" },
  entrega: { label: "Actas de vehículo", icono: "🤝" },
  seguridad: { label: "Seguridad", icono: "🔐" }
};

// orden: menor = mayor urgencia. Las críticas siempre se muestran primero.
const PRIORIDADES = {
  critica: { label: "Crítica", icono: "🔴", orden: 0 },
  alta: { label: "Alta", icono: "🟠", orden: 1 },
  media: { label: "Media", icono: "🟡", orden: 2 },
  informativa: { label: "Informativa", icono: "🔵", orden: 3 }
};

// Compatibilidad con notificaciones creadas antes del rediseño (prioridad "baja").
const PRIORIDAD_LEGACY_ALIAS = { baja: "informativa" };

const TIPOS = {
  mantenimiento_proximo: { categoria: "mantenimiento", prioridad: "media", titulo: "Mantenimiento próximo" },
  cambio_aceite_proximo: { categoria: "mantenimiento", prioridad: "media", titulo: "Cambio de aceite próximo" },
  cambio_aceite_registrado: { categoria: "mantenimiento", prioridad: "alta", titulo: "Cambio de aceite registrado" },
  soat_proximo: { categoria: "documentacion", prioridad: "alta", titulo: "SOAT próximo a vencer" },
  soat_vencido: { categoria: "documentacion", prioridad: "critica", titulo: "SOAT vencido" },
  tecnomecanica_proxima: { categoria: "documentacion", prioridad: "alta", titulo: "RTM próxima a vencer" },
  tecnomecanica_vencida: { categoria: "documentacion", prioridad: "critica", titulo: "RTM vencida" },
  seguro_proximo: { categoria: "documentacion", prioridad: "alta", titulo: "Póliza Seguro próxima a vencer" },
  seguro_vencido: { categoria: "documentacion", prioridad: "critica", titulo: "Póliza Seguro vencida" },
  documento_proximo: { categoria: "documentacion", prioridad: "alta", titulo: "Documento próximo a vencer" },
  documento_vencido: { categoria: "documentacion", prioridad: "critica", titulo: "Documento vencido" },
  vehiculo_fuera_servicio: { categoria: "incidente", prioridad: "media", titulo: "Vehículo fuera de servicio" },
  vehiculo_en_mantenimiento: { categoria: "incidente", prioridad: "media", titulo: "Vehículo ingresó a mantenimiento" },
  vehiculo_disponible: { categoria: "incidente", prioridad: "informativa", titulo: "Vehículo disponible nuevamente" },
  usuario_creado: { categoria: "usuario", prioridad: "informativa", titulo: "Nuevo usuario creado" },
  permisos_actualizados: { categoria: "usuario", prioridad: "media", titulo: "Cambio de permisos" },
  aprobacion_requerida: { categoria: "mantenimiento", prioridad: "media", titulo: "Aprobación requerida" },
  mantenimiento_aprobado: { categoria: "mantenimiento", prioridad: "informativa", titulo: "Mantenimiento aprobado" },
  mantenimiento_rechazado: { categoria: "mantenimiento", prioridad: "media", titulo: "Mantenimiento rechazado" },
  kilometraje_incoherente: { categoria: "incidente", prioridad: "media", titulo: "Kilometraje incoherente" },
  stock_minimo_alcanzado: { categoria: "inventario", prioridad: "media", titulo: "Stock mínimo alcanzado" },
  stock_agotado: { categoria: "inventario", prioridad: "media", titulo: "Repuesto agotado" },
  repuesto_inactivo_configurado: { categoria: "inventario", prioridad: "media", titulo: "Repuesto inactivo configurado" },
  simit_multa_detectada: { categoria: "incidente", prioridad: "alta", titulo: "Nuevo comparendo detectado en SIMIT" },
  simit_estado_cambiado: { categoria: "incidente", prioridad: "media", titulo: "Cambio de estado en SIMIT" },
  simit_consulta_fallo: { categoria: "sistema", prioridad: "media", titulo: "Consulta SIMIT fallida" },
  // Copias de seguridad (ver respaldos.service.js): solo las automaticas, y
  // solo a quienes tienen logs.view (Administrador).
  respaldo_fallido: { categoria: "sistema", prioridad: "alta", titulo: "Copia de seguridad fallida" },
  prueba_restauracion_fallida: { categoria: "sistema", prioridad: "alta", titulo: "Prueba de restauración fallida" },
  // La prioridad real se calcula segun la severidad de lo encontrado (ver
  // evaluarNotificacionInspeccion); "media" es solo el valor por defecto.
  inspeccion_con_hallazgos: { categoria: "inspeccion", prioridad: "media", titulo: "Inspección con hallazgos" },
  entrega_recibida_registrada: { categoria: "entrega", prioridad: "media", titulo: "Acta de vehículo registrada" },
  novedad_respondida: { categoria: "incidente", prioridad: "media", titulo: "Respuesta a tu novedad" },
  // Alertas de seguridad del inicio de sesion (ver alertas-acceso.service.js).
  // Solo llegan a usuarios con rol Administrador.
  acceso_fuera_pais: { categoria: "seguridad", prioridad: "alta", titulo: "Inicio de sesión desde fuera de Colombia" },
  intentos_fallidos_login: { categoria: "seguridad", prioridad: "alta", titulo: "Varios intentos fallidos de inicio de sesión" }
};

// Umbrales (en días) para generar recordatorios automáticos de vencimiento.
// Configurable: agregar/quitar un umbral aquí cambia el comportamiento de los
// jobs sin tocar su lógica.
const RECORDATORIO_UMBRALES_DIAS = [30, 15, 7, 3, 1];

// Roles que NO reciben avisos por canales externos (correo y WhatsApp). Los
// Conductores tienen permisos de lectura sobre documentos, mantenimientos y
// actas para poder consultar los suyos en la app, y eso los volvia
// destinatarios de cada vencimiento de SOAT o mantenimiento proximo de TODA
// la flota. Ademas su interfaz no tiene campana de notificaciones (ver
// sidebar.js), asi que el aviso in-app tampoco les aporta: el registro se
// sigue guardando para la auditoria del panel de administracion, pero no se
// les manda nada al correo ni al celular.
const ROLES_SIN_CANALES_EXTERNOS = ["Conductor"];

// Los canales resuelven el rol igual que auth.service.js (role_nombre es el
// nombre vigente de la tabla roles; u.rol es la columna heredada).
function recibeCanalesExternos(usuario) {
  const rol = usuario?.role_nombre || usuario?.rol;
  return !ROLES_SIN_CANALES_EXTERNOS.includes(rol);
}

function normalizarPrioridad(prioridad) {
  return PRIORIDAD_LEGACY_ALIAS[prioridad] || prioridad || "media";
}

function tipoConfig(tipo) {
  return TIPOS[tipo] || { categoria: "sistema", prioridad: "media", titulo: tipo };
}

function ordenPrioridad(prioridad) {
  const normalizada = normalizarPrioridad(prioridad);
  return PRIORIDADES[normalizada]?.orden ?? PRIORIDADES.media.orden;
}

module.exports = {
  CATEGORIAS,
  PRIORIDADES,
  TIPOS,
  RECORDATORIO_UMBRALES_DIAS,
  ROLES_SIN_CANALES_EXTERNOS,
  recibeCanalesExternos,
  normalizarPrioridad,
  tipoConfig,
  ordenPrioridad
};
