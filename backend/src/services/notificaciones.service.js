const HttpError = require("../errors/http-error");
const notificacionesRepository = require("../repositories/notificaciones.repository");
const usuariosRepository = require("../repositories/usuarios.repository");
const simitComparendosRepository = require("../repositories/simit-comparendos.repository");
const mantenimientosRepository = require("../repositories/mantenimientos.repository");
const vehiculoDisponibilidadService = require("./vehiculo-disponibilidad.service");
const notificacionComentariosRepository = require("../repositories/notificacion-comentarios.repository");
const novedadesRepository = require("../repositories/novedades.repository");
const vehiculosRepository = require("../repositories/vehiculos.repository");
const notifConfig = require("../config/notificaciones.config");
const { esCriticoInspeccion } = require("../config/hallazgos.config");
const emailChannel = require("./notificaciones-email.channel");
const whatsappChannel = require("./notificaciones-whatsapp.channel");
const { aAdjuntos, serializarAdjuntos } = require("../utils/adjuntos");

const APPROVAL_PERMISSION = "maintenance.approve";

const TIPOS_MANTENIMIENTO_LABEL = {
  revision: "Revision general",
  preventivo: "Mantenimiento preventivo",
  correctivo: "Mantenimiento correctivo",
  cambio_aceite: "Cambio de aceite",
  frenos: "Frenos",
  llantas: "Llantas",
  otro: "Otro"
};

// Agrupar cuando hay al menos este numero de notificaciones sin leer del mismo tipo.
const GRUPO_MINIMO = 3;

function formatCurrency(value) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0
  }).format(Number(value || 0));
}

function tipoMantenimientoLabel(tipo) {
  return TIPOS_MANTENIMIENTO_LABEL[tipo] || tipo;
}

/**
 * Canales de entrega. Hoy solo existe el canal "app" (persistencia en BD, ya
 * ocurrida antes de llegar aqui). Agregar un canal nuevo (email, WhatsApp,
 * push, SMS, Teams, Slack) es implementar una funcion mas en este arreglo
 * -- ninguna otra parte del sistema necesita cambiar.
 */
const CHANNELS = [
  function appChannel() {
    // La notificacion ya quedo persistida en la base de datos: es el canal
    // por defecto y siempre esta activo.
  },
  emailChannel,
  whatsappChannel
  // Proximo canal externo (Slack, Teams...): una funcion mas en este
  // arreglo, siguiendo el mismo patron que emailChannel/whatsappChannel.
];

function dispatchChannels(notificacion) {
  CHANNELS.forEach((channel) => {
    try {
      channel(notificacion);
    } catch (error) {
      console.error("Error despachando canal de notificacion:", error.message);
    }
  });
}

/**
 * Punto de entrada unico para crear una notificacion. Resuelve categoria,
 * prioridad y titulo por defecto desde el catalogo central (notificaciones.config.js)
 * si no se especifican explicitamente, y serializa la accion rapida asociada.
 */
async function notificar({
  usuario_id,
  tipo,
  mensaje,
  titulo,
  categoria,
  prioridad,
  vehiculo_id,
  referencia_tipo,
  referencia_id,
  accion,
  empresa_id
}) {
  const defaults = notifConfig.tipoConfig(tipo);

  const notificacion = await notificacionesRepository.create({
    usuario_id,
    tipo,
    categoria: categoria || defaults.categoria,
    prioridad: prioridad || defaults.prioridad,
    titulo: titulo || defaults.titulo,
    mensaje,
    vehiculo_id: vehiculo_id ?? null,
    accion_tipo: accion?.tipo || null,
    accion_payload: accion?.payload ? JSON.stringify(accion.payload) : null,
    referencia_tipo,
    referencia_id,
    empresa_id
  });

  dispatchChannels(notificacion);

  return notificacion;
}

// SuperAdministrador es la cuenta tecnica sembrada desde el .env, no una
// persona que vaya a actuar sobre la alerta -- y como su rol deriva de
// PERMISSIONS.map(...), tiene TODOS los permisos, asi que calzaba en cada
// llamada a notificarUsuariosConPermiso y recibia por correo/WhatsApp todas
// las alertas de todas las empresas a las que pertenece. Queda excluida del
// reparto automatico; las notificaciones dirigidas a un usuario concreto
// (notificar con usuario_id explicito) no pasan por aqui y no se ven afectadas.
// Conductor B tiene maintenance.view/vehicles.view solo para poder ver esas
// secciones DENTRO de la ficha de su propio montacargas (ver sidebar.js) --
// sin esta exclusion, los jobs de "mantenimiento proximo"/"cambio de aceite
// proximo" (que reparten por permiso maintenance.view) lo bombardeaban con
// avisos de TODA la flota. Lo unico que debe llegarle es la notificacion
// directa de respuesta a su propia novedad (ver comentarNotificacion), que
// no pasa por aqui.
const ROLES_SIN_NOTIFICACION_AUTOMATICA = ["SuperAdministrador", "Conductor B"];

async function notificarUsuariosConPermiso(permissionCode, payload, empresaId) {
  const usuarios = await usuariosRepository.findByPermission(permissionCode, empresaId);
  const destinatarios = usuarios.filter((usuario) => !ROLES_SIN_NOTIFICACION_AUTOMATICA.includes(usuario.rol));

  return Promise.all(
    destinatarios.map((usuario) => notificar({ ...payload, usuario_id: usuario.id, empresa_id: empresaId }))
  );
}

// Se dispara cuando un Conductor guarda la inspeccion preventiva de un viaje
// (paso 3 del wizard) y queda con items sin revisar y/o marcados "mal"/"no
// tiene": Administrador y Operador necesitan saber que el vehiculo salio a
// ruta con hallazgos pendientes. No aplica a inspecciones que registren
// Administrador/Operador por su cuenta (no estan "iniciando un viaje").
async function evaluarNotificacionInspeccion({ inspeccion, vehiculo, currentUser, totalItemsFaltantes, totalItemsMal, itemsMal }) {
  if (currentUser?.rol !== "Conductor") return;
  if (totalItemsFaltantes <= 0 && totalItemsMal <= 0) return;

  // Prioridad segun lo que se encontro, no siempre "alta": casi todas las
  // inspecciones traen algo (una linterna, el botiquin incompleto), y si
  // todas llegaban como "Alta" la etiqueta dejaba de significar algo y la
  // gente dejaba de leerlas. Criterio de severidad compartido con el
  // "Resumen del dia" (config/hallazgos.config.js):
  //   alta        -> algun item critico en mal estado (llantas, luces, liquidos)
  //   media       -> solo items de atencion en mal estado (kit, extintor, botiquin)
  //   informativa -> nada en mal estado, solo items sin revisar
  const criticos = (itemsMal || []).filter(esCriticoInspeccion);
  const otros = (itemsMal || []).filter((item) => !esCriticoInspeccion(item));
  const prioridad = criticos.length ? "alta" : totalItemsMal > 0 ? "media" : "informativa";
  const titulo = criticos.length
    ? "Inspección con hallazgos críticos"
    : totalItemsMal > 0
      ? "Inspección con hallazgos"
      : "Inspección incompleta";

  const etiquetas = (lista) => lista.map((item) => item.item_label).filter(Boolean).join(", ");
  const partes = [];
  if (criticos.length) partes.push(`${criticos.length} hallazgo${criticos.length === 1 ? "" : "s"} crítico${criticos.length === 1 ? "" : "s"} (${etiquetas(criticos)})`);
  if (otros.length) partes.push(`${otros.length} ítem${otros.length === 1 ? "" : "s"} en mal estado (${etiquetas(otros)})`);
  // Si itemsMal no trae el detalle, al menos el total.
  if (!criticos.length && !otros.length && totalItemsMal > 0) partes.push(`${totalItemsMal} ítem${totalItemsMal === 1 ? "" : "s"} en mal estado`);
  if (totalItemsFaltantes > 0) partes.push(`${totalItemsFaltantes} ítem${totalItemsFaltantes === 1 ? "" : "s"} sin revisar`);

  // El payload de la accion "ver_vehiculo" viaja como el resto (para el CTA
  // y el enlace de la app), pero aqui se aprovecha para cargar tambien el
  // detalle que el canal de email necesita (items malos, ubicacion, fecha)
  // sin tener que volver a consultar la BD desde notificaciones-email.channel.js.
  // Permiso dedicado y no "vehicles.edit" (que era lo que se usaba antes):
  // quien debe enterarse de un hallazgo no es necesariamente quien puede
  // editar la ficha del vehiculo, y atar las dos cosas dejaba fuera a los
  // Operadores en instalaciones donde se configuraron los permisos del rol a
  // mano. Mismo criterio que documents.alertas_vencimiento.
  await notificarUsuariosConPermiso("inspections.alertas_hallazgos", {
    tipo: "inspeccion_con_hallazgos",
    prioridad,
    titulo,
    mensaje: `El conductor ${currentUser.nombre} inició un viaje con el vehículo ${vehiculo.placa} y la inspección preventiva quedó con ${partes.join(" y ")}.`,
    vehiculo_id: vehiculo.id,
    referencia_tipo: "inspeccion",
    referencia_id: inspeccion.id,
    accion: {
      tipo: "ver_vehiculo",
      payload: {
        vehiculo_id: vehiculo.id,
        detalle_inspeccion: {
          conductor_nombre: currentUser.nombre,
          vehiculo_placa: vehiculo.placa,
          fecha: inspeccion.fecha,
          latitud: inspeccion.latitud,
          longitud: inspeccion.longitud,
          items_mal: (itemsMal || []).map((item) => ({
            label: item.item_label,
            comentario: item.comentario,
            foto_url: item.foto_url,
            fotos: (item.fotos || []).map((foto) => ({ url: foto.url }))
          }))
        }
      }
    }
  }, vehiculo.empresa_id);
}

async function evaluarNotificacionesMantenimiento({ mantenimiento, vehiculo, requiereAprobacion }) {
  const vehiculoLabel = `${vehiculo.marca} ${vehiculo.modelo} (${vehiculo.placa})`;
  const tareas = [];

  // Cambio de aceite tambien queda "pendiente" (ver
  // TIPOS_QUE_REQUIEREN_APROBACION en mantenimientos.service.js) pero no se
  // aprueba con el boton Aprobar/Rechazar de esta notificacion -- se aprueba
  // solo, sin intervencion manual, al subir el documento de salida de
  // inventario y ver/imprimir la etiqueta (ver confirmarCambioAceite).
  if (requiereAprobacion && mantenimiento.tipo !== "cambio_aceite") {
    tareas.push(
      notificarUsuariosConPermiso(APPROVAL_PERMISSION, {
        tipo: "aprobacion_requerida",
        mensaje: `El vehiculo ${vehiculo.placa} requiere aprobacion para ${tipoMantenimientoLabel(mantenimiento.tipo)} por un valor de ${formatCurrency(mantenimiento.valor)}.`,
        vehiculo_id: vehiculo.id,
        referencia_tipo: "mantenimiento",
        referencia_id: mantenimiento.id,
        accion: { tipo: "ver_mantenimiento", payload: { mantenimiento_id: mantenimiento.id } }
      }, vehiculo.empresa_id)
    );
  }

  // Antes esto solo miraba "vehiculo_varado" (el checkbox), asi que un
  // cambio de aceite -- que tambien bloquea el vehiculo para asignacion de
  // rutas por estar en TIPOS_QUE_REQUIEREN_APROBACION, igual que
  // correctivo/valor alto -- nunca disparaba este aviso. Se usa
  // requiereAprobacion (la misma condicion que de verdad deja el vehiculo
  // "en reparacion", ver vehiculo-disponibilidad.service.js) para cubrir
  // todos los casos en los que el vehiculo efectivamente queda bloqueado, no
  // solo cuando se marca el checkbox.
  //
  // Destinatario: asignaciones.view (Administrador/Operador/Lider, quienes
  // asignan rutas) en vez de APPROVAL_PERMISSION -- este aviso es sobre
  // disponibilidad del vehiculo, no sobre la aprobacion del mantenimiento en
  // si (esa es la notificacion de arriba), asi que le llega a quien
  // necesita saber que el vehiculo ya no se puede asignar.
  if (requiereAprobacion) {
    tareas.push(
      notificarUsuariosConPermiso("asignaciones.view", {
        tipo: "vehiculo_en_mantenimiento",
        mensaje: `El vehiculo ${vehiculoLabel} ha entrado a mantenimiento ${tipoMantenimientoLabel(mantenimiento.tipo)} y no esta disponible para asignacion de rutas.`,
        vehiculo_id: vehiculo.id,
        referencia_tipo: "mantenimiento",
        referencia_id: mantenimiento.id,
        accion: { tipo: "ver_vehiculo", payload: { vehiculo_id: vehiculo.id } }
      }, vehiculo.empresa_id)
    );
  }

  // Aviso dedicado (no el generico "vehiculo_en_mantenimiento" de abajo, que
  // es sobre disponibilidad): prioridad "alta" para que llegue por email por
  // defecto (ver EMAIL_ALERT_PRIORIDAD_MINIMA), a quien tenga el permiso
  // dedicado maintenance.alertas_cambio_aceite -- no todo el que ve
  // mantenimientos necesita un correo por cada cambio de aceite registrado.
  if (mantenimiento.tipo === "cambio_aceite") {
    const proximoCambio = mantenimiento.proximo_cambio_km
      ? `${Number(mantenimiento.proximo_cambio_km).toLocaleString("es-CO")} km`
      : mantenimiento.proximo_cambio_fecha
        ? new Date(mantenimiento.proximo_cambio_fecha).toLocaleDateString("es-CO")
        : null;

    tareas.push(
      notificarUsuariosConPermiso("maintenance.alertas_cambio_aceite", {
        tipo: "cambio_aceite_registrado",
        mensaje: `Se registró un cambio de aceite para el vehículo ${vehiculoLabel} a los ${Number(mantenimiento.kilometraje || 0).toLocaleString("es-CO")} km.${proximoCambio ? ` Próximo cambio: ${proximoCambio}.` : ""}`,
        vehiculo_id: vehiculo.id,
        referencia_tipo: "mantenimiento",
        referencia_id: mantenimiento.id,
        accion: { tipo: "ver_mantenimiento", payload: { mantenimiento_id: mantenimiento.id } }
      }, vehiculo.empresa_id)
    );
  }

  await Promise.all(tareas);
}

async function notificarIncoherenciaKilometraje({ vehiculo, kilometrajeIntentado }) {
  const kilometrajeActual = Number(vehiculo.kilometraje_actual || 0);

  try {
    await notificarUsuariosConPermiso(APPROVAL_PERMISSION, {
      tipo: "kilometraje_incoherente",
      mensaje: `¡Atencion! Se intento registrar un kilometraje de ${Number(kilometrajeIntentado).toLocaleString("es-CO")} km en el vehiculo ${vehiculo.marca} ${vehiculo.modelo} (${vehiculo.placa}), cuando el ultimo registro fue de ${kilometrajeActual.toLocaleString("es-CO")} km.`,
      vehiculo_id: vehiculo.id,
      referencia_tipo: "vehiculo",
      referencia_id: vehiculo.id,
      accion: { tipo: "ver_vehiculo", payload: { vehiculo_id: vehiculo.id } }
    }, vehiculo.empresa_id);
  } catch (error) {
    console.error("No fue posible generar la notificacion de incoherencia de kilometraje:", error.message);
  }
}

async function notificarCambioEstadoVehiculo({ vehiculo, estadoAnterior, estadoNuevo }) {
  if (estadoAnterior === estadoNuevo) return;

  const vehiculoLabel = `${vehiculo.marca} ${vehiculo.modelo} (${vehiculo.placa})`;

  if (estadoNuevo === "fuera_servicio") {
    await notificarUsuariosConPermiso(APPROVAL_PERMISSION, {
      tipo: "vehiculo_fuera_servicio",
      mensaje: `El vehiculo ${vehiculoLabel} fue marcado como fuera de servicio.`,
      vehiculo_id: vehiculo.id,
      referencia_tipo: "vehiculo",
      referencia_id: vehiculo.id,
      accion: { tipo: "ver_vehiculo", payload: { vehiculo_id: vehiculo.id } }
    }, vehiculo.empresa_id);
    return;
  }

  if (estadoAnterior === "fuera_servicio" && estadoNuevo === "activo") {
    await notificarUsuariosConPermiso(APPROVAL_PERMISSION, {
      tipo: "vehiculo_disponible",
      mensaje: `El vehiculo ${vehiculoLabel} volvio a estar disponible.`,
      vehiculo_id: vehiculo.id,
      referencia_tipo: "vehiculo",
      referencia_id: vehiculo.id,
      accion: { tipo: "ver_vehiculo", payload: { vehiculo_id: vehiculo.id } }
    }, vehiculo.empresa_id);
  }
}

async function notificarUsuarioCreado(usuario) {
  await notificarUsuariosConPermiso("users.manage", {
    tipo: "usuario_creado",
    mensaje: `Se creo el usuario ${usuario.nombre} (${usuario.email}) con el rol ${usuario.rol}.`,
    referencia_tipo: "usuario",
    referencia_id: usuario.id,
    accion: { tipo: "ver_usuario", payload: { usuario_id: usuario.id } }
  }, usuario.empresa_id);
}

async function notificarPermisosActualizados(usuario) {
  await notificarUsuariosConPermiso("users.manage", {
    tipo: "permisos_actualizados",
    mensaje: `El usuario ${usuario.nombre} (${usuario.email}) ahora tiene el rol ${usuario.rol}.`,
    referencia_tipo: "usuario",
    referencia_id: usuario.id,
    accion: { tipo: "ver_usuario", payload: { usuario_id: usuario.id } }
  }, usuario.empresa_id);
}

function enrichNotificacion(row) {
  const defaults = notifConfig.tipoConfig(row.tipo);
  const prioridad = notifConfig.normalizarPrioridad(row.prioridad) || defaults.prioridad;

  let accionPayload = null;
  if (row.accion_payload) {
    try {
      accionPayload = JSON.parse(row.accion_payload);
    } catch (error) {
      accionPayload = null;
    }
  }

  return {
    ...row,
    titulo: row.titulo || defaults.titulo,
    categoria: row.categoria || defaults.categoria,
    prioridad,
    leido: row.estado !== "no_leida",
    vehiculo: row.vehiculo_id
      ? { id: row.vehiculo_id, placa: row.vehiculo_placa, marca: row.vehiculo_marca, modelo: row.vehiculo_modelo }
      : null,
    accion: row.accion_tipo ? { tipo: row.accion_tipo, payload: accionPayload } : null
  };
}

/**
 * Agrupa notificaciones sin leer del mismo tipo cuando hay 3 o mas (ej. "3
 * vehiculos tienen el SOAT proximo a vencer"). La agrupacion es puramente de
 * presentacion: no crea ninguna entidad nueva en BD, solo reorganiza la
 * respuesta. Cada grupo conserva el detalle original expandible.
 */
function agruparNotificaciones(items) {
  const porTipo = new Map();

  items.forEach((item) => {
    if (item.estado !== "no_leida") return;
    if (!porTipo.has(item.tipo)) porTipo.set(item.tipo, []);
    porTipo.get(item.tipo).push(item);
  });

  const idsAgrupados = new Set();
  const grupos = [];

  porTipo.forEach((grupo, tipo) => {
    if (grupo.length < GRUPO_MINIMO) return;

    grupo.forEach((item) => idsAgrupados.add(item.id));

    const defaults = notifConfig.tipoConfig(tipo);
    const prioridadMasAlta = grupo.reduce(
      (masAlta, item) => (notifConfig.ordenPrioridad(item.prioridad) < notifConfig.ordenPrioridad(masAlta) ? item.prioridad : masAlta),
      grupo[0].prioridad
    );

    grupos.push({
      id: `grupo-${tipo}`,
      agrupado: true,
      tipo,
      categoria: defaults.categoria,
      prioridad: prioridadMasAlta,
      titulo: `${grupo.length} notificaciones: ${defaults.titulo.toLowerCase()}`,
      mensaje: `Hay ${grupo.length} notificaciones de "${defaults.titulo.toLowerCase()}". Expande para ver el detalle.`,
      estado: "no_leida",
      fecha_creacion: grupo[0].fecha_creacion,
      items: grupo
    });
  });

  const individuales = items.filter((item) => !idsAgrupados.has(item.id));
  const resultado = [...grupos, ...individuales];

  return resultado.sort((a, b) => {
    const prioridadDiff = notifConfig.ordenPrioridad(a.prioridad) - notifConfig.ordenPrioridad(b.prioridad);
    if (prioridadDiff !== 0) return prioridadDiff;
    return new Date(b.fecha_creacion) - new Date(a.fecha_creacion);
  });
}

async function listNotificaciones(usuarioId, empresaId, filters = {}) {
  const rows = await notificacionesRepository.findByUsuario(usuarioId, empresaId, filters);
  const items = rows.map(enrichNotificacion);

  if (filters.agrupar === false) {
    return items.sort((a, b) => {
      const prioridadDiff = notifConfig.ordenPrioridad(a.prioridad) - notifConfig.ordenPrioridad(b.prioridad);
      if (prioridadDiff !== 0) return prioridadDiff;
      return new Date(b.fecha_creacion) - new Date(a.fecha_creacion);
    });
  }

  return agruparNotificaciones(items);
}

async function contarPendientes(usuarioId) {
  return notificacionesRepository.countPendientes(usuarioId);
}

async function marcarLeida(id, usuarioId) {
  return notificacionesRepository.markAsRead(id, usuarioId);
}

async function marcarTodasLeidas(usuarioId) {
  return notificacionesRepository.markAllAsRead(usuarioId);
}

async function archivarNotificacion(id, usuarioId) {
  return notificacionesRepository.archive(id, usuarioId);
}

async function eliminarNotificacion(id, usuarioId) {
  const resultado = await notificacionesRepository.remove(id, usuarioId);
  // remove() esta scopeado por usuario_id ademas de id -- si no borro nada,
  // el id no existe o no pertenece a este usuario. Antes esto quedaba en
  // silencio (el endpoint respondia "ok:true" igual), asi que un borrado
  // que no borro nada se veia identico a uno exitoso en el frontend. Ahora
  // se hace visible con un error en vez de reportar exito de mentiras.
  if (!resultado.changes) {
    throw new HttpError(404, "La notificación ya no existe o no te pertenece");
  }
}

async function eliminarLeidas(usuarioId, empresaId, filters = {}) {
  return notificacionesRepository.removeLeidas(usuarioId, empresaId, filters);
}

async function eliminarTodas(usuarioId, empresaId, filters = {}) {
  return notificacionesRepository.removeTodas(usuarioId, empresaId, filters);
}

// Notificaciones de SIMIT creadas ANTES de que se agregara
// "detalle_comparendos" al accion_payload (ver simit.service.js
// notificarNovedades) no tienen ese detalle guardado -- al reenviarlas se
// verian con el mensaje viejo, sin fecha/descripcion, aunque el codigo del
// canal de WhatsApp ya sepa listarlo. Se completa el detalle al vuelo desde
// simit_comparendos (usando referencia_id = id de la consulta) solo para
// este reenvio, sin modificar la fila original en la base.
async function conDetalleComparendosCompleto(notificacion) {
  if (notificacion.tipo !== "simit_multa_detectada" && notificacion.tipo !== "simit_estado_cambiado") {
    return notificacion;
  }

  let payload = null;
  try {
    payload = notificacion.accion_payload ? JSON.parse(notificacion.accion_payload) : null;
  } catch (error) {
    payload = null;
  }

  // "conductor" se agrego a detalle_comparendos despues de que existieran
  // notificaciones ya guardadas -- si el payload trae items pero SIN esa
  // llave (snapshot viejo), igual hay que refrescar desde la base para traer
  // el conductor vinculado (el mismo dato que ya se ve en Consulta SIMIT).
  const detalleCompleto = payload?.detalle_comparendos?.length && payload.detalle_comparendos.every((item) => "conductor" in item);
  if (detalleCompleto || notificacion.referencia_tipo !== "simit_consulta") {
    return notificacion;
  }

  const comparendos = await simitComparendosRepository.findByConsulta(notificacion.referencia_id, notificacion.empresa_id);
  if (!comparendos.length) return notificacion;

  const detalleComparendos = comparendos.map((item) => ({
    numero_comparendo: item.numero_comparendo,
    fecha_infraccion: item.fecha_infraccion,
    descripcion: item.descripcion,
    valor: item.valor,
    conductor: item.conductor_nombres ? `${item.conductor_nombres} ${item.conductor_apellidos || ""}`.trim() : null
  }));

  return {
    ...notificacion,
    accion_payload: JSON.stringify({ ...payload, vehiculo_id: notificacion.vehiculo_id, detalle_comparendos: detalleComparendos })
  };
}

// Reenvia por WhatsApp una notificacion ya existente (no crea una nueva fila
// ni vuelve a disparar la logica que la origino, ej. una consulta real a
// SIMIT) -- util cuando el mensaje no llego o el usuario lo borro sin
// querer. Se restringe al propio destinatario de la notificacion, igual que
// marcarLeida/archivar/eliminar.
async function reenviarPorWhatsapp(id, currentUser) {
  const notificacion = await notificacionesRepository.findById(id, currentUser.empresa_id);
  if (!notificacion || String(notificacion.usuario_id) !== String(currentUser.id)) {
    throw new HttpError(404, "Notificación no encontrada");
  }

  await whatsappChannel(await conDetalleComparendosCompleto(notificacion));
}

// Nucleo compartido por el flujo de aprobacion via notificaciones y por el
// boton directo "Aprobar" del resumen de mantenimientos (ver
// mantenimientos.routes.js /:id/aprobar|rechazar) -- ambos entran aca
// identificando el mantenimiento por su propio id, no por una notificacion.
// Reevalua disponibilidad SIEMPRE (antes solo se hacia si se aprobaba Y
// vehiculo_varado, lo que dejaba el vehiculo atascado en "reparacion" al
// rechazar un pendiente, o al aprobar uno pendiente por tipo/valor sin ser
// varado).
async function resolverAprobacionMantenimiento(mantenimientoId, currentUser, estadoDestino) {
  const mantenimiento = await mantenimientosRepository.updateEstado(mantenimientoId, estadoDestino, currentUser.empresa_id);
  if (!mantenimiento) {
    throw new HttpError(404, "Mantenimiento no encontrado");
  }

  await vehiculoDisponibilidadService.reevaluarDisponibilidad(mantenimiento.vehiculo_id, currentUser.empresa_id);

  if (mantenimiento.creado_por_usuario_id) {
    const vehiculoLabel = `${mantenimiento.marca} ${mantenimiento.modelo} (${mantenimiento.placa})`;
    const mensaje = estadoDestino === "aprobado"
      ? `El mantenimiento ${tipoMantenimientoLabel(mantenimiento.tipo)} del vehiculo ${mantenimiento.placa} ha sido aprobado y registrado exitosamente.`
      : `El mantenimiento ${tipoMantenimientoLabel(mantenimiento.tipo)} del vehiculo ${vehiculoLabel} fue rechazado. Revisa los detalles con el area administrativa.`;

    await notificar({
      usuario_id: mantenimiento.creado_por_usuario_id,
      tipo: estadoDestino === "aprobado" ? "mantenimiento_aprobado" : "mantenimiento_rechazado",
      mensaje,
      vehiculo_id: mantenimiento.vehiculo_id,
      referencia_tipo: "mantenimiento",
      referencia_id: mantenimiento.id,
      accion: { tipo: "ver_mantenimiento", payload: { mantenimiento_id: mantenimiento.id } },
      empresa_id: currentUser.empresa_id
    });
  }

  return mantenimiento;
}

async function resolverNotificacionAprobacion(notificacionId, currentUser, estadoDestino) {
  const notificacion = await notificacionesRepository.findById(notificacionId, currentUser.empresa_id);
  if (!notificacion) {
    throw new HttpError(404, "Notificación no encontrada");
  }

  if (notificacion.tipo !== "aprobacion_requerida" || notificacion.referencia_tipo !== "mantenimiento") {
    throw new HttpError(400, "La notificación no corresponde a una aprobación de mantenimiento");
  }

  const mantenimiento = await resolverAprobacionMantenimiento(notificacion.referencia_id, currentUser, estadoDestino);
  await notificacionesRepository.markAsRead(notificacionId, currentUser.id);

  return mantenimiento;
}

async function aprobarNotificacion(notificacionId, currentUser) {
  return resolverNotificacionAprobacion(notificacionId, currentUser, "aprobado");
}

async function rechazarNotificacion(notificacionId, currentUser) {
  return resolverNotificacionAprobacion(notificacionId, currentUser, "rechazado");
}

async function aprobarMantenimiento(mantenimientoId, currentUser) {
  return resolverAprobacionMantenimiento(mantenimientoId, currentUser, "aprobado");
}

async function rechazarMantenimiento(mantenimientoId, currentUser) {
  return resolverAprobacionMantenimiento(mantenimientoId, currentUser, "rechazado");
}

// ─────────────────── Comentarios sobre una notificacion ───────────────────
// Se indexan por referencia_tipo/referencia_id (el evento real) y no por el
// id de la fila de notificaciones (la copia personal de cada destinatario):
// asi, si Administrador y Operador recibieron la misma alerta, los dos ven
// el mismo hilo de comentarios en vez de uno cada uno.

async function listarComentarios(referenciaTipo, referenciaId, currentUser) {
  return notificacionComentariosRepository.findByReferencia(referenciaTipo, referenciaId, currentUser.empresa_id);
}

// Avisa al conductor/usuario que registro una novedad cuando alguien le
// responde -- antes esto no generaba ninguna notificacion, asi que Conductor
// B (sin campana con ruido de otras alertas, ver ROLES_SIN_NOTIFICACION_AUTOMATICA
// arriba) no tenia forma de enterarse salvo volviendo a entrar a Novedades a
// revisar. Notificacion directa a un usuario puntual (no por permiso), asi
// que no importa que Conductor B este excluido del reparto automatico. No se
// notifica si el propio creador es quien esta respondiendo (ej. un
// Administrador/Operador que registro y luego comenta su propia novedad).
async function notificarRespuestaNovedad(novedadId, currentUser) {
  const novedad = await novedadesRepository.findById(novedadId, currentUser.empresa_id);
  if (!novedad || !novedad.creado_por_usuario_id) return;
  if (String(novedad.creado_por_usuario_id) === String(currentUser.id)) return;

  const vehiculo = await vehiculosRepository.findById(novedad.vehiculo_id, currentUser.empresa_id);
  const vehiculoLabel = vehiculo?.placa || "tu vehículo";

  await notificar({
    usuario_id: novedad.creado_por_usuario_id,
    tipo: "novedad_respondida",
    mensaje: `${currentUser.nombre || "Alguien"} respondió a la novedad que registraste sobre ${vehiculoLabel}.`,
    vehiculo_id: novedad.vehiculo_id,
    referencia_tipo: "novedad",
    referencia_id: novedadId,
    accion: { tipo: "ver_novedad", payload: { novedad_id: Number(novedadId) } },
    empresa_id: currentUser.empresa_id
  });
}

async function comentarNotificacion(referenciaTipo, referenciaId, payload, files, currentUser) {
  const texto = String(payload.comentario || "").trim();
  if (!texto) {
    throw new HttpError(400, "El comentario no puede estar vacío");
  }

  // Hasta MAX_ADJUNTOS_POR_CAMPO fotos (multer.array en
  // notificaciones.routes.js); foto_url/foto_nombre/foto_mime guardan la primera.
  const fotos = aAdjuntos(files, "notificaciones");

  const comentario = await notificacionComentariosRepository.create({
    referencia_tipo: referenciaTipo,
    referencia_id: referenciaId,
    usuario_id: currentUser?.id ?? null,
    comentario: texto,
    foto_url: fotos[0]?.url || null,
    foto_nombre: fotos[0]?.nombre || null,
    foto_mime: fotos[0]?.mime || null,
    fotos_json: serializarAdjuntos(fotos),
    empresa_id: currentUser.empresa_id
  });

  if (referenciaTipo === "novedad") {
    try {
      await notificarRespuestaNovedad(referenciaId, currentUser);
    } catch (error) {
      console.error("Error notificando respuesta de novedad:", error.message);
    }
  }

  return comentario;
}

module.exports = {
  ROLES_SIN_NOTIFICACION_AUTOMATICA,
  notificar,
  notificarUsuariosConPermiso,
  evaluarNotificacionInspeccion,
  evaluarNotificacionesMantenimiento,
  notificarIncoherenciaKilometraje,
  notificarCambioEstadoVehiculo,
  notificarUsuarioCreado,
  notificarPermisosActualizados,
  listNotificaciones,
  contarPendientes,
  marcarLeida,
  marcarTodasLeidas,
  archivarNotificacion,
  eliminarNotificacion,
  eliminarLeidas,
  eliminarTodas,
  reenviarPorWhatsapp,
  aprobarNotificacion,
  rechazarNotificacion,
  aprobarMantenimiento,
  rechazarMantenimiento,
  listarComentarios,
  comentarNotificacion,
  existsRecentByReferencia: notificacionesRepository.existsRecentByReferencia
};
