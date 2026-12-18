// Guardia de sesion que corre ANTES de pintar la pagina. Va como primer
// <script> del <head> (bloqueante a proposito) en toda pagina que exige
// sesion.
//
// Por que existe: auth.js se carga al final del <body>, asi que al abrir una
// pagina escribiendo su URL sin haber iniciado sesion, el navegador
// alcanzaba a mostrar la estructura (titulos, filtros, "Cargando...") antes
// de redirigir al login. No se filtraban datos (la API responde 401 sin
// token), pero no debe verse nada de la app sin sesion.
//
// - Sin token guardado: se va al login de inmediato, sin pintar nada.
// - Con token: la pagina queda oculta (clase "auth-pendiente") hasta que
//   auth.js confirme con el servidor que la sesion es valida y que el
//   usuario tiene permiso para ESTA pagina; ahi la muestra.
(function () {
    var pagina = window.location.pathname.split("/").pop() || "index.html";
    var publicas = ["login.html", "olvide-password.html", "restablecer-password.html"];
    if (publicas.indexOf(pagina) !== -1) return;

    var token = "";
    try {
        var sesion = JSON.parse(window.localStorage.getItem("vehiamb.auth") || "null");
        token = (sesion && sesion.token) || "";
    } catch (error) {
        token = "";
    }

    var estilo = document.createElement("style");
    estilo.textContent = "html.auth-pendiente body{visibility:hidden!important}";
    document.head.appendChild(estilo);
    document.documentElement.classList.add("auth-pendiente");

    // Sin window.stop(): cancelaria tambien esta misma redireccion. El resto
    // de la pagina puede alcanzar a cargar mientras tanto, pero oculta y sin
    // datos (la API responde 401 sin token).
    if (!token) window.location.replace("login.html");
})();
