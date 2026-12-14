// Camion 3D del login: modelo procedural (sin archivos .glb) de un camion
// tipo cabina sobre motor -- cabina blanca, carroceria con carpa negra y
// listones de madera, cinta reflectiva roja/blanca -- girando lento como en
// una tornamesa. Se puede arrastrar para girarlo a mano.
//
// Three.js se carga por CDN *despues* de que la pagina termina de cargar,
// para que el formulario de ingreso nunca espere por la escena. Si el CDN
// falla o el equipo no tiene WebGL, la escena simplemente no aparece y el
// login queda como siempre (clase login-stage--sin-3d).
(function () {
    const THREE_URL = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
    const PLACA = "NUT959";
    const LETRERO_PARABRISAS = "AMBIENTES CERÁMICOS";

    const stage = document.querySelector(".login-stage");
    const contenedor = document.getElementById("login3d");
    if (!stage || !contenedor) return;

    const reducirMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function desactivar() {
        stage.classList.add("login-stage--sin-3d");
    }

    function soportaWebGL() {
        try {
            const canvas = document.createElement("canvas");
            return Boolean(window.WebGLRenderingContext && (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")));
        } catch (error) {
            return false;
        }
    }

    function cargarThree() {
        if (window.THREE) return Promise.resolve();

        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = THREE_URL;
            script.async = true;
            script.onload = () => (window.THREE ? resolve() : reject(new Error("THREE no disponible")));
            script.onerror = () => reject(new Error("No se pudo cargar three.js"));
            document.head.appendChild(script);
        });
    }

    function iniciar() {
        if (!soportaWebGL()) {
            desactivar();
            return;
        }

        cargarThree()
            .then(montarEscena)
            .catch(desactivar);
    }

    // ---------------------------------------------------------------------
    // Texturas dibujadas en canvas (placa, letrero, cinta reflectiva, sombra)
    // ---------------------------------------------------------------------
    function texturaCanvas(ancho, alto, dibujar) {
        const canvas = document.createElement("canvas");
        canvas.width = ancho;
        canvas.height = alto;
        dibujar(canvas.getContext("2d"), ancho, alto);
        const textura = new THREE.CanvasTexture(canvas);
        textura.anisotropy = 4;
        return textura;
    }

    function texturaPlaca() {
        return texturaCanvas(512, 168, (ctx, w, h) => {
            ctx.fillStyle = "#f6c700";
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = "#111";
            ctx.lineWidth = 10;
            ctx.strokeRect(5, 5, w - 10, h - 10);
            ctx.fillStyle = "#111";
            ctx.font = "bold 112px Arial, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(PLACA, w / 2, h / 2 + 6);
        });
    }

    function texturaLetrero() {
        return texturaCanvas(1024, 96, (ctx, w, h) => {
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
            ctx.font = "bold 64px Arial, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(LETRERO_PARABRISAS, w / 2, h / 2 + 4);
        });
    }

    function texturaReflectiva(largo) {
        const textura = texturaCanvas(128, 16, (ctx, w, h) => {
            ctx.fillStyle = "#d4152b";
            ctx.fillRect(0, 0, w / 2, h);
            ctx.fillStyle = "#f4f4f4";
            ctx.fillRect(w / 2, 0, w / 2, h);
        });
        textura.wrapS = THREE.RepeatWrapping;
        textura.repeat.set(largo / 0.5, 1);
        return textura;
    }

    function texturaSombra() {
        return texturaCanvas(256, 256, (ctx, w, h) => {
            const gradiente = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
            gradiente.addColorStop(0, "rgba(24, 32, 43, 0.4)");
            gradiente.addColorStop(0.5, "rgba(24, 32, 43, 0.18)");
            gradiente.addColorStop(0.98, "rgba(24, 32, 43, 0)");
            ctx.fillStyle = gradiente;
            ctx.fillRect(0, 0, w, h);
        });
    }

    // ---------------------------------------------------------------------
    // Modelo del camion (metros; el frente mira hacia +X)
    // ---------------------------------------------------------------------
    function construirCamion() {
        const camion = new THREE.Group();

        const mat = {
            blanco: new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.32, metalness: 0.08 }),
            vidrio: new THREE.MeshStandardMaterial({ color: 0x18222e, roughness: 0.08, metalness: 0.7 }),
            negro: new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.7 }),
            carpa: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.9 }),
            madera: new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 }),
            chasis: new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.55, metalness: 0.35 }),
            gris: new THREE.MeshStandardMaterial({ color: 0x5b6069, roughness: 0.5, metalness: 0.4 }),
            llanta: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 }),
            rin: new THREE.MeshStandardMaterial({ color: 0xc9cdd3, roughness: 0.35, metalness: 0.6 }),
            farola: new THREE.MeshStandardMaterial({ color: 0xfdf7e3, emissive: 0xfff0c2, emissiveIntensity: 0.55, roughness: 0.2 }),
            direccional: new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xb45309, emissiveIntensity: 0.4 }),
            stop: new THREE.MeshStandardMaterial({ color: 0xc0182a, emissive: 0x7a0010, emissiveIntensity: 0.5 }),
        };

        function caja(ancho, alto, fondo, material, x, y, z) {
            const malla = new THREE.Mesh(new THREE.BoxGeometry(ancho, alto, fondo), material);
            malla.position.set(x, y, z);
            camion.add(malla);
            return malla;
        }

        function plano(ancho, alto, material, x, y, z, rotY) {
            const malla = new THREE.Mesh(new THREE.PlaneGeometry(ancho, alto), material);
            malla.position.set(x, y, z);
            malla.rotation.y = rotY || 0;
            camion.add(malla);
            return malla;
        }

        // --- Cabina: perfil lateral extruido, con el arco de la rueda
        // delantera y el parabrisas inclinado. El bisel redondea las aristas
        // (y engorda el perfil 6 cm hacia afuera).
        const perfil = new THREE.Shape();
        perfil.moveTo(1.6, 0.8);
        perfil.lineTo(1.85, 0.8);
        perfil.absarc(2.35, 0.42, 0.628, 2.491, 0.6496, true);
        perfil.lineTo(3.14, 0.8);
        perfil.lineTo(3.14, 1.62);
        perfil.lineTo(2.96, 2.46);
        perfil.lineTo(1.62, 2.5);
        perfil.lineTo(1.6, 0.8);

        const geometriaCabina = new THREE.ExtrudeGeometry(perfil, {
            depth: 1.84,
            bevelEnabled: true,
            bevelThickness: 0.06,
            bevelSize: 0.06,
            bevelSegments: 4,
            curveSegments: 18,
        });
        geometriaCabina.translate(0, 0, -0.92);
        camion.add(new THREE.Mesh(geometriaCabina, mat.blanco));

        // Fondo oscuro dentro del arco de la rueda delantera.
        caja(1.15, 0.5, 1.9, mat.negro, 2.35, 0.78, 0);

        // Parabrisas (y su letrero) en un grupo inclinado como el perfil.
        const parabrisas = new THREE.Group();
        parabrisas.position.set(3.123, 2.056, 0);
        parabrisas.rotation.z = Math.atan2(0.18, 0.84);
        const vidrioFrontal = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.8, 1.74), mat.vidrio);
        parabrisas.add(vidrioFrontal);
        const letrero = new THREE.Mesh(
            new THREE.PlaneGeometry(1.5, 0.14),
            new THREE.MeshBasicMaterial({ map: texturaLetrero(), transparent: true, depthWrite: false })
        );
        letrero.rotation.y = Math.PI / 2;
        letrero.position.set(0.012, 0.3, 0);
        parabrisas.add(letrero);
        camion.add(parabrisas);

        // Ventanas laterales y linea de la puerta.
        [-1, 1].forEach((lado) => {
            caja(0.7, 0.62, 0.02, mat.vidrio, 2.6, 2.0, lado * 0.985);
            caja(0.015, 1.45, 0.012, mat.chasis, 2.2, 1.6, lado * 0.99);
            caja(0.16, 0.035, 0.02, mat.chasis, 2.35, 1.42, lado * 0.99);
        });

        // Frente: parrilla, farolas, direccionales, bomper y placa.
        caja(0.04, 0.36, 1.3, mat.negro, 3.205, 1.26, 0);
        // Lamas horizontales de la parrilla, para que no sea un bloque plano.
        for (let i = 0; i < 4; i += 1) {
            caja(0.02, 0.025, 1.22, mat.gris, 3.23, 1.13 + i * 0.09, 0);
        }
        [-1, 1].forEach((lado) => {
            caja(0.04, 0.18, 0.34, mat.farola, 3.21, 1.18, lado * 0.78);
            caja(0.04, 0.08, 0.16, mat.direccional, 3.21, 1.36, lado * 0.82);
        });
        caja(0.3, 0.22, 2.02, mat.chasis, 3.12, 0.72, 0);
        plano(0.5, 0.165, new THREE.MeshBasicMaterial({ map: texturaPlaca() }), 3.275, 0.72, 0, Math.PI / 2);

        // Espejos.
        [-1, 1].forEach((lado) => {
            caja(0.04, 0.04, 0.26, mat.negro, 3.0, 2.08, lado * 1.1);
            caja(0.06, 0.4, 0.14, mat.negro, 3.0, 1.9, lado * 1.24);
        });

        // --- Chasis.
        [-1, 1].forEach((lado) => {
            caja(6.1, 0.18, 0.1, mat.chasis, -0.15, 0.75, lado * 0.42);
        });

        // --- Carroceria: piso, carpa negra, listones de madera, parales.
        const largoCarroceria = 4.75;
        const centroCarroceria = -0.925; // de -3.3 a 1.45
        caja(largoCarroceria, 0.14, 2.1, mat.chasis, centroCarroceria, 0.93, 0);
        caja(4.65, 2.05, 2.04, mat.carpa, centroCarroceria, 2.025, 0);

        const reflectivaLado = new THREE.MeshBasicMaterial({ map: texturaReflectiva(largoCarroceria) });
        [-1, 1].forEach((lado) => {
            plano(largoCarroceria, 0.08, reflectivaLado, centroCarroceria, 0.93, lado * 1.052, lado > 0 ? 0 : Math.PI);

            [1.15, 1.6, 2.05].forEach((y) => {
                caja(4.62, 0.15, 0.04, mat.madera, centroCarroceria, y, lado * 1.04);
            });

            [-3.22, -2.07, -0.92, 0.23, 1.37].forEach((x) => {
                caja(0.08, 2.1, 0.05, mat.negro, x, 2.05, lado * 1.055);
            });
        });

        // Techo: borde un poco mas ancho que la carpa.
        caja(4.7, 0.06, 2.1, mat.negro, centroCarroceria, 3.07, 0);

        // Parte trasera: listones, cinta reflectiva, stops y placa.
        [1.15, 1.6, 2.05].forEach((y) => {
            caja(0.04, 0.15, 1.96, mat.madera, -3.27, y, 0);
        });
        plano(2.1, 0.08, new THREE.MeshBasicMaterial({ map: texturaReflectiva(2.1) }), -3.302, 0.93, 0, -Math.PI / 2);
        [-1, 1].forEach((lado) => {
            caja(0.05, 0.12, 0.26, mat.stop, -3.3, 0.74, lado * 0.82);
        });
        caja(0.1, 0.12, 1.8, mat.chasis, -3.15, 0.5, 0);
        plano(0.5, 0.165, new THREE.MeshBasicMaterial({ map: texturaPlaca() }), -3.31, 0.74, 0, -Math.PI / 2);

        // Tanque de combustible y guardafangos traseros.
        const tanque = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.75, 20), mat.gris);
        tanque.rotation.z = Math.PI / 2;
        tanque.position.set(0.55, 0.55, 0.72);
        camion.add(tanque);
        [-1, 1].forEach((lado) => {
            caja(0.03, 0.42, 0.5, mat.negro, -2.32, 0.55, lado * 0.78);
        });

        // --- Ruedas (traseras dobles).
        const geoLlanta = new THREE.CylinderGeometry(0.42, 0.42, 0.26, 32);
        const geoRin = new THREE.CylinderGeometry(0.24, 0.24, 0.27, 20);
        const geoMaza = new THREE.CylinderGeometry(0.08, 0.08, 0.29, 12);

        function rueda(x, z) {
            const grupo = new THREE.Group();
            grupo.add(new THREE.Mesh(geoLlanta, mat.llanta));
            grupo.add(new THREE.Mesh(geoRin, mat.rin));
            grupo.add(new THREE.Mesh(geoMaza, mat.chasis));
            grupo.rotation.x = Math.PI / 2;
            grupo.position.set(x, 0.42, z);
            camion.add(grupo);
        }

        [-1, 1].forEach((lado) => {
            rueda(2.35, lado * 0.84);
            rueda(-1.75, lado * 0.87);
            rueda(-1.75, lado * 0.6);
        });

        // Sombra suave en el piso (mas barata que un shadow map).
        const sombra = new THREE.Mesh(
            new THREE.PlaneGeometry(7.6, 3.4),
            new THREE.MeshBasicMaterial({ map: texturaSombra(), transparent: true, depthWrite: false })
        );
        sombra.rotation.x = -Math.PI / 2;
        sombra.position.set(-0.05, 0.005, 0);
        camion.add(sombra);

        // Centrar el camion sobre el eje de giro.
        camion.children.forEach((hijo) => {
            hijo.position.x += 0.05;
        });

        return camion;
    }

    // ---------------------------------------------------------------------
    // Escena, camara, giro y arrastre
    // ---------------------------------------------------------------------
    function montarEscena() {
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        } catch (error) {
            desactivar();
            return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        contenedor.appendChild(renderer.domElement);

        const escena = new THREE.Scene();
        escena.add(new THREE.HemisphereLight(0xffffff, 0xb4bcc8, 0.9));
        const sol = new THREE.DirectionalLight(0xffffff, 0.75);
        sol.position.set(5, 8, 6);
        escena.add(sol);
        const relleno = new THREE.DirectionalLight(0xffffff, 0.3);
        relleno.position.set(-6, 4, -5);
        escena.add(relleno);

        const camion = construirCamion();
        camion.rotation.y = -0.62;
        escena.add(camion);

        const camara = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
        const objetivo = new THREE.Vector3(0, 1.4, 0);
        const ELEVACION = 0.2;

        function ajustarTamano() {
            const ancho = contenedor.clientWidth;
            const alto = contenedor.clientHeight;
            if (!ancho || !alto) return;

            renderer.setSize(ancho, alto, false);
            camara.aspect = ancho / alto;

            // Distancia para que el camion (≈7 m de largo girando, ≈3.4 m
            // de alto) quepa completo en cualquier proporcion del contenedor.
            const medioVertical = THREE.MathUtils.degToRad(camara.fov / 2);
            const medioHorizontal = Math.atan(Math.tan(medioVertical) * camara.aspect);
            const distancia = Math.max(3.6 / Math.tan(medioHorizontal), 1.9 / Math.tan(medioVertical)) * 1.04;

            camara.position.set(0, objetivo.y + distancia * Math.sin(ELEVACION), distancia * Math.cos(ELEVACION));
            camara.lookAt(objetivo);
            camara.updateProjectionMatrix();
            pintar();
        }

        function pintar() {
            renderer.render(escena, camara);
        }

        // Arrastre horizontal para girarlo a mano (touch-action: pan-y en el
        // CSS deja el desplazamiento vertical de la pagina intacto en el
        // telefono).
        let arrastrando = false;
        let ultimoX = 0;
        let inercia = 0;
        const canvas = renderer.domElement;

        canvas.addEventListener("pointerdown", (event) => {
            arrastrando = true;
            ultimoX = event.clientX;
            inercia = 0;
            canvas.setPointerCapture(event.pointerId);
            contenedor.classList.add("is-arrastrando");
        });

        canvas.addEventListener("pointermove", (event) => {
            if (!arrastrando) return;
            const delta = (event.clientX - ultimoX) * 0.01;
            ultimoX = event.clientX;
            camion.rotation.y += delta;
            inercia = delta;
            if (reducirMovimiento) pintar();
        });

        function soltar() {
            arrastrando = false;
            contenedor.classList.remove("is-arrastrando");
        }

        canvas.addEventListener("pointerup", soltar);
        canvas.addEventListener("pointercancel", soltar);

        const VELOCIDAD = 0.32; // rad/s
        let anterior = performance.now();

        function cuadro(ahora) {
            const dt = Math.min((ahora - anterior) / 1000, 0.05);
            anterior = ahora;

            if (!arrastrando) {
                if (Math.abs(inercia) > 0.0005) {
                    camion.rotation.y += inercia;
                    inercia *= 0.92;
                } else {
                    camion.rotation.y -= VELOCIDAD * dt;
                }
            }

            pintar();
            requestAnimationFrame(cuadro);
        }

        if ("ResizeObserver" in window) {
            new ResizeObserver(ajustarTamano).observe(contenedor);
        } else {
            window.addEventListener("resize", ajustarTamano);
        }
        ajustarTamano();

        contenedor.classList.add("is-listo");

        if (!reducirMovimiento) {
            // requestAnimationFrame se pausa solo cuando la pestaña no esta
            // visible; al volver se reinicia el reloj para que no "salte".
            document.addEventListener("visibilitychange", () => {
                anterior = performance.now();
            });
            requestAnimationFrame(cuadro);
        }
    }

    if (document.readyState === "complete") {
        iniciar();
    } else {
        window.addEventListener("load", iniciar, { once: true });
    }
})();
