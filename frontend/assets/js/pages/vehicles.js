const container = document.getElementById("vehiculosContainer");
const loader = document.getElementById("loader");
const emptyState = document.getElementById("vehiculosEmptyState");
const paginationBar = document.getElementById("paginationBar");
const paginationSummary = document.getElementById("paginationSummary");
const filterSummary = document.getElementById("filterSummary");

const vehiculosFilterForm = document.getElementById("vehiculosFilterForm");
vehiculosFilterForm?.addEventListener("submit", (event) => event.preventDefault());

const searchInput = document.getElementById("searchInput");
const filterEstado = document.getElementById("filterEstado");
const filterTipoVehiculo = document.getElementById("filterTipoVehiculo");
const filterMarca = document.getElementById("filterMarca");
const sortSelect = document.getElementById("sortSelect");
const pageSizeSelect = document.getElementById("pageSizeSelect");
const clearFiltersButton = document.getElementById("clearFiltersButton");
const emptyStateClearButton = document.getElementById("emptyStateClearButton");

// En mobile el panel de filtros (todo menos el buscador) arranca oculto
// detras de este boton -- ver el media query de .vehicles-toolbar-panel en
// styles.css. En desktop el boton esta oculto y el panel siempre visible,
// asi que este listener no le cambia nada a esa vista.
const toggleFiltersButton = document.getElementById("toggleFiltersButton");
const vehiclesToolbarPanel = document.getElementById("vehiclesToolbarPanel");
toggleFiltersButton?.addEventListener("click", () => {
    const abierto = vehiclesToolbarPanel.classList.toggle("is-open");
    toggleFiltersButton.setAttribute("aria-expanded", String(abierto));
    toggleFiltersButton.textContent = abierto ? "Filtros ▲" : "Filtros ▾";
});

const paginationFirst = document.getElementById("paginationFirst");
const paginationPrev = document.getElementById("paginationPrev");
const paginationNext = document.getElementById("paginationNext");
const paginationLast = document.getElementById("paginationLast");

const STORAGE_KEY = "vehiamb.vehiculos.filtros";

const DEFAULT_FILTERS = {
    search: "",
    estado: "",
    tipo: "",
    marca: "",
    sort: "recientes",
    page: 1,
    limit: 20
};

const ESTADOS = {
    activo: { label: "Activo", badge: "badge-verde" },
    reparacion: { label: "En reparación", badge: "badge-amarillo" },
    fuera_servicio: { label: "Fuera de servicio", badge: "badge-rojo" },
    dado_de_baja: { label: "Dado de baja", badge: "badge-gris" }
};

let filters = loadFilters();
let lastMeta = { page: 1, totalPages: 1, total: 0 };

function loadFilters() {
    try {
        const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY));
        if (!stored || typeof stored !== "object") return { ...DEFAULT_FILTERS };
        return { ...DEFAULT_FILTERS, ...stored };
    } catch (error) {
        return { ...DEFAULT_FILTERS };
    }
}

function saveFilters() {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
}

function debounce(fn, delay) {
    let timeoutId;
    return (...args) => {
        window.clearTimeout(timeoutId);
        timeoutId = window.setTimeout(() => fn(...args), delay);
    };
}

function formatKm(value) {
    return new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 }).format(Number(value || 0));
}

function applyFiltersToForm() {
    searchInput.value = filters.search;
    filterEstado.value = filters.estado;
    filterTipoVehiculo.value = filters.tipo;
    filterMarca.value = filters.marca;
    sortSelect.value = filters.sort;
    pageSizeSelect.value = String(filters.limit);
}

async function loadMarcas() {
    try {
        const marcas = await window.VehiAmb.api.getMarcasVehiculos();
        const previousValue = filters.marca;

        filterMarca.innerHTML = '<option value="">Marca: todas</option>' + marcas
            .map((marca) => `<option value="${escapeHtml(marca)}">${escapeHtml(marca)}</option>`)
            .join("");

        if (previousValue && marcas.includes(previousValue)) {
            filterMarca.value = previousValue;
        }
    } catch (error) {
        console.error("No fue posible cargar las marcas:", error);
    }
}

function renderCard(vehiculo) {
    const estadoInfo = ESTADOS[vehiculo.estado] || ESTADOS.activo;
    const fotoPlaceholder = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 13l1.5-4.5A2 2 0 0 1 6.4 7h11.2a2 2 0 0 1 1.9 1.5L21 13"/>
            <path d="M3 13h18v5a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>
            <circle cx="7.5" cy="16" r="1.2"/>
            <circle cx="16.5" cy="16" r="1.2"/>
        </svg>
    `;
    const foto = vehiculo.imagen_url
        ? `<img src="${escapeHtml(window.VehiAmb.api.getAssetUrl(vehiculo.imagen_url))}" alt="Imagen de ${escapeHtml(vehiculo.placa) || "vehículo"}">`
        : fotoPlaceholder;

    const puedeEditar = window.VehiAmb.auth.hasPermission("vehicles.edit");
    const puedeRegistrarMantenimiento = window.VehiAmb.auth.hasPermission("maintenance.create");
    const puedeVoltear = puedeVerResumenAlReverso();
    // "(14 días)" va dentro de la misma etiqueta del estado: "En reparación (14 días)".
    const diasEnReparacion = window.VehiAmb.ui.textoDiasEnReparacion(vehiculo);

    return `
        <div class="vehicle-flip" data-id="${vehiculo.id}">
        <div class="vehicle-flip-inner">
        <article class="vehicle-card vehicle-flip-front" data-id="${vehiculo.id}">
            <div class="vehicle-card-photo">
                ${foto}
            </div>

            <div class="vehicle-card-top">
                <span class="plate">${escapeHtml(vehiculo.placa) || "SIN PLACA"}</span>
                <select class="vehicle-status-select badge ${estadoInfo.badge}" data-id="${vehiculo.id}">
                    ${Object.entries(ESTADOS).map(([value, info]) => `
                        <option value="${value}" ${vehiculo.estado === value ? "selected" : ""}>${info.label}${vehiculo.estado === value && diasEnReparacion ? ` ${escapeHtml(diasEnReparacion)}` : ""}</option>
                    `).join("")}
                </select>
            </div>

            <h3>${escapeHtml(vehiculo.marca) || "Marca"} ${escapeHtml(vehiculo.modelo) || "Modelo"}</h3>

            <dl class="vehicle-meta">
                <div>
                    <dt>Código</dt>
                    <dd>${escapeHtml(vehiculo.codigo_interno) || "--"}</dd>
                </div>
                <div>
                    <dt>Modelo</dt>
                    <dd>${vehiculo.anio || "--"}</dd>
                </div>
                <div>
                    <dt>Kilometraje</dt>
                    <dd>${formatKm(vehiculo.kilometraje_actual)} km</dd>
                </div>
            </dl>

            <div class="vehicle-card-actions">
                <a class="vehicle-card-icon-btn" href="vehiculo.html?id=${vehiculo.id}" title="Ver detalle" aria-label="Ver detalle">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z"/>
                        <circle cx="12" cy="12" r="3"/>
                    </svg>
                </a>
                ${puedeEditar ? `
                <a class="vehicle-card-icon-btn" href="add.html?id=${vehiculo.id}" title="Editar" aria-label="Editar">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="3"/>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>
                    </svg>
                </a>` : ""}
                ${puedeRegistrarMantenimiento ? `
                <a class="vehicle-card-icon-btn" href="mantenimientos.html?vehiculo=${vehiculo.id}" title="Registrar mantenimiento" aria-label="Registrar mantenimiento">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"/>
                        <path d="M18.5 2.5a2.12 2.12 0 0 1 3 3L13 14l-4 1 1-4Z"/>
                    </svg>
                </a>` : ""}
                ${puedeVoltear ? `
                <button type="button" class="vehicle-card-icon-btn" data-voltear title="Ver documentos y mantenimiento" aria-label="Ver documentos y mantenimiento">
                    ${ICON_VOLTEAR}
                </button>` : ""}
            </div>
        </article>
        ${puedeVoltear ? renderReverso(vehiculo) : ""}
        </div>
        </div>
    `;
}

// ---------------------------------------------------------------------------
// Reverso de la tarjeta: estado de documentos y mantenimiento. Se pide al API
// solo la primera vez que se voltea cada tarjeta (no al listar), para que la
// lista no dispare 2 consultas extra por vehiculo.
// ---------------------------------------------------------------------------
const ICON_VOLTEAR = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/>
        <path d="M21 3v5h-5"/>
        <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/>
        <path d="M3 21v-5h5"/>
    </svg>
`;

const TIPOS_DOCUMENTO_REVERSO = [
    ["soat", "SOAT"],
    ["tecnomecanica", "RTM"],
    ["seguro", "Póliza"],
    ["licencia_transito", "Licencia de tránsito"]
];

const TIPOS_MANTENIMIENTO_REVERSO = {
    revision: "Revisión general",
    preventivo: "Preventivo",
    correctivo: "Correctivo",
    cambio_aceite: "Cambio de aceite",
    frenos: "Frenos",
    llantas: "Llantas",
    otro: "Otro"
};

const vehiculosPorId = new Map();

function puedeVerResumenAlReverso() {
    const auth = window.VehiAmb.auth;
    return auth.hasPermission("documents.view") || auth.hasPermission("maintenance.view");
}

function renderReverso(vehiculo) {
    vehiculosPorId.set(String(vehiculo.id), vehiculo);

    return `
        <div class="vehicle-card vehicle-flip-back" aria-hidden="true" inert>
            <div class="vehicle-back-head">
                <span class="plate">${escapeHtml(vehiculo.placa) || "SIN PLACA"}</span>
                <span class="vehicle-back-title">Resumen</span>
                <button type="button" class="vehicle-card-icon-btn" data-voltear title="Volver" aria-label="Volver al frente">
                    ${ICON_VOLTEAR}
                </button>
            </div>
            <div class="vehicle-back-body" data-resumen>
                ${window.VehiAmb.ui.truckLoaderHtml("Cargando resumen...")}
            </div>
            <a class="vehicle-back-link" href="vehiculo.html?id=${vehiculo.id}">Ver ficha completa</a>
        </div>
    `;
}

function diasHasta(fecha) {
    if (!fecha) return null;
    const objetivo = new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(objetivo.getTime())) return null;
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return Math.round((objetivo - hoy) / 86400000);
}

function fechaCorta(fecha) {
    if (!fecha) return "--";
    const valor = new Date(`${String(fecha).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(valor.getTime())) return "--";
    return valor.toLocaleDateString("es-CO", { day: "2-digit", month: "short", year: "numeric" });
}

function chipVigencia(documento) {
    if (!documento) return '<span class="vb-chip vb-chip--falta">Falta</span>';

    const dias = diasHasta(documento.fecha_vencimiento);
    if (dias === null) return '<span class="vb-chip vb-chip--ok">Registrado</span>';
    if (dias < 0) return `<span class="vb-chip vb-chip--mal">Vencido hace ${Math.abs(dias)} d</span>`;
    if (dias <= 30) return `<span class="vb-chip vb-chip--alerta">Vence en ${dias} d</span>`;
    return `<span class="vb-chip vb-chip--ok">Vigente · ${fechaCorta(documento.fecha_vencimiento)}</span>`;
}

function seccionDocumentos(documentos) {
    if (documentos === null) return "";
    if (documentos instanceof Error) {
        return '<section class="vehicle-back-section"><h4>Documentos</h4><p class="vehicle-back-empty">No fue posible cargarlos</p></section>';
    }

    // Si hay varios del mismo tipo (renovaciones), cuenta el que vence mas tarde.
    const vigentePorTipo = {};
    documentos.forEach((documento) => {
        const actual = vigentePorTipo[documento.tipo];
        if (!actual || String(documento.fecha_vencimiento || "") > String(actual.fecha_vencimiento || "")) {
            vigentePorTipo[documento.tipo] = documento;
        }
    });

    return `
        <section class="vehicle-back-section">
            <h4>Documentos</h4>
            ${TIPOS_DOCUMENTO_REVERSO.map(([tipo, etiqueta]) => `
                <div class="vehicle-back-row">
                    <span>${etiqueta}</span>
                    ${chipVigencia(vigentePorTipo[tipo])}
                </div>
            `).join("")}
        </section>
    `;
}

function seccionMantenimiento(vehiculo, mantenimientos) {
    if (mantenimientos === null) return "";
    if (mantenimientos instanceof Error) {
        return '<section class="vehicle-back-section"><h4>Mantenimiento</h4><p class="vehicle-back-empty">No fue posible cargarlo</p></section>';
    }

    const hoy = new Date().toISOString().slice(0, 10);
    const realizados = mantenimientos.filter((item) => String(item.fecha || "").slice(0, 10) <= hoy);
    const ultimo = realizados[0];
    const ultimoAceite = realizados.find((item) => item.tipo === "cambio_aceite");

    let filaAceite = "";
    if (ultimoAceite) {
        const intervalo = Number(vehiculo.intervalo_cambio_aceite_km || 0);
        const proximoKm = Number(ultimoAceite.proximo_cambio_km || 0)
            || (intervalo > 0 ? Number(ultimoAceite.kilometraje || 0) + intervalo : 0);
        const kmActual = Number(vehiculo.kilometraje_actual || 0);

        if (proximoKm) {
            const faltan = proximoKm - kmActual;
            const chip = faltan < 0
                ? `<span class="vb-chip vb-chip--mal">Pasado ${formatKm(Math.abs(faltan))} km</span>`
                : `<span class="vb-chip ${faltan <= 1000 ? "vb-chip--alerta" : "vb-chip--ok"}">Faltan ${formatKm(faltan)} km</span>`;
            filaAceite = `
                <div class="vehicle-back-row">
                    <span>Cambio de aceite<small>a los ${formatKm(proximoKm)} km</small></span>
                    ${chip}
                </div>
            `;
        }
    }

    const diasProximo = diasHasta(vehiculo.proximo_mantenimiento);

    return `
        <section class="vehicle-back-section">
            <h4>Mantenimiento</h4>
            <div class="vehicle-back-row">
                <span>Último${ultimo ? `<small>${escapeHtml(TIPOS_MANTENIMIENTO_REVERSO[ultimo.tipo] || ultimo.tipo)}</small>` : ""}</span>
                <span class="vehicle-back-value">${ultimo ? fechaCorta(ultimo.fecha) : "Sin registros"}</span>
            </div>
            ${vehiculo.proximo_mantenimiento ? `
            <div class="vehicle-back-row">
                <span>Próximo</span>
                <span class="vb-chip ${diasProximo !== null && diasProximo <= 7 ? "vb-chip--alerta" : "vb-chip--ok"}">${fechaCorta(vehiculo.proximo_mantenimiento)}</span>
            </div>` : ""}
            ${filaAceite}
        </section>
    `;
}

async function cargarReverso(flip) {
    if (flip.dataset.resumenCargado) return;
    flip.dataset.resumenCargado = "1";

    const vehiculo = vehiculosPorId.get(flip.dataset.id) || { id: flip.dataset.id };
    const cuerpo = flip.querySelector("[data-resumen]");
    const auth = window.VehiAmb.auth;
    const api = window.VehiAmb.api;

    // Cada consulta va por su lado: si una falla (o no hay permiso) la otra
    // seccion igual se muestra.
    const [documentos, mantenimientos] = await Promise.all([
        auth.hasPermission("documents.view")
            ? api.getDocumentosByVehicle(vehiculo.id).catch((error) => (error instanceof Error ? error : new Error(String(error))))
            : Promise.resolve(null),
        auth.hasPermission("maintenance.view")
            ? api.getMantenimientosByVehicle(vehiculo.id).catch((error) => (error instanceof Error ? error : new Error(String(error))))
            : Promise.resolve(null)
    ]);

    cuerpo.innerHTML = seccionDocumentos(documentos) + seccionMantenimiento(vehiculo, mantenimientos);
}

function voltearTarjeta(flip) {
    const volteada = flip.classList.toggle("is-volteada");
    // Mientras gira, la transicion lenta del volteo manda sobre la rapida de
    // la inclinacion con el mouse (ver .is-girando en styles.css).
    flip.classList.add("is-girando");
    clearTimeout(flip._finGiro);
    flip._finGiro = setTimeout(() => flip.classList.remove("is-girando"), 650);
    const frente = flip.querySelector(".vehicle-flip-front");
    const reverso = flip.querySelector(".vehicle-flip-back");

    frente.toggleAttribute("inert", volteada);
    frente.setAttribute("aria-hidden", String(volteada));
    reverso.toggleAttribute("inert", !volteada);
    reverso.setAttribute("aria-hidden", String(!volteada));

    if (volteada) {
        cargarReverso(flip);
        reverso.querySelector("[data-voltear]")?.focus({ preventScroll: true });
    } else {
        frente.querySelector("[data-voltear]")?.focus({ preventScroll: true });
    }
}

container.addEventListener("click", (event) => {
    const boton = event.target.closest("[data-voltear]");
    if (!boton) return;
    const flip = boton.closest(".vehicle-flip");
    if (flip) voltearTarjeta(flip);
});

function renderPagination(meta) {
    lastMeta = meta;

    if (!meta.total) {
        window.VehiAmb.ui.hide(paginationBar);
        return;
    }

    window.VehiAmb.ui.show(paginationBar);
    paginationSummary.textContent = `Página ${meta.page} de ${meta.totalPages} · ${meta.total} vehículos encontrados`;

    paginationFirst.disabled = meta.page <= 1;
    paginationPrev.disabled = meta.page <= 1;
    paginationNext.disabled = meta.page >= meta.totalPages;
    paginationLast.disabled = meta.page >= meta.totalPages;
}

async function cargarVehiculos() {
    try {
        window.VehiAmb.ui.show(loader);
        filterSummary.textContent = "Cargando vehículos...";

        const resultado = await window.VehiAmb.api.getVehiculos(filters);

        if (filters.page > resultado.totalPages) {
            filters.page = resultado.totalPages;
            saveFilters();
        }

        if (!resultado.items.length) {
            container.innerHTML = "";
            window.VehiAmb.ui.show(emptyState);
            window.VehiAmb.ui.hide(paginationBar);
            filterSummary.textContent = "0 vehículos encontrados.";
            return;
        }

        window.VehiAmb.ui.hide(emptyState);
        vehiculosPorId.clear();
        container.innerHTML = resultado.items.map(renderCard).join("");
        renderPagination(resultado);
        filterSummary.textContent = `${resultado.total} vehículos encontrados.`;
    } catch (error) {
        console.error("Error cargando vehiculos:", error);
        container.innerHTML = '<p class="dash-empty">No fue posible cargar los vehículos</p>';
        window.VehiAmb.ui.hide(emptyState);
        window.VehiAmb.ui.hide(paginationBar);
        filterSummary.textContent = "No fue posible cargar los vehículos.";
    } finally {
        window.VehiAmb.ui.hide(loader);
    }
}

function goToPage(page) {
    filters.page = Math.max(1, page);
    saveFilters();
    cargarVehiculos();
}

function resetFilters() {
    filters = { ...DEFAULT_FILTERS };
    saveFilters();
    applyFiltersToForm();
    cargarVehiculos();
}

const debouncedSearch = debounce(() => {
    filters.search = searchInput.value;
    filters.page = 1;
    saveFilters();
    cargarVehiculos();
}, 300);

searchInput.addEventListener("input", debouncedSearch);

filterEstado.addEventListener("change", () => {
    filters.estado = filterEstado.value;
    filters.page = 1;
    saveFilters();
    cargarVehiculos();
});

filterTipoVehiculo.addEventListener("change", () => {
    filters.tipo = filterTipoVehiculo.value;
    filters.page = 1;
    saveFilters();
    cargarVehiculos();
});

filterMarca.addEventListener("change", () => {
    filters.marca = filterMarca.value;
    filters.page = 1;
    saveFilters();
    cargarVehiculos();
});

sortSelect.addEventListener("change", () => {
    filters.sort = sortSelect.value;
    filters.page = 1;
    saveFilters();
    cargarVehiculos();
});

pageSizeSelect.addEventListener("change", () => {
    filters.limit = Number(pageSizeSelect.value);
    filters.page = 1;
    saveFilters();
    cargarVehiculos();
});

clearFiltersButton.addEventListener("click", resetFilters);
emptyStateClearButton.addEventListener("click", resetFilters);

paginationFirst.addEventListener("click", () => goToPage(1));
paginationPrev.addEventListener("click", () => goToPage(lastMeta.page - 1));
paginationNext.addEventListener("click", () => goToPage(lastMeta.page + 1));
paginationLast.addEventListener("click", () => goToPage(lastMeta.totalPages));

container.addEventListener("change", async (event) => {
    const select = event.target.closest(".vehicle-status-select");
    if (!select) return;

    const { id } = select.dataset;
    const nuevoEstado = select.value;
    const estadoInfo = ESTADOS[nuevoEstado];

    select.className = `vehicle-status-select badge ${estadoInfo.badge}`;
    select.disabled = true;

    try {
        await window.VehiAmb.api.updateEstadoVehiculo(id, nuevoEstado);
        // Recarga para que "N dias en reparacion" arranque (o desaparezca)
        // con la fecha que guardo el backend.
        cargarVehiculos();
    } catch (error) {
        console.error("No fue posible actualizar el estado:", error);
        cargarVehiculos();
    } finally {
        select.disabled = false;
    }
});

document.addEventListener("DOMContentLoaded", async () => {
    const user = await window.VehiAmb.auth.fetchCurrentUser();
    const primerNombre = String(user?.nombre || "").trim().split(" ")[0];
    const saludoEl = document.getElementById("vehiculosSaludoNombre");
    if (saludoEl) saludoEl.textContent = primerNombre;

    // A diferencia de los botones del sidebar (filtrados por sidebar.js
    // segun su data-permission), este link vive en la propia pagina y antes
    // se mostraba siempre, sin chequear el permiso -- hasta un usuario de
    // Consulta lo veia, aunque al hacer clic add.html lo rebotaba.
    if (!window.VehiAmb.auth.hasPermission?.("vehicles.create")) {
        document.getElementById("nuevoVehiculoLink")?.remove();
    }

    applyFiltersToForm();
    loadMarcas();
    cargarVehiculos();
});
