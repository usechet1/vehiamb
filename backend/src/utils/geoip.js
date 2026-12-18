const fs = require("fs");
const net = require("net");
const path = require("path");
const maxmind = require("maxmind");

// Pais de una IP, consultando una base GeoIP LOCAL (archivo .mmdb en disco)
// -- nunca se envia la IP a un servicio externo. La base se descarga/
// actualiza con scripts/actualizar-geoip.js (DB-IP "IP to Country Lite",
// CC BY 4.0).
//
// Solo pais, a proposito: es el dato en que la base acierta casi siempre y
// el que sirve para detectar un acceso raro (todos los usuarios estan en
// Colombia). La ciudad (base "City Lite") fallaba mucho con datos moviles --
// salia la ciudad del operador, casi siempre Bogota -- y costaba ~126 MB de
// RAM permanentes en el backend; la de pais ocupa ~10 MB. Si algun dia se
// cambia a una base con ciudad, este archivo ya la lee (campos ciudad/region).
//
// Si el archivo no existe la app funciona igual: ubicarIp devuelve null y el
// panel de Accesos simplemente no muestra el pais (ni se alertan accesos
// desde el exterior).

const RUTA_GEOIP_POR_DEFECTO = path.join(__dirname, "..", "..", "data", "geoip", "dbip-country-lite.mmdb");
const rutaBase = () => process.env.GEOIP_DB_PATH || RUTA_GEOIP_POR_DEFECTO;

// Rangos que no tienen ubicacion publica (red de la oficina, el propio
// servidor, CGNAT del operador movil, etc.).
const redesPrivadas = new net.BlockList();
[
  ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["100.64.0.0", 10], ["0.0.0.0", 8]
].forEach(([red, prefijo]) => redesPrivadas.addSubnet(red, prefijo, "ipv4"));
[["::1", 128], ["fc00::", 7], ["fe80::", 10], ["::", 128]]
  .forEach(([red, prefijo]) => redesPrivadas.addSubnet(red, prefijo, "ipv6"));

function esIpPrivada(ip) {
  const tipo = net.isIP(ip);
  if (!tipo) return false;
  return redesPrivadas.check(ip, tipo === 4 ? "ipv4" : "ipv6");
}

let lector = null; // Promise<Reader|null>
let avisoSinBase = false;

function abrirLector() {
  if (lector) return lector;

  const ruta = rutaBase();
  if (!fs.existsSync(ruta)) {
    if (!avisoSinBase) {
      avisoSinBase = true;
      console.warn(`[geoip] No existe ${ruta}: Accesos se muestra sin pais. Descargala con "node scripts/actualizar-geoip.js".`);
    }
    // Se vuelve a intentar en la proxima consulta (por si la descargan sin
    // reiniciar el backend).
    return Promise.resolve(null);
  }

  // watchForUpdates: al reemplazar el archivo (actualizacion mensual) se
  // recarga solo, sin reiniciar. NonPersistent: el vigilante no impide que
  // el proceso termine.
  lector = maxmind
    .open(ruta, { watchForUpdates: true, watchForUpdatesNonPersistent: true })
    .catch((error) => {
      console.error(`[geoip] No se pudo abrir ${ruta}: ${error.message}`);
      lector = null;
      return null;
    });
  return lector;
}

// Nombre del pais en espanol "normal" desde el codigo ISO (la base trae
// nombres de estilo ISO como "Estados Unidos de America (los)").
const nombresPais = new Intl.DisplayNames(["es"], { type: "region" });
function nombrePais(pais) {
  if (pais?.iso_code) {
    try {
      return nombresPais.of(pais.iso_code);
    } catch (error) {
      // codigo raro: se usa el nombre de la base
    }
  }
  return nombre(pais);
}

// La base trae las regiones en ingles: "Risaralda Department" -> "Risaralda".
function nombreRegion(region) {
  const texto = nombre(region);
  return texto ? texto.replace(/\s+(Department|Province|Region|State)$/i, "") : null;
}

function nombre(objeto) {
  const nombres = objeto?.names;
  if (!nombres) return null;
  return nombres.es || nombres.en || Object.values(nombres)[0] || null;
}

// { ciudad, region, pais, pais_codigo } | { red_local: true } | null
async function ubicarIp(ip) {
  const limpia = String(ip || "").trim();
  if (!net.isIP(limpia)) return null;
  if (esIpPrivada(limpia)) return { red_local: true };

  const reader = await abrirLector();
  if (!reader) return null;

  let dato;
  try {
    dato = reader.get(limpia);
  } catch (error) {
    return null;
  }
  if (!dato) return null;

  const ubicacion = {
    ciudad: nombre(dato.city),
    region: nombreRegion(dato.subdivisions?.[0]),
    pais: nombrePais(dato.country),
    pais_codigo: dato.country?.iso_code || null
  };
  return ubicacion.ciudad || ubicacion.pais ? ubicacion : null;
}

module.exports = { ubicarIp, esIpPrivada, RUTA_GEOIP_POR_DEFECTO };
