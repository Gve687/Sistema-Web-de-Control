require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL en .env');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
    await pool.query(sql);
    const adminHash = await bcrypt.hash('Admin123!', 12);
    const memberHash = await bcrypt.hash('Socio123!', 12);
    await pool.query(`INSERT INTO usuarios (nombre_completo, correo, password_hash, rol)
      VALUES ('Administrador Demo','admin@asociacion.local',$1,'ADMIN') ON CONFLICT (correo) DO NOTHING`, [adminHash]);
    await pool.query(`INSERT INTO usuarios (numero_socio, nombre_completo, correo, password_hash, rol, cuota_mensual_base)
      VALUES ('SOC-001','María López','socio@asociacion.local',$1,'MIEMBRO',350.00) ON CONFLICT (correo) DO NOTHING`, [memberHash]);
    const { rows: members } = await pool.query("SELECT id_usuario FROM usuarios WHERE correo='socio@asociacion.local'");
    if (members[0]) {
      const memberId = members[0].id_usuario;
      const now = new Date();
      const month = now.getMonth() + 1, year = now.getFullYear();
      const charge = await pool.query(`INSERT INTO cargos (id_usuario,tipo_cargo,concepto,periodo_mes,periodo_anio,monto_total,saldo_pendiente)
        VALUES($1,'CUOTA_MENSUAL',$2,$3,$4,350,350) ON CONFLICT DO NOTHING RETURNING id_cargo`,
      [memberId, `Cuota ordinaria ${month}/${year}`, month, year]);
      if (charge.rows[0]) {
        await pool.query(`INSERT INTO cargos (id_usuario,tipo_cargo,concepto,monto_total,saldo_pendiente)
          VALUES($1,'EXTRAORDINARIO','Cooperación evento anual',500,500)`, [memberId]);
        const admin = await pool.query("SELECT id_usuario FROM usuarios WHERE correo='admin@asociacion.local'");
        const payment = await pool.query(`INSERT INTO pagos (id_usuario,registrado_por,monto_total_recibido,metodo_pago,referencia)
          VALUES($1,$2,100,'TRANSFERENCIA','DEMO-001') RETURNING id_pago`, [memberId, admin.rows[0].id_usuario]);
        await pool.query(`INSERT INTO detalle_pagos (id_pago,id_cargo,monto_abonado) VALUES($1,$2,100)`, [payment.rows[0].id_pago, charge.rows[0].id_cargo]);
        await pool.query(`UPDATE cargos SET monto_pagado=100,saldo_pendiente=250,estatus='PARCIAL' WHERE id_cargo=$1`, [charge.rows[0].id_cargo]);
      }
    }
    console.log('Esquema listo. Cuentas de demostración: admin@asociacion.local / Admin123! y socio@asociacion.local / Socio123!');
  } finally { await pool.end(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
