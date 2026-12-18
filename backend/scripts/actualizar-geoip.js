// Descarga (o actualiza) la base GeoIP local que usa el panel de Accesos para
// mostrar el pais de cada inicio de sesion y alertar los accesos desde fuera
// de Colombia (ver src/utils/geoip.js y alertas-acceso.service.js).
//
// Base: "IP to Country Lite" de DB-IP (https://db-ip.com/db/lite.php), gratuita,
// sin cuenta, licencia CC BY 4.0 (por eso el panel muestra "IP Geolocation by
// DB-IP"). Se publica una version nueva cada mes; correr este script una vez
// al mes basta (las IP cambian de dueno/ciudad con el tiempo).
//
// Es la UNICA llamada externa: la consulta de cada IP se hace en memoria
// contra el archivo local, nunca se envia la IP de un usuario a terceros.
//
// Uso, desde C:\vehiamb\backend:
//   node scripts/actualizar-geoip.js
// y luego reiniciar el backend (restart-backend.ps1) -- o no: geoip.js
// detecta el archivo nuevo y lo recarga solo.

const fs = require("fs");
const path = require("path");
const https = require("https");
const zlib = require("zlib");
const { pipeline } = require("stream/promises");
const { RUTA_GEOIP_POR_DEFECTO } = require("../src/utils/geoip");

const destino = process.env.GEOIP_DB_PATH || RUTA_GEOIP_POR_DEFECTO;

function mesIso(fecha) {
  return `${fecha.getUTCFullYear()}-${String(fecha.getUTCMonth() + 1).padStart(2, "0")}`;
}

function descargar(url, archivoSalida) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const total = Number(res.headers["content-length"] || 0);
        let recibido = 0;
        let ultimoAviso = 0;
        res.on("data", (trozo) => {
          recibido += trozo.length;
          if (total && recibido - ultimoAviso > total / 10) {
            ultimoAviso = recibido;
            process.stdout.write(`   ${Math.round((recibido / total) * 100)}%\r`);
          }
        });
        pipeline(res, zlib.createGunzip(), fs.createWriteStream(archivoSalida)).then(resolve, reject);
      })
      .on("error", reject);
  });
}

async function main() {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  const temporal = `${destino}.descargando`;

  // La del mes actual puede no estar publicada todavia los primeros dias:
  // se intenta la del mes y, si no existe, la del mes anterior.
  const hoy = new Date();
  const anterior = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, 1));
  const meses = [mesIso(hoy), mesIso(anterior)];

  for (const mes of meses) {
    const url = `https://download.db-ip.com/free/dbip-country-lite-${mes}.mmdb.gz`;
    console.log(`Descargando ${url} ...`);
    try {
      await descargar(url, temporal);
      // Se reemplaza de una vez (rename) para que el backend nunca lea un
      // archivo a medio escribir.
      fs.renameSync(temporal, destino);
      const mb = (fs.statSync(destino).size / 1024 / 1024).toFixed(0);
      console.log(`\nOK: base GeoIP ${mes} guardada en ${destino} (${mb} MB).`);
      // La primera version usaba la base con ciudad (~125 MB); ya no se lee.
      const vieja = path.join(path.dirname(destino), "dbip-city-lite.mmdb");
      if (vieja !== destino && fs.existsSync(vieja)) {
        fs.rmSync(vieja, { force: true });
        console.log(`Borrada la base anterior con ciudades (${vieja}), ya no se usa.`);
      }
      return;
    } catch (error) {
      fs.rmSync(temporal, { force: true });
      console.log(`   No disponible (${error.message}).`);
    }
  }

  console.error("No se pudo descargar la base GeoIP. El panel de Accesos sigue funcionando, solo sin pais.");
  process.exit(1);
}

main();
