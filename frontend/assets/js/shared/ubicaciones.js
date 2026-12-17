window.VehiAmb = window.VehiAmb || {};

// El dataset trata a Bogota como una ciudad mas dentro de Cundinamarca, pero
// administrativamente es su propio Distrito Capital -- se agrega como
// departamento aparte (con ella misma como unica "ciudad") para que se
// encuentre donde se busca. Usado tanto por el selector de destino del
// conductor (home.js) como por el de asignacion de rutas (asignaciones.js).
//
// Los datos vienen de un .js (no de un .json con fetch): Cloudflare bloquea
// con 403 toda URL terminada en .json en este dominio. Se carga bajo demanda,
// una sola vez, con un <script>.
(function () {
    const DATA_URL = "assets/data/colombia-departamentos-ciudades.js";
    let cargaDatos = null;

    function cargarDatos() {
        if (window.VehiAmb.departamentosCiudadesData) return Promise.resolve(window.VehiAmb.departamentosCiudadesData);
        if (cargaDatos) return cargaDatos;

        cargaDatos = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = DATA_URL;
            script.onload = () => {
                const datos = window.VehiAmb.departamentosCiudadesData;
                if (Array.isArray(datos)) resolve(datos);
                else reject(new Error("No se pudo cargar el listado de departamentos y ciudades"));
            };
            script.onerror = () => {
                cargaDatos = null;
                script.remove();
                reject(new Error("No se pudo cargar el listado de departamentos y ciudades"));
            };
            document.head.appendChild(script);
        });

        return cargaDatos;
    }

    window.VehiAmb.ubicaciones = {
        async cargarDepartamentosCiudades() {
            const departamentos = await cargarDatos();

            return [...departamentos, { departamento: "Bogotá D.C.", ciudades: ["Bogotá D.C."] }]
                .sort((a, b) => a.departamento.localeCompare(b.departamento, "es"));
        }
    };
})();
