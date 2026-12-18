const path = require("path");
const fs = require("fs/promises");
const { spawn } = require("child_process");
const { Client } = require("pg");
const env = require("../config/env");
const db = require("../database/query");
const HttpError = require("../errors/http-error");
const respaldosRepository = require("../repositories/respaldos.repository");
const empresasRepository = require("../repositories/empresas.repository");
const notificacionesService = require("./notificaciones.service");

// Copia de seguridad (pg_dump + espejo de uploads/) y prueba de restauracion.
// Cada ejecucion queda en respaldos_ejecuciones -- antes un fallo solo
// quedaba en la consola del servidor y nadie se enteraba.

const PREFIJO_DUMP = "vehiamb_";
const TIMEOUT_COMANDO_MS = 30 * 60 * 1000;
// Las tablas que no pueden faltar ni quedar vacias en una copia util.
const TABLAS_CLAVE = ["empresas", "usuarios", "vehiculos", "conductores"];
const TABLAS_CLAVE_NO_VACIAS = ["empresas", "usuarios"];
const PERMISO_DESTINATARIOS = "logs.view"; // solo Administrador

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

// En Windows, psql/pg_dump escriben sus propios mensajes ("LÍNEA 1: ...") en
// la pagina de codigos del sistema (Windows-1252), no en UTF-8: si el texto
// no es UTF-8 valido se lee como latin1 para que las tildes no lleguen rotas.
function decodificarSalida(buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return buffer.toString("latin1");
  }
}

// robocopy usa codigos 0-7 para exito (bits que describen que tipo de
// cambio hizo: copio archivos, elimino extras, etc.) -- solo 8+ es una falla
// real. pg_dump y psql usan la convencion normal (0 = exito).
function ejecutarComando(comando, args, { timeoutMs = TIMEOUT_COMANDO_MS } = {}) {
  return new Promise((resolve, reject) => {
    const proceso = spawn(comando, args, { windowsHide: true });
    let trozos = [];
    let bytes = 0;
    let terminado = false;

    const temporizador = setTimeout(() => {
      if (terminado) return;
      terminado = true;
      proceso.kill();
      reject(new Error(`"${path.basename(comando)}" no terminó en ${Math.round(timeoutMs / 60000)} minutos y se canceló`));
    }, timeoutMs);

    proceso.stdout?.on("data", () => {});
    proceso.stderr.on("data", (chunk) => {
      trozos.push(chunk);
      bytes += chunk.length;
      if (bytes > 40000) {
        trozos = [Buffer.concat(trozos).subarray(-20000)];
        bytes = trozos[0].length;
      }
    });

    proceso.on("error", (error) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizador);
      if (error.code === "ENOENT") {
        reject(new Error(`No se encontró el programa "${comando}". Revisa la ruta en el .env del servidor.`));
        return;
      }
      reject(error);
    });

    proceso.on("close", (code) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizador);
      const stderr = decodificarSalida(Buffer.concat(trozos));
      const esRobocopy = comando.toLowerCase().includes("robocopy");
      const exitoso = esRobocopy ? code < 8 : code === 0;
      if (!exitoso) {
        // "psql:C:/ruta/larga/vehiamb_x.sql:3: ERROR: ..." -> "Línea 3 de la copia: ERROR: ..."
        const detalle = stderr
          .trim()
          .split(/\r?\n/)
          .slice(-6)
          .join("\n")
          .replace(/^psql:.*?\.sql:(\d+):\s*/gm, "Línea $1 de la copia: ");
        reject(new Error(detalle || `"${path.basename(comando)}" terminó con código ${code}`));
        return;
      }
      resolve({ stderr });
    });
  });
}

// psql viene en la misma carpeta "bin" que pg_dump: si PG_DUMP_PATH apunta a
// "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe", psql es el de al lado.
function rutaPsql() {
  if (env.psqlPath) return env.psqlPath;
  const base = path.basename(env.pgDumpPath);
  if (!/pg_dump/i.test(base)) return "psql";
  return path.join(path.dirname(env.pgDumpPath), base.replace(/pg_dump/i, "psql"));
}

// ── Una sola tarea a la vez ─────────────────────────────────────────────
// Copia y prueba de restauracion cargan la base y el disco: no se dejan
// correr en paralelo (ni dos copias a la vez si alguien pulsa el boton
// mientras corre la automatica).
let tareaEnCurso = null;

function tareaActual() {
  return tareaEnCurso ? { ...tareaEnCurso } : null;
}

function errorOcupado() {
  return new HttpError(
    409,
    tareaEnCurso.tipo === "backup"
      ? "Ya hay una copia de seguridad en curso. Espera a que termine."
      : "Ya hay una prueba de restauración en curso. Espera a que termine."
  );
}

async function exclusiva(tipo, fn) {
  if (tareaEnCurso) throw errorOcupado();
  tareaEnCurso = { tipo, desde: new Date().toISOString() };
  try {
    return await fn();
  } finally {
    tareaEnCurso = null;
  }
}

// ── Avisos a Administradores ────────────────────────────────────────────
// Solo para las ejecuciones automaticas: si alguien la lanzo a mano desde la
// pantalla, ya esta viendo el resultado.
async function avisarFallo(tipo, mensaje) {
  try {
    const empresa = await empresasRepository.findEmpresaPrincipal();
    if (!empresa) return;
    await notificacionesService.notificarUsuariosConPermiso(
      PERMISO_DESTINATARIOS,
      {
        tipo,
        mensaje,
        referencia_tipo: tipo,
        referencia_id: 0,
        accion: { tipo: "ver_salud_sistema", payload: {} }
      },
      empresa.id
    );
  } catch (error) {
    console.error("[Respaldos] No se pudo enviar el aviso de fallo:", error.message);
  }
}

function resumirError(error) {
  return String(error?.message || error || "Error desconocido").slice(0, 2000);
}

// ════════════════════════ COPIA DE SEGURIDAD ════════════════════════

// Dump completo de Postgres (schema + datos) en un archivo .sql con fecha en
// el nombre -- se pasa la connection string completa a pg_dump en vez de
// desarmarla en host/usuario/clave por separado, mismo mecanismo documentado
// en DESPLIEGUE-WINDOWS.md para la migracion entre servidores.
async function respaldarBaseDeDatos(destino) {
  const archivo = path.join(destino, `${PREFIJO_DUMP}${timestamp()}.sql`);
  await ejecutarComando(env.pgDumpPath, [env.databaseUrl, "--no-owner", "--no-privileges", "-f", archivo]);
  return archivo;
}

// Espejo (no copia incremental por fecha) de uploads/ en el destino: refleja
// siempre el estado actual, incluyendo archivos borrados desde el ultimo
// backup. No se versiona por dia porque uploads/ puede pesar mucho mas que
// los .sql y crecer sin control si se duplicara completo cada vez -- el
// historial punto-en-el-tiempo lo cubren los dumps de la base de datos.
async function respaldarUploads(destino) {
  const origen = path.resolve(__dirname, "..", "..", "uploads");
  const destinoUploads = path.join(destino, "uploads");
  await ejecutarComando("robocopy", [origen, destinoUploads, "/MIR", "/NFL", "/NDL", "/NJH", "/NJS"]);
}

async function listarDumps(destino) {
  let nombres;
  try {
    nombres = await fs.readdir(destino);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }

  const dumps = await Promise.all(
    nombres
      .filter((nombre) => nombre.startsWith(PREFIJO_DUMP) && nombre.endsWith(".sql"))
      .map(async (nombre) => {
        const ruta = path.join(destino, nombre);
        try {
          const info = await fs.stat(ruta);
          return { nombre, ruta, tamano_bytes: info.size, modificado_en: info.mtime.toISOString(), mtimeMs: info.mtimeMs };
        } catch {
          return null;
        }
      })
  );

  return dumps.filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs);
}

async function limpiarDumpsAntiguos(destino, diasRetencion) {
  const limite = Date.now() - diasRetencion * 24 * 60 * 60 * 1000;
  const dumps = await listarDumps(destino);
  // Nunca se borra la copia mas reciente, aunque sea vieja: si las copias
  // llevan dias fallando, la ultima buena es la unica que queda.
  const borrables = dumps.slice(1).filter((dump) => dump.mtimeMs < limite);
  await Promise.all(borrables.map((dump) => fs.unlink(dump.ruta)));
  return borrables.length;
}

async function ejecutarBackup({ origen = "programado", usuarioId = null } = {}) {
  return exclusiva("backup", async () => {
    const ejecucionId = await respaldosRepository.iniciar({ tipo: "backup", origen, usuario_id: usuarioId });
    let archivo = null;

    try {
      await fs.mkdir(env.backupDir, { recursive: true });
      archivo = await respaldarBaseDeDatos(env.backupDir);
      const { size } = await fs.stat(archivo);
      if (size === 0) throw new Error("pg_dump generó un archivo vacío");

      await respaldarUploads(env.backupDir);
      const borrados = await limpiarDumpsAntiguos(env.backupDir, env.backupRetencionDias);

      await respaldosRepository.finalizar(ejecucionId, {
        estado: "exitoso",
        archivo,
        tamano_bytes: size,
        detalle: { uploads: "espejo actualizado", copias_antiguas_borradas: borrados }
      });
      console.log(`[Respaldos] Copia de seguridad completada: ${archivo}`);
      return { id: ejecucionId, estado: "exitoso", archivo };
    } catch (error) {
      console.error("[Respaldos] La copia de seguridad falló:", error.message);
      await respaldosRepository
        .finalizar(ejecucionId, { estado: "fallido", archivo, error: resumirError(error) })
        .catch((e) => console.error("[Respaldos] No se pudo registrar el fallo:", e.message));

      if (origen === "programado") {
        await avisarFallo("respaldo_fallido", `La copia de seguridad automática de esta noche falló: ${resumirError(error).slice(0, 300)}`);
      }
      return { id: ejecucionId, estado: "fallido", error: resumirError(error) };
    }
  });
}

// ════════════════════════ PRUEBA DE RESTAURACION ════════════════════════
// Una copia que nunca se ha restaurado no es una copia confiable. Se carga la
// ultima en una base aparte (PRUEBA_RESTAURACION_DB), se revisa que tenga las
// mismas tablas que produccion y que las clave tengan datos, y se vacia.

function nombreBaseProduccion() {
  return decodeURIComponent(new URL(env.databaseUrl).pathname.replace(/^\//, ""));
}

function urlBasePrueba() {
  const nombre = env.pruebaRestauracionDb;
  if (!/^[A-Za-z0-9_]+$/.test(nombre)) {
    throw new Error(`PRUEBA_RESTAURACION_DB "${nombre}" no es un nombre válido (solo letras, números y _)`);
  }
  if (nombre.toLowerCase() === nombreBaseProduccion().toLowerCase()) {
    // Vaciar el esquema de esta base es parte de la prueba: jamas puede ser la real.
    throw new Error("PRUEBA_RESTAURACION_DB no puede ser la misma base de datos de la aplicación");
  }
  const url = new URL(env.databaseUrl);
  url.pathname = `/${nombre}`;
  return url.toString();
}

async function conectarBasePrueba() {
  const client = new Client({ connectionString: urlBasePrueba() });
  try {
    await client.connect();
  } catch (error) {
    if (error.code === "3D000") {
      throw new Error(
        `No existe la base de pruebas "${env.pruebaRestauracionDb}". Créala una vez como superusuario de Postgres: ` +
          `CREATE DATABASE ${env.pruebaRestauracionDb} OWNER ${new URL(env.databaseUrl).username};`
      );
    }
    throw error;
  }

  const { rows } = await client.query("SELECT current_database() AS nombre");
  if (rows[0].nombre.toLowerCase() === nombreBaseProduccion().toLowerCase()) {
    await client.end();
    throw new Error("La conexión de prueba apunta a la base real; se canceló la prueba");
  }
  return client;
}

async function vaciarEsquema(client) {
  await client.query("DROP SCHEMA IF EXISTS public CASCADE");
  await client.query("CREATE SCHEMA public");
}

const SQL_TABLAS = `
  SELECT table_name
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  ORDER BY table_name
`;

async function contarTablas(client) {
  const { rows } = await client.query(SQL_TABLAS);
  return rows.map((row) => row.table_name);
}

async function contarFilas(client, tablas) {
  const conteos = {};
  for (const tabla of tablas) {
    const { rows } = await client.query(`SELECT COUNT(*)::bigint AS total FROM public."${tabla.replace(/"/g, '""')}"`);
    conteos[tabla] = Number(rows[0].total);
  }
  return conteos;
}

async function elegirCopiaParaProbar() {
  const ultimaExitosa = await respaldosRepository.ultimaExitosa("backup");
  if (ultimaExitosa?.archivo) {
    try {
      const info = await fs.stat(ultimaExitosa.archivo);
      return { ruta: ultimaExitosa.archivo, tamano_bytes: info.size, fecha: ultimaExitosa.finalizado_en };
    } catch {
      // borrada o inaccesible: se usa la mas reciente de la carpeta
    }
  }
  const [masReciente] = await listarDumps(env.backupDir);
  if (!masReciente) return null;
  return { ruta: masReciente.ruta, tamano_bytes: masReciente.tamano_bytes, fecha: masReciente.modificado_en };
}

async function ejecutarPruebaRestauracion({ origen = "programado", usuarioId = null } = {}) {
  return exclusiva("restauracion", async () => {
    const ejecucionId = await respaldosRepository.iniciar({ tipo: "restauracion", origen, usuario_id: usuarioId });
    let copia = null;
    let client = null;

    try {
      copia = await elegirCopiaParaProbar();
      if (!copia) throw new Error(`No hay ninguna copia de seguridad en ${env.backupDir} para probar`);

      client = await conectarBasePrueba();
      await vaciarEsquema(client);

      await ejecutarComando(rutaPsql(), [
        urlBasePrueba(),
        "-X",
        "-q",
        "-v",
        "ON_ERROR_STOP=1",
        "-f",
        copia.ruta
      ]);

      const tablasRestauradas = await contarTablas(client);
      const conteos = await contarFilas(client, tablasRestauradas);
      const tablasProduccion = (await db.all(SQL_TABLAS)).map((row) => row.table_name);

      const faltantes = TABLAS_CLAVE.filter((tabla) => !tablasRestauradas.includes(tabla));
      const vacias = TABLAS_CLAVE_NO_VACIAS.filter((tabla) => tablasRestauradas.includes(tabla) && !conteos[tabla]);
      const filasTotales = Object.values(conteos).reduce((suma, n) => suma + n, 0);

      const detalle = {
        archivo_fecha: copia.fecha,
        tablas: tablasRestauradas.length,
        tablas_produccion: tablasProduccion.length,
        tablas_faltantes: tablasProduccion.filter((tabla) => !tablasRestauradas.includes(tabla)).slice(0, 20),
        filas_totales: filasTotales,
        filas_clave: Object.fromEntries(TABLAS_CLAVE.map((tabla) => [tabla, conteos[tabla] ?? null]))
      };

      if (faltantes.length || vacias.length) {
        const partes = [];
        if (faltantes.length) partes.push(`faltan las tablas ${faltantes.join(", ")}`);
        if (vacias.length) partes.push(`quedaron vacías: ${vacias.join(", ")}`);
        throw Object.assign(new Error(`La copia se cargó pero está incompleta: ${partes.join("; ")}`), { detalle });
      }

      await respaldosRepository.finalizar(ejecucionId, {
        estado: "exitoso",
        archivo: copia.ruta,
        tamano_bytes: copia.tamano_bytes,
        detalle
      });
      console.log(`[Respaldos] Prueba de restauración correcta: ${tablasRestauradas.length} tablas, ${filasTotales} filas`);
      return { id: ejecucionId, estado: "exitoso", detalle };
    } catch (error) {
      console.error("[Respaldos] La prueba de restauración falló:", error.message);
      await respaldosRepository
        .finalizar(ejecucionId, {
          estado: "fallido",
          archivo: copia?.ruta || null,
          tamano_bytes: copia?.tamano_bytes ?? null,
          detalle: error.detalle || null,
          error: resumirError(error)
        })
        .catch((e) => console.error("[Respaldos] No se pudo registrar el fallo:", e.message));

      if (origen === "programado") {
        await avisarFallo(
          "prueba_restauracion_fallida",
          `La prueba semanal de restauración de la copia de seguridad falló: ${resumirError(error).slice(0, 300)}`
        );
      }
      return { id: ejecucionId, estado: "fallido", error: resumirError(error) };
    } finally {
      // Se deja la base de pruebas vacia: no tiene sentido guardar una
      // segunda copia completa de los datos (ni el espacio que ocupa).
      if (client) {
        await vaciarEsquema(client).catch((e) => console.error("[Respaldos] No se pudo vaciar la base de pruebas:", e.message));
        await client.end().catch(() => {});
      }
    }
  });
}

// Lanza la tarea sin esperar a que termine (la copia puede tardar mas que el
// tiempo que un proxy deja abierta una peticion). La pantalla consulta el
// estado cada pocos segundos. Si ya hay una en curso, el 409 sale de una vez.
function lanzarEnSegundoPlano(tipo, opciones) {
  if (tareaEnCurso) throw errorOcupado();
  const fn = tipo === "backup" ? ejecutarBackup : ejecutarPruebaRestauracion;
  // exclusiva() toma el turno de forma sincrona (antes de su primer await),
  // asi que dos clics seguidos no alcanzan a lanzar dos tareas.
  fn(opciones).catch((error) => console.error(`[Respaldos] Error inesperado en ${tipo}:`, error.message));
  return { iniciado: true, tipo };
}

module.exports = {
  ejecutarBackup,
  ejecutarPruebaRestauracion,
  lanzarEnSegundoPlano,
  tareaActual,
  listarDumps,
  marcarInterrumpidas: respaldosRepository.marcarInterrumpidas,
  _internos: { rutaPsql, urlBasePrueba, limpiarDumpsAntiguos }
};
