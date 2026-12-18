const path = require("path");
const fs = require("fs");
const fsp = require("fs/promises");
const tls = require("tls");
const zlib = require("zlib");
const { execFile } = require("child_process");
const env = require("../config/env");
const respaldosRepository = require("../repositories/respaldos.repository");
const respaldosService = require("./respaldos.service");

// Registro y metricas > Salud del sistema. Cada bloque trae un "nivel":
//   ok | advertencia | critico | desconocido
// y un "resumen" en una linea para la tarjeta. Los umbrales estan aqui y no
// en la pantalla para que el criterio sea uno solo.

const HORAS_MAX_SIN_COPIA = 26; // diaria + margen por si se corrio tarde
const DIAS_MAX_SIN_PRUEBA = 8; // semanal + margen
const DIAS_CERT_CRITICO = 7;
const DIAS_CERT_ADVERTENCIA = 14;
const PCT_DISCO_CRITICO = 10;
const PCT_DISCO_ADVERTENCIA = 20;
const CACHE_CERT_MS = 60 * 60 * 1000;

const RAIZ_REPO = path.resolve(__dirname, "..", "..", "..");
const RAIZ_BACKEND = path.resolve(__dirname, "..", "..");

const ORDEN_NIVEL = { ok: 0, desconocido: 1, advertencia: 2, critico: 3 };
function peorNivel(niveles) {
  return niveles.reduce((peor, nivel) => (ORDEN_NIVEL[nivel] > ORDEN_NIVEL[peor] ? nivel : peor), "ok");
}

function horasDesde(fecha) {
  return (Date.now() - new Date(fecha).getTime()) / 3600000;
}

// "0 1 * * *" -> "Todos los días a la 1:00 a. m."; lo que no se reconozca
// se muestra tal cual.
const DIAS_SEMANA = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados"];
function describirCron(expresion) {
  const partes = String(expresion || "").trim().split(/\s+/);
  if (partes.length !== 5) return expresion;
  const [min, hora, dia, mes, semana] = partes;
  if (!/^\d+$/.test(min) || !/^\d+$/.test(hora) || dia !== "*" || mes !== "*") return expresion;
  const h = Number(hora);
  const texto = `${h % 12 || 12}:${String(min).padStart(2, "0")} ${h < 12 ? "a. m." : "p. m."}`;
  if (semana === "*") return `Todos los días a las ${texto}`.replace("a las 1:", "a la 1:");
  if (/^[0-6]$/.test(semana)) return `Los ${DIAS_SEMANA[Number(semana)]} a las ${texto}`.replace("a las 1:", "a la 1:");
  return expresion;
}

function ejecucionPublica(fila) {
  if (!fila) return null;
  return {
    id: fila.id,
    tipo: fila.tipo,
    origen: fila.origen,
    estado: fila.estado,
    iniciado_en: fila.iniciado_en,
    finalizado_en: fila.finalizado_en,
    duracion_ms: fila.duracion_ms,
    archivo: fila.archivo ? path.basename(fila.archivo) : null,
    tamano_bytes: fila.tamano_bytes === null || fila.tamano_bytes === undefined ? null : Number(fila.tamano_bytes),
    detalle: fila.detalle || null,
    error: fila.error,
    usuario_nombre: fila.usuario_nombre || null
  };
}

// ── Copia de seguridad ──────────────────────────────────────────────────
async function estadoRespaldo() {
  const [ultima, ultimaExitosa, dumps] = await Promise.all([
    respaldosRepository.ultima("backup"),
    respaldosRepository.ultimaExitosa("backup"),
    respaldosService.listarDumps(env.backupDir).catch((error) => ({ error: error.message }))
  ]);

  const archivos = Array.isArray(dumps) ? dumps : [];
  const masReciente = archivos[0] || null;

  // Antes de este cambio las copias no quedaban registradas: si no hay
  // historial pero si archivos en la carpeta, se toma la fecha del archivo.
  const fechaUltimaBuena = ultimaExitosa?.finalizado_en || masReciente?.modificado_en || null;
  const edadHoras = fechaUltimaBuena ? horasDesde(fechaUltimaBuena) : null;

  let nivel = "ok";
  let resumen;
  if (ultima?.estado === "en_curso") {
    nivel = "ok";
    resumen = "Copia en curso…";
  } else if (!fechaUltimaBuena) {
    nivel = "critico";
    resumen = "No hay ninguna copia de seguridad";
  } else if (ultima?.estado === "fallido") {
    nivel = "critico";
    resumen = "La última copia falló";
  } else if (edadHoras > HORAS_MAX_SIN_COPIA) {
    nivel = "critico";
    resumen = `La última copia tiene más de ${Math.floor(edadHoras / 24) || 1} día(s)`;
  } else {
    resumen = "Copia al día";
  }

  return {
    nivel,
    resumen,
    ultima: ejecucionPublica(ultima),
    ultima_exitosa: ejecucionPublica(ultimaExitosa),
    fecha_ultima_buena: fechaUltimaBuena,
    sin_historial: !ultimaExitosa && Boolean(masReciente),
    edad_horas: edadHoras === null ? null : Math.round(edadHoras * 10) / 10,
    programacion: describirCron(env.backupSchedule),
    retencion_dias: env.backupRetencionDias,
    carpeta: {
      ruta: env.backupDir,
      por_defecto: !process.env.BACKUP_DIR,
      error: Array.isArray(dumps) ? null : dumps.error,
      cantidad: archivos.length,
      tamano_total_bytes: archivos.reduce((suma, d) => suma + d.tamano_bytes, 0),
      mas_reciente: masReciente ? { nombre: masReciente.nombre, tamano_bytes: masReciente.tamano_bytes, fecha: masReciente.modificado_en } : null,
      mas_antigua: archivos.length ? archivos[archivos.length - 1].modificado_en : null
    }
  };
}

// ── Prueba de restauracion ──────────────────────────────────────────────
async function estadoRestauracion() {
  const [ultima, ultimaExitosa] = await Promise.all([
    respaldosRepository.ultima("restauracion"),
    respaldosRepository.ultimaExitosa("restauracion")
  ]);

  let nivel = "ok";
  let resumen;
  const diasDesdeExito = ultimaExitosa ? horasDesde(ultimaExitosa.finalizado_en) / 24 : null;

  if (ultima?.estado === "en_curso") {
    resumen = "Prueba en curso…";
  } else if (!ultima) {
    nivel = "advertencia";
    resumen = "Nunca se ha probado restaurar una copia";
  } else if (ultima.estado === "fallido") {
    nivel = "critico";
    resumen = "La última prueba falló";
  } else if (diasDesdeExito > DIAS_MAX_SIN_PRUEBA) {
    nivel = "advertencia";
    resumen = `Última prueba hace ${Math.floor(diasDesdeExito)} días`;
  } else {
    resumen = "La copia se restauró correctamente";
  }

  return {
    nivel,
    resumen,
    ultima: ejecucionPublica(ultima),
    ultima_exitosa: ejecucionPublica(ultimaExitosa),
    programacion: describirCron(env.pruebaRestauracionSchedule),
    base_pruebas: env.pruebaRestauracionDb
  };
}

// ── Certificado SSL ─────────────────────────────────────────────────────
// Se conecta al dominio publico como lo haria un navegador: con Cloudflare
// delante, el certificado que se ve es el del borde de Cloudflare.
let cacheCertificado = null;

function hostCertificado() {
  if (env.saludSslHost) return env.saludSslHost.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  try {
    const url = new URL(env.appBaseUrl);
    return url.protocol === "https:" ? url.hostname : null;
  } catch {
    return null;
  }
}

function leerCertificado(host) {
  return new Promise((resolve, reject) => {
    // rejectUnauthorized:false para poder informar tambien un certificado
    // vencido o invalido (con verificacion activa, solo daria un error).
    const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 8000 }, () => {
      const cert = socket.getPeerCertificate();
      const autorizado = socket.authorized;
      const errorAutorizacion = socket.authorizationError ? String(socket.authorizationError) : null;
      socket.end();
      if (!cert || !cert.valid_to) {
        reject(new Error("El servidor no presentó un certificado"));
        return;
      }
      resolve({
        valido_desde: new Date(cert.valid_from).toISOString(),
        valido_hasta: new Date(cert.valid_to).toISOString(),
        emisor: cert.issuer?.O || cert.issuer?.CN || null,
        sujeto: cert.subject?.CN || null,
        autorizado,
        error_autorizacion: errorAutorizacion
      });
    });
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error(`Sin respuesta de ${host}:443`));
    });
    socket.on("error", reject);
  });
}

async function estadoCertificado() {
  const host = hostCertificado();
  if (!host) {
    return {
      nivel: "desconocido",
      resumen: "Sin dominio https para revisar",
      host: null,
      error: "APP_BASE_URL no usa https. Define SALUD_SSL_HOST en el .env del servidor."
    };
  }

  if (cacheCertificado && cacheCertificado.host === host && Date.now() - cacheCertificado.en < CACHE_CERT_MS) {
    return cacheCertificado.valor;
  }

  let valor;
  try {
    const cert = await leerCertificado(host);
    const dias = Math.floor((new Date(cert.valido_hasta).getTime() - Date.now()) / 86400000);
    let nivel = "ok";
    let resumen = `Vence en ${dias} días`;
    if (dias < 0) {
      nivel = "critico";
      resumen = "El certificado está vencido";
    } else if (!cert.autorizado) {
      nivel = "critico";
      resumen = "El certificado no es válido";
    } else if (dias < DIAS_CERT_CRITICO) {
      nivel = "critico";
    } else if (dias < DIAS_CERT_ADVERTENCIA) {
      nivel = "advertencia";
    }
    valor = { nivel, resumen, host, dias_restantes: dias, ...cert, revisado_en: new Date().toISOString() };
  } catch (error) {
    valor = { nivel: "desconocido", resumen: "No se pudo revisar", host, error: error.message, revisado_en: new Date().toISOString() };
  }

  cacheCertificado = { host, en: Date.now(), valor };
  return valor;
}

// ── Espacio en disco ────────────────────────────────────────────────────
// Disco de la app (base de datos, uploads, codigo) y disco de las copias. Si
// son el mismo, las copias no protegen contra una falla de ese disco.
function unidadDe(ruta) {
  return path.parse(path.resolve(ruta)).root.toLowerCase();
}

async function medirDisco(ruta) {
  const info = await fsp.statfs(ruta);
  const total = Number(info.blocks) * Number(info.bsize);
  const libre = Number(info.bavail) * Number(info.bsize);
  const pctLibre = total > 0 ? (libre / total) * 100 : 0;
  let nivel = "ok";
  if (pctLibre < PCT_DISCO_CRITICO) nivel = "critico";
  else if (pctLibre < PCT_DISCO_ADVERTENCIA) nivel = "advertencia";
  return { total_bytes: total, libre_bytes: libre, pct_libre: Math.round(pctLibre * 10) / 10, nivel };
}

async function estadoDiscos() {
  const destinos = [{ clave: "app", etiqueta: "Aplicación y uploads", ruta: RAIZ_BACKEND }];
  const mismoDisco = unidadDe(env.backupDir) === unidadDe(RAIZ_BACKEND);
  if (mismoDisco) {
    destinos[0].etiqueta = "Aplicación, uploads y copias de seguridad";
  } else {
    destinos.push({ clave: "copias", etiqueta: "Copias de seguridad", ruta: env.backupDir });
  }

  const discos = await Promise.all(
    destinos.map(async (destino) => {
      try {
        return { ...destino, unidad: unidadDe(destino.ruta), ...(await medirDisco(destino.ruta)) };
      } catch (error) {
        return { ...destino, unidad: unidadDe(destino.ruta), nivel: "desconocido", error: error.code === "ENOENT" ? "La carpeta no existe" : error.message };
      }
    })
  );

  const avisos = [];
  if (mismoDisco) avisos.push("Las copias se guardan en el mismo disco que la aplicación: si ese disco falla, se pierden las dos.");

  const nivel = peorNivel([...discos.map((d) => d.nivel), mismoDisco ? "advertencia" : "ok"]);
  const masLleno = discos.filter((d) => typeof d.pct_libre === "number").sort((a, b) => a.pct_libre - b.pct_libre)[0];
  let resumen = masLleno ? `${masLleno.pct_libre.toLocaleString("es-CO")} % libre` : "No se pudo medir";
  if (masLleno && discos.length > 1) resumen = `${resumen} en el más lleno`;

  return { nivel, resumen, discos, mismo_disco: mismoDisco, avisos };
}

// ── Version desplegada ──────────────────────────────────────────────────
// Se toma al arrancar (lo que de verdad esta corriendo) y se compara con lo
// que hay en disco ahora: si alguien hizo "git pull" y no reinicio el
// backend, el codigo nuevo no esta activo todavia.
const GIT_DIR = path.join(RAIZ_REPO, ".git");

function leerHeadEnDisco() {
  try {
    const head = fs.readFileSync(path.join(GIT_DIR, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref:")) return { hash: head, rama: null };
    const ref = head.slice(4).trim();
    const rama = ref.replace(/^refs\/heads\//, "");
    const rutaRef = path.join(GIT_DIR, ...ref.split("/"));
    if (fs.existsSync(rutaRef)) return { hash: fs.readFileSync(rutaRef, "utf8").trim(), rama };
    const packed = fs.readFileSync(path.join(GIT_DIR, "packed-refs"), "utf8");
    const linea = packed.split(/\r?\n/).find((l) => l.endsWith(` ${ref}`));
    return { hash: linea ? linea.split(" ")[0] : null, rama };
  } catch {
    return { hash: null, rama: null };
  }
}

// Fecha y mensaje del commit sin depender de que "git" este en el PATH del
// servicio: si el objeto esta suelto en .git/objects se lee directo; si esta
// empaquetado se intenta con el comando git.
function leerCommitSuelto(hash) {
  try {
    const ruta = path.join(GIT_DIR, "objects", hash.slice(0, 2), hash.slice(2));
    const contenido = zlib.inflateSync(fs.readFileSync(ruta)).toString("utf8");
    const cuerpo = contenido.slice(contenido.indexOf("\0") + 1);
    const [cabecera, ...resto] = cuerpo.split("\n\n");
    const committer = cabecera.split("\n").find((l) => l.startsWith("committer "));
    const match = committer && committer.match(/ (\d+) [+-]\d{4}$/);
    return {
      fecha: match ? new Date(Number(match[1]) * 1000).toISOString() : null,
      mensaje: (resto.join("\n\n").split("\n")[0] || "").trim() || null
    };
  } catch {
    return null;
  }
}

function leerCommitConGit(hash) {
  return new Promise((resolve) => {
    execFile("git", ["-C", RAIZ_REPO, "log", "-1", "--format=%cI%x1f%s", hash], { timeout: 5000, windowsHide: true }, (error, stdout) => {
      if (error) return resolve(null);
      const [fecha, mensaje] = String(stdout).trim().split("\x1f");
      resolve({ fecha: fecha ? new Date(fecha).toISOString() : null, mensaje: mensaje || null });
    });
  });
}

async function describirCommit(hash) {
  if (!hash) return null;
  const info = leerCommitSuelto(hash) || (await leerCommitConGit(hash));
  return { hash, hash_corto: hash.slice(0, 7), fecha: info?.fecha || null, mensaje: info?.mensaje || null };
}

const ARRANQUE = { en: new Date().toISOString(), ...leerHeadEnDisco() };
let commitArranque = null;

async function estadoVersion() {
  if (!commitArranque && ARRANQUE.hash) commitArranque = await describirCommit(ARRANQUE.hash);
  const enDisco = leerHeadEnDisco();
  const pendienteReinicio = Boolean(ARRANQUE.hash && enDisco.hash && ARRANQUE.hash !== enDisco.hash);

  let paquete = null;
  try {
    paquete = JSON.parse(fs.readFileSync(path.join(RAIZ_BACKEND, "package.json"), "utf8")).version || null;
  } catch {
    paquete = null;
  }

  return {
    nivel: !ARRANQUE.hash ? "desconocido" : pendienteReinicio ? "advertencia" : "ok",
    resumen: !ARRANQUE.hash
      ? "No se encontró la información de git"
      : pendienteReinicio
        ? "Hay una versión descargada sin reiniciar"
        : `Commit ${commitArranque?.hash_corto || ARRANQUE.hash.slice(0, 7)}`,
    commit: commitArranque,
    rama: ARRANQUE.rama,
    pendiente_reinicio: pendienteReinicio,
    commit_en_disco: pendienteReinicio ? await describirCommit(enDisco.hash) : null,
    servidor_iniciado_en: ARRANQUE.en,
    node: process.version,
    version_paquete: paquete,
    entorno: env.nodeEnv || process.env.NODE_ENV || "development"
  };
}

// ── Todo junto ──────────────────────────────────────────────────────────
async function getSalud() {
  const [respaldo, restauracion, certificado, disco, version, historial] = await Promise.all([
    estadoRespaldo(),
    estadoRestauracion(),
    estadoCertificado(),
    estadoDiscos(),
    estadoVersion(),
    respaldosRepository.listarRecientes(15)
  ]);

  const bloques = { respaldo, restauracion, certificado, disco, version };
  const pendientes = Object.values(bloques).filter((b) => b.nivel === "critico" || b.nivel === "advertencia").length;

  return {
    generado_en: new Date().toISOString(),
    nivel: peorNivel(Object.values(bloques).map((b) => b.nivel)),
    pendientes,
    tarea_en_curso: respaldosService.tareaActual(),
    ...bloques,
    historial: historial.map(ejecucionPublica)
  };
}

module.exports = {
  getSalud,
  _internos: { describirCron, leerHeadEnDisco, leerCommitSuelto, estadoCertificado, estadoDiscos, unidadDe, peorNivel }
};
