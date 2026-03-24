const express = require("express");
const sql = require("mssql");
const session = require("express-session");
const path = require("path");
const multer = require("multer");
const fs = require("fs");
const nodemailer = require("nodemailer");
const app = express();
const PORT = 3000;

/* =========================
   CONFIG GENERAL
========================= */
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(session({
    secret: "siagri_tickets_secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
        maxAge: 10 * 60 * 1000   // ✅ 10 minutos
    }
}));

/* =========================
   MAIL CONFIG
========================= */
const mailTransport = nodemailer.createTransport({
    host: "smtp.office365.com",  
    port: 587,
    secure: false,
    auth: {
        user: "notificaciones_siagri@chadafarms.com", // ← CAMBIA
        pass: "Chada01*"        // ← CAMBIA

    },
    tls: {
        ciphers: "TLSv1.2"
    }
});

// =========================
// VERIFICAR SMTP (SOLO AL ARRANQUE)
// =========================
//mailTransport.verify((error, success) => {
//    if (error) {
//        console.error("❌ ERROR SMTP OFFICE 365:", error);
//    } else {
//        console.log("✅ SMTP Office 365 listo para enviar correos");
//    }
//});

/* =========================
   SQL SERVER
========================= */
const dbConfig = {
    user: "sa",
    password: "Agrico01",
    server: "172.20.50.12",
    port: 49773,
    database: "bdOperadora",
    options: {
        trustServerCertificate: true,
        encrypt: false
    }
};

/* =========================
   CONEXIÓN GLOBAL SQL
========================= */
let pool;

async function getPool() {
    if (pool) return pool;

    try {
        pool = await sql.connect(dbConfig);
        console.log("✅ Conectado a SQL Server");
        return pool;
    } catch (err) {
        console.error("❌ ERROR CONEXIÓN SQL:", err);
        throw err;
    }
}
/* =========================
   EMPRESAS (LOGIN)
========================= */
app.get("/empresas", async (req, res) => {
    try {
        const pool = await getPool();
        const result = await pool.request().query(`
      SELECT id_Empresa, nb_Empresa
      FROM Empresas
      ORDER BY nb_Empresa
    `);
        res.json(result.recordset);
    } catch (err) {
        console.error("❌ ERROR /empresas:", err);
        res.status(500).json([]);
    }
});
/* =========================
   SUCURSALES (LOGIN)
========================= */
app.get("/sucursales", async (req, res) => {
    const { empresa } = req.query;

    if (!empresa) {
        return res.json([]);
    }

    try {
        const pool = await getPool();
        const result = await pool.request()
            .input("empresa", sql.Int, empresa)
            .query(`
        SELECT id_Sucursal, nb_Sucursal
        FROM Sucursales
        WHERE id_Empresa = @empresa
        ORDER BY nb_Sucursal
      `);

        res.json(result.recordset);
    } catch (err) {
        console.error("❌ ERROR /sucursales:", err);
        res.status(500).json([]);
    }
});
/* =========================
   MODULOS DEL SISTEMA
========================= */
app.get("/modulos", requireAuth, async (req, res) => {
    try {
        const pool = await getPool();
        const result = await pool.request().query(`
      SELECT id_Modulo, nb_modulo
      FROM Modulos
      WHERE sn_Activo = 1
      ORDER BY id_modulo
    `);

        res.json(result.recordset);
    } catch (err) {
        console.error("❌ ERROR /modulos:", err);
        res.status(500).json([]);
    }
});
/* =========================
   FOTO DE USUARIO (LOGIN)
========================= */
app.get("/usuarios/foto", async (req, res) => {
    const { usuario } = req.query;

    if (!usuario) {
        return res.json({ foto: null });
    }

    try {
        const pool = await getPool();
        const result = await pool.request()
            .input("usuario", sql.VarChar, usuario)
            .query(`
        SELECT e.img_empleado
        FROM Empleados e
        INNER JOIN Usuarios u
          ON u.id_Empleado = e.id_Empleado
        WHERE u.nb_Usuario = @usuario
      `);

        if (
            result.recordset.length === 0 ||
            !result.recordset[0].img_empleado
        ) {
            return res.json({ foto: null });
        }

        const fotoBase64 = Buffer
            .from(result.recordset[0].img_empleado)
            .toString("base64");

        res.json({ foto: fotoBase64 });

    } catch (err) {
        console.error("❌ ERROR /usuarios/foto:", err);
        res.status(500).json({ foto: null });
    }
});

/* =========================
   LOGOUT
========================= */
app.get("/logout", (req, res) => {
    req.session.destroy(err => {
        if (err) {
            console.error("❌ ERROR LOGOUT:", err);
            return res.status(500).send("Error al cerrar sesión");
        }
        res.redirect("/login.html");
    });
});
app.get("/reportes/tickets-por-modulo", requireAuth, async (req, res) => {
    try {
        const pool = await getPool();
        const result = await pool.request().query(`
      SELECT
        ISNULL(m.nb_modulo, 'SIN MÓDULO') AS Modulo,
        tt.nb_TipoTicket AS Tipo,
        COUNT(*) AS Total
      FROM TicketsTI t
      LEFT JOIN Modulos m ON m.id_Modulo = t.id_Modulo
      LEFT JOIN ABC_TiposTicketsTI tt ON tt.id_TipoTicket = t.id_TipoTicket
      WHERE t.FechaCreacion >= DATEADD(DAY, -30, GETDATE())
        AND NOT EXISTS (
          SELECT 1
          FROM TicketsTI_Bitacora b
          WHERE b.TicketId = t.TicketId
            AND b.Accion = 'CANCELADO'
        )
      GROUP BY m.nb_modulo, tt.nb_TipoTicket
      ORDER BY Modulo, Tipo
    `);
        res.json(result.recordset);
    } catch (err) {
        console.error("❌ ERROR REPORTE:", err);
        res.status(500).json([]);
    }
});
/* =========================
   AUTH MIDDLEWARE
========================= */
function requireAuth(req, res, next) {
    if (!req.session.user) {
        if (req.headers.accept && req.headers.accept.includes("application/json")) {
            return res.status(401).json({ error: "No autenticado" });
        }
        return res.redirect("/login.html");
    }
    next();
}

/* =========================
   MULTER (IMÁGENES)
========================= */
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, "uploads/tmp"),
    filename: (req, file, cb) => {
        const unique = Date.now() + "-" + Math.round(Math.random() * 1e9);
        cb(null, unique + path.extname(file.originalname));
    }
});

const upload = multer({
    storage,
    fileFilter: (req, file, cb) => {
        const allowed = ["image/jpeg", "image/png"];
        if (!allowed.includes(file.mimetype)) {
            return cb(new Error("Solo se permiten imágenes JPG o PNG"));
        }
        cb(null, true);
    }
});

/* =========================
   ARCHIVOS PÚBLICOS
========================= */
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
app.use("/css", express.static(path.join(__dirname, "public/css")));
app.use("/js", express.static(path.join(__dirname, "public/js")));
app.use("/img", express.static(path.join(__dirname, "public/img")));

app.get("/login.html", (req, res) => {
    res.sendFile(path.join(__dirname, "auth", "login.html"));
});

/* =========================
   LOGIN
========================= */
app.post("/login", async (req, res) => {
    const { usuario, password, idEmpresa } = req.body;

    try {
        const pool = await getPool();

        const userResult = await pool.request()
            .input("usuario", sql.VarChar, usuario)
            .input("password", sql.VarChar, Buffer.from(password).toString("base64"))
            .input("idEmpresa", sql.Int, idEmpresa)
            .query(`
        SELECT id_Usuario, id_Empleado, nb_UsuarioCompleto
        FROM Usuarios
        WHERE nb_Usuario = @usuario
          AND cl_contrasena = @password
          AND id_Empresa = @idEmpresa
          AND sn_Activo = 1
      `);


        if (userResult.recordset.length === 0) {
            return res.redirect("/login.html?error=1");
        }


        const user = userResult.recordset[0];

        const adminTicketsResult = await pool.request()
            .input("idUsuario", sql.Int, user.id_Usuario)
            .query(`
        SELECT 1
        FROM UsuariosAdminTickets
        WHERE id_Usuario = @idUsuario
          AND sn_Activo = 1
      `);

        req.session.user = {
            idUsuario: user.id_Usuario,
            idEmpleado: user.id_Empleado,
            nombre: user.nb_UsuarioCompleto,
            esAdminTickets: adminTicketsResult.recordset.length > 0
        };

        res.redirect("/index.html");

    } catch (err) {
        console.error("❌ LOGIN ERROR:", err);
        res.status(500).send("Error en login");
    }
});
/* =========================
   TIPOS DE TICKET (ALTA)
========================= */
app.get("/tipos-ticket", async (req, res) => {
    try {
        const pool = await getPool();
        const result = await pool.request().query(`
      SELECT
        id_TipoTicket,
        nb_TipoTicket
      FROM dbo.ABC_TiposTicketsTI
      WHERE Activo = 1
      ORDER BY nb_TipoTicket
    `);
        res.json(result.recordset);
    } catch (err) {
        console.error("❌ ERROR /tipos-ticket:", err);
        res.status(500).json([]);
    }
});
/* =========================
   CONSULTA DE TICKETS
========================= */
app.get("/tickets/buscar", requireAuth, async (req, res) => {
    const { esAdminTickets, idEmpleado } = req.session.user;
    const { admin } = req.query;

    try {
        const pool = await getPool();
        let query = `
      SELECT
        t.TicketId,
        t.Titulo,
        isnull(m.nb_modulo,'') AS Modulo,
        t.Prioridad,
        case when t.id_EmpleadoAsignado is null then 'SIN ASIGNAR' else
        rtrim(isnull(e.nb_Nombre,'')) + ' ' + rtrim(isnull(e.nb_ApellidoPaterno,'')) + ' ' + rtrim(isnull(e.nb_ApellidoMaterno,'')) end AS EmpleadoAsignado,
        CASE
          WHEN EXISTS (
            SELECT 1
            FROM TicketsTI_Bitacora b
            WHERE b.TicketId = t.TicketId
              AND b.Accion = 'CANCELADO'
          ) THEN 'CANCELADO'
          WHEN t.FechaCierre IS NOT NULL THEN 'RESUELTO'
          WHEN t.id_EmpleadoAsignado IS NOT NULL THEN 'ASIGNADO'
          ELSE 'ABIERTO'
        END AS Estatus,
        t.FechaCreacion,
        t.ArchivoAdjunto,
        tt.nb_TipoTicket
        FROM TicketsTI t
        LEFT JOIN ABC_TiposTicketsTI tt
        ON tt.id_TipoTicket = t.id_TipoTicket
        LEFT JOIN Modulos m
        ON m.id_Modulo = t.id_Modulo
        LEFT JOIN empleados e
        ON e.id_Empleado = t.id_EmpleadoAsignado
      WHERE 1 = 1
    `;

        const request = pool.request();

        // ✅ SOLO filtrar por empleado
        // cuando NO es admin Y NO está en vista admin
        if (!esAdminTickets && admin !== "1") {
            query += " AND t.id_Empleado = @idEmpleado";
            request.input("idEmpleado", sql.Int, idEmpleado);
        }

        const result = await request.query(query);
        res.json(result.recordsets?.[0] || []);

    } catch (err) {
        console.error("❌ ERROR CONSULTA:", err);
        res.status(500).json([]);
    }
});



/* =========================
   ALTA TICKET
========================= */
app.post("/tickets", requireAuth, upload.single("imagen"), async (req, res) => {
    const { titulo, descripcion, prioridad, idTipoTicket, idEmpleadoSolicitante, idModulo } = req.body;

    const idEmpleado = (req.session.user.esAdminTickets && idEmpleadoSolicitante)
        ? idEmpleadoSolicitante
        : req.session.user.idEmpleado;

    try {
        const pool = await getPool();

        const result = await pool.request()
            .input("titulo", sql.NVarChar, titulo)
            .input("descripcion", sql.NVarChar, descripcion)
            .input("prioridad", sql.VarChar, prioridad)
            .input("idTipoTicket", sql.Int, idTipoTicket)
            .input("idEmpleado", sql.Int, idEmpleado)
            .input("idModulo", sql.Int, idModulo)
            .query(`

        INSERT INTO TicketsTI
        (Titulo, Descripcion, Prioridad, Estado, FechaCreacion, id_TipoTicket, id_Empleado,id_Modulo)
        OUTPUT INSERTED.TicketId
        VALUES (@titulo, @descripcion, @prioridad, 'Abierto', SYSDATETIME(), @idTipoTicket, @idEmpleado,@idModulo)
      `);

        const ticketId = result.recordset[0].TicketId;

        if (req.file) {
            const dir = `uploads/tickets/${ticketId}`;
            fs.mkdirSync(dir, { recursive: true });
            const newPath = `${dir}/${req.file.filename}`;
            fs.renameSync(req.file.path, newPath);

            await pool.request()
                .input("ruta", sql.VarChar, newPath)
                .input("ticketId", sql.Int, ticketId)
                .query(`UPDATE TicketsTI SET ArchivoAdjunto = @ruta WHERE TicketId = @ticketId`);
        }

        res.redirect("/index.html?success=1");

    } catch (err) {
        console.error("❌ ERROR ALTA TICKET:", err);
        res.status(500).send("Error al crear ticket");
    }
});


/* =========================
   ASIGNAR / REASIGNAR TICKET + BITÁCORA
========================= */
app.post("/tickets/:id/asignar", requireAuth, async (req, res) => {
    if (!req.session.user.esAdminTickets) {
        return res.status(403).send("No autorizado");
    }

    const ticketId = req.params.id;
    const { idEmpleadoAsignado, fechaInicioAtencion } = req.body;
    const idEmpleadoOrigen = req.session.user.idEmpleado;

    try {
        const pool = await getPool();

        // 1️⃣ Saber si ya estaba asignado
        const previo = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT id_EmpleadoAsignado
        FROM TicketsTI
        WHERE TicketId = @ticketId
      `);

        const yaAsignado =
            previo.recordset.length &&
            previo.recordset[0].id_EmpleadoAsignado !== null;

        const accion = yaAsignado ? "REASIGNADO" : "ASIGNADO";

        // 2️⃣ Actualizar ticket
        await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .input("idEmpleadoAsignado", sql.Int, idEmpleadoAsignado)
            .input("fechaInicio", sql.DateTime, fechaInicioAtencion)
            .query(`
        UPDATE TicketsTI
        SET
          id_EmpleadoAsignado = @idEmpleadoAsignado,
          FechaInicioAtencion = @fechaInicio
        WHERE TicketId = @ticketId
      `);

        // 3️⃣ Insertar en bitácora
        await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .input("accion", sql.VarChar, accion)
            .input("origen", sql.Int, idEmpleadoOrigen)
            .input("destino", sql.Int, idEmpleadoAsignado)
            .query(`
        INSERT INTO TicketsTI_Bitacora
        (TicketId, Accion, id_EmpleadoOrigen, id_EmpleadoDestino, Fecha)
        VALUES
        (@ticketId, @accion, @origen, @destino, SYSDATETIME())
      `);

        // 4️⃣ Obtener datos del ticket
        const ticketInfo = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT Titulo, Prioridad
        FROM TicketsTI
        WHERE TicketId = @ticketId
      `);

        const titulo = ticketInfo.recordset[0]?.Titulo || "(Sin título)";
        const prioridad = ticketInfo.recordset[0]?.Prioridad || "N/A";

        let correoDestino = null;

        // 5️⃣ Enviar correo
        try {
            const correoResult = await pool.request()
                .input("idEmpleado", sql.Int, idEmpleadoAsignado)
                .query(`
          SELECT
            de_Correo,
            nb_nombre + ' ' + nb_apellidopaterno AS Nombre
          FROM Empleados
          WHERE id_Empleado = @idEmpleado
        `);

            if (correoResult.recordset.length > 0) {
                const { de_Correo, Nombre } = correoResult.recordset[0];

                if (de_Correo && de_Correo.trim() !== "") {
                    correoDestino = de_Correo;

                    await mailTransport.sendMail({
                        from: '"Sistema de Tickets TI" <notificaciones_siagri@chadafarms.com>',
                        to: de_Correo,
                        subject: `Nuevo ticket asignado (#${ticketId})`,
                        html: `
              <p>Hola <strong>${Nombre}</strong>,</p>
              <p>Se te ha asignado un nuevo ticket:</p>
              <ul>
                <li><strong>ID:</strong> ${ticketId}</li>
                <li><strong>Título:</strong> ${titulo}</li>
                <li><strong>Prioridad:</strong> ${prioridad}</li>
              </ul>
              <p>
                <a href="http://localhost:3000/resolver.html?id=${ticketId}">
                  👉 Ver ticket
                </a>
              </p>
            `
                    });

                    console.log("✅ Correo enviado correctamente");
                }
            }
        } catch (mailErr) {
            console.error("❌ ERROR ENVIANDO CORREO:", mailErr);
        }

        // 6️⃣ Redirect con mensaje
        res.redirect(
            `/consulta.html?admin=1&asignado=1&correo=${encodeURIComponent(correoDestino || "")}`
        );

    } catch (err) {
        console.error("❌ ERROR ASIGNAR TICKET:", err);
        res.status(500).send("Error al asignar ticket");
    }
});
/* =========================
   HISTÓRICO DE ASIGNACIONES
========================= */
app.get("/tickets/:id/asignaciones", requireAuth, async (req, res) => {
    const ticketId = req.params.id;

    try {
        const pool = await getPool();

        // 1️⃣ Obtener foto del ticket
        const ticketResult = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT ArchivoAdjunto
        FROM TicketsTI
        WHERE TicketId = @ticketId
      `);

        const archivoAdjunto =
            ticketResult.recordset.length &&
                ticketResult.recordset[0].ArchivoAdjunto
                ? ticketResult.recordset[0].ArchivoAdjunto
                : null;

        // 2️⃣ Obtener histórico de asignaciones
        const histResult = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT
          Fecha,
          Accion,
          eo.nb_nombre + ' ' + eo.nb_apellidopaterno AS EmpleadoOrigen,
          ed.nb_nombre + ' ' + ed.nb_apellidopaterno AS EmpleadoDestino
        FROM TicketsTI_Bitacora b
        LEFT JOIN Empleados eo ON eo.id_Empleado = b.id_EmpleadoOrigen
        LEFT JOIN Empleados ed ON ed.id_Empleado = b.id_EmpleadoDestino
        WHERE b.TicketId = @ticketId
          AND b.Accion IN ('ASIGNADO','REASIGNADO')
        ORDER BY b.Fecha DESC
      `);

        res.json({
            fotoTicket: archivoAdjunto,
            historial: histResult.recordset
        });

    } catch (err) {
        console.error("❌ ERROR ASIGNACIONES:", err);
        res.status(500).json({ fotoTicket: null, historial: [] });
    }
});


/* =========================
   BITÁCORA
========================= */
app.get("/tickets/:id/bitacora", requireAuth, async (req, res) => {
    const ticketId = req.params.id;

    try {
        const pool = await getPool();

        const result = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT Fecha, Accion
        FROM TicketsTI_Bitacora
        WHERE TicketId = @ticketId
        ORDER BY Fecha DESC
      `);

        res.json(result.recordset);

    } catch (err) {
        console.error("❌ ERROR BITÁCORA:", err);
        res.status(500).json([]);
    }
});
/* =========================
   OBTENER DETALLE DEL TICKET (RESOLVER)
========================= */
app.get("/tickets/:id", requireAuth, async (req, res) => {
    const ticketId = req.params.id;

    try {
        const pool = await getPool();
        const result = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT
          t.TicketId,
          t.Titulo,
          t.Descripcion,
          t.Prioridad,
          t.FechaCreacion,
          t.ArchivoAdjunto,
          t.id_EmpleadoAsignado,
          e.nb_nombre + ' ' + e.nb_apellidopaterno + ' ' + e.nb_apellidomaterno AS EmpleadoSolicitante,
            CASE
              WHEN EXISTS (
                SELECT 1
                FROM TicketsTI_Bitacora b
                WHERE b.TicketId = t.TicketId
                  AND b.Accion = 'CANCELADO'
              ) THEN 'CANCELADO'
              WHEN t.FechaCierre IS NOT NULL THEN 'RESUELTO'
              WHEN t.id_EmpleadoAsignado IS NOT NULL THEN 'ASIGNADO'
              ELSE 'ABIERTO'
            END AS Estatus
        FROM TicketsTI t
        LEFT JOIN Empleados e
          ON e.id_Empleado = t.id_Empleado
        WHERE t.TicketId = @ticketId
      `);


        if (result.recordset.length === 0) {
            return res.status(404).json({ error: "Ticket no encontrado" });
        }

        res.json(result.recordset[0]);

    } catch (err) {
        console.error("❌ ERROR DETALLE TICKET:", err);
        res.status(500).json({ error: "Error al obtener ticket" });
    }

});
/* =========================
   PÁGINAS
========================= */
app.get("/index.html", requireAuth, (req, res) =>
    res.sendFile(path.join(__dirname, "public", "index.html"))
);
app.get("/consulta.html", requireAuth, (req, res) =>
    res.sendFile(path.join(__dirname, "public", "consulta.html"))
);
app.get("/alta.html", requireAuth, (req, res) =>
    res.sendFile(path.join(__dirname, "public", "alta.html"))
);
app.get("/resolver.html", requireAuth, (req, res) =>
    res.sendFile(path.join(__dirname, "public", "resolver.html"))
);

/* =========================
   SESIÓN
========================= */
app.get("/session", requireAuth, (req, res) => {
    res.json(req.session.user);
});

/* =========================
   RUTA RAÍZ
========================= */
app.get("/", (req, res) => {
    if (!req.session.user) {
        return res.redirect("/login.html");
    }
    res.redirect("/index.html");
});

/* =========================
   BUSCAR EMPLEADOS (AUTOCOMPLETE)
========================= */
app.get("/empleados/buscar", requireAuth, async (req, res) => {
    const { q } = req.query;

    if (!q || q.length < 2) {
        return res.json([]);
    }

    try {
        const pool = await getPool();
        const result = await pool.request()
            .input("q", sql.VarChar, `%${q}%`)
            .query(`
        SELECT TOP 10
          id_Empleado,
          nb_nombre + ' ' + nb_apellidopaterno + ' ' + nb_apellidomaterno AS nombre
        FROM Empleados
        WHERE nb_nombre LIKE @q
           OR nb_apellidopaterno LIKE @q
           OR nb_apellidomaterno LIKE @q
        ORDER BY nb_nombre
      `);

        res.json(result.recordset);

    } catch (err) {
        console.error("❌ ERROR /empleados/buscar:", err);
        res.status(500).json([]);
    }
});
/* =========================
   DASHBOARD - RESUMEN (SIN CANCELADOS)
========================= */
app.get("/dashboard/resumen", requireAuth, async (req, res) => {
    try {
        const { esAdminTickets, idEmpleado } = req.session.user;
        const pool = await getPool();
        const request = pool.request();

        let query = `
      SELECT
        COUNT(*) AS Total,
        SUM(
          CASE
            WHEN t.FechaCierre IS NULL THEN 1
            ELSE 0
          END
        ) AS Activos,
        SUM(
          CASE
            WHEN t.FechaCierre IS NOT NULL THEN 1
            ELSE 0
          END
        ) AS Cerrados
      FROM TicketsTI t
      WHERE NOT EXISTS (
        SELECT 1
        FROM TicketsTI_Bitacora b
        WHERE b.TicketId = t.TicketId
          AND b.Accion = 'CANCELADO'
      )
    `;

        // 🔒 Usuario normal → solo sus tickets
        if (!esAdminTickets) {
            query += " AND t.id_Empleado = @idEmpleado";
            request.input("idEmpleado", sql.Int, idEmpleado);
        }

        const result = await request.query(query);

        res.json({
            Total: result.recordset[0].Total || 0,
            Activos: result.recordset[0].Activos || 0,
            Cerrados: result.recordset[0].Cerrados || 0
        });

    } catch (err) {
        console.error("❌ ERROR DASHBOARD:", err);
        res.status(500).json({
            Total: 0,
            Activos: 0,
            Cerrados: 0
        });
    }
});
/* =========================
   CERRAR / RESOLVER TICKET
========================= */
app.post("/tickets/:id/cerrar", requireAuth, async (req, res) => {
    if (!req.session.user.esAdminTickets) {
        return res.status(403).send("No autorizado");
    }

    const ticketId = req.params.id;
    const { solucion } = req.body;
    const idEmpleadoOrigen = req.session.user.idEmpleado;

    if (!solucion || solucion.trim() === "") {
        return res.status(400).send("La solución es obligatoria");
    }

    try {
        const pool = await getPool();

        // 1️⃣ Cerrar ticket
        await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .input("solucion", sql.NVarChar, solucion)
            .query(`
        UPDATE TicketsTI
        SET
          FechaCierre = SYSDATETIME(),
          SolucionAplicada = @solucion
        WHERE TicketId = @ticketId
          AND FechaCierre IS NULL
      `);

        // 2️⃣ Registrar en bitácora
        await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .input("accion", sql.VarChar, "RESUELTO")
            .input("origen", sql.Int, idEmpleadoOrigen)
            .query(`
        INSERT INTO TicketsTI_Bitacora
        (TicketId, Accion, id_EmpleadoOrigen, Fecha)
        VALUES
        (@ticketId, @accion, @origen, SYSDATETIME())
      `);
        // ✅ Obtener datos del ticket y solicitante
        const ticketInfo = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
            SELECT
              t.Titulo,
              t.SolucionAplicada,
              e.de_Correo,
              e.nb_nombre + ' ' + e.nb_apellidopaterno AS NombreSolicitante
            FROM TicketsTI t
            INNER JOIN Empleados e
              ON e.id_Empleado = t.id_Empleado
            WHERE t.TicketId = @ticketId
          `);

        const titulo = ticketInfo.recordset[0]?.Titulo ?? "(Sin título)";
        const solucionAplicada = ticketInfo.recordset[0]?.SolucionAplicada ?? "";
        const correoSolicitante = ticketInfo.recordset[0]?.de_Correo;
        const nombreSolicitante = ticketInfo.recordset[0]?.NombreSolicitante ?? "";
        // =========================
        // ENVIAR CORREO AL SOLICITANTE (RESUELTO)
        // =========================
        try {
            if (correoSolicitante && correoSolicitante.trim() !== "") {

                await mailTransport.sendMail({
                    from: '"Sistema de Tickets TI" <notificaciones_siagri@chadafarms.com>',
                    to: correoSolicitante,
                    subject: `Ticket resuelto (#${ticketId})`,
                    html: `
        <p>Hola <strong>${nombreSolicitante}</strong>,</p>

        <p>Tu ticket ha sido <strong>resuelto</strong>. A continuación el detalle:</p>

        <ul>
          <li><strong>ID:</strong> ${ticketId}</li>
          <li><strong>Título:</strong> ${titulo}</li>
          <li><strong>Solución aplicada:</strong><br>${solucionAplicada}</li>
        </ul>

        <p>Si el problema persiste, por favor responde este correo o genera un nuevo ticket.</p>

        <p>
          http://localhost:3000/consulta.html
            👉 Ver mis tickets
          </a>
        </p>

        <hr>
        <p style="font-size:12px;color:#777">
          Este correo fue generado automáticamente.
        </p>
      `
                });

                console.log("✅ Correo de ticket resuelto enviado al solicitante");
            } else {
                console.warn("⚠️ El solicitante no tiene correo, no se envía notificación");
            }
        } catch (mailErr) {
            console.error("❌ ERROR enviando correo de ticket resuelto:", mailErr);
        }


        res.redirect(
            `/consulta.html?admin=1&resuelto=1&correo=${encodeURIComponent(correoSolicitante || "")}`
        );


    } catch (err) {
        console.error("❌ ERROR CERRAR TICKET:", err);
        res.status(500).send("Error al cerrar ticket");
    }
});
/* =========================
   CANCELAR TICKET (SQL-SAFE)
========================= */
app.post("/tickets/:id/eliminar", requireAuth, async (req, res) => {
    if (!req.session.user.esAdminTickets) {
        return res.status(403).send("No autorizado");
    }

    const ticketId = req.params.id;

    try {
        const pool = await getPool();

        // 1️⃣ Obtener un empleado VÁLIDO (FK SAFE)
        const empResult = await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        SELECT TOP 1
          COALESCE(id_EmpleadoAsignado, id_Empleado) AS idEmpleadoValido
        FROM TicketsTI
        WHERE TicketId = @ticketId
      `);

        if (empResult.recordset.length === 0) {
            return res.status(404).send("Ticket no encontrado");
        }

        const idEmpleadoValido = empResult.recordset[0].idEmpleadoValido;

        // 2️⃣ Cerrar ticket (SIN tocar Estado)
        await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .query(`
        UPDATE TicketsTI
        SET FechaCierre = SYSDATETIME()
        WHERE TicketId = @ticketId
      `);

        // 3️⃣ Bitácora CANCELADO (FK segura)
        await pool.request()
            .input("ticketId", sql.Int, ticketId)
            .input("accion", sql.VarChar, "CANCELADO")
            .input("origen", sql.Int, idEmpleadoValido)
            .input("destino", sql.Int, idEmpleadoValido)
            .query(`
        INSERT INTO TicketsTI_Bitacora
        (TicketId, Accion, id_EmpleadoOrigen, id_EmpleadoDestino, Fecha)
        VALUES
        (@ticketId, @accion, @origen, @destino, SYSDATETIME())
      `);

        res.redirect("/consulta.html?admin=1");

    } catch (err) {
        console.error("❌ ERROR REAL CANCELAR TICKET:", err);
        res.status(500).send("Error al cancelar ticket");
    }
});

/* =========================
   START SERVER
========================= */
app.listen(PORT, async () => {
    console.log(`✅ Servidor activo en http://localhost:${PORT}`);
    try {
        await getPool();
    } catch { }
});
