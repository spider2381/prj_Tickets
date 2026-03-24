const sql = require("mssql");
const { encodeBase64SQL } = require("./crypto");
const dbConfig = require("../dbConfig");

exports.login = async (req, res) => {
    const { usuario, password, idEmpresa, idSucursal } = req.body;

    if (!usuario || !password || !idEmpresa || !idSucursal) {
        return res.status(400).send("Datos incompletos");
    }

    try {
        const passwordBase64 = encodeBase64SQL(password);

        const pool = await sql.connect(dbConfig);

        const result = await pool.request()
            .input("usuario", sql.VarChar, usuario)
            .input("password", sql.VarChar, passwordBase64)
            .input("idEmpresa", sql.Int, idEmpresa)
            .input("idSucursal", sql.Int, idSucursal)
            .query(`
        SELECT
          id_Usuario,
          id_Empleado,
          nb_UsuarioCompleto,
          Foto,
          sn_Permiso1
        FROM Usuarios
        WHERE nb_Usuario = @usuario
          AND cl_Password = @password
          AND id_Empresa = @idEmpresa
          AND id_Sucursal = @idSucursal
          AND Activo = 1
      `);

        if (result.recordset.length === 0) {
            return res.status(401).send("Usuario o contraseña incorrectos");
        }

        const user = result.recordset[0];

        // Convertir foto a base64 si existe
        let fotoBase64 = null;
        if (user.Foto) {
            fotoBase64 = Buffer.from(user.Foto).toString("base64");
        }

        // Guardar sesión
        req.session.user = {
            idUsuario: user.id_Usuario,
            idEmpleado: user.id_Empleado,
            nombre: user.nb_UsuarioCompleto,
            idEmpresa,
            idSucursal,
            permiso: user.sn_Permiso1,
            foto: fotoBase64
        };

        res.redirect("/dashboard.html");

    } catch (err) {
        console.error("❌ LOGIN ERROR:", err);
        res.status(500).send("Error en login");
    }
};
