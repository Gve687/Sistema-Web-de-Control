# Sistema de Control de Asociación

Aplicación web para administrar socios, cuotas, pagos, egresos y cortes de caja. Usa Node.js, Express y PostgreSQL.

## Para iniciar

1. Crea una base de datos llamada `control_asociacion` en PostgreSQL.
2. Copia `.env.example` con el nombre `.env` y configura la conexión. Usa el puerto de PostgreSQL donde creaste la base.
3. En PowerShell, desde esta carpeta, ejecuta:

   ```powershell
   npm.cmd install
   npm.cmd run db:init
   npm.cmd start
   ```

4. Abre `http://localhost:3000` en tu navegador.

Para repetir las pruebas de seguridad y cuadre del punto 3, ejecuta `npm.cmd run test:evidence`. Usa una base temporal y no modifica `control_asociacion`.

## Cuentas de prueba

Estas cuentas se crean al inicializar la base y son solo para la demostración local.

| Rol | Correo | Contraseña |
|---|---|---|
| Administrador | `admin@asociacion.local` | `Admin123!` |
| Socio | `socio@asociacion.local` | `Socio123!` |

