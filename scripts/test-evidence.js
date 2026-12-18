require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const json = async (response) => response.json().catch(() => ({}));

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL en .env antes de ejecutar la evidencia.');
  const sourceUrl = new URL(process.env.DATABASE_URL);
  const maintenanceUrl = new URL(sourceUrl);
  maintenanceUrl.pathname = '/postgres';
  const maintenance = new Pool({ connectionString: maintenanceUrl.toString(), max: 1 });
  const databaseName = `asoc_evidencia_${Date.now()}_${process.pid}`;
  let database;
  let server;
  let serverPort;
  const results = [];

  try {
    await maintenance.query(`CREATE DATABASE "${databaseName}"`);
    const testUrl = new URL(sourceUrl);
    testUrl.pathname = `/${databaseName}`;
    database = new Pool({ connectionString: testUrl.toString(), max: 5 });
    const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
    await database.query(schema);

    const adminHash = await bcrypt.hash('EvidenceAdmin2026!', 4);
    const memberHash = await bcrypt.hash('EvidenceMember2026!', 4);
    const { rows: [admin] } = await database.query(`INSERT INTO usuarios (nombre_completo,correo,password_hash,rol)
      VALUES ('Admin Evidencia','admin.evidencia@local.test',$1,'ADMIN') RETURNING id_usuario`, [adminHash]);
    const { rows: [memberA] } = await database.query(`INSERT INTO usuarios (numero_socio,nombre_completo,correo,password_hash,rol,cuota_mensual_base)
      VALUES ('EV-001','Socio Evidencia A','socio.a@local.test',$1,'MIEMBRO',100) RETURNING id_usuario`, [memberHash]);
    const { rows: [memberB] } = await database.query(`INSERT INTO usuarios (numero_socio,nombre_completo,correo,password_hash,rol,cuota_mensual_base)
      VALUES ('EV-002','Socio Evidencia B','socio.b@local.test',$1,'MIEMBRO',60) RETURNING id_usuario`, [memberHash]);
    const { rows: [chargeA] } = await database.query(`INSERT INTO cargos (id_usuario,tipo_cargo,concepto,monto_total,saldo_pendiente)
      VALUES ($1,'EXTRAORDINARIO','Cargo de prueba A',100,100) RETURNING id_cargo`, [memberA.id_usuario]);
    const { rows: [chargeB] } = await database.query(`INSERT INTO cargos (id_usuario,tipo_cargo,concepto,monto_total,saldo_pendiente)
      VALUES ($1,'EXTRAORDINARIO','Cargo de prueba B',60,60) RETURNING id_cargo`, [memberB.id_usuario]);

    serverPort = 32000 + (process.pid % 20000);
    server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, DATABASE_URL: testUrl.toString(), JWT_SECRET: crypto.randomBytes(48).toString('hex'), PORT: String(serverPort) },
      stdio: 'ignore',
      windowsHide: true
    });
    const base = `http://127.0.0.1:${serverPort}`;
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      if (server.exitCode !== null) throw new Error('El servidor de prueba terminó antes de estar disponible.');
      try {
        const response = await fetch(`${base}/api/me`);
        if (response.status === 401) { ready = true; break; }
      } catch {}
      await wait(150);
    }
    assert(ready, 'El servidor de prueba no respondió a tiempo.');

    const login = async (correo, password) => {
      const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ correo, password }) });
      const body = await json(response);
      assert(response.status === 200 && body.token, `No se pudo iniciar sesión con ${correo}.`);
      return body.token;
    };
    const adminToken = await login('admin.evidencia@local.test', 'EvidenceAdmin2026!');
    const memberToken = await login('socio.a@local.test', 'EvidenceMember2026!');
    const authHeaders = (token) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

    const statementResponse = await fetch(`${base}/api/member/statement?id_usuario=${memberB.id_usuario}`, { headers: authHeaders(memberToken) });
    const ownStatement = await json(statementResponse);
    assert(statementResponse.status === 200 && ownStatement.some((row) => Number(row.id_cargo) === Number(chargeA.id_cargo)), 'El socio no pudo consultar su propio cargo.');
    assert(ownStatement.every((row) => Number(row.id_cargo) !== Number(chargeB.id_cargo)), 'La consulta devolvió un cargo de otro socio.');
    const forbidden = await Promise.all([
      fetch(`${base}/api/admin/members`, { headers: authHeaders(memberToken) }),
      fetch(`${base}/api/admin/charges`, { headers: authHeaders(memberToken) }),
      fetch(`${base}/api/admin/expenses`, { headers: authHeaders(memberToken) }),
      fetch(`${base}/api/admin/summary`, { headers: authHeaders(memberToken) })
    ]);
    assert(forbidden.every((response) => response.status === 403), 'Al menos una ruta administrativa no fue bloqueada al socio.');
    results.push({ id: 'SEG-01/02/03', resultado: 'APROBADO', evidencia: 'Estado de cuenta autenticado mostró el cargo propio e ignoró id_usuario de la URL; 4/4 rutas administrativas respondieron HTTP 403.' });

    const recordPayment = async (amount, reference) => {
      const response = await fetch(`${base}/api/admin/payments`, { method: 'POST', headers: authHeaders(adminToken), body: JSON.stringify({
        id_usuario: memberA.id_usuario, metodo_pago: 'TRANSFERENCIA', referencia: reference,
        aplicaciones: [{ id_cargo: chargeA.id_cargo, monto_abonado: amount }]
      }) });
      const body = await json(response);
      assert(response.status === 201, `No se registró el abono ${reference}: ${body.error || response.status}.`);
      return body;
    };
    await recordPayment(25, 'EVID-ABONO-01');
    await recordPayment(35, 'EVID-ABONO-02');
    let { rows: [partial] } = await database.query('SELECT monto_pagado,saldo_pendiente,estatus FROM cargos WHERE id_cargo=$1', [chargeA.id_cargo]);
    assert(Number(partial.monto_pagado) === 60 && Number(partial.saldo_pendiente) === 40 && partial.estatus === 'PARCIAL', 'El cargo no reflejó correctamente las dos parcialidades.');
    await recordPayment(40, 'EVID-ABONO-03');
    const { rows: [liquidated] } = await database.query(`SELECT c.monto_pagado,c.saldo_pendiente,c.estatus,COUNT(d.id_detalle)::int AS abonos
      FROM cargos c LEFT JOIN detalle_pagos d USING(id_cargo) WHERE c.id_cargo=$1 GROUP BY c.id_cargo`, [chargeA.id_cargo]);
    assert(Number(liquidated.monto_pagado) === 100 && Number(liquidated.saldo_pendiente) === 0 && liquidated.estatus === 'LIQUIDADO' && liquidated.abonos === 3, 'El cargo no quedó liquidado con 3 abonos históricos.');
    results.push({ id: 'FIN-01/03', resultado: 'APROBADO', evidencia: 'Abonos de $25, $35 y $40: tras los dos primeros quedó $40 y PARCIAL; el tercero dejó $0, LIQUIDADO y 3 detalles.' });

    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chihuahua' }).format(new Date());
    const historicPayment = await database.query(`INSERT INTO pagos (id_usuario,registrado_por,fecha_pago,monto_total_recibido,metodo_pago,referencia)
      VALUES($1,$2,$3::date - INTERVAL '1 day',60,'EFECTIVO','EVID-SALDO-INICIAL') RETURNING id_pago`, [memberB.id_usuario, admin.id_usuario, today]);
    await database.query('INSERT INTO detalle_pagos (id_pago,id_cargo,monto_abonado) VALUES($1,$2,60)', [historicPayment.rows[0].id_pago, chargeB.id_cargo]);
    await database.query(`UPDATE cargos SET monto_pagado=60,saldo_pendiente=0,estatus='LIQUIDADO' WHERE id_cargo=$1`, [chargeB.id_cargo]);

    const expenseResponse = await fetch(`${base}/api/admin/expenses`, { method: 'POST', headers: authHeaders(adminToken), body: JSON.stringify({ concepto: 'Egreso de prueba', categoria: 'Pruebas', monto: 27.50, comprobante_ref: 'EVID-EGRESO-01' }) });
    const expense = await json(expenseResponse);
    assert(expenseResponse.status === 201, `No se pudo registrar el egreso: ${expense.error || expenseResponse.status}.`);
    const summaryResponse = await fetch(`${base}/api/admin/summary`, { headers: authHeaders(adminToken) });
    const summary = await json(summaryResponse);
    const fund = Number(summary.ingresos) - Number(summary.egresos);
    assert(Number(summary.ingresos) === 160 && Number(summary.egresos) === 27.5 && fund === 132.5, 'El resumen no descontó correctamente el egreso del fondo.');
    results.push({ id: 'FIN-04', resultado: 'APROBADO', evidencia: 'Ingresos $160.00 menos egreso $27.50 = fondo disponible $132.50.' });

    const cutResponse = await fetch(`${base}/api/admin/cash-cut?inicio=${today}&fin=${today}`, { headers: authHeaders(adminToken) });
    const cut = await json(cutResponse);
    assert(cutResponse.status === 200, `No se pudo calcular el corte: ${cut.error || cutResponse.status}.`);
    assert(Number(cut.saldo_inicial) === 60 && Number(cut.ingresos) === 100 && Number(cut.egresos) === 27.5 && Number(cut.flujo_neto) === 72.5 && Number(cut.saldo_final) === 132.5, 'El corte no cuadra con los movimientos esperados.');
    assert(cut.detalle_ingresos.length === 3 && cut.detalle_egresos.length === 1, 'El detalle del corte no contiene los movimientos esperados.');
    results.push({ id: 'FIN-05', resultado: 'APROBADO', evidencia: 'Rango del día de prueba: saldo inicial $60.00 + ingresos $100.00 - egresos $27.50 = saldo final $132.50; flujo neto $72.50.' });

    const report = `# Evidencia de pruebas de seguridad y cuadre financiero\n\n` +
      `Ejecución: ${new Date().toISOString()}\n\n` +
      `Las pruebas se ejecutaron contra una base temporal aislada ${databaseName}, creada para esta ejecución; no se modificó la base original control_asociacion. La base temporal se eliminó al finalizar.\n\n` +
      `| Caso | Resultado | Evidencia observada |\n|---|---|---|\n` +
      results.map((item) => `| ${item.id} | ${item.resultado} | ${item.evidencia} |`).join('\n') +
      `\n\n` +
      `## Cuadre verificado\n\n60.00 + 100.00 - 27.50 = 132.50\n\n` +
      `## Alcance\n\nSe verificó autorización y aislamiento por API, liquidación mediante parcialidades, afectación del fondo por egresos y cálculo del corte diario. La exportación CSV del navegador no forma parte de esta ejecución automatizada.\n`;
    fs.writeFileSync(path.join(__dirname, '..', 'docs', 'evidencia-punto-3.md'), report, 'utf8');
    console.log(JSON.stringify({ resultado: 'APROBADO', casos: results.length, evidencia: 'docs/evidencia-punto-3.md', pruebas: results }, null, 2));
  } finally {
    if (server && server.exitCode === null) {
      server.kill('SIGTERM');
      await Promise.race([new Promise((resolve) => server.once('exit', resolve)), wait(3000)]);
      if (server.exitCode === null) server.kill();
    }
    if (database) await database.end();
    try { await maintenance.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`); } catch (error) { console.error(`No se pudo eliminar la base temporal ${databaseName}: ${error.message}`); }
    await maintenance.end();
  }
}

main().catch((error) => { console.error(`Pruebas de evidencia fallidas: ${error.message}`); process.exitCode = 1; });
