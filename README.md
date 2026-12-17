# Sistema web de control financiero de asociación

MVP para administrar socios, cargos, pagos parciales, egresos y cortes de caja. Está construido con Node.js, Express y PostgreSQL, con una interfaz web adaptable a escritorio y móvil.

## Requisitos

- Node.js 18 o posterior y npm.
- PostgreSQL 14 o posterior, instalado y en ejecución.

## Puesta en marcha

1. Crea en PostgreSQL una base de datos llamada `control_asociacion` (por ejemplo, desde pgAdmin: **Databases → Create → Database**).
2. Copia `.env.example` como `.env` en la raíz del proyecto.
3. En `.env`, configura `DATABASE_URL` con tu usuario y contraseña de PostgreSQL y cambia `JWT_SECRET` por una clave larga, privada y aleatoria. No compartas ni subas `.env` al repositorio.
4. En una terminal abierta en esta carpeta ejecuta:

   ```powershell
   npm install
   npm run db:init
   npm start
   ```

5. Abre `http://localhost:3000`.

`npm run db:init` crea el esquema y agrega cuentas y movimientos de demostración. La cuenta de administrador de muestra es `admin@asociacion.local` con contraseña `Admin123!`; la de socio es `socio@asociacion.local` con contraseña `Socio123!`. **Cámbialas antes de usar datos reales.**

## Funciones

- **Administrador:** resumen de ingresos, egresos, fondo disponible y saldo por cobrar; alta/listado de socios; generación de cuotas mensuales usando la cuota base de cada socio activo; cargos extraordinarios para un socio o todo el padrón; registro de pagos aplicados a uno o varios cargos; egresos; corte por fechas con detalle de movimientos y descarga CSV.
- **Socio:** consulta de sus cargos, abonos, estatus y saldo pendiente. El servidor obtiene la identidad del token y no acepta un identificador de socio para consultar la cuenta, evitando acceso cruzado tipo IDOR.
- **Finanzas:** el registro del pago, sus aplicaciones y la actualización del saldo se hacen en una transacción; se bloquean los cargos afectados y se rechaza cualquier abono superior al saldo. El esquema impide editar o borrar pagos, detalles de pagos, egresos y cortes.
- **Contraseñas y sesiones:** hash bcrypt, JWT con expiración y control de rol en los endpoints del servidor.

## Archivos principales

- `database/schema.sql`: tablas, índices, restricciones e historial inmutable.
- `scripts/init-db.js`: instalación del esquema y datos de demostración.
- `server.js`: API REST, autenticación, permisos y transacciones.
- `public/`: interfaz del portal.
- `docs/matriz-pruebas.md`: matriz de validación manual para documentar la evidencia de evaluación.

## Notas de alcance

- El corte se visualiza y exporta a CSV; el CSV puede abrirse en Excel. La especificación permite PDF **o** CSV/Excel.
- La pantalla de corte calcula el saldo inicial, ingresos, egresos, flujo neto y saldo final. La tabla `cortes_caja` está disponible para registrar cierres auditables; el MVP no persiste automáticamente cada consulta.
- Los datos de demostración y contraseñas son únicamente para desarrollo local.
