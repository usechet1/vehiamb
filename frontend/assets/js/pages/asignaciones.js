const asignacionForm = document.getElementById("asignacionForm");
const asignacionFormTitle = document.getElementById("asignacionFormTitle");
const asignacionId = document.getElementById("asignacionId");
const asignacionFecha = document.getElementById("asignacionFecha");
const asignacionConductor = document.getElementById("asignacionConductor");
const asignacionVehiculo = document.getElementById("asignacionVehiculo");
const asignacionDestinos = document.getElementById("asignacionDestinos");
const asignacionAgregarDestinoButton = document.getElementById("asignacionAgregarDestinoButton");
const asignacionDestinosLegacyHint = document.getElementById("asignacionDestinosLegacyHint");
const asignacionTelefono = document.getElementById("asignacionTelefono");
const asignacionObservaciones = document.getElementById("asignacionObservaciones");
const asignacionSubmitButton = document.getElementById("asignacionSubmitButton");
const asignacionCancelEditButton = document.getElementById("asignacionCancelEditButton");
const asignacionFormCard = asignacionForm.closest(".section-card");
const asignacionEditBanner = document.getElementById("asignacionEditBanner");
const asignacionEditBannerTitulo = document.getElementById("asignacionEditBannerTitulo");
const asignacionEditBannerDetalle = document.getElementById("asignacionEditBannerDetalle");

const asignacionesFilterForm = document.getElementById("asignacionesFilterForm");
const asignacionesFiltroFecha = document.getElementById("asignacionesFiltroFecha");
const asignacionesTableBody = document.getElementById("asignacionesTableBody");
const asignacionesExportarImagenButton = document.getElementById("asignacionesExportarImagenButton");
const asignacionesExportarExcelButton = document.getElementById("asignacionesExportarExcelButton");
const asignacionesExportarTrigger = document.getElementById("asignacionesExportarTrigger");
const asignacionesExportarPopover = document.getElementById("asignacionesExportarPopover");
const asignacionesResumen = document.getElementById("asignacionesResumen");
const asignacionesVacio = document.getElementById("asignacionesVacio");
const asignacionesBorrador = document.getElementById("asignacionesBorrador");
const asignacionesTablaScroll = asignacionesTableBody.closest(".table-scroll");

const loader = document.getElementById("loader");
const mensaje = document.getElementById("mensaje");

let conductoresCatalogo = [];
let vehiculosRuta = [];
let asignacionesActuales = [];
let departamentosCatalogo = [];
let municipiosIndice = [];
let catalogosCargados = false;

// Borrador de "Copiar del dia anterior": las asignaciones copiadas NO se
// guardan de una vez -- quedan aqui para revisarlas, editarlas o quitarlas,
// y se guardan todas juntas con "Guardar". { fecha, origen, filas: [...] }
let borrador = null;
// Indice de la fila del borrador que se esta editando en el formulario.
let editandoBorradorIndice = null;

// Cada fila = un destino ({ departamento, municipio }) en el orden del
// recorrido. En vez de dos selects en cascada (departamento y luego
// municipio, entre mas de 1.100), un solo campo: se escribe "medel" y se
// elige "Medellin · Antioquia" de la lista. La busqueda ignora tildes y
// mayusculas, y acepta tambien el departamento ("san jose guaviare").
const MAX_OPCIONES_MUNICIPIO = 40;

function normalizarTexto(valor) {
    return String(valor || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

function construirIndiceMunicipios() {
    municipiosIndice = [];
    for (const { departamento, ciudades } of departamentosCatalogo) {
        for (const municipio of ciudades || []) {
            municipiosIndice.push({
                departamento,
                municipio,
                claveMunicipio: normalizarTexto(municipio),
                clave: normalizarTexto(`${municipio} ${departamento}`)
            });
        }
    }
}

function buscarMunicipios(texto) {
    const consulta = normalizarTexto(texto);
    if (!consulta) return [];

    const palabras = consulta.split(/\s+/).filter(Boolean);
    return municipiosIndice
        .filter((item) => palabras.every((palabra) => item.clave.includes(palabra)))
        .sort((a, b) => {
            const aEmpieza = a.claveMunicipio.startsWith(consulta) ? 0 : 1;
            const bEmpieza = b.claveMunicipio.startsWith(consulta) ? 0 : 1;
            return aEmpieza - bEmpieza || a.municipio.localeCompare(b.municipio, "es");
        })
        .slice(0, MAX_OPCIONES_MUNICIPIO);
}

function textoDestino(destino) {
    return `${destino.municipio} · ${destino.departamento}`;
}

function crearFilaDestino(valores = {}) {
    const fila = document.createElement("div");
    fila.className = "asignacion-destino-fila";
    const idLista = `asigDestinoLista${Date.now()}${Math.random().toString(36).slice(2, 7)}`;
    fila.innerHTML = `
        <span class="asig-destino-num" aria-hidden="true"></span>
        <div class="asig-destino-buscador">
            <input type="text" class="asignacion-destino-input" placeholder="Escribe un municipio..." autocomplete="off"
                role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${idLista}" aria-label="Destino">
            <ul class="asig-destino-opciones hidden" id="${idLista}" role="listbox"></ul>
        </div>
        <button type="button" class="btn-secondary asignacion-destino-quitar" aria-label="Quitar destino" title="Quitar destino">✕</button>
    `;

    const input = fila.querySelector(".asignacion-destino-input");
    const lista = fila.querySelector(".asig-destino-opciones");
    let opciones = [];
    let activa = -1;

    function seleccionar(destino) {
        fila.dataset.departamento = destino.departamento;
        fila.dataset.municipio = destino.municipio;
        input.value = textoDestino(destino);
        input.classList.remove("is-invalido");
        cerrarLista();
    }

    function limpiarSeleccion() {
        delete fila.dataset.departamento;
        delete fila.dataset.municipio;
    }

    function cerrarLista() {
        lista.classList.add("hidden");
        input.setAttribute("aria-expanded", "false");
        input.removeAttribute("aria-activedescendant");
        activa = -1;
    }

    function marcarActiva(indice) {
        activa = indice;
        [...lista.children].forEach((li, i) => {
            const esActiva = i === activa;
            li.classList.toggle("is-activa", esActiva);
            li.setAttribute("aria-selected", String(esActiva));
            if (esActiva) {
                input.setAttribute("aria-activedescendant", li.id);
                li.scrollIntoView({ block: "nearest" });
            }
        });
    }

    function pintarLista() {
        opciones = buscarMunicipios(input.value);
        if (!input.value.trim()) {
            cerrarLista();
            return;
        }

        lista.innerHTML = opciones.length
            ? opciones.map((item, i) => `
                <li id="${idLista}-${i}" role="option" aria-selected="false" data-indice="${i}">
                    <strong>${escapeHtml(item.municipio)}</strong>
                    <span>${escapeHtml(item.departamento)}</span>
                </li>
            `).join("")
            : '<li class="asig-destino-sin-resultados" aria-disabled="true">Sin resultados</li>';

        lista.classList.remove("hidden");
        input.setAttribute("aria-expanded", "true");
        marcarActiva(opciones.length ? 0 : -1);
    }

    input.addEventListener("input", () => {
        limpiarSeleccion();
        input.classList.remove("is-invalido");
        pintarLista();
    });

    input.addEventListener("focus", () => {
        if (!fila.dataset.municipio && input.value.trim()) pintarLista();
    });

    input.addEventListener("keydown", (event) => {
        const abierta = !lista.classList.contains("hidden");

        if (event.key === "ArrowDown") {
            event.preventDefault();
            if (!abierta) pintarLista();
            else if (opciones.length) marcarActiva((activa + 1) % opciones.length);
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            if (abierta && opciones.length) marcarActiva((activa - 1 + opciones.length) % opciones.length);
        } else if (event.key === "Enter") {
            // Enter elige de la lista; nunca envia el formulario a medias.
            if (abierta) {
                event.preventDefault();
                if (opciones[activa]) seleccionar(opciones[activa]);
            }
        } else if (event.key === "Escape" && abierta) {
            event.preventDefault();
            cerrarLista();
        }
    });

    // mousedown (no click): se dispara antes del blur del input, que si no
    // cerraria la lista antes de registrar la eleccion.
    lista.addEventListener("mousedown", (event) => {
        const li = event.target.closest("li[data-indice]");
        if (!li) return;
        event.preventDefault();
        seleccionar(opciones[Number(li.dataset.indice)]);
    });

    input.addEventListener("blur", () => {
        cerrarLista();
        if (fila.dataset.municipio || !input.value.trim()) return;

        // Si lo escrito coincide exacto con un solo municipio, se toma ese
        // sin obligar a abrir la lista; si no, queda marcado para corregir.
        const exactos = municipiosIndice.filter((item) => item.claveMunicipio === normalizarTexto(input.value));
        if (exactos.length === 1) seleccionar(exactos[0]);
        else input.classList.add("is-invalido");
    });

    fila.querySelector(".asignacion-destino-quitar").addEventListener("click", () => {
        if (asignacionDestinos.children.length <= 1) {
            limpiarSeleccion();
            input.value = "";
            return;
        }
        fila.remove();
    });

    if (valores.departamento && valores.municipio) {
        seleccionar({ departamento: valores.departamento, municipio: valores.municipio });
    }

    return fila;
}

function agregarFilaDestino(valores = {}) {
    const fila = crearFilaDestino(valores);
    asignacionDestinos.appendChild(fila);
    return fila;
}

function resetDestinos() {
    asignacionDestinos.innerHTML = "";
    asignacionDestinosLegacyHint.classList.add("hidden");
    agregarFilaDestino();
}

function obtenerDestinosSeleccionados() {
    return [...asignacionDestinos.querySelectorAll(".asignacion-destino-fila")].map((fila) => ({
        departamento: fila.dataset.departamento || "",
        municipio: fila.dataset.municipio || ""
    }));
}

// Al agregar un destino manualmente (no al reconstruir filas en modo edicion
// ni al resetear el formulario) se resalta la fila nueva un momento, para que
// quede notorio que el clic si agrego una fila y no pase desapercibido.
asignacionAgregarDestinoButton.addEventListener("click", () => {
    const fila = agregarFilaDestino();
    fila.classList.add("es-nueva");
    // setTimeout en vez de esperar "animationend": con prefers-reduced-motion
    // la animacion no corre y ese evento nunca se dispara, dejando la fila
    // resaltada para siempre.
    setTimeout(() => fila.classList.remove("es-nueva"), 1300);
    fila.scrollIntoView({ behavior: "smooth", block: "nearest" });
    fila.querySelector(".asignacion-destino-input")?.focus();
});

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function hoyISO() {
    const hoy = new Date();
    const offset = hoy.getTimezoneOffset();
    return new Date(hoy.getTime() - offset * 60000).toISOString().slice(0, 10);
}

// Un vehiculo que no esta "activo" (en reparacion, fuera de servicio o dado
// de baja) nunca deberia poder asignarse a una ruta -- pero en vez de
// sacarlo del selector (lo que lo hacia parecer que no existiera, incluso
// para un conductor sin ninguna otra ruta asignada), se deja visible y
// deshabilitado con su motivo, igual que ya se hacia con el bloqueo puntual
// por fecha (ver actualizarDisponibilidad).
const ESTADOS_VEHICULO_LABEL = {
    reparacion: "En reparación",
    fuera_servicio: "Fuera de servicio",
    dado_de_baja: "Dado de baja"
};

async function cargarCatalogos() {
    // Cada consulta se etiqueta para que el mensaje de error diga cual fallo
    // y por que (permiso, sesion, servidor), en vez de un texto generico.
    const conNombre = (nombre, promesa) => promesa.catch((error) => {
        throw new Error(`${nombre}: ${error?.message || "error desconocido"}`);
    });

    const [conductores, vehiculosCatalogo, departamentos] = await Promise.all([
        conNombre("Conductores", window.VehiAmb.api.getConductoresCatalogo()),
        conNombre("Vehículos", window.VehiAmb.api.getVehiculosCatalogo()),
        conNombre("Departamentos y ciudades", window.VehiAmb.ubicaciones.cargarDepartamentosCiudades())
    ]);

    // Los montacargas no salen a ruta: se excluyen del selector de
    // asignaciones (siguen disponibles en Mantenimientos y Novedades).
    const vehiculos = (vehiculosCatalogo || []).filter((v) => v.tipo_vehiculo !== "Montacargas");

    conductoresCatalogo = conductores || [];
    vehiculosRuta = vehiculos;
    departamentosCatalogo = departamentos || [];
    construirIndiceMunicipios();
    catalogosCargados = true;

    // data-base guarda el texto "limpio" de cada opcion: actualizarDisponibilidad
    // le agrega/quita los avisos de la fecha elegida sin ir acumulandolos.
    asignacionConductor.innerHTML = '<option value="">Selecciona...</option>' + conductoresCatalogo
        .map((c) => {
            const nombre = escapeHtml(nombreConductor(c));
            return `<option value="${c.id}" data-base="${nombre}">${nombre}</option>`;
        })
        .join("");

    asignacionVehiculo.innerHTML = '<option value="">Selecciona...</option>' + vehiculos
        .map((v) => {
            const disponible = v.estado === "activo";
            const texto = disponible ? v.placa : `${v.placa} (${ESTADOS_VEHICULO_LABEL[v.estado] || "No disponible"})`;
            return `<option value="${v.id}" data-estado="${escapeHtml(v.estado || "")}" data-base="${escapeHtml(texto)}"${disponible ? "" : " disabled"}>${escapeHtml(texto)}</option>`;
        })
        .join("");
}

function nombreConductor(conductor) {
    return `${conductor.apellidos || ""} ${conductor.nombres || ""}`.trim();
}

// Al elegir la fecha, los selectores muestran de una vez lo que el guardado
// rechazaria o lo que conviene saber, sin llenar todo el formulario primero
// (la validacion real sigue en el backend, ver asignaciones.service.js
// validarYResolverPayload):
// - Conductor que ya tiene ruta ese dia: deshabilitado, "ya asignado (placa)"
//   (el backend no permite dos rutas por conductor el mismo dia).
// - Vehiculo con mantenimiento programado y pendiente ese dia: deshabilitado,
//   "(no disponible)".
// - Vehiculo ya usado por otro conductor ese dia: solo se avisa
//   "asignado a ..." -- el backend si lo permite (p. ej. dos conductores en
//   el mismo camion), asi que no se bloquea.
// La asignacion que se esta editando no cuenta contra si misma.
const asignacionesPorFechaCache = new Map();

async function asignacionesDeFecha(fecha) {
    if (fecha === asignacionesFiltroFecha.value) return asignacionesActuales;
    if (!asignacionesPorFechaCache.has(fecha)) {
        asignacionesPorFechaCache.set(fecha, window.VehiAmb.api.getAsignacionesPorFecha(fecha).catch(() => []));
    }
    return asignacionesPorFechaCache.get(fecha);
}

async function vehiculosBloqueadosEn(fecha) {
    try {
        const { vehiculoIds } = await window.VehiAmb.api.getVehiculosBloqueadosEnFecha(fecha);
        return new Set((vehiculoIds || []).map(String));
    } catch (error) {
        console.error(error);
        return new Set();
    }
}

let disponibilidadPeticion = 0;

async function actualizarDisponibilidad() {
    if (!catalogosCargados) return;

    const fecha = asignacionFecha.value;
    const peticion = ++disponibilidadPeticion;

    const [bloqueados, asignaciones] = fecha
        ? await Promise.all([vehiculosBloqueadosEn(fecha), asignacionesDeFecha(fecha)])
        : [new Set(), []];

    // Si mientras tanto se eligio otra fecha, esta respuesta ya no aplica.
    if (peticion !== disponibilidadPeticion) return;

    const editandoId = String(asignacionId.value || "");
    const otras = asignaciones.filter((item) => String(item.id) !== editandoId);

    // Las demas filas del borrador de esa fecha tambien cuentan: si no, se
    // podria dejar el mismo conductor dos veces en el borrador.
    if (borrador && fecha === borrador.fecha) {
        borrador.filas.forEach((fila, indice) => {
            if (indice === editandoBorradorIndice) return;
            otras.push({
                conductor_id: fila.conductor_id,
                vehiculo_id: fila.vehiculo_id,
                vehiculo_placa: placaFilaBorrador(fila),
                conductor_nombre_reporte: nombreFilaBorrador(fila),
                enBorrador: true
            });
        });
    }

    const conductorOcupado = new Map(otras.map((item) => [String(item.conductor_id), item]));
    const vehiculoOcupado = new Map(otras.map((item) => [String(item.vehiculo_id), item]));

    Array.from(asignacionConductor.options).forEach((option) => {
        if (!option.value) return;
        const ocupado = conductorOcupado.get(option.value);
        option.textContent = !ocupado
            ? option.dataset.base
            : ocupado.enBorrador
                ? `${option.dataset.base} — ya está en el borrador`
                : `${option.dataset.base} — ya asignado (${ocupado.vehiculo_placa || "sin placa"})`;
        option.disabled = Boolean(ocupado);
    });

    Array.from(asignacionVehiculo.options).forEach((option) => {
        // Uno en reparacion/fuera de servicio/dado de baja (marcado ya en
        // cargarCatalogos) sigue deshabilitado sin importar la fecha.
        if (!option.value || option.dataset.estado !== "activo") return;

        if (bloqueados.has(option.value)) {
            option.textContent = `${option.dataset.base} (no disponible: mantenimiento)`;
            option.disabled = true;
            return;
        }

        const ocupado = vehiculoOcupado.get(option.value);
        option.textContent = ocupado
            ? `${option.dataset.base} — asignado a ${ocupado.conductor_nombre_reporte || ocupado.conductor_nombre || "otro conductor"}`
            : option.dataset.base;
        option.disabled = false;
    });

    // Si lo que estaba elegido quedo deshabilitado (p. ej. se cambio la fecha
    // y ese conductor ya tiene ruta ese dia), se limpia la eleccion.
    if (asignacionConductor.selectedOptions[0]?.disabled) asignacionConductor.value = "";
    if (asignacionVehiculo.selectedOptions[0]?.disabled) asignacionVehiculo.value = "";
}

// Al elegir un conductor se rellena el telefono con el que ya tiene
// registrado en su ficha -- se puede editar despues si para esta asignacion
// puntual aplica otro numero de contacto.
asignacionConductor.addEventListener("change", () => {
    const conductor = conductoresCatalogo.find((c) => String(c.id) === asignacionConductor.value);
    asignacionTelefono.value = conductor?.telefono || "";
});


// Modo edicion bien visible: la tarjeta del formulario cambia a color ambar,
// arriba aparece "Editando: <conductor> · <placa>" y la fila que se edita
// queda resaltada en la tabla o en el borrador. Antes solo cambiaba el
// titulo y la asignacion "quedaba muy plana".
function entrarModoEdicion({ titulo, nombre, detalle, boton }) {
    asignacionFormTitle.textContent = titulo;
    asignacionSubmitButton.textContent = boton;
    asignacionCancelEditButton.classList.remove("hidden");
    asignacionEditBannerTitulo.textContent = `Editando: ${nombre}`;
    asignacionEditBannerDetalle.textContent = detalle;
    asignacionEditBanner.classList.remove("hidden");

    asignacionFormCard.classList.remove("is-editando");
    // Reinicia la animacion de "llamar la atencion" en cada Editar.
    void asignacionFormCard.offsetWidth;
    asignacionFormCard.classList.add("is-editando");
    asignacionFormCard.querySelector("details")?.setAttribute("open", "");
}

function salirModoEdicion() {
    asignacionFormCard.classList.remove("is-editando");
    asignacionEditBanner.classList.add("hidden");
    marcarFilaEditandoEnTabla(null);
}

function marcarFilaEditandoEnTabla(id) {
    asignacionesTableBody.querySelectorAll("tr[data-id]").forEach((tr) => {
        const esta = id !== null && tr.dataset.id === String(id);
        tr.classList.toggle("is-editando", esta);
        const boton = tr.querySelector("[data-editar-asignacion]");
        if (boton) boton.textContent = esta ? "Editando..." : "Editar";
    });
}

function resetForm() {
    asignacionForm.reset();
    asignacionId.value = "";
    salirModoEdicion();
    const veniaDelBorrador = editandoBorradorIndice !== null;
    editandoBorradorIndice = null;
    asignacionFecha.disabled = false;
    if (veniaDelBorrador) renderBorrador();
    asignacionFecha.value = asignacionesFiltroFecha.value || hoyISO();
    asignacionFormTitle.textContent = "Nueva asignación";
    asignacionSubmitButton.textContent = "Guardar asignación";
    asignacionCancelEditButton.classList.add("hidden");
    resetDestinos();
    actualizarDisponibilidad();
}

asignacionFecha.addEventListener("change", actualizarDisponibilidad);

// Editar/Eliminar piden el mismo permiso que crear (asignaciones.create, ver
// asignaciones.routes.js): sin el, no se pintan ni los botones ni su columna.
function puedeGestionarAsignaciones() {
    return Boolean(window.VehiAmb.auth?.hasPermission?.("asignaciones.create"));
}

function renderRow(item, indice) {
    const editando = String(item.id) === String(asignacionId.value || "");
    return `
        <tr data-id="${item.id}"${editando ? ' class="is-editando"' : ""}>
            <td class="asig-td-num">${indice + 1}</td>
            <td class="asig-td-nombre">${escapeHtml(item.conductor_nombre_reporte || item.conductor_nombre || "Sin conductor")}</td>
            <td class="asig-td-ruta">${escapeHtml(item.ruta_nombre || "--")}</td>
            <td class="asig-td-tel">${escapeHtml(item.telefono || "--")}</td>
            <td class="asig-td-placa">${escapeHtml(item.vehiculo_placa || "Sin vehículo")}</td>
            <td class="asig-td-obs${item.observaciones ? "" : " is-vacio"}">${escapeHtml(item.observaciones || "--")}</td>
            ${puedeGestionarAsignaciones() ? `<td class="asig-td-acciones">
                <button type="button" class="btn-secondary" data-editar-asignacion="${item.id}">${editando ? "Editando..." : "Editar"}</button>
                <button type="button" class="btn-secondary" data-eliminar-asignacion="${item.id}">Eliminar</button>
            </td>` : ""}
        </tr>
    `;
}

// El estado vacio va fuera de la tabla (no en una fila): la tabla es mas ancha
// que la tarjeta en el celular y el mensaje quedaba cortado a la derecha.
// Con un borrador pendiente no se muestra el "vacio" (el borrador ocupa ese
// lugar) y la tabla solo aparece si ya hay asignaciones guardadas.
function actualizarZonaTabla() {
    const hayFilas = asignacionesActuales.length > 0;
    const vacio = !hayFilas && !borrador;
    asignacionesTablaScroll.classList.toggle("hidden", !hayFilas);
    asignacionesVacio.classList.toggle("hidden", !vacio);
    asignacionesVacio.innerHTML = vacio ? renderVacio() : "";
    renderBorrador();
}

function mostrarTablaConMensaje(texto) {
    asignacionesVacio.classList.add("hidden");
    asignacionesTablaScroll.classList.remove("hidden");
    asignacionesTableBody.innerHTML = `<tr><td colspan="7" class="dash-empty">${escapeHtml(texto)}</td></tr>`;
}

function renderVacio() {
    if (!puedeGestionarAsignaciones()) {
        return '<div class="asig-vacio"><p class="asig-vacio-titulo">Sin asignaciones para esta fecha</p></div>';
    }

    return `
            <div class="asig-vacio">
                <p class="asig-vacio-titulo">Sin asignaciones para esta fecha</p>
                <p class="asig-vacio-texto">Si las rutas se parecen a las del último día con asignaciones, cópialas como borrador, ajusta lo que cambie y guarda.</p>
                <button type="button" class="btn-secondary" data-copiar-dia-anterior>
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    Copiar del día anterior
                </button>
            </div>
    `;
}

async function cargarAsignaciones() {
    const fecha = asignacionesFiltroFecha.value;
    try {
        mostrarTablaConMensaje("Cargando...");
        asignacionesActuales = await window.VehiAmb.api.getAsignacionesPorFecha(fecha);
        asignacionesPorFechaCache.delete(fecha);

        asignacionesTableBody.innerHTML = asignacionesActuales.map(renderRow).join("");
        actualizarZonaTabla();
    } catch (error) {
        asignacionesActuales = [];
        mostrarTablaConMensaje("No fue posible cargar las asignaciones");
        renderBorrador();
    }

    actualizarBotonExportar();
    await renderResumen(fecha);
    if (asignacionFecha.value === fecha) await actualizarDisponibilidad();
}

// Resumen arriba de la tabla: cuantas asignaciones hay y, para quien gestiona
// (tiene los catalogos cargados), quien falta por asignar ese dia.
async function renderResumen(fecha) {
    const total = asignacionesActuales.length;

    if (!catalogosCargados) {
        asignacionesResumen.innerHTML = total
            ? `<div class="mnt-kpi-strip asig-resumen-strip asig-resumen-strip--1"><div class="mnt-kpi"><span class="mnt-kpi-label">Asignaciones</span><span class="mnt-kpi-value">${total}</span></div></div>`
            : "";
        return;
    }

    const bloqueados = await vehiculosBloqueadosEn(fecha);
    if (fecha !== asignacionesFiltroFecha.value) return;

    const conductoresAsignados = new Set(asignacionesActuales.map((item) => String(item.conductor_id)));
    const vehiculosAsignados = new Set(asignacionesActuales.map((item) => String(item.vehiculo_id)));

    const sinRuta = conductoresCatalogo.filter((c) => !conductoresAsignados.has(String(c.id)));
    const libres = vehiculosRuta.filter((v) => v.estado === "activo"
        && !vehiculosAsignados.has(String(v.id))
        && !bloqueados.has(String(v.id)));

    const lista = (items, texto) => items.length
        ? `${items.slice(0, 25).map(texto).join("\n")}${items.length > 25 ? `\n... y ${items.length - 25} más` : ""}`
        : "";

    asignacionesResumen.innerHTML = `
        <div class="mnt-kpi-strip asig-resumen-strip">
            <div class="mnt-kpi">
                <span class="mnt-kpi-label">Asignados</span>
                <span class="mnt-kpi-value">${total}</span>
            </div>
            <div class="mnt-kpi" title="${escapeHtml(lista(sinRuta, nombreConductor))}">
                <span class="mnt-kpi-label"><span class="asig-solo-escritorio">Conductores </span>sin ruta</span>
                <span class="mnt-kpi-value${sinRuta.length && total ? " mnt-kpi-value--warning" : ""}">${sinRuta.length}</span>
            </div>
            <div class="mnt-kpi" title="${escapeHtml(lista(libres, (v) => v.placa))}">
                <span class="mnt-kpi-label">Vehículos libres</span>
                <span class="mnt-kpi-value">${libres.length}</span>
            </div>
        </div>
    `;
}

function actualizarBotonExportar() {
    const hayDatos = asignacionesActuales.length > 0;
    asignacionesExportarTrigger.disabled = !hayDatos;
    asignacionesExportarTrigger.title = hayDatos ? "Exportar el reporte del día" : "No hay asignaciones para exportar";
    if (!hayDatos) cerrarMenuExportar();
}

function cerrarMenuExportar() {
    asignacionesExportarPopover.classList.add("hidden");
    asignacionesExportarTrigger.setAttribute("aria-expanded", "false");
}

asignacionesExportarTrigger.addEventListener("click", (event) => {
    event.stopPropagation();
    const abrir = asignacionesExportarPopover.classList.contains("hidden");
    asignacionesExportarPopover.classList.toggle("hidden", !abrir);
    asignacionesExportarTrigger.setAttribute("aria-expanded", String(abrir));
});

document.addEventListener("click", (event) => {
    if (!event.target.closest(".asig-export-wrap")) cerrarMenuExportar();
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cerrarMenuExportar();
});

// ---------------------------------------------------------------------------
// Copiar del dia anterior: busca hacia atras (hasta 7 dias, p. ej. de lunes a
// sabado/viernes) el ultimo dia con asignaciones y las carga como BORRADOR
// para la fecha del reporte -- mismo conductor, vehiculo, destinos y
// telefono; las observaciones no, porque son novedades de ese dia. Nada se
// guarda hasta tocar "Guardar": antes se pueden editar (en el formulario) o
// quitar. Las filas con algo que el guardado rechazaria (vehiculo en
// mantenimiento, sin destinos...) se marcan de una vez.
// ---------------------------------------------------------------------------
const DIAS_HACIA_ATRAS = 7;

function sumarDias(fechaISO, dias) {
    const fecha = new Date(`${fechaISO}T12:00:00`);
    fecha.setDate(fecha.getDate() + dias);
    return fecha.toISOString().slice(0, 10);
}

function fechaLarga(fechaISO) {
    return new Date(`${fechaISO}T12:00:00`).toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" });
}

async function buscarUltimoDiaConAsignaciones(fecha) {
    for (let i = 1; i <= DIAS_HACIA_ATRAS; i += 1) {
        const dia = sumarDias(fecha, -i);
        const items = await window.VehiAmb.api.getAsignacionesPorFecha(dia);
        if (items.length) return { dia, items };
    }
    return null;
}

function nombreFilaBorrador(fila) {
    const conductor = conductoresCatalogo.find((c) => String(c.id) === String(fila.conductor_id));
    return conductor ? nombreConductor(conductor) : (fila.nombreOrigen || "Sin conductor");
}

function placaFilaBorrador(fila) {
    const vehiculo = vehiculosRuta.find((v) => String(v.id) === String(fila.vehiculo_id));
    return vehiculo?.placa || fila.placaOrigen || "Sin vehículo";
}

// Lo que el backend rechazaria al guardar, para marcarlo antes.
function problemasFilaBorrador(fila, indice) {
    const problemas = [];

    if (!fila.destinos?.length) problemas.push("Sin destinos: edítala y elige los municipios");

    if (!conductoresCatalogo.some((c) => String(c.id) === String(fila.conductor_id))) {
        problemas.push("Conductor inactivo o no disponible");
    } else if (asignacionesActuales.some((item) => String(item.conductor_id) === String(fila.conductor_id))) {
        problemas.push("El conductor ya tiene una ruta guardada ese día");
    } else if (borrador.filas.some((otra, i) => i < indice && String(otra.conductor_id) === String(fila.conductor_id))) {
        problemas.push("Conductor repetido en el borrador");
    }

    const vehiculo = vehiculosRuta.find((v) => String(v.id) === String(fila.vehiculo_id));
    if (!vehiculo) problemas.push("Vehículo no disponible");
    else if (vehiculo.estado !== "activo") problemas.push(`Vehículo ${ESTADOS_VEHICULO_LABEL[vehiculo.estado] || "no disponible"}`);
    else if (borrador.bloqueados?.has(String(vehiculo.id))) problemas.push("Vehículo con mantenimiento ese día");

    if (fila.error) problemas.push(`No se guardó: ${fila.error}`);
    return problemas;
}

function renderBorrador() {
    const activo = Boolean(borrador) && borrador.fecha === asignacionesFiltroFecha.value;
    asignacionesBorrador.classList.toggle("hidden", !activo);
    if (!activo) {
        asignacionesBorrador.innerHTML = "";
        return;
    }

    const total = borrador.filas.length;
    const conProblemas = borrador.filas.filter((fila, i) => problemasFilaBorrador(fila, i).length).length;

    asignacionesBorrador.innerHTML = `
        <div class="asig-borrador">
            <div class="asig-borrador-head">
                <p class="asig-borrador-titulo">Borrador · ${total} ${total === 1 ? "asignación" : "asignaciones"} sin guardar</p>
                <p class="asig-borrador-texto">Copiadas del ${escapeHtml(fechaLarga(borrador.origen))}. Edita o quita las que cambien y luego guarda.${conProblemas ? ` <strong>${conProblemas} ${conProblemas === 1 ? "tiene" : "tienen"} algo por corregir.</strong>` : ""}</p>
            </div>
            ${total ? `<ol class="asig-borrador-lista">
                ${borrador.filas.map((fila, indice) => {
                    const problemas = problemasFilaBorrador(fila, indice);
                    const ruta = fila.destinos?.length
                        ? fila.destinos.map((d) => d.municipio).join(" → ")
                        : (fila.rutaOrigen ? `"${fila.rutaOrigen}"` : "Sin destinos");
                    return `
                        <li class="asig-borrador-fila${problemas.length ? " tiene-problema" : ""}${indice === editandoBorradorIndice ? " is-editando" : ""}">
                            <div class="asig-borrador-info">
                                <strong>${escapeHtml(nombreFilaBorrador(fila))}</strong>
                                <span>${escapeHtml(placaFilaBorrador(fila))} · ${escapeHtml(ruta)}${fila.telefono ? ` · ${escapeHtml(fila.telefono)}` : ""}</span>
                                ${fila.observaciones ? `<span class="asig-borrador-obs">${escapeHtml(fila.observaciones)}</span>` : ""}
                                ${problemas.map((p) => `<span class="asig-borrador-problema">${escapeHtml(p)}</span>`).join("")}
                            </div>
                            <div class="asig-borrador-acciones">
                                <button type="button" class="btn-secondary" data-borrador-editar="${indice}">${indice === editandoBorradorIndice ? "Editando..." : "Editar"}</button>
                                <button type="button" class="btn-secondary asig-borrador-quitar" data-borrador-quitar="${indice}" aria-label="Quitar del borrador" title="Quitar del borrador">✕</button>
                            </div>
                        </li>
                    `;
                }).join("")}
            </ol>` : '<p class="asig-borrador-texto">No quedan asignaciones en el borrador.</p>'}
            <div class="asig-borrador-pie">
                <button type="button" class="btn-secondary" data-borrador-descartar>Descartar</button>
                <button type="button" class="btn-primary" data-borrador-guardar${total ? "" : " disabled"}>Guardar ${total}<span class="asig-solo-escritorio"> ${total === 1 ? "asignación" : "asignaciones"}</span></button>
            </div>
        </div>
    `;
}

async function copiarDiaAnterior(boton) {
    const fecha = asignacionesFiltroFecha.value;
    if (!fecha) return;

    boton.disabled = true;
    try {
        const origen = await buscarUltimoDiaConAsignaciones(fecha);
        if (!origen) {
            window.VehiAmb.ui.showMessage(mensaje, `No hay asignaciones en los ${DIAS_HACIA_ATRAS} días anteriores para copiar.`, "error");
            return;
        }

        borrador = {
            fecha,
            origen: origen.dia,
            bloqueados: await vehiculosBloqueadosEn(fecha),
            filas: origen.items.map((item) => ({
                conductor_id: item.conductor_id,
                vehiculo_id: item.vehiculo_id,
                destinos: Array.isArray(item.destinos) ? item.destinos : [],
                telefono: item.telefono || "",
                observaciones: "",
                nombreOrigen: item.conductor_nombre_reporte || item.conductor_nombre || "",
                placaOrigen: item.vehiculo_placa || "",
                rutaOrigen: item.ruta_nombre || "",
                error: null
            }))
        };

        actualizarZonaTabla();
        await actualizarDisponibilidad();
        asignacionesBorrador.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (error) {
        window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudieron copiar las asignaciones", "error");
    } finally {
        boton.disabled = false;
    }
}

async function editarFilaBorrador(indice) {
    const fila = borrador?.filas[indice];
    if (!fila) return;

    resetForm();
    editandoBorradorIndice = indice;
    asignacionFecha.value = borrador.fecha;
    asignacionFecha.disabled = true;
    await actualizarDisponibilidad();

    asignacionConductor.value = String(fila.conductor_id || "");
    asignacionVehiculo.value = String(fila.vehiculo_id || "");
    // Si el conductor/vehiculo ya no se puede elegir (inactivo, en
    // mantenimiento...), el select queda en "Selecciona..." para cambiarlo.
    if (asignacionConductor.selectedOptions[0]?.disabled) asignacionConductor.value = "";
    if (asignacionVehiculo.selectedOptions[0]?.disabled) asignacionVehiculo.value = "";
    asignacionTelefono.value = fila.telefono || "";
    asignacionObservaciones.value = fila.observaciones || "";

    asignacionDestinos.innerHTML = "";
    if (fila.destinos?.length) {
        asignacionDestinosLegacyHint.classList.add("hidden");
        fila.destinos.forEach((destino) => agregarFilaDestino(destino));
    } else {
        asignacionDestinosLegacyHint.textContent = fila.rutaOrigen
            ? `Ruta copiada (texto libre): "${fila.rutaOrigen}". Elige los destinos de la lista.`
            : "";
        asignacionDestinosLegacyHint.classList.toggle("hidden", !fila.rutaOrigen);
        agregarFilaDestino();
    }

    entrarModoEdicion({
        titulo: "Editar del borrador",
        nombre: nombreFilaBorrador(fila),
        detalle: `${placaFilaBorrador(fila)} · fila ${indice + 1} del borrador (todavía sin guardar)`,
        boton: "Actualizar en el borrador"
    });
    renderBorrador();
    asignacionForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function guardarBorrador(boton) {
    if (!borrador?.filas.length) return;

    boton.disabled = true;
    window.VehiAmb.ui.show(loader);

    const pendientes = [];
    let guardadas = 0;

    try {
        for (const fila of borrador.filas) {
            try {
                await window.VehiAmb.api.crearAsignacion({
                    fecha: borrador.fecha,
                    conductor_id: fila.conductor_id,
                    vehiculo_id: fila.vehiculo_id,
                    destinos: fila.destinos,
                    telefono: fila.telefono,
                    observaciones: fila.observaciones
                });
                guardadas += 1;
            } catch (error) {
                pendientes.push({ ...fila, error: error.message || "no se pudo guardar" });
            }
        }

        // Las que fallaron se quedan en el borrador con su motivo, para
        // corregirlas y volver a guardar.
        if (editandoBorradorIndice !== null) resetForm();
        borrador = pendientes.length ? { ...borrador, filas: pendientes } : null;
        asignacionesPorFechaCache.clear();
        await cargarAsignaciones();

        if (!pendientes.length) {
            window.VehiAmb.ui.showMessage(mensaje, `Se guardaron ${guardadas} asignaciones.`);
        } else {
            window.VehiAmb.ui.showMessage(
                mensaje,
                `Se guardaron ${guardadas}; ${pendientes.length} ${pendientes.length === 1 ? "quedó" : "quedaron"} en el borrador con el motivo. Corrígelas y vuelve a guardar.`,
                "error"
            );
        }
    } finally {
        window.VehiAmb.ui.hide(loader);
        boton.disabled = false;
    }
}

async function descartarBorrador({ preguntar = true } = {}) {
    if (!borrador) return true;
    if (preguntar && borrador.filas.length) {
        const confirmado = await window.VehiAmb.ui.confirm({
            title: "Descartar borrador",
            message: `¿Descartar las ${borrador.filas.length} asignaciones del borrador? No se ha guardado ninguna.`,
            confirmText: "Descartar"
        });
        if (!confirmado) return false;
    }

    if (editandoBorradorIndice !== null) resetForm();
    borrador = null;
    actualizarZonaTabla();
    await actualizarDisponibilidad();
    return true;
}

asignacionesBorrador.addEventListener("click", async (event) => {
    const editar = event.target.closest("[data-borrador-editar]");
    if (editar) {
        await editarFilaBorrador(Number(editar.dataset.borradorEditar));
        return;
    }

    const quitar = event.target.closest("[data-borrador-quitar]");
    if (quitar) {
        const indice = Number(quitar.dataset.borradorQuitar);
        if (editandoBorradorIndice === indice) resetForm();
        else if (editandoBorradorIndice !== null && editandoBorradorIndice > indice) editandoBorradorIndice -= 1;
        borrador.filas.splice(indice, 1);
        renderBorrador();
        await actualizarDisponibilidad();
        return;
    }

    const guardar = event.target.closest("[data-borrador-guardar]");
    if (guardar) {
        await guardarBorrador(guardar);
        return;
    }

    if (event.target.closest("[data-borrador-descartar]")) await descartarBorrador();
});

// Avisa antes de cerrar o recargar la pagina con un borrador sin guardar.
window.addEventListener("beforeunload", (event) => {
    if (borrador?.filas.length) {
        event.preventDefault();
        event.returnValue = "";
    }
});

asignacionesExportarImagenButton.addEventListener("click", async () => {
    cerrarMenuExportar();
    asignacionesExportarImagenButton.disabled = true;
    try {
        await window.VehiAmb.asignacionesExport.exportReporteImagen({
            fecha: asignacionesFiltroFecha.value,
            asignaciones: asignacionesActuales
        });
    } catch (error) {
        window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudo generar la imagen", "error");
    } finally {
        asignacionesExportarImagenButton.disabled = false;
    }
});

asignacionesExportarExcelButton.addEventListener("click", async () => {
    cerrarMenuExportar();
    asignacionesExportarExcelButton.disabled = true;
    try {
        await window.VehiAmb.asignacionesExport.exportReporteExcel({
            fecha: asignacionesFiltroFecha.value,
            asignaciones: asignacionesActuales
        });
    } catch (error) {
        window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudo generar el Excel", "error");
    } finally {
        asignacionesExportarExcelButton.disabled = false;
    }
});

asignacionesFilterForm.addEventListener("submit", (event) => event.preventDefault());

asignacionesFiltroFecha.addEventListener("change", async () => {
    // Cambiar de fecha con un borrador sin guardar: se pregunta antes de
    // perderlo; si no se acepta, se vuelve a la fecha del borrador.
    if (borrador && asignacionesFiltroFecha.value !== borrador.fecha) {
        const fechaNueva = asignacionesFiltroFecha.value;
        asignacionesFiltroFecha.value = borrador.fecha;
        if (!(await descartarBorrador())) return;
        asignacionesFiltroFecha.value = fechaNueva;
    }

    cargarAsignaciones();
    if (!asignacionId.value) {
        asignacionFecha.value = asignacionesFiltroFecha.value;
        actualizarDisponibilidad();
    }
});

asignacionCancelEditButton.addEventListener("click", resetForm);

asignacionForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const destinos = obtenerDestinosSeleccionados();
    if (!destinos.length || destinos.some((destino) => !destino.departamento || !destino.municipio)) {
        asignacionDestinos.querySelectorAll(".asignacion-destino-fila").forEach((fila) => {
            if (!fila.dataset.municipio) fila.querySelector(".asignacion-destino-input")?.classList.add("is-invalido");
        });
        window.VehiAmb.ui.showMessage(mensaje, "Elige el municipio de la lista en cada destino", "error");
        return;
    }

    const payload = {
        fecha: asignacionFecha.value,
        conductor_id: asignacionConductor.value,
        vehiculo_id: asignacionVehiculo.value,
        destinos,
        telefono: asignacionTelefono.value.trim(),
        observaciones: asignacionObservaciones.value.trim()
    };

    // Editando una fila del borrador: solo se actualiza el borrador, no se
    // guarda nada todavia.
    if (editandoBorradorIndice !== null && borrador?.filas[editandoBorradorIndice]) {
        const anterior = borrador.filas[editandoBorradorIndice];
        borrador.filas[editandoBorradorIndice] = {
            ...anterior,
            conductor_id: payload.conductor_id,
            vehiculo_id: payload.vehiculo_id,
            destinos: payload.destinos,
            telefono: payload.telefono,
            observaciones: payload.observaciones,
            error: null
        };
        resetForm();
        renderBorrador();
        window.VehiAmb.ui.showMessage(mensaje, "Actualizada en el borrador (todavía sin guardar)");
        return;
    }

    asignacionSubmitButton.disabled = true;

    try {
        window.VehiAmb.ui.show(loader);

        if (asignacionId.value) {
            await window.VehiAmb.api.actualizarAsignacion(asignacionId.value, payload);
            window.VehiAmb.ui.showMessage(mensaje, "Asignación actualizada correctamente");
        } else {
            await window.VehiAmb.api.crearAsignacion(payload);
            window.VehiAmb.ui.showMessage(mensaje, "Asignación registrada correctamente");
        }

        asignacionesPorFechaCache.clear();
        resetForm();
        await cargarAsignaciones();
    } catch (error) {
        window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudo guardar la asignación", "error");
    } finally {
        window.VehiAmb.ui.hide(loader);
        asignacionSubmitButton.disabled = false;
    }
});

asignacionesVacio.addEventListener("click", (event) => {
    const copiarButton = event.target.closest("[data-copiar-dia-anterior]");
    if (copiarButton) copiarDiaAnterior(copiarButton);
});

asignacionesTableBody.addEventListener("click", async (event) => {
    const editarButton = event.target.closest("[data-editar-asignacion]");
    if (editarButton) {
        // Si se venia editando una fila del borrador, se sale de ese modo
        // (si no, "Guardar cambios" actualizaria el borrador en vez de esta).
        if (editandoBorradorIndice !== null) resetForm();
        const asignaciones = await window.VehiAmb.api.getAsignacionesPorFecha(asignacionesFiltroFecha.value);
        const asignacion = asignaciones.find((item) => String(item.id) === editarButton.dataset.editarAsignacion);
        if (!asignacion) return;

        asignacionId.value = asignacion.id;
        asignacionFecha.value = asignacion.fecha ? String(asignacion.fecha).slice(0, 10) : hoyISO();
        await actualizarDisponibilidad();
        asignacionConductor.value = asignacion.conductor_id || "";
        asignacionVehiculo.value = asignacion.vehiculo_id || "";
        asignacionTelefono.value = asignacion.telefono || "";
        asignacionObservaciones.value = asignacion.observaciones || "";

        asignacionDestinos.innerHTML = "";
        if (asignacion.destinos?.length) {
            asignacionDestinosLegacyHint.classList.add("hidden");
            asignacion.destinos.forEach((destino) => agregarFilaDestino(destino));
        } else {
            // Asignaciones creadas antes de este cambio solo tienen ruta_nombre
            // (texto libre) -- no hay forma confiable de reconstruir los
            // destinos estructurados a partir de ese texto, se le pide al
            // usuario que los vuelva a seleccionar.
            asignacionDestinosLegacyHint.textContent = asignacion.ruta_nombre
                ? `Ruta actual (texto libre): "${asignacion.ruta_nombre}". Selecciona los destinos para reemplazarla.`
                : "";
            asignacionDestinosLegacyHint.classList.toggle("hidden", !asignacion.ruta_nombre);
            agregarFilaDestino();
        }

        entrarModoEdicion({
            titulo: "Editar asignación",
            nombre: asignacion.conductor_nombre_reporte || asignacion.conductor_nombre || "Sin conductor",
            detalle: `${asignacion.vehiculo_placa || "Sin vehículo"} · ${fechaLarga(String(asignacion.fecha || asignacionFecha.value).slice(0, 10))}`,
            boton: "Guardar cambios"
        });
        marcarFilaEditandoEnTabla(asignacion.id);
        asignacionForm.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
    }

    const eliminarButton = event.target.closest("[data-eliminar-asignacion]");
    if (eliminarButton) {
        const confirmado = await window.VehiAmb.ui.confirm({
            title: "Eliminar asignación",
            message: "¿Eliminar esta asignación del reporte? Esta acción no se puede deshacer.",
            confirmText: "Eliminar"
        });
        if (!confirmado) return;

        try {
            await window.VehiAmb.api.eliminarAsignacion(eliminarButton.dataset.eliminarAsignacion);
            asignacionesPorFechaCache.clear();
            window.VehiAmb.ui.showMessage(mensaje, "Asignación eliminada correctamente");
            await cargarAsignaciones();
        } catch (error) {
            window.VehiAmb.ui.showMessage(mensaje, error.message || "No se pudo eliminar la asignación", "error");
        }
    }
});

document.addEventListener("DOMContentLoaded", async () => {
    if (!puedeGestionarAsignaciones()) {
        asignacionForm.closest(".section-card")?.classList.add("hidden");
        asignacionForm.closest(".module-grid")?.querySelector("table thead th:last-child")?.classList.add("hidden");
    }

    asignacionesFiltroFecha.value = hoyISO();
    asignacionFecha.value = hoyISO();

    // Los catalogos (conductores, vehiculos, departamentos) solo alimentan el
    // formulario de crear/editar. Quien no puede gestionar asignaciones no ve
    // ese formulario, asi que no se piden: si su rol ademas no tiene
    // conductores.view o vehicles.view, pedirlos solo producia un error
    // en pantalla sin ninguna utilidad.
    if (puedeGestionarAsignaciones()) {
        try {
            await cargarCatalogos();
            resetDestinos();
        } catch (error) {
            console.error("Error cargando catalogos de asignaciones:", error);
            window.VehiAmb.ui.showMessage(mensaje, `No se pudieron cargar los datos del formulario. ${error.message || ""}`.trim(), "error");
        }
    }

    await cargarAsignaciones();
});
