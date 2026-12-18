const cron = require("node-cron");
const env = require("../config/env");
const respaldosService = require("../services/respaldos.service");

// La logica (pg_dump, espejo de uploads/, prueba de restauracion, historial
// y avisos) vive en respaldos.service.js; aqui solo se programa.
//
// - Copia: todos los dias a la hora de BACKUP_SCHEDULE (default 1 AM, antes
//   que el resto de jobs nocturnos).
// - Prueba de restauracion: PRUEBA_RESTAURACION_SCHEDULE (default domingos
//   5 AM, despues de las importaciones nocturnas).
//
// Cada ejecucion queda en respaldos_ejecuciones y se ve en Registro y
// metricas > Salud del sistema. Si una automatica falla, se avisa a los
// Administradores.

function programar(nombre, expresion, tarea) {
  if (!cron.validate(expresion)) {
    console.error(`[BackupJob] Cron invalido para ${nombre}: "${expresion}". No se programo.`);
    return null;
  }

  return cron.schedule(
    expresion,
    async () => {
      console.log(`[BackupJob] Iniciando ${nombre} (${new Date().toISOString()})`);
      try {
        await tarea();
      } catch (error) {
        // 409: la otra tarea sigue corriendo (p. ej. una copia manual larga).
        console.error(`[BackupJob] ${nombre} no se ejecuto:`, error.message);
      }
    },
    { timezone: env.importTimezone }
  );
}

function start() {
  // Si el servidor se reinicio a mitad de una copia, esa fila quedo "en
  // curso". Se revisa un rato despues de arrancar (la tabla la crea
  // database/init.js en segundo plano) y solo toca filas anteriores a este
  // arranque, asi que no afecta una copia manual lanzada mientras tanto.
  const arranque = new Date();
  setTimeout(() => {
    respaldosService
      .marcarInterrumpidas(arranque)
      .then((n) => n && console.warn(`[BackupJob] ${n} ejecucion(es) quedaron interrumpidas por un reinicio`))
      .catch((error) => console.error("[BackupJob] No se pudo revisar ejecuciones interrumpidas:", error.message));
  }, 30 * 1000).unref();

  const copia = programar("copia de seguridad", env.backupSchedule, () => respaldosService.ejecutarBackup({ origen: "programado" }));
  const prueba = programar("prueba de restauracion", env.pruebaRestauracionSchedule, () =>
    respaldosService.ejecutarPruebaRestauracion({ origen: "programado" })
  );

  console.log(
    `[BackupJob] Copia "${env.backupSchedule}" y prueba de restauracion "${env.pruebaRestauracionSchedule}" -> ${env.backupDir}`
  );
  return { copia, prueba };
}

module.exports = { start, ejecutarBackup: respaldosService.ejecutarBackup };
