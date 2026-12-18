const net = require("net");

// IP real del usuario detras de la cadena de produccion:
//
//   usuario -> Cloudflare -> cloudflared (local) -> nginx (local) -> backend
//
// Los dos ultimos saltos llegan desde 127.0.0.1, asi que con "trust proxy 1"
// req.ip quedaba siempre en 127.0.0.1 (logs de acceso inutiles y el limite
// por IP compartido por toda la empresa). En app.js se confia en todos los
// saltos de loopback ("trust proxy" = "loopback"): Express recorre
// X-Forwarded-For de derecha a izquierda saltando las IP locales y se queda
// con la primera externa, que es la que agrego Cloudflare (un usuario que
// mande su propio X-Forwarded-For falso queda a la izquierda y se ignora).
//
// Respaldo: si aun asi la IP es local (no llego X-Forwarded-For) pero
// Cloudflare mando CF-Connecting-IP, se usa esa. Solo se acepta cuando la
// peticion entro por loopback, es decir por el tunel; quien llegue directo
// desde la red no puede inventarse la IP con ese encabezado.

function esLoopback(ip) {
  if (!ip) return true;
  const limpia = normalizarIp(ip);
  return limpia === "::1" || limpia.startsWith("127.");
}

function normalizarIp(ip) {
  const texto = String(ip || "").trim();
  // "::ffff:203.0.113.5" (IPv4 dentro de IPv6) -> "203.0.113.5"
  const mapeada = texto.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return mapeada ? mapeada[1] : texto;
}

function ipReal(req, res, next) {
  let ip = req.ip;

  if (esLoopback(ip)) {
    const cf = normalizarIp(req.headers["cf-connecting-ip"]);
    if (cf && net.isIP(cf)) ip = cf;
  }

  ip = normalizarIp(ip);
  if (ip !== req.ip) {
    Object.defineProperty(req, "ip", { value: ip, configurable: true, enumerable: true });
  }

  next();
}

module.exports = { ipReal, normalizarIp };
