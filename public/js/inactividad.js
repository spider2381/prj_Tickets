// =======================================
// AUTO LOGOUT CON AVISO DE INACTIVIDAD
// =======================================
(() => {

    const TIEMPO_TOTAL = 10 * 60 * 1000;   // 10 minutos
    const TIEMPO_AVISO = 9 * 60 * 1000;    // Aviso al minuto 9

    let timerLogout = null;
    let timerAviso = null;
    let contadorInterval = null;
    let segundosRestantes = 60;
    let modal = null;

    function cerrarSesion() {
        fetch("/logout", { credentials: "include" })
            .finally(() => {
                window.location.href = "/login.html";
            });
    }

    function mostrarAviso() {
        const modalEl = document.getElementById("modalInactividad");
        if (!modalEl) return;

        modal = new bootstrap.Modal(modalEl);
        segundosRestantes = 60;

        document.getElementById("contadorInactividad").textContent =
            segundosRestantes;

        modal.show();

        contadorInterval = setInterval(() => {
            segundosRestantes--;
            document.getElementById("contadorInactividad").textContent =
                segundosRestantes;

            if (segundosRestantes <= 0) {
                clearInterval(contadorInterval);
            }
        }, 1000);
    }

    function reiniciarTemporizadores() {
        if (timerLogout) clearTimeout(timerLogout);
        if (timerAviso) clearTimeout(timerAviso);
        if (contadorInterval) clearInterval(contadorInterval);

        if (modal) {
            modal.hide();
            modal = null;
        }

        timerAviso = setTimeout(mostrarAviso, TIEMPO_AVISO);
        timerLogout = setTimeout(cerrarSesion, TIEMPO_TOTAL);
    }

    // Eventos que cuentan como actividad
    [
        "mousemove",
        "mousedown",
        "keypress",
        "scroll",
        "touchstart",
        "click"
    ].forEach(evt => {
        document.addEventListener(evt, reiniciarTemporizadores, true);
    });

    // Botón "Seguir conectado"
    document.addEventListener("DOMContentLoaded", () => {
        const btn = document.getElementById("btnSeguirConectado");
        if (btn) {
            btn.addEventListener("click", () => {
                reiniciarTemporizadores();
            });
        }

        // Iniciar al cargar
        reiniciarTemporizadores();
    });

})();