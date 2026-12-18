// Catalogo de hallazgos: agrupa los items "mal" de la inspeccion preventiva y
// las respuestas "no" del preoperacional por TIPO, con su severidad. Lo usan
// el "Resumen del dia" (viajes.service.js) y la prioridad de la notificacion
// "Inspeccion con hallazgos" (notificaciones.service.js) -- un solo criterio
// para que la app nunca diga "critico" en un lado y "leve" en el otro.
//
// Un hallazgo es un
// item de la inspeccion preventiva en estado "mal" o una pregunta del
// preoperacional respondida "no" (ver los catalogos en inspecciones.service.js
// y preoperacionales.service.js). Severidad: "critica" = impide operar
// (llantas, luces, liquidos, condicion del conductor); "atencion" = hay que
// resolverlo pero no detiene el vehiculo (kit, equipo, documentacion, etc.).
const GRUPOS_HALLAZGO = {
  llantas: { tipo: "Llantas", corto: "llantas", severidad: "critica" },
  luces: { tipo: "Luces", corto: "luces", severidad: "critica" },
  liquidos: { tipo: "Nivel de líquidos", corto: "líquidos", severidad: "critica" },
  conductor: { tipo: "Condición del conductor", corto: "conductor", severidad: "critica" },
  kit: { tipo: "Kit de herramientas", corto: "kit", severidad: "atencion" },
  extintor: { tipo: "Extintor", corto: "extintor", severidad: "atencion" },
  botiquin: { tipo: "Botiquín", corto: "botiquín", severidad: "atencion" },
  documentacion: { tipo: "Documentación", corto: "documentos", severidad: "atencion" },
  ruta: { tipo: "Conocimiento de la ruta", corto: "ruta", severidad: "atencion" },
  comunicacion: { tipo: "Celular cargado", corto: "celular", severidad: "atencion" },
  limpieza: { tipo: "Limpieza y orden", corto: "limpieza", severidad: "atencion" }
};

const GRUPO_POR_CODIGO_INSPECCION = {
  aceite: "liquidos",
  luces: "luces",
  luces_traseras: "luces",
  extintor: "extintor",
  botiquin: "botiquin"
};

const GRUPO_POR_CODIGO_PREOPERACIONAL = {
  descanso: "conductor",
  libre_sustancias: "conductor",
  estado_salud: "conductor",
  licencia_conduccion: "documentacion",
  cedula: "documentacion",
  soat: "documentacion",
  rtm: "documentacion",
  conoce_ruta: "ruta",
  celular_cargado: "comunicacion",
  limpieza_orden: "limpieza"
};

// Item de un catalogo que ya no existe (o de datos viejos sin codigo): se
// agrupa solo, con su propio texto, en vez de perderse.
function grupoFueraDeCatalogo(fuente, item) {
  const etiqueta = item.item_label || item.item_codigo || "Otro";
  return { clave: `${fuente}:${item.item_codigo || etiqueta}`, tipo: etiqueta, corto: etiqueta.toLowerCase(), severidad: "atencion" };
}

function grupoDeInspeccion(item) {
  const codigo = String(item.item_codigo || "");
  const clave = codigo.startsWith("llanta_")
    ? "llantas"
    : codigo.startsWith("kit_")
      ? "kit"
      : GRUPO_POR_CODIGO_INSPECCION[codigo];
  return clave ? { clave, ...GRUPOS_HALLAZGO[clave] } : grupoFueraDeCatalogo("inspeccion", item);
}

function grupoDePreoperacional(item) {
  const clave = GRUPO_POR_CODIGO_PREOPERACIONAL[String(item.item_codigo || "")];
  return clave ? { clave, ...GRUPOS_HALLAZGO[clave] } : grupoFueraDeCatalogo("preoperacional", item);
}

// Severidad de un item "mal" de la inspeccion preventiva.
function esCriticoInspeccion(item) {
  return grupoDeInspeccion(item).severidad === "critica";
}

// Mismo criterio que esCriticoInspeccion, como condicion SQL sobre
// inspeccion_items (para reclasificar notificaciones ya creadas en init.js).
// Se arma desde el catalogo de arriba, no a mano.
function condicionSqlCriticoInspeccion(columna = "item_codigo") {
  const codigos = Object.entries(GRUPO_POR_CODIGO_INSPECCION)
    .filter(([, grupo]) => GRUPOS_HALLAZGO[grupo].severidad === "critica")
    .map(([codigo]) => `'${codigo}'`);
  const condiciones = [];
  if (GRUPOS_HALLAZGO.llantas.severidad === "critica") condiciones.push(`${columna} LIKE 'llanta\\_%'`);
  if (GRUPOS_HALLAZGO.kit.severidad === "critica") condiciones.push(`${columna} LIKE 'kit\\_%'`);
  if (codigos.length) condiciones.push(`${columna} IN (${codigos.join(", ")})`);
  return condiciones.length ? `(${condiciones.join(" OR ")})` : "FALSE";
}

module.exports = {
  GRUPOS_HALLAZGO,
  grupoDeInspeccion,
  grupoDePreoperacional,
  esCriticoInspeccion,
  condicionSqlCriticoInspeccion
};
