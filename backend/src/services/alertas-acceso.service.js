const usuariosRepository = require("../repositories/usuarios.repository");
const logsAccesoRepository = require("../repositories/logs-acceso.repository");
const notificacionesService = require("./notificaciones.service");

// Alertas de seguridad del inicio de sesion. Van SOLO a los usuarios con rol
// Administrador de la empresa de la cuenta (no a quien tenga un permiso, a
// diferencia del resto de notificaciones): son avisos para quien responde
// por la seguridad de la cuenta de la empresa. Prioridad alta, asi que
// tambien salen por correo/WhatsApp si estan configurados.
//
// 1) Inicio de sesion EXITOSO desde fuera de Colombia: todos los usuarios
//    estan en Colombia, asi que es la senal clara de una contrasena robada o
//    de alguien usando una VPN. Una sola alerta por usuario y pais cada 24 h
//    (si alguien viaja no llega una por cada vez que abre la app).
// 2) Varios intentos con contrasena incorrecta sobre la MISMA cuenta en poco
//    tiempo: alguien intentando adivinarla. Avisa una vez al llegar al umbral,
//    no en cada intento. Los intentos con correos que no existen no se
//    alertan: no hay cuenta en riesgo ni empresa a la cual avisar.

const ROL_DESTINATARIO = "Administrador";
const PAIS_LOCAL = "CO";
const HORAS_SIN_REPETIR_PAIS = 24;
const UMBRAL_FALLIDOS = 5;
const VENTANA_FALLIDOS_MINUTOS = 15;

const fechaHora = () =>
  new Date().toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" });

async function avisarAdministradores(empresaId, payload) {
  const administradores = await usuariosRepository.findActivosPorRol(ROL_DESTINATARIO, empresaId);
  await Promise.all(
    administradores.map((admin) => notificacionesService.notificar({ ...payload, usuario_id: admin.id, empresa_id: empresaId }))
  );
}

function payloadBase(acceso) {
  return {
    referencia_tipo: "usuario",
    referencia_id: acceso.usuario_id,
    accion: { tipo: "ver_accesos", payload: { email: acceso.email_intentado } }
  };
}

function cuenta(acceso) {
  return acceso.usuario_nombre ? `${acceso.usuario_nombre} (${acceso.email_intentado})` : acceso.email_intentado;
}

async function evaluarAcceso(acceso) {
  if (!acceso?.usuario_id || !acceso.empresa_id) return;

  if (acceso.resultado === "exitoso" && acceso.pais_codigo && acceso.pais_codigo !== PAIS_LOCAL) {
    const recientes = await logsAccesoRepository.contarExitososDesdePais(
      acceso.usuario_id, acceso.pais_codigo, HORAS_SIN_REPETIR_PAIS
    );
    // 1 = el que se acaba de registrar; mas de 1 = ya se aviso hace poco.
    if (recientes > 1) return;

    await avisarAdministradores(acceso.empresa_id, {
      tipo: "acceso_fuera_pais",
      mensaje:
        `${fechaHora()}: ${cuenta(acceso)} inició sesión desde ${acceso.pais || acceso.pais_codigo} ` +
        `(IP ${acceso.ip}). Si no estaba de viaje, cámbiale la contraseña y revisa sus accesos.`,
      ...payloadBase(acceso)
    });
    return;
  }

  if (acceso.resultado === "credenciales_invalidas") {
    const fallidos = await logsAccesoRepository.contarFallidosRecientes(acceso.usuario_id, VENTANA_FALLIDOS_MINUTOS);
    // Exactamente en el umbral: una alerta por racha, no una por intento.
    if (fallidos !== UMBRAL_FALLIDOS) return;

    const desde = acceso.pais && acceso.pais_codigo !== PAIS_LOCAL ? `, en ${acceso.pais}` : "";
    await avisarAdministradores(acceso.empresa_id, {
      tipo: "intentos_fallidos_login",
      mensaje:
        `Hubo ${fallidos} intentos con contraseña incorrecta en la cuenta de ${cuenta(acceso)} ` +
        `en los últimos ${VENTANA_FALLIDOS_MINUTOS} minutos (el último desde la IP ${acceso.ip}${desde}). ` +
        "Si no fue esa persona, alguien podría estar intentando adivinar la contraseña.",
      ...payloadBase(acceso)
    });
  }
}

module.exports = { evaluarAcceso, UMBRAL_FALLIDOS, VENTANA_FALLIDOS_MINUTOS };
