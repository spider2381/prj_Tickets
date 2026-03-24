document.addEventListener("DOMContentLoaded", () => {

    const ddlEmpresa = document.querySelector("select[name='idEmpresa']");
    const ddlSucursal = document.querySelector("select[name='idSucursal']");
    const txtUsuario = document.querySelector("input[name='usuario']");
    const imgFoto = document.getElementById("fotoUsuario");
    const spinner = document.getElementById("spinnerFoto");
    const usuarioOk = document.getElementById("usuarioOk");

    const fotoDefault = "/img/login.png";

    // =========================
    // FUNCIÓN: CARGAR FOTO USUARIO
    // =========================
    function cargarFotoUsuario(usuario) {
        if (!imgFoto || !spinner || !usuarioOk) return;

        usuarioOk.classList.add("d-none");

        if (!usuario) {
            imgFoto.src = fotoDefault;
            imgFoto.style.borderColor = "#e0e0e0";
            return;
        }

        spinner.classList.remove("d-none");

        fetch(`/usuarios/foto?usuario=${encodeURIComponent(usuario)}`, {
            credentials: "include"
        })
            .then(res => res.json())
            .then(data => {
                if (data && data.foto) {
                    imgFoto.src = `data:image/jpeg;base64,${data.foto}`;
                    imgFoto.style.borderColor = "#2e7d32";
                    usuarioOk.classList.remove("d-none");
                } else {
                    imgFoto.src = fotoDefault;
                    imgFoto.style.borderColor = "#e0e0e0";
                }
            })
            .catch(() => {
                imgFoto.src = fotoDefault;
                imgFoto.style.borderColor = "#e0e0e0";
            })
            .finally(() => {
                spinner.classList.add("d-none");
            });
    }

    // =========================
    // EVENTOS DE USUARIO
    // =========================
    if (txtUsuario) {

        txtUsuario.addEventListener("input", () => {
            cargarFotoUsuario(txtUsuario.value.trim());
        });

        txtUsuario.addEventListener("focus", () => {
            cargarFotoUsuario(txtUsuario.value.trim());
        });

        if (txtUsuario.value.trim()) {
            cargarFotoUsuario(txtUsuario.value.trim());
        }
    }

    // =========================
    // CARGAR EMPRESAS
    // =========================
    fetch("/empresas", { credentials: "include" })
        .then(res => res.json())
        .then(data => {
            ddlEmpresa.innerHTML = "";

            if (!Array.isArray(data) || data.length === 0) {
                ddlEmpresa.innerHTML =
                    '<option value="">No hay empresas</option>';
                return;
            }

            data.forEach((e, index) => {
                const opt = document.createElement("option");
                opt.value = e.id_Empresa;
                opt.textContent = e.nb_Empresa;
                if (index === 0) opt.selected = true;
                ddlEmpresa.appendChild(opt);
            });

            ddlEmpresa.dispatchEvent(new Event("change"));
        });

    // =========================
    // SUCURSALES
    // =========================
    ddlEmpresa.addEventListener("change", () => {
        ddlSucursal.innerHTML =
            '<option value="">Cargando sucursales...</option>';

        ddlSucursal.setCustomValidity("Seleccione una sucursal");

        fetch(`/sucursales?empresa=${ddlEmpresa.value}`, {
            credentials: "include"
        })
            .then(res => res.json())
            .then(data => {
                ddlSucursal.innerHTML =
                    '<option value="" selected disabled>Seleccione...</option>';

                data.forEach(s => {
                    const opt = document.createElement("option");
                    opt.value = s.id_Sucursal;
                    opt.textContent = `${s.id_Sucursal}.- ${s.nb_Sucursal}`;
                    ddlSucursal.appendChild(opt);
                });

                ddlSucursal.value = "";
            });
    });

    ddlSucursal.addEventListener("change", () => {
        ddlSucursal.setCustomValidity("");
    });
    // =========================
    // AVISO CAPS LOCK
    // =========================
    const txtPassword = document.querySelector("input[name='password']");
    const capsWarning = document.getElementById("capsLockWarning");

    if (txtPassword && capsWarning) {

        function evaluarCapsLock(event) {
            if (event.getModifierState && event.getModifierState("CapsLock")) {
                capsWarning.classList.remove("d-none");
            } else {
                capsWarning.classList.add("d-none");
            }
        }

        // Detectar mientras escribe
        txtPassword.addEventListener("keyup", evaluarCapsLock);

        // Detectar al enfocar el campo
        txtPassword.addEventListener("focus", evaluarCapsLock);

        // Ocultar al salir del campo
        txtPassword.addEventListener("blur", () => {
            capsWarning.classList.add("d-none");
        });
    }
});