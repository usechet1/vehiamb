const adminLogsTabs = document.getElementById("adminLogsTabs");
const bloqueMetricas = document.getElementById("adminLogsBloqueMetricas");
const bloqueAccesos = document.getElementById("adminLogsBloqueAccesos");
const bloqueRegistro = document.getElementById("adminLogsBloqueRegistro");
const bloqueErrores = document.getElementById("adminLogsBloqueErrores");
const bloqueNotificaciones = document.getElementById("adminLogsBloqueNotificaciones");
const bloqueSalud = document.getElementById("adminLogsBloqueSalud");

const loader = document.getElementById("loader");
const mensaje = document.getElementById("mensaje");

let vistaActual = "metricas";
let chartInstances = {};

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatDateTime(value) {
    if (!value) return "--";
    return new Date(value).toLocaleString("es-CO", {
        day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
    });
}

function formatDate(value) {
    if (!value) return "--";
    return new Date(String(value).slice(0, 10) + "T00:00:00").toLocaleDateString("es-CO", {
        day: "2-digit", month: "short", year: "numeric"
    });
}

function formatFechaCorta(value) {
    if (!value) return "";
    return new Date(String(value).slice(0, 10) + "T00:00:00").toLocaleDateString("es-CO", { day: "2-digit", month: "short" });
}

function hoyISO() {
    const hoy = new Date();
    const offset = hoy.getTimezoneOffset();
    return new Date(hoy.getTime() - offset * 60000).toISOString().slice(0, 10);
}

function formatDuracion(ms) {
    if (ms === null || ms === undefined) return "--";
    if (ms < 1000) return `${ms} ms`;
    return `${(ms / 1000).toFixed(1)} s`;
}

function actualizarTabsUI() {
    adminLogsTabs.querySelectorAll(".tab-button").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.tabVista === vistaActual);
    });
    bloqueMetricas.classList.toggle("hidden", vistaActual !== "metricas");
    bloqueAccesos.classList.toggle("hidden", vistaActual !== "accesos");
    bloqueRegistro.classList.toggle("hidden", vistaActual !== "registro");
    bloqueErrores.classList.toggle("hidden", vistaActual !== "errores");
    bloqueNotificaciones.classList.toggle("hidden", vistaActual !== "notificaciones");
    bloqueSalud.classList.toggle("hidden", vistaActual !== "salud");
    if (vistaActual !== "salud") detenerSondeoSalud();

    // En el celular las pestañas se desplazan de lado: la activa siempre a la vista.
    adminLogsTabs.querySelector(".tab-button.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

adminLogsTabs.addEventListener("click", (event) => {
    const boton = event.target.closest("[data-tab-vista]");
    if (!boton) return;

    vistaActual = boton.dataset.tabVista;
    actualizarTabsUI();

    if (vistaActual === "metricas" && !metricasCargadas) cargarMetricas();
    if (vistaActual === "accesos" && !accesosCargados) cargarAccesos();
    if (vistaActual === "registro" && !registroCargado) cargarRegistro();
    if (vistaActual === "errores" && !erroresCargados) cargarErrores();
    if (vistaActual === "notificaciones" && !notificacionesCargadas) cargarNotificaciones();
    // Salud se recarga cada vez: es el estado de este momento.
    if (vistaActual === "salud") cargarSalud();
});

// ── Drawer compartido por las 3 pestañas de logs ──────────────────────
const adminLogsDrawer = document.getElementById("adminLogsDrawer");
const adminLogsDrawerBackdrop = document.getElementById("adminLogsDrawerBackdrop");
const closeAdminLogsDrawer = document.getElementById("closeAdminLogsDrawer");
const adminLogsDrawerTitle = document.getElementById("adminLogsDrawerTitle");
const adminLogsDrawerSubtitle = document.getElementById("adminLogsDrawerSubtitle");
const adminLogsDrawerBody = document.getElementById("adminLogsDrawerBody");

function abrirDrawer(titulo, subtitulo, bodyHtml) {
    adminLogsDrawerTitle.textContent = titulo;
    adminLogsDrawerSubtitle.textContent = subtitulo;
    adminLogsDrawerBody.innerHTML = bodyHtml;
    window.VehiAmb.ui.show(adminLogsDrawerBackdrop);
    window.VehiAmb.ui.show(adminLogsDrawer);
    adminLogsDrawer.setAttribute("aria-hidden", "false");
}

function cerrarDrawer() {
    window.VehiAmb.ui.hide(adminLogsDrawerBackdrop);
    window.VehiAmb.ui.hide(adminLogsDrawer);
    adminLogsDrawer.setAttribute("aria-hidden", "true");
}

closeAdminLogsDrawer.addEventListener("click", cerrarDrawer);
adminLogsDrawerBackdrop.addEventListener("click", cerrarDrawer);
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !adminLogsDrawer.classList.contains("hidden")) cerrarDrawer();
});

// ════════════════════════ MÉTRICAS ════════════════════════
const metricasDesde = document.getElementById("metricasDesde");
const metricasHasta = document.getElementById("metricasHasta");
const metricasKpisGrid = document.getElementById("metricasKpisGrid");
const metricasModulosBody = document.getElementById("metricasModulosBody");
const metricasSincronizacionesBody = document.getElementById("metricasSincronizacionesBody");

let metricasCargadas = false;

const IMPORT_ESTADO_LABEL = {
    completado: "Completado",
    completado_con_errores: "Con errores",
    sin_cambios: "Sin cambios",
    fallido: "Fallido",
    en_proceso: "En proceso",
    pendiente: "Pendiente"
};

const IMPORT_ESTADO_CLASS = {
    completado: "badge-verde",
    completado_con_errores: "badge-amarillo",
    sin_cambios: "badge-gris",
    fallido: "badge-rojo",
    en_proceso: "badge-amarillo",
    pendiente: "badge-amarillo"
};

function destruirChart(id) {
    if (chartInstances[id]) {
        chartInstances[id].destroy();
        delete chartInstances[id];
    }
}

function sumarDiasISO(fechaIso, dias) {
    const fecha = new Date(`${fechaIso}T00:00:00Z`);
    fecha.setUTCDate(fecha.getUTCDate() + dias);
    return fecha.toISOString().slice(0, 10);
}

// "▲ 25 % vs período anterior (40)". menosEsMejor: para errores, subir es
// malo (rojo); para uso de la app, subir es bueno (verde).
function variacionHtml(actual, anterior, { menosEsMejor = false } = {}) {
    if (anterior === undefined || anterior === null) return "";
    if (actual === anterior) {
        return `<div class="kpi-variacion">= Igual que el período anterior (${anterior})</div>`;
    }
    const sube = actual > anterior;
    const bueno = menosEsMejor ? !sube : sube;
    const clase = bueno ? "kpi-variacion--buena" : "kpi-variacion--mala";
    const flecha = sube ? "▲" : "▼";
    const detalle = anterior === 0
        ? `${flecha} vs 0 en el período anterior`
        : `${flecha} ${Math.abs(Math.round(((actual - anterior) / anterior) * 100))} % vs período anterior (${anterior})`;
    return `<div class="kpi-variacion ${clase}">${detalle}</div>`;
}

function renderMetricasKpis(metricas) {
    const totalLogins = metricas.uso.logins_por_dia.reduce((suma, f) => suma + f.total, 0);
    const totalErrores = metricas.salud.errores_por_dia.reduce((suma, f) => suma + f.total, 0);
    const anterior = metricas.comparacion || {};

    const tarjetas = [
        { label: "Usuarios activos en el período", valor: metricas.uso.usuarios_activos, accent: "var(--color-primary)", variacion: variacionHtml(metricas.uso.usuarios_activos, anterior.usuarios_activos) },
        { label: "Inicios de sesión exitosos", valor: totalLogins, accent: "var(--color-success)", variacion: variacionHtml(totalLogins, anterior.logins) },
        { label: "Errores del sistema", valor: totalErrores, accent: totalErrores > 0 ? "var(--color-primary)" : "var(--color-success)", variacion: variacionHtml(totalErrores, anterior.errores, { menosEsMejor: true }) }
    ];

    if (metricas.empresas_activas !== undefined) {
        tarjetas.push({ label: "Empresas activas", valor: metricas.empresas_activas, accent: "var(--color-primary)" });
    }

    metricasKpisGrid.innerHTML = tarjetas.map((tarjeta) => `
        <div class="kpi-card" style="--kpi-accent: ${tarjeta.accent}">
            <div class="kpi-label">${escapeHtml(tarjeta.label)}</div>
            <div class="kpi-value">${tarjeta.valor}</div>
            ${tarjeta.variacion || ""}
        </div>
    `).join("");
}

// Grafica por dia del periodo + linea punteada del periodo anterior (mismo
// numero de dias, alineado dia a dia: el dia 1 contra el dia 1). Eje Y en
// enteros: son conteos, no tiene sentido "13,8 inicios de sesion".
function graficaPorDia(canvasId, { serie, serieAnterior, etiqueta, color, relleno }) {
    const muchosDias = serie.length > 31;
    const canvas = document.getElementById(canvasId);
    // Cuantas fechas caben en el eje sin pegarse (~90px cada una): en el
    // celular 4, en escritorio hasta 8.
    const anchoGrafica = canvas.parentElement?.clientWidth || 600;
    const maxFechas = Math.max(3, Math.min(8, Math.floor(anchoGrafica / 90)));
    const datasets = [{
        label: etiqueta,
        data: serie.map((f) => f.total),
        borderColor: color,
        backgroundColor: relleno,
        fill: true,
        // "monotone": curva suave que nunca pasa por encima/debajo de los
        // valores reales (con tension normal un 1 -> 0 dibujaba -0,2).
        cubicInterpolationMode: "monotone",
        pointRadius: muchosDias ? 0 : 3,
        pointHoverRadius: 5
    }];

    if (serieAnterior?.length) {
        datasets.push({
            label: "Período anterior",
            data: serieAnterior.map((f) => f.total),
            borderColor: "#9aa3b2",
            borderDash: [6, 4],
            borderWidth: 1.5,
            fill: false,
            cubicInterpolationMode: "monotone",
            pointRadius: 0,
            pointHoverRadius: 4
        });
    }

    return new Chart(canvas, {
        type: "line",
        data: { labels: serie.map((f) => formatFechaCorta(f.fecha)), datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { display: true, position: "bottom", labels: { boxWidth: 14, boxHeight: 2, padding: 14 } },
                tooltip: {
                    callbacks: {
                        title: (items) => formatDate(serie[items[0].dataIndex]?.fecha),
                        label: (ctx) => ctx.datasetIndex === 0
                            ? `${etiqueta}: ${ctx.parsed.y}`
                            : `Período anterior (${formatFechaCorta(serieAnterior[ctx.dataIndex]?.fecha)}): ${ctx.parsed.y}`
                    }
                }
            },
            scales: {
                y: { beginAtZero: true, suggestedMax: 4, ticks: { precision: 0 } },
                x: { ticks: { maxTicksLimit: maxFechas, maxRotation: 0, autoSkip: true } }
            }
        }
    });
}

function renderMetricasGraficas(metricas) {
    destruirChart("loginsPorDia");
    chartInstances.loginsPorDia = graficaPorDia("chartLoginsPorDia", {
        serie: metricas.uso.logins_por_dia,
        serieAnterior: metricas.uso.logins_por_dia_anterior,
        etiqueta: "Inicios de sesión",
        color: "#b21f2d",
        relleno: "rgba(178, 31, 45, 0.12)"
    });

    destruirChart("erroresPorDia");
    chartInstances.erroresPorDia = graficaPorDia("chartErroresPorDia", {
        serie: metricas.salud.errores_por_dia,
        serieAnterior: metricas.salud.errores_por_dia_anterior,
        etiqueta: "Errores",
        color: "#c0392b",
        relleno: "rgba(192, 57, 43, 0.12)"
    });
}

const MODULO_LABEL = {
    mantenimientos: "Mantenimientos",
    documentos: "Documentos",
    viajes: "Viajes",
    entregas_recibidas: "Actas de vehículo",
    asignaciones_ruta: "Asignación de rutas",
    inspecciones_preventivas: "Inspecciones preventivas",
    preoperacionales: "Preoperacional",
    simit_consultas: "Consultas SIMIT"
};

function renderMetricasTablas(metricas) {
    metricasModulosBody.innerHTML = metricas.uso.modulos_mas_usados.map((fila) => `
        <tr><td>${escapeHtml(MODULO_LABEL[fila.modulo] || fila.modulo)}</td><td>${fila.total}</td></tr>
    `).join("") || '<tr><td colspan="2" class="dash-empty">Sin datos</td></tr>';

    metricasSincronizacionesBody.innerHTML = metricas.salud.ultimas_sincronizaciones.map((item) => `
        <tr>
            <td>${formatDate(item.periodo)}</td>
            <td><span class="badge ${IMPORT_ESTADO_CLASS[item.estado] || "badge-amarillo"}">${IMPORT_ESTADO_LABEL[item.estado] || item.estado}</span></td>
            <td>${item.total_nuevos}</td>
            <td>${formatDuracion(item.duracion_ms)}</td>
        </tr>
    `).join("") || '<tr><td colspan="4" class="dash-empty">Sin sincronizaciones registradas</td></tr>';
}

async function cargarMetricas() {
    try {
        const metricas = await window.VehiAmb.api.getMetricasAdmin({
            desde: metricasDesde.value || undefined,
            hasta: metricasHasta.value || undefined
        });
        metricasDesde.value = metricas.rango.desde;
        metricasHasta.value = metricas.rango.hasta;
        marcarRangoActivo(metricas.rango);
        metricasComparacionNota.textContent = metricas.rango_anterior
            ? `${metricas.rango.dias} días · comparado con el período anterior: ${formatDate(metricas.rango_anterior.desde)} – ${formatDate(metricas.rango_anterior.hasta)}`
            : "";

        renderMetricasKpis(metricas);
        renderMetricasGraficas(metricas);
        renderMetricasTablas(metricas);
        metricasCargadas = true;
    } catch (error) {
        console.error(error);
        window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudieron cargar las métricas", "error");
    }
}

// Botones 7 / 30 / 90 dias: siempre terminan hoy. Si las fechas se eligen a
// mano y coinciden con uno de ellos, se marca igual.
const metricasComparacionNota = document.getElementById("metricasComparacionNota");
const metricasRangoBotones = [...document.querySelectorAll("[data-rango-dias]")];

function marcarRangoActivo(rango) {
    metricasRangoBotones.forEach((boton) => {
        const activo = rango.hasta === hoyISO() && Number(boton.dataset.rangoDias) === rango.dias;
        boton.classList.toggle("is-activo", activo);
        boton.setAttribute("aria-pressed", activo ? "true" : "false");
    });
}

metricasRangoBotones.forEach((boton) => {
    boton.addEventListener("click", () => {
        const hasta = hoyISO();
        metricasHasta.value = hasta;
        metricasDesde.value = sumarDiasISO(hasta, -(Number(boton.dataset.rangoDias) - 1));
        cargarMetricas();
    });
});

document.getElementById("metricasFilterForm").addEventListener("submit", (event) => event.preventDefault());
metricasDesde.addEventListener("change", cargarMetricas);
metricasHasta.addEventListener("change", cargarMetricas);

// ════════════════════════ ACCESOS ════════════════════════
const accesosSearch = document.getElementById("accesosSearch");
const accesosResultado = document.getElementById("accesosResultado");
const accesosDesde = document.getElementById("accesosDesde");
const accesosHasta = document.getElementById("accesosHasta");
const accesosClearButton = document.getElementById("accesosClearButton");
const accesosSummary = document.getElementById("accesosSummary");
const accesosTableBody = document.getElementById("accesosTableBody");
const accesosListSummary = document.getElementById("accesosListSummary");
const accesosPrevPage = document.getElementById("accesosPrevPage");
const accesosNextPage = document.getElementById("accesosNextPage");

let accesosCargados = false;
let accesosItems = [];
let accesosState = { page: 1, totalPages: 1 };

const ACCESO_RESULTADO_LABEL = {
    exitoso: "Exitoso",
    credenciales_invalidas: "Credenciales inválidas",
    usuario_inactivo: "Usuario inactivo"
};

const ACCESO_RESULTADO_CLASS = {
    exitoso: "badge-verde",
    credenciales_invalidas: "badge-rojo",
    usuario_inactivo: "badge-amarillo"
};

// ── Navegador legible ──────────────────────────────────────────────────
// "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ... Chrome/
// 159.0.0.0 Safari/537.36" -> "Chrome 159 · Windows · Escritorio". El orden
// de las reglas importa: Edge, Opera y Samsung tambien dicen "Chrome", y
// Chrome tambien dice "Safari". Notas: Windows 11 se identifica igual que
// Windows 10 y macOS/Android congelan su version en el texto, por eso no se
// muestra la version del sistema salvo en iOS (que si es confiable).
const NAVEGADORES_UA = [
    [/EdgiOS\/(\d+)/, "Edge"],
    [/Edg(?:e|A)?\/(\d+)/, "Edge"],
    [/OPR\/(\d+)/, "Opera"],
    [/SamsungBrowser\/(\d+)/, "Samsung Internet"],
    [/CriOS\/(\d+)/, "Chrome"],
    [/FxiOS\/(\d+)/, "Firefox"],
    [/Firefox\/(\d+)/, "Firefox"],
    [/Chrome\/(\d+)/, "Chrome"],
    [/Version\/(\d+(?:\.\d+)?).*Safari\//, "Safari"]
];

function describirNavegador(userAgent) {
    const ua = String(userAgent || "");
    if (!ua) return null;

    let navegador = null;
    for (const [regex, nombre] of NAVEGADORES_UA) {
        const coincide = ua.match(regex);
        if (coincide) {
            navegador = `${nombre} ${coincide[1]}`;
            break;
        }
    }
    // Navegadores integrados de apps (WhatsApp, Instagram...) en iPhone no
    // traen "Version/": se reconocen como WebView.
    if (!navegador && /AppleWebKit/.test(ua) && /Mobile\//.test(ua)) navegador = "Navegador de app";

    let sistema = null;
    const ios = ua.match(/(?:iPhone|CPU) OS (\d+)(?:_(\d+))?/);
    if (/iPad/.test(ua)) sistema = ios ? `iPadOS ${ios[1]}` : "iPadOS";
    else if (/iPhone|iPod/.test(ua)) sistema = ios ? `iOS ${ios[1]}${ios[2] ? "." + ios[2] : ""}` : "iOS";
    else if (/Android/.test(ua)) sistema = "Android";
    else if (/Windows/.test(ua)) sistema = "Windows";
    else if (/CrOS/.test(ua)) sistema = "ChromeOS";
    else if (/Mac OS X|Macintosh/.test(ua)) sistema = "macOS";
    else if (/Linux/.test(ua)) sistema = "Linux";

    let dispositivo = "Escritorio";
    if (/iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) dispositivo = "Tableta";
    else if (/Mobi|iPhone|iPod|Android/.test(ua)) dispositivo = "Celular";

    // Clientes que no son navegador (scripts, curl, monitoreo): se deja ver
    // el comienzo del texto en vez de inventar "Escritorio".
    if (!navegador && !sistema) {
        const programa = ua.split(/[\s(]/)[0];
        return programa ? `Otro: ${programa.slice(0, 40)}` : null;
    }

    return [navegador, sistema, dispositivo].filter(Boolean).join(" · ");
}

// ── Ubicacion (base GeoIP local del backend) ───────────────────────────
function describirUbicacion(ubicacion, { conRegion = false } = {}) {
    if (!ubicacion) return null;
    if (ubicacion.red_local) return "Red local";
    const partes = [ubicacion.ciudad];
    // La region solo si agrega algo: "Bogotá, Bogota D.C." sobra.
    const sinTildes = (texto) => String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (conRegion && ubicacion.region && !sinTildes(ubicacion.region).startsWith(sinTildes(ubicacion.ciudad) || "\u0000")) {
        partes.push(ubicacion.region);
    }
    partes.push(ubicacion.pais);
    return partes.filter(Boolean).join(", ") || null;
}

function renderAccesosRow(item, indice) {
    const navegador = describirNavegador(item.user_agent);
    const ubicacion = describirUbicacion(item.ubicacion);
    // Un acceso desde fuera de Colombia se resalta: es lo primero que hay
    // que mirar si se investiga un acceso raro.
    const fueraDelPais = item.ubicacion?.pais_codigo && item.ubicacion.pais_codigo !== "CO";
    return `
        <tr>
            <td class="acceso-td-fecha" data-label="Fecha">${formatDateTime(item.creado_en)}</td>
            <td class="td-principal acceso-td-cuenta" data-label="Cuenta">
                ${item.usuario_nombre ? `<span class="acceso-cuenta-nombre">${escapeHtml(item.usuario_nombre)}</span>` : ""}
                <span class="acceso-cuenta-correo">${escapeHtml(item.email_intentado).replace("@", "<wbr>@")}</span>
            </td>
            <td data-label="Resultado"><span class="badge ${ACCESO_RESULTADO_CLASS[item.resultado] || "badge-amarillo"}">${ACCESO_RESULTADO_LABEL[item.resultado] || item.resultado}</span></td>
            <td class="acceso-td-texto" data-label="Navegador">${escapeHtml(navegador) || "--"}</td>
            <td class="acceso-td-texto" data-label="País">${ubicacion ? (fueraDelPais ? `<span class="badge badge-amarillo" title="Acceso desde fuera de Colombia">${escapeHtml(ubicacion)}</span>` : escapeHtml(ubicacion)) : "--"}</td>
            <td class="td-accion" data-label="IP"><button type="button" class="btn-secondary" data-acceso-detalle="${indice}"><span class="solo-movil">Ver detalle</span><span class="acceso-ip-boton">${escapeHtml(item.ip).replace(/:/g, ":<wbr>") || "--"}</span></button></td>
        </tr>
    `;
}

async function cargarAccesos() {
    try {
        accesosTableBody.innerHTML = '<tr><td colspan="6" class="dash-empty">Cargando...</td></tr>';
        const resultado = await window.VehiAmb.api.getLogsAcceso({
            search: accesosSearch.value.trim() || undefined,
            resultado: accesosResultado.value || undefined,
            desde: accesosDesde.value || undefined,
            hasta: accesosHasta.value || undefined,
            page: accesosState.page,
            limit: 20
        });

        accesosItems = resultado.items;
        accesosState.totalPages = resultado.totalPages;

        accesosTableBody.innerHTML = resultado.items.length
            ? resultado.items.map(renderAccesosRow).join("")
            : '<tr><td colspan="6" class="dash-empty">Sin resultados</td></tr>';

        accesosSummary.textContent = `${resultado.total} registros encontrados`;
        accesosListSummary.textContent = `Página ${resultado.page} de ${resultado.totalPages} · ${resultado.total} registros`;
        accesosPrevPage.disabled = accesosState.page <= 1;
        accesosNextPage.disabled = accesosState.page >= accesosState.totalPages;
        accesosCargados = true;
    } catch (error) {
        console.error(error);
        accesosTableBody.innerHTML = '<tr><td colspan="6" class="dash-empty">No fue posible cargar los accesos</td></tr>';
    }
}

document.getElementById("accesosFilterForm").addEventListener("submit", (event) => event.preventDefault());
[accesosResultado, accesosDesde, accesosHasta].forEach((input) => {
    input.addEventListener("change", () => { accesosState.page = 1; cargarAccesos(); });
});

let accesosSearchDebounce;
accesosSearch.addEventListener("input", () => {
    clearTimeout(accesosSearchDebounce);
    accesosSearchDebounce = setTimeout(() => { accesosState.page = 1; cargarAccesos(); }, 300);
});

accesosClearButton.addEventListener("click", () => {
    document.getElementById("accesosFilterForm").reset();
    accesosState.page = 1;
    cargarAccesos();
});

accesosPrevPage.addEventListener("click", () => {
    if (accesosState.page > 1) { accesosState.page -= 1; cargarAccesos(); }
});
accesosNextPage.addEventListener("click", () => {
    if (accesosState.page < accesosState.totalPages) { accesosState.page += 1; cargarAccesos(); }
});

accesosTableBody.addEventListener("click", (event) => {
    const boton = event.target.closest("[data-acceso-detalle]");
    if (!boton) return;

    const item = accesosItems[Number(boton.dataset.accesoDetalle)];
    if (!item) return;

    abrirDrawer(
        "Detalle de acceso",
        formatDateTime(item.creado_en),
        `
            <p><strong>Correo:</strong> ${escapeHtml(item.email_intentado)}</p>
            <p><strong>Usuario:</strong> ${escapeHtml(item.usuario_nombre) || "No identificado"}</p>
            <p><strong>Resultado:</strong> ${ACCESO_RESULTADO_LABEL[item.resultado] || item.resultado}</p>
            <p><strong>IP:</strong> ${escapeHtml(item.ip) || "--"}</p>
            <p><strong>País (según la IP):</strong> ${escapeHtml(describirUbicacion(item.ubicacion, { conRegion: true })) || "No disponible"}</p>
            <p><strong>Navegador / dispositivo:</strong> ${escapeHtml(describirNavegador(item.user_agent)) || "No disponible"}</p>
            ${item.user_agent ? `
                <details class="acceso-ua-original">
                    <summary>Ver texto original del navegador</summary>
                    <code>${escapeHtml(item.user_agent)}</code>
                </details>
            ` : ""}
            ${item.ubicacion && !item.ubicacion.red_local ? '<p class="field-help">Con una VPN sale el país de la VPN, no el real. IP Geolocation by <a href="https://db-ip.com" target="_blank" rel="noopener">DB-IP</a>.</p>' : ""}
        `
    );
});

// ════════════════════════ REGISTRO ════════════════════════
const registroSearch = document.getElementById("registroSearch");
const registroEvento = document.getElementById("registroEvento");
const registroDesde = document.getElementById("registroDesde");
const registroHasta = document.getElementById("registroHasta");
const registroClearButton = document.getElementById("registroClearButton");
const registroSummary = document.getElementById("registroSummary");
const registroTableBody = document.getElementById("registroTableBody");
const registroListSummary = document.getElementById("registroListSummary");
const registroPrevPage = document.getElementById("registroPrevPage");
const registroNextPage = document.getElementById("registroNextPage");

let registroCargado = false;
let registroItems = [];
let registroState = { page: 1, totalPages: 1 };

const REGISTRO_EVENTO_LABEL = {
    creado: "Creado",
    editado: "Editado",
    activado: "Activado",
    desactivado: "Desactivado",
    rol_cambiado: "Rol cambiado",
    password_recuperacion_solicitada: "Recuperación solicitada",
    password_cambiada: "Contraseña cambiada"
};

const REGISTRO_EVENTO_CLASS = {
    creado: "badge-verde",
    editado: "badge-amarillo",
    activado: "badge-verde",
    desactivado: "badge-rojo",
    rol_cambiado: "badge-amarillo",
    password_recuperacion_solicitada: "badge-amarillo",
    password_cambiada: "badge-verde"
};

function renderRegistroRow(item, indice) {
    return `
        <tr>
            <td data-label="Fecha">${formatDateTime(item.creado_en)}</td>
            <td class="td-principal" data-label="Usuario afectado">${escapeHtml(item.usuario_afectado_nombre) || "Usuario eliminado"}</td>
            <td data-label="Evento"><span class="badge ${REGISTRO_EVENTO_CLASS[item.evento] || "badge-amarillo"}">${REGISTRO_EVENTO_LABEL[item.evento] || item.evento}</span></td>
            <td data-label="Realizado por">${escapeHtml(item.actor_nombre) || "--"}</td>
            <td class="td-accion"><button type="button" class="btn-secondary" data-registro-detalle="${indice}">Ver detalle</button></td>
        </tr>
    `;
}

async function cargarRegistro() {
    try {
        registroTableBody.innerHTML = '<tr><td colspan="5" class="dash-empty">Cargando...</td></tr>';
        const resultado = await window.VehiAmb.api.getLogsRegistro({
            search: registroSearch.value.trim() || undefined,
            evento: registroEvento.value || undefined,
            desde: registroDesde.value || undefined,
            hasta: registroHasta.value || undefined,
            page: registroState.page,
            limit: 20
        });

        registroItems = resultado.items;
        registroState.totalPages = resultado.totalPages;

        registroTableBody.innerHTML = resultado.items.length
            ? resultado.items.map(renderRegistroRow).join("")
            : '<tr><td colspan="5" class="dash-empty">Sin resultados</td></tr>';

        registroSummary.textContent = `${resultado.total} registros encontrados`;
        registroListSummary.textContent = `Página ${resultado.page} de ${resultado.totalPages} · ${resultado.total} registros`;
        registroPrevPage.disabled = registroState.page <= 1;
        registroNextPage.disabled = registroState.page >= registroState.totalPages;
        registroCargado = true;
    } catch (error) {
        console.error(error);
        registroTableBody.innerHTML = '<tr><td colspan="5" class="dash-empty">No fue posible cargar el registro</td></tr>';
    }
}

document.getElementById("registroFilterForm").addEventListener("submit", (event) => event.preventDefault());
[registroEvento, registroDesde, registroHasta].forEach((input) => {
    input.addEventListener("change", () => { registroState.page = 1; cargarRegistro(); });
});

let registroSearchDebounce;
registroSearch.addEventListener("input", () => {
    clearTimeout(registroSearchDebounce);
    registroSearchDebounce = setTimeout(() => { registroState.page = 1; cargarRegistro(); }, 300);
});

registroClearButton.addEventListener("click", () => {
    document.getElementById("registroFilterForm").reset();
    registroState.page = 1;
    cargarRegistro();
});

registroPrevPage.addEventListener("click", () => {
    if (registroState.page > 1) { registroState.page -= 1; cargarRegistro(); }
});
registroNextPage.addEventListener("click", () => {
    if (registroState.page < registroState.totalPages) { registroState.page += 1; cargarRegistro(); }
});

registroTableBody.addEventListener("click", (event) => {
    const boton = event.target.closest("[data-registro-detalle]");
    if (!boton) return;

    const item = registroItems[Number(boton.dataset.registroDetalle)];
    if (!item) return;

    abrirDrawer(
        "Detalle de registro",
        formatDateTime(item.creado_en),
        `
            <p><strong>Usuario afectado:</strong> ${escapeHtml(item.usuario_afectado_nombre) || "Usuario eliminado"}</p>
            <p><strong>Evento:</strong> ${REGISTRO_EVENTO_LABEL[item.evento] || item.evento}</p>
            <p><strong>Realizado por:</strong> ${escapeHtml(item.actor_nombre) || "Sistema"}</p>
            ${item.detalle ? `<p><strong>Detalle:</strong></p><pre class="field-help">${escapeHtml(JSON.stringify(item.detalle, null, 2))}</pre>` : ""}
        `
    );
});

// ════════════════════════ ERRORES ════════════════════════
const erroresSearch = document.getElementById("erroresSearch");
const erroresStatusCode = document.getElementById("erroresStatusCode");
const erroresDesde = document.getElementById("erroresDesde");
const erroresHasta = document.getElementById("erroresHasta");
const erroresClearButton = document.getElementById("erroresClearButton");
const erroresSummary = document.getElementById("erroresSummary");
const erroresTableBody = document.getElementById("erroresTableBody");
const erroresListSummary = document.getElementById("erroresListSummary");
const erroresPrevPage = document.getElementById("erroresPrevPage");
const erroresNextPage = document.getElementById("erroresNextPage");

let erroresCargados = false;
let erroresItems = [];
let erroresState = { page: 1, totalPages: 1 };

function renderErroresRow(item, indice) {
    return `
        <tr>
            <td data-label="Fecha">${formatDateTime(item.creado_en)}</td>
            <td data-label="Método">${escapeHtml(item.metodo)}</td>
            <td class="td-principal" data-label="Ruta">${escapeHtml(item.ruta)}</td>
            <td data-label="Código"><span class="badge badge-rojo">${item.status_code}</span></td>
            <td data-label="Mensaje">${escapeHtml(item.mensaje)}</td>
            <td class="td-accion"><button type="button" class="btn-secondary" data-error-detalle="${indice}">Ver detalle</button></td>
        </tr>
    `;
}

async function cargarErrores() {
    try {
        erroresTableBody.innerHTML = '<tr><td colspan="6" class="dash-empty">Cargando...</td></tr>';
        const resultado = await window.VehiAmb.api.getLogsErrores({
            search: erroresSearch.value.trim() || undefined,
            status_code: erroresStatusCode.value || undefined,
            desde: erroresDesde.value || undefined,
            hasta: erroresHasta.value || undefined,
            page: erroresState.page,
            limit: 20
        });

        erroresItems = resultado.items;
        erroresState.totalPages = resultado.totalPages;

        erroresTableBody.innerHTML = resultado.items.length
            ? resultado.items.map(renderErroresRow).join("")
            : '<tr><td colspan="6" class="dash-empty">Sin errores registrados</td></tr>';

        erroresSummary.textContent = `${resultado.total} registros encontrados`;
        erroresListSummary.textContent = `Página ${resultado.page} de ${resultado.totalPages} · ${resultado.total} registros`;
        erroresPrevPage.disabled = erroresState.page <= 1;
        erroresNextPage.disabled = erroresState.page >= erroresState.totalPages;
        erroresCargados = true;
    } catch (error) {
        console.error(error);
        erroresTableBody.innerHTML = '<tr><td colspan="6" class="dash-empty">No fue posible cargar los errores</td></tr>';
    }
}

document.getElementById("erroresFilterForm").addEventListener("submit", (event) => event.preventDefault());
[erroresStatusCode, erroresDesde, erroresHasta].forEach((input) => {
    input.addEventListener("change", () => { erroresState.page = 1; cargarErrores(); });
});

let erroresSearchDebounce;
erroresSearch.addEventListener("input", () => {
    clearTimeout(erroresSearchDebounce);
    erroresSearchDebounce = setTimeout(() => { erroresState.page = 1; cargarErrores(); }, 300);
});

erroresClearButton.addEventListener("click", () => {
    document.getElementById("erroresFilterForm").reset();
    erroresState.page = 1;
    cargarErrores();
});

erroresPrevPage.addEventListener("click", () => {
    if (erroresState.page > 1) { erroresState.page -= 1; cargarErrores(); }
});
erroresNextPage.addEventListener("click", () => {
    if (erroresState.page < erroresState.totalPages) { erroresState.page += 1; cargarErrores(); }
});

erroresTableBody.addEventListener("click", (event) => {
    const boton = event.target.closest("[data-error-detalle]");
    if (!boton) return;

    const item = erroresItems[Number(boton.dataset.errorDetalle)];
    if (!item) return;

    abrirDrawer(
        `Error ${item.status_code}`,
        formatDateTime(item.creado_en),
        `
            <p><strong>Método:</strong> ${escapeHtml(item.metodo)}</p>
            <p><strong>Ruta:</strong> ${escapeHtml(item.ruta)}</p>
            <p><strong>Usuario:</strong> ${escapeHtml(item.usuario_nombre) || "No identificado"}</p>
            <p><strong>IP:</strong> ${escapeHtml(item.ip) || "--"}</p>
            <p><strong>Mensaje:</strong> ${escapeHtml(item.mensaje)}</p>
            ${item.stack ? `<p><strong>Stack trace:</strong></p><pre class="field-help">${escapeHtml(item.stack)}</pre>` : ""}
        `
    );
});

// ════════════════════════ NOTIFICACIONES ════════════════════════
const notificacionesSearch = document.getElementById("notificacionesSearch");
const notificacionesCategoria = document.getElementById("notificacionesCategoria");
const notificacionesPrioridad = document.getElementById("notificacionesPrioridad");
const notificacionesEstado = document.getElementById("notificacionesEstado");
const notificacionesDesde = document.getElementById("notificacionesDesde");
const notificacionesHasta = document.getElementById("notificacionesHasta");
const notificacionesClearButton = document.getElementById("notificacionesClearButton");
const notificacionesSummary = document.getElementById("notificacionesSummary");
const notificacionesTableBody = document.getElementById("notificacionesTableBody");
const notificacionesListSummary = document.getElementById("notificacionesListSummary");
const notificacionesPrevPage = document.getElementById("notificacionesPrevPage");
const notificacionesNextPage = document.getElementById("notificacionesNextPage");

let notificacionesCargadas = false;
let notificacionesItems = [];
let notificacionesState = { page: 1, totalPages: 1 };

const NOTIFICACION_ESTADO_LABEL = { no_leida: "No leída", leida: "Leída", archivada: "Archivada" };
const NOTIFICACION_ESTADO_CLASS = { no_leida: "badge-amarillo", leida: "badge-verde", archivada: "badge-gris" };

function renderNotificacionRow(item, indice) {
    const categoria = window.VehiAmb.notifConfig.categoriaConfig(item.categoria);
    const prioridad = window.VehiAmb.notifConfig.prioridadConfig(item.prioridad);

    return `
        <tr>
            <td data-label="Fecha">${formatDateTime(item.fecha_creacion)}</td>
            <td data-label="Destinatario">${escapeHtml(item.usuario_nombre) || "Usuario eliminado"}</td>
            <td data-label="Categoría">${categoria.icono} ${escapeHtml(categoria.label)}</td>
            <td data-label="Prioridad">${prioridad.icono} ${escapeHtml(prioridad.label)}</td>
            <td class="td-principal" data-label="Título">${escapeHtml(item.titulo) || "--"}</td>
            <td data-label="Estado"><span class="badge ${NOTIFICACION_ESTADO_CLASS[item.estado] || "badge-gris"}">${NOTIFICACION_ESTADO_LABEL[item.estado] || item.estado}</span></td>
            <td class="td-accion"><button type="button" class="btn-secondary" data-notificacion-detalle="${indice}">Ver detalle</button></td>
        </tr>
    `;
}

async function cargarNotificaciones() {
    try {
        notificacionesTableBody.innerHTML = '<tr><td colspan="7" class="dash-empty">Cargando...</td></tr>';
        const resultado = await window.VehiAmb.api.getLogsNotificaciones({
            search: notificacionesSearch.value.trim() || undefined,
            categoria: notificacionesCategoria.value || undefined,
            prioridad: notificacionesPrioridad.value || undefined,
            estado: notificacionesEstado.value || undefined,
            desde: notificacionesDesde.value || undefined,
            hasta: notificacionesHasta.value || undefined,
            page: notificacionesState.page,
            limit: 20
        });

        notificacionesItems = resultado.items;
        notificacionesState.totalPages = resultado.totalPages;

        notificacionesTableBody.innerHTML = resultado.items.length
            ? resultado.items.map(renderNotificacionRow).join("")
            : '<tr><td colspan="7" class="dash-empty">Sin notificaciones registradas</td></tr>';

        notificacionesSummary.textContent = `${resultado.total} registros encontrados`;
        notificacionesListSummary.textContent = `Página ${resultado.page} de ${resultado.totalPages} · ${resultado.total} registros`;
        notificacionesPrevPage.disabled = notificacionesState.page <= 1;
        notificacionesNextPage.disabled = notificacionesState.page >= notificacionesState.totalPages;
        notificacionesCargadas = true;
    } catch (error) {
        console.error(error);
        notificacionesTableBody.innerHTML = '<tr><td colspan="7" class="dash-empty">No fue posible cargar las notificaciones</td></tr>';
    }
}

document.getElementById("notificacionesFilterForm").addEventListener("submit", (event) => event.preventDefault());
[notificacionesCategoria, notificacionesPrioridad, notificacionesEstado, notificacionesDesde, notificacionesHasta].forEach((input) => {
    input.addEventListener("change", () => { notificacionesState.page = 1; cargarNotificaciones(); });
});

let notificacionesSearchDebounce;
notificacionesSearch.addEventListener("input", () => {
    clearTimeout(notificacionesSearchDebounce);
    notificacionesSearchDebounce = setTimeout(() => { notificacionesState.page = 1; cargarNotificaciones(); }, 300);
});

notificacionesClearButton.addEventListener("click", () => {
    document.getElementById("notificacionesFilterForm").reset();
    notificacionesState.page = 1;
    cargarNotificaciones();
});

notificacionesPrevPage.addEventListener("click", () => {
    if (notificacionesState.page > 1) { notificacionesState.page -= 1; cargarNotificaciones(); }
});
notificacionesNextPage.addEventListener("click", () => {
    if (notificacionesState.page < notificacionesState.totalPages) { notificacionesState.page += 1; cargarNotificaciones(); }
});

notificacionesTableBody.addEventListener("click", (event) => {
    const boton = event.target.closest("[data-notificacion-detalle]");
    if (!boton) return;

    const item = notificacionesItems[Number(boton.dataset.notificacionDetalle)];
    if (!item) return;

    const categoria = window.VehiAmb.notifConfig.categoriaConfig(item.categoria);
    const prioridad = window.VehiAmb.notifConfig.prioridadConfig(item.prioridad);

    abrirDrawer(
        item.titulo || "Notificación",
        formatDateTime(item.fecha_creacion),
        `
            <p><strong>Destinatario:</strong> ${escapeHtml(item.usuario_nombre) || "Usuario eliminado"} ${item.usuario_email ? `(${escapeHtml(item.usuario_email)})` : ""}</p>
            <p><strong>Categoría:</strong> ${categoria.icono} ${escapeHtml(categoria.label)}</p>
            <p><strong>Prioridad:</strong> ${prioridad.icono} ${escapeHtml(prioridad.label)}</p>
            <p><strong>Estado:</strong> ${NOTIFICACION_ESTADO_LABEL[item.estado] || item.estado}</p>
            ${item.vehiculo_placa ? `<p><strong>Vehículo:</strong> ${escapeHtml(item.vehiculo_placa)}</p>` : ""}
            <p><strong>Mensaje:</strong></p>
            <p class="field-help">${escapeHtml(item.mensaje)}</p>
        `
    );
});

// ════════════════════════ SALUD DEL SISTEMA ════════════════════════
// Copia de seguridad, prueba de restauracion, certificado SSL, disco y
// version. Los niveles (ok / advertencia / critico) los decide el backend
// (salud-sistema.service.js); aqui solo se pintan.
const saludResumen = document.getElementById("saludResumen");
const saludTarjetas = document.getElementById("saludTarjetas");
const saludHistorialBody = document.getElementById("saludHistorialBody");

const NIVELES_SALUD = {
    ok: { badge: "badge-verde", texto: "Al día" },
    advertencia: { badge: "badge-amarillo", texto: "Atención" },
    critico: { badge: "badge-rojo", texto: "Crítico" },
    desconocido: { badge: "badge-gris", texto: "Sin datos" }
};

let saludSondeo = null;
let saludCargando = false;

function detenerSondeoSalud() {
    if (saludSondeo) clearTimeout(saludSondeo);
    saludSondeo = null;
}

function formatBytes(bytes) {
    if (bytes === null || bytes === undefined) return "--";
    const unidades = ["B", "KB", "MB", "GB", "TB"];
    let valor = Number(bytes);
    let i = 0;
    while (valor >= 1024 && i < unidades.length - 1) {
        valor /= 1024;
        i += 1;
    }
    return `${valor.toLocaleString("es-CO", { maximumFractionDigits: valor < 10 && i > 0 ? 1 : 0 })} ${unidades[i]}`;
}

function formatDuracionLarga(ms) {
    if (ms === null || ms === undefined) return "--";
    if (ms < 60000) return formatDuracion(ms);
    const min = Math.floor(ms / 60000);
    const seg = Math.round((ms % 60000) / 1000);
    return `${min} min ${seg} s`;
}

function haceCuanto(fecha) {
    if (!fecha) return "--";
    const minutos = Math.round((Date.now() - new Date(fecha).getTime()) / 60000);
    if (minutos < 1) return "Hace un momento";
    if (minutos < 60) return `Hace ${minutos} min`;
    const horas = Math.round(minutos / 60);
    if (horas < 48) return `Hace ${horas} ${horas === 1 ? "hora" : "horas"}`;
    return `Hace ${Math.round(horas / 24)} días`;
}

function badgeNivel(nivel) {
    const info = NIVELES_SALUD[nivel] || NIVELES_SALUD.desconocido;
    return `<span class="badge ${info.badge}">${info.texto}</span>`;
}

function filaDato(etiqueta, valorHtml) {
    return `<div class="salud-dato"><dt>${escapeHtml(etiqueta)}</dt><dd>${valorHtml}</dd></div>`;
}

function tarjetaSalud({ clave, titulo, nivel, principal, secundario, datos = [], avisos = [], error, acciones = "" }) {
    return `
        <article class="salud-card salud-card--${escapeHtml(nivel)}" data-salud="${escapeHtml(clave)}">
            <header class="salud-card-head">
                <h3>${escapeHtml(titulo)}</h3>
                ${badgeNivel(nivel)}
            </header>
            <div class="salud-principal">${principal}</div>
            ${secundario ? `<div class="salud-secundario">${secundario}</div>` : ""}
            ${error ? `<div class="salud-error" role="alert">${escapeHtml(error)}</div>` : ""}
            ${avisos.map((aviso) => `<div class="salud-aviso">${escapeHtml(aviso)}</div>`).join("")}
            ${datos.length ? `<dl class="salud-datos">${datos.join("")}</dl>` : ""}
            ${acciones ? `<div class="salud-acciones">${acciones}</div>` : ""}
        </article>
    `;
}

function etiquetaResultado(estado) {
    if (estado === "exitoso") return `<span class="badge badge-verde">Correcta</span>`;
    if (estado === "fallido") return `<span class="badge badge-rojo">Falló</span>`;
    if (estado === "en_curso") return `<span class="badge badge-amarillo">En curso</span>`;
    return `<span class="badge badge-gris">${escapeHtml(estado || "--")}</span>`;
}

function botonTarea(tipo, texto, salud) {
    const ocupado = Boolean(salud.tarea_en_curso);
    return `<button type="button" class="btn-secondary" data-salud-tarea="${tipo}" ${ocupado ? "disabled" : ""}>${escapeHtml(texto)}</button>`;
}

function tarjetaRespaldo(salud) {
    const r = salud.respaldo;
    const enCurso = r.ultima?.estado === "en_curso";
    const avisos = [];
    if (r.carpeta.por_defecto) {
        avisos.push("BACKUP_DIR no está configurado: las copias quedan dentro de la carpeta del proyecto. Debería apuntar a otro disco o a una carpeta de red.");
    }
    if (r.sin_historial) {
        avisos.push("Las copias anteriores a esta versión no dejaron registro: la fecha se toma del archivo más reciente de la carpeta.");
    }
    if (r.carpeta.error) avisos.push(`No se pudo leer la carpeta de copias: ${r.carpeta.error}`);

    const datos = [];
    if (r.ultima && !enCurso) {
        datos.push(filaDato("Último intento", `${etiquetaResultado(r.ultima.estado)} ${escapeHtml(formatDateTime(r.ultima.iniciado_en))}`));
    }
    if (r.ultima_exitosa) {
        datos.push(filaDato("Tamaño de la copia", escapeHtml(formatBytes(r.ultima_exitosa.tamano_bytes))));
        datos.push(filaDato("Duración", escapeHtml(formatDuracionLarga(r.ultima_exitosa.duracion_ms))));
    }
    datos.push(filaDato("Programación", escapeHtml(r.programacion)));
    datos.push(filaDato(
        "Copias guardadas",
        r.carpeta.cantidad
            ? `${r.carpeta.cantidad} (${escapeHtml(formatBytes(r.carpeta.tamano_total_bytes))}) · se conservan ${escapeHtml(r.retencion_dias)} días`
            : "Ninguna"
    ));
    datos.push(filaDato("Carpeta", `<span class="salud-ruta">${escapeHtml(r.carpeta.ruta)}</span>`));

    return tarjetaSalud({
        clave: "respaldo",
        titulo: "Copia de seguridad",
        nivel: r.nivel,
        principal: enCurso ? "Copia en curso…" : escapeHtml(r.fecha_ultima_buena ? haceCuanto(r.fecha_ultima_buena) : "Nunca"),
        secundario: enCurso
            ? `Iniciada ${escapeHtml(formatDateTime(r.ultima.iniciado_en))}`
            : r.fecha_ultima_buena
                ? `Última copia correcta: ${escapeHtml(formatDateTime(r.fecha_ultima_buena))}`
                : "No se ha hecho ninguna copia correcta",
        error: r.ultima?.estado === "fallido" ? `El último intento falló: ${r.ultima.error || "sin detalle"}` : null,
        avisos,
        datos,
        acciones: botonTarea("respaldo", enCurso ? "Copia en curso…" : "Hacer copia ahora", salud)
    });
}

function tarjetaRestauracion(salud) {
    const r = salud.restauracion;
    const enCurso = r.ultima?.estado === "en_curso";
    const ultimaBuena = r.ultima_exitosa;
    const d = ultimaBuena?.detalle || {};
    const datos = [];

    if (r.ultima && !enCurso) {
        datos.push(filaDato("Último intento", `${etiquetaResultado(r.ultima.estado)} ${escapeHtml(formatDateTime(r.ultima.iniciado_en))}`));
    }
    if (ultimaBuena) {
        if (d.archivo_fecha) datos.push(filaDato("Copia probada", `Del ${escapeHtml(formatDateTime(d.archivo_fecha))}`));
        if (d.tablas !== undefined) {
            datos.push(filaDato("Tablas restauradas", `${escapeHtml(d.tablas)} de ${escapeHtml(d.tablas_produccion)}`));
        }
        if (d.filas_totales !== undefined) datos.push(filaDato("Filas restauradas", escapeHtml(Number(d.filas_totales).toLocaleString("es-CO"))));
        if (d.filas_clave) {
            const claves = Object.entries(d.filas_clave)
                .filter(([, n]) => n !== null)
                .map(([tabla, n]) => `${tabla}: ${Number(n).toLocaleString("es-CO")}`)
                .join(" · ");
            if (claves) datos.push(filaDato("Registros clave", escapeHtml(claves)));
        }
        datos.push(filaDato("Duración", escapeHtml(formatDuracionLarga(ultimaBuena.duracion_ms))));
    }
    datos.push(filaDato("Programación", escapeHtml(r.programacion)));

    const avisos = [];
    if (ultimaBuena && d.tablas_faltantes?.length) {
        avisos.push(`Tablas que hoy existen y no estaban en la copia: ${d.tablas_faltantes.join(", ")}. Puede ser normal si se actualizó la app después de la copia.`);
    }

    return tarjetaSalud({
        clave: "restauracion",
        titulo: "Prueba de restauración",
        nivel: r.nivel,
        principal: enCurso ? "Prueba en curso…" : escapeHtml(ultimaBuena ? haceCuanto(ultimaBuena.finalizado_en) : "Nunca"),
        secundario: enCurso
            ? "Cargando la última copia en una base de datos aparte"
            : ultimaBuena
                ? "La última copia se cargó completa en una base de datos aparte"
                : "Se carga la última copia en una base de datos aparte para comprobar que sirve",
        error: r.ultima?.estado === "fallido" ? `La última prueba falló: ${r.ultima.error || "sin detalle"}` : null,
        avisos,
        datos,
        acciones: botonTarea("prueba-restauracion", enCurso ? "Prueba en curso…" : "Probar restauración ahora", salud)
    });
}

function tarjetaCertificado(salud) {
    const c = salud.certificado;
    const datos = [];
    if (c.host) datos.push(filaDato("Dominio", `<span class="salud-ruta">${escapeHtml(c.host)}</span>`));
    if (c.valido_hasta) {
        datos.push(filaDato("Vence", escapeHtml(formatDate(c.valido_hasta))));
        datos.push(filaDato("Emitido", escapeHtml(formatDate(c.valido_desde))));
    }
    if (c.emisor) datos.push(filaDato("Emisor", escapeHtml(c.emisor)));

    let principal = "--";
    if (typeof c.dias_restantes === "number") {
        principal = c.dias_restantes < 0 ? "Vencido" : `${c.dias_restantes} ${c.dias_restantes === 1 ? "día" : "días"}`;
    }

    return tarjetaSalud({
        clave: "certificado",
        titulo: "Certificado SSL",
        nivel: c.nivel,
        principal: escapeHtml(principal),
        secundario: typeof c.dias_restantes === "number" ? "Hasta que vence el certificado del sitio" : escapeHtml(c.resumen),
        error: c.error || (c.error_autorizacion ? `Certificado no válido: ${c.error_autorizacion}` : null),
        datos
    });
}

function tarjetaDisco(salud) {
    const d = salud.disco;
    const barras = d.discos.map((disco) => {
        if (typeof disco.pct_libre !== "number") {
            return `<div class="salud-disco"><div class="salud-disco-titulo">${escapeHtml(disco.etiqueta)}</div><div class="salud-error">${escapeHtml(disco.error || "No se pudo medir")}</div></div>`;
        }
        const usado = Math.max(0, Math.min(100, 100 - disco.pct_libre));
        return `
            <div class="salud-disco">
                <div class="salud-disco-titulo">
                    <span>${escapeHtml(disco.etiqueta)}</span>
                    <span class="salud-disco-unidad">${escapeHtml(disco.unidad.toUpperCase())}</span>
                </div>
                <div class="salud-barra salud-barra--${escapeHtml(disco.nivel)}" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(usado)}" aria-label="Espacio usado">
                    <span style="width:${usado.toFixed(1)}%"></span>
                </div>
                <div class="salud-disco-texto">${escapeHtml(formatBytes(disco.libre_bytes))} libres de ${escapeHtml(formatBytes(disco.total_bytes))} (${escapeHtml(disco.pct_libre.toLocaleString("es-CO"))} %)</div>
            </div>
        `;
    }).join("");

    return tarjetaSalud({
        clave: "disco",
        titulo: "Espacio en disco",
        nivel: d.nivel,
        principal: escapeHtml(d.resumen),
        secundario: barras,
        avisos: d.avisos
    });
}

function tarjetaVersion(salud) {
    const v = salud.version;
    const datos = [];
    if (v.commit?.fecha) datos.push(filaDato("Fecha del cambio", escapeHtml(formatDateTime(v.commit.fecha))));
    datos.push(filaDato("Backend iniciado", `${escapeHtml(formatDateTime(v.servidor_iniciado_en))} <span class="salud-tenue">(${escapeHtml(haceCuanto(v.servidor_iniciado_en).toLowerCase())})</span>`));
    if (v.rama) datos.push(filaDato("Rama", escapeHtml(v.rama)));
    datos.push(filaDato("Node.js", escapeHtml(v.node)));

    const avisos = [];
    if (v.pendiente_reinicio) {
        const nuevo = v.commit_en_disco;
        avisos.push(
            `Se descargó una versión más nueva${nuevo ? ` (${nuevo.hash_corto}${nuevo.mensaje ? `: ${nuevo.mensaje}` : ""})` : ""}, pero el backend no se ha reiniciado: sigue corriendo la anterior.`
        );
    }

    return tarjetaSalud({
        clave: "version",
        titulo: "Versión desplegada",
        nivel: v.nivel,
        principal: v.commit ? `<code class="salud-commit">${escapeHtml(v.commit.hash_corto)}</code>` : escapeHtml(v.resumen),
        secundario: v.commit?.mensaje ? escapeHtml(v.commit.mensaje) : "",
        avisos,
        datos
    });
}

function detalleEjecucion(item) {
    if (item.estado === "fallido") {
        const texto = item.error || "Sin detalle";
        return `<span class="salud-error-texto salud-detalle-recortado" title="${escapeHtml(texto)}">${escapeHtml(texto)}</span>`;
    }
    if (item.estado === "en_curso") return "En curso…";
    if (item.tipo === "backup") return escapeHtml(`${formatBytes(item.tamano_bytes)}${item.archivo ? ` · ${item.archivo}` : ""}`);
    const d = item.detalle || {};
    if (d.tablas !== undefined) {
        return escapeHtml(`${d.tablas} de ${d.tablas_produccion} tablas · ${Number(d.filas_totales || 0).toLocaleString("es-CO")} filas`);
    }
    return "--";
}

function renderHistorialSalud(historial) {
    if (!historial.length) {
        saludHistorialBody.innerHTML = `<tr><td colspan="6" class="dash-empty">Todavía no hay ejecuciones registradas. La primera copia automática quedará aquí, o puedes hacer una ahora.</td></tr>`;
        return;
    }
    saludHistorialBody.innerHTML = historial.map((item) => `
        <tr>
            <td data-label="Fecha">${escapeHtml(formatDateTime(item.iniciado_en))}</td>
            <td class="td-principal" data-label="Tarea">${item.tipo === "backup" ? "Copia de seguridad" : "Prueba de restauración"}</td>
            <td data-label="Resultado">${etiquetaResultado(item.estado)}</td>
            <td data-label="Quién">${item.origen === "manual" ? escapeHtml(item.usuario_nombre || "Manual") : "Automática"}</td>
            <td data-label="Duración">${escapeHtml(formatDuracionLarga(item.duracion_ms))}</td>
            <td data-label="Detalle" class="salud-td-detalle">${detalleEjecucion(item)}</td>
        </tr>
    `).join("");
}

function renderSalud(salud) {
    const info = NIVELES_SALUD[salud.nivel] || NIVELES_SALUD.desconocido;
    const texto = salud.pendientes
        ? `${salud.pendientes} ${salud.pendientes === 1 ? "punto requiere" : "puntos requieren"} atención`
        : "Todo en orden";
    saludResumen.className = `salud-resumen salud-resumen--${salud.nivel}`;
    saludResumen.innerHTML = `
        <span class="badge ${info.badge}">${info.texto}</span>
        <span class="salud-resumen-texto">${escapeHtml(texto)}</span>
        <span class="salud-resumen-hora">Revisado ${escapeHtml(formatDateTime(salud.generado_en))}</span>
        <button type="button" class="btn-secondary" id="saludActualizar">Actualizar</button>
    `;

    saludTarjetas.innerHTML = [
        tarjetaRespaldo(salud),
        tarjetaRestauracion(salud),
        tarjetaCertificado(salud),
        tarjetaDisco(salud),
        tarjetaVersion(salud)
    ].join("");

    renderHistorialSalud(salud.historial || []);
}

async function cargarSalud() {
    if (saludCargando) return;
    saludCargando = true;
    detenerSondeoSalud();
    try {
        const salud = await window.VehiAmb.api.getSaludSistema();
        renderSalud(salud);
        // Mientras corre una copia o una prueba, se vuelve a consultar sola
        // hasta que termine (solo si la pestaña sigue abierta).
        const enCurso = salud.tarea_en_curso
            || salud.respaldo.ultima?.estado === "en_curso"
            || salud.restauracion.ultima?.estado === "en_curso";
        if (enCurso && vistaActual === "salud") {
            saludSondeo = setTimeout(cargarSalud, 4000);
        }
    } catch (error) {
        console.error(error);
        saludResumen.className = "salud-resumen salud-resumen--critico";
        saludResumen.innerHTML = `<span class="salud-resumen-texto">${escapeHtml(error.message || "No se pudo cargar la salud del sistema")}</span>`;
    } finally {
        saludCargando = false;
    }
}

saludResumen.addEventListener("click", (event) => {
    if (event.target.closest("#saludActualizar")) cargarSalud();
});

saludTarjetas.addEventListener("click", async (event) => {
    const boton = event.target.closest("[data-salud-tarea]");
    if (!boton || boton.disabled) return;

    saludTarjetas.querySelectorAll("[data-salud-tarea]").forEach((b) => { b.disabled = true; });
    try {
        await window.VehiAmb.api.lanzarTareaRespaldo(boton.dataset.saludTarea);
        window.VehiAmb.ui.showMessage(
            mensaje,
            boton.dataset.saludTarea === "respaldo"
                ? "Copia de seguridad iniciada. El resultado aparecerá aquí al terminar."
                : "Prueba de restauración iniciada. El resultado aparecerá aquí al terminar.",
            "success"
        );
    } catch (error) {
        window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudo iniciar la tarea", "error");
    }
    cargarSalud();
});

document.addEventListener("DOMContentLoaded", () => {
    // Metricas sin fechas: el backend usa los ultimos 30 dias. (Antes se
    // ponia "Desde = hoy" y la grafica mostraba un solo punto.)
    registroDesde.value = hoyISO();

    // Enlace desde una alerta de seguridad (accion "ver_accesos"):
    // admin-logs.html?vista=accesos&buscar=correo abre Accesos ya filtrado
    // por la cuenta afectada.
    const params = new URLSearchParams(window.location.search);
    if (params.get("vista") === "accesos") {
        vistaActual = "accesos";
        accesosSearch.value = params.get("buscar") || "";
        actualizarTabsUI();
        cargarAccesos();
        return;
    }

    // Enlace desde un aviso de copia de seguridad fallida ("ver_salud_sistema").
    if (params.get("vista") === "salud") {
        vistaActual = "salud";
        actualizarTabsUI();
        cargarSalud();
        return;
    }

    actualizarTabsUI();
    cargarMetricas();
});
