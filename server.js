require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
  console.error('Falta DATABASE_URL o JWT_SECRET. Copia .env.example a .env y configura sus valores.');
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const app = express();
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"],
  objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"]
} } }));
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function auth(req, res, next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Inicia sesión para continuar.' });
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'La sesión venció. Inicia sesión otra vez.' }); }
}
const adminOnly = (req, res, next) => req.user?.rol === 'ADMIN' ? next() : res.status(403).json({ error: 'Esta acción requiere permisos de administrador.' });
const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;
const cents = (value) => Math.round(Number(value) * 100);
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const correo = String(req.body.correo || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const { rows } = await pool.query('SELECT id_usuario, nombre_completo, correo, password_hash, rol, numero_socio FROM usuarios WHERE correo=$1 AND activo=TRUE', [correo]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  const token = jwt.sign({ id: user.id_usuario, nombre: user.nombre_completo, rol: user.rol }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
  res.json({ token, user: { id: user.id_usuario, nombre: user.nombre_completo, correo: user.correo, rol: user.rol, numero_socio: user.numero_socio } });
}));

app.get('/api/me', auth, asyncRoute(async (req, res) => {
  const { rows } = await pool.query('SELECT id_usuario AS id, nombre_completo AS nombre, correo, rol, numero_socio FROM usuarios WHERE id_usuario=$1 AND activo=TRUE', [req.user.id]);
  if (!rows[0]) return res.status(401).json({ error: 'La cuenta no está activa.' });
  res.json(rows[0]);
}));

app.get('/api/admin/summary', auth, adminOnly, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`SELECT
    COALESCE((SELECT SUM(monto_total_recibido) FROM pagos),0)::numeric AS ingresos,
    COALESCE((SELECT SUM(monto) FROM egresos),0)::numeric AS egresos,
    (SELECT COUNT(*) FROM usuarios WHERE rol='MIEMBRO' AND activo=TRUE)::int AS miembros,
    COALESCE((SELECT SUM(saldo_pendiente) FROM cargos),0)::numeric AS por_cobrar`);
  res.json(rows[0]);
}));

app.get('/api/admin/members', auth, adminOnly, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`SELECT u.id_usuario, u.numero_socio, u.nombre_completo, u.correo, u.cuota_mensual_base, u.activo,
    COALESCE(SUM(c.saldo_pendiente),0)::numeric AS saldo_pendiente
    FROM usuarios u LEFT JOIN cargos c ON c.id_usuario=u.id_usuario
    WHERE u.rol='MIEMBRO' GROUP BY u.id_usuario ORDER BY u.nombre_completo`);
  res.json(rows);
}));

app.post('/api/admin/members', auth, adminOnly, asyncRoute(async (req, res) => {
  const { numero_socio, nombre_completo, correo, password, cuota_mensual_base = 0 } = req.body;
  if (!numero_socio || !nombre_completo || !correo || !password || String(password).length < 8 || !Number.isFinite(Number(cuota_mensual_base)) || Number(cuota_mensual_base) < 0)
    return res.status(400).json({ error: 'Completa socio, nombre, correo, contraseña (mínimo 8 caracteres) y cuota válida.' });
  const passwordHash = await bcrypt.hash(password, 12);
  const { rows } = await pool.query(`INSERT INTO usuarios (numero_socio,nombre_completo,correo,password_hash,rol,cuota_mensual_base)
    VALUES($1,$2,$3,$4,'MIEMBRO',$5) RETURNING id_usuario,numero_socio,nombre_completo,correo,cuota_mensual_base`,
  [String(numero_socio).trim(), String(nombre_completo).trim(), String(correo).trim().toLowerCase(), passwordHash, cuota_mensual_base]);
  res.status(201).json(rows[0]);
}));

app.post('/api/admin/charges', auth, adminOnly, asyncRoute(async (req, res) => {
  const { tipo_cargo, concepto, monto_total, id_usuario, periodo_mes, periodo_anio, fecha_vencimiento } = req.body;
  if (!['CUOTA_MENSUAL','EXTRAORDINARIO'].includes(tipo_cargo) || !concepto || (tipo_cargo === 'EXTRAORDINARIO' && !positive(monto_total))) return res.status(400).json({ error: 'Datos del cargo inválidos.' });
  if (tipo_cargo === 'CUOTA_MENSUAL' && (!Number.isInteger(Number(periodo_mes)) || Number(periodo_mes) < 1 || Number(periodo_mes) > 12 || !Number.isInteger(Number(periodo_anio)))) return res.status(400).json({ error: 'Indica mes y año válidos para la cuota.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let members;
    if (id_usuario === 'TODOS' || id_usuario == null) {
      const result = await client.query("SELECT id_usuario, cuota_mensual_base FROM usuarios WHERE rol='MIEMBRO' AND activo=TRUE ORDER BY id_usuario FOR UPDATE");
      members = result.rows.map((m) => ({ id: m.id_usuario, amount: tipo_cargo === 'CUOTA_MENSUAL' ? m.cuota_mensual_base : monto_total }));
    } else {
      const result = await client.query("SELECT id_usuario, cuota_mensual_base FROM usuarios WHERE id_usuario=$1 AND rol='MIEMBRO' AND activo=TRUE FOR UPDATE", [id_usuario]);
      members = result.rows.map((m) => ({ id: m.id_usuario, amount: tipo_cargo === 'CUOTA_MENSUAL' ? m.cuota_mensual_base : monto_total }));
    }
    if (!members.length || members.some((m) => !positive(m.amount))) throw Object.assign(new Error('No hay socios activos con un importe válido.'), { status: 400 });
    for (const member of members) {
      await client.query(`INSERT INTO cargos (id_usuario,tipo_cargo,concepto,periodo_mes,periodo_anio,monto_total,saldo_pendiente,fecha_vencimiento)
        VALUES($1,$2,$3,$4,$5,$6,$6,$7)`, [member.id, tipo_cargo, concepto, tipo_cargo === 'CUOTA_MENSUAL' ? periodo_mes : null, tipo_cargo === 'CUOTA_MENSUAL' ? periodo_anio : null, member.amount, fecha_vencimiento || null]);
    }
    await client.query('COMMIT'); res.status(201).json({ creados: members.length });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.get('/api/admin/charges', auth, adminOnly, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`SELECT c.*,u.nombre_completo,u.numero_socio FROM cargos c JOIN usuarios u USING(id_usuario) ORDER BY c.fecha_emision DESC,c.id_cargo DESC LIMIT 300`);
  res.json(rows);
}));

app.post('/api/admin/payments', auth, adminOnly, asyncRoute(async (req, res) => {
  const { id_usuario, metodo_pago, referencia, aplicaciones } = req.body;
  if (!id_usuario || !['EFECTIVO','TRANSFERENCIA','TARJETA'].includes(metodo_pago) || !Array.isArray(aplicaciones) || !aplicaciones.length || aplicaciones.length > 50)
    return res.status(400).json({ error: 'Completa socio, método de pago y al menos un abono.' });
  const aggregated = new Map();
  for (const item of aplicaciones) {
    const chargeId = Number(item.id_cargo), amount = Number(item.monto_abonado);
    if (!Number.isInteger(chargeId) || !positive(amount)) return res.status(400).json({ error: 'Cada abono debe tener un cargo e importe mayor a cero.' });
    aggregated.set(chargeId, (aggregated.get(chargeId) || 0) + amount);
  }
  const entries = [...aggregated.entries()];
  const totalCents = entries.reduce((sum, [, amount]) => sum + cents(amount), 0);
  if (totalCents <= 0) return res.status(400).json({ error: 'El importe total debe ser mayor a cero.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const member = await client.query("SELECT id_usuario FROM usuarios WHERE id_usuario=$1 AND rol='MIEMBRO' AND activo=TRUE", [id_usuario]);
    if (!member.rowCount) throw Object.assign(new Error('Socio no encontrado o inactivo.'), { status: 400 });
    const ids = entries.map(([id]) => id).sort((a,b) => a-b);
    const cargos = await client.query('SELECT id_cargo,id_usuario,saldo_pendiente FROM cargos WHERE id_cargo=ANY($1::int[]) ORDER BY id_cargo FOR UPDATE', [ids]);
    if (cargos.rowCount !== ids.length) throw Object.assign(new Error('Uno o más cargos no existen.'), { status: 400 });
    const byId = new Map(cargos.rows.map((c) => [c.id_cargo, c]));
    for (const [id, amount] of entries) {
      const cargo = byId.get(id);
      if (Number(cargo.id_usuario) !== Number(id_usuario)) throw Object.assign(new Error('El cargo seleccionado no pertenece al socio indicado.'), { status: 403 });
      if (cents(amount) > cents(cargo.saldo_pendiente)) throw Object.assign(new Error(`El abono excede el saldo pendiente del cargo ${id}.`), { status: 400 });
    }
    const payment = await client.query(`INSERT INTO pagos (id_usuario,registrado_por,monto_total_recibido,metodo_pago,referencia)
      VALUES($1,$2,$3,$4,$5) RETURNING id_pago,fecha_pago`, [id_usuario, req.user.id, (totalCents / 100).toFixed(2), metodo_pago, referencia || null]);
    for (const [id, amount] of entries) {
      await client.query('INSERT INTO detalle_pagos (id_pago,id_cargo,monto_abonado) VALUES($1,$2,$3)', [payment.rows[0].id_pago, id, (cents(amount) / 100).toFixed(2)]);
      await client.query(`UPDATE cargos SET monto_pagado=monto_pagado+$1,saldo_pendiente=saldo_pendiente-$1,
        estatus=CASE WHEN saldo_pendiente-$1=0 THEN 'LIQUIDADO' ELSE 'PARCIAL' END WHERE id_cargo=$2`, [(cents(amount)/100).toFixed(2), id]);
    }
    await client.query('COMMIT'); res.status(201).json({ ...payment.rows[0], monto_total_recibido: (totalCents/100).toFixed(2) });
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}));

app.get('/api/admin/expenses', auth, adminOnly, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query('SELECT * FROM egresos ORDER BY fecha_egreso DESC LIMIT 300'); res.json(rows);
}));
app.post('/api/admin/expenses', auth, adminOnly, asyncRoute(async (req, res) => {
  const { concepto, categoria, monto, comprobante_ref } = req.body;
  if (!concepto || !categoria || !positive(monto)) return res.status(400).json({ error: 'Concepto, categoría e importe válido son obligatorios.' });
  const { rows } = await pool.query(`INSERT INTO egresos (registrado_por,concepto,categoria,monto,comprobante_ref)
    VALUES($1,$2,$3,$4,$5) RETURNING *`, [req.user.id, concepto, categoria, monto, comprobante_ref || null]);
  res.status(201).json(rows[0]);
}));

app.get('/api/admin/cash-cut', auth, adminOnly, asyncRoute(async (req, res) => {
  const { inicio, fin } = req.query;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio || '') || !/^\d{4}-\d{2}-\d{2}$/.test(fin || '') || inicio > fin) return res.status(400).json({ error: 'Selecciona un rango de fechas válido.' });
  const { rows: totals } = await pool.query(`SELECT
    COALESCE((SELECT SUM(monto_total_recibido) FROM pagos WHERE fecha_pago < $1::date),0)::numeric AS saldo_inicial_ingresos,
    COALESCE((SELECT SUM(monto) FROM egresos WHERE fecha_egreso < $1::date),0)::numeric AS saldo_inicial_egresos,
    COALESCE((SELECT SUM(monto_total_recibido) FROM pagos WHERE fecha_pago >= $1::date AND fecha_pago < ($2::date + INTERVAL '1 day')),0)::numeric AS ingresos,
    COALESCE((SELECT SUM(monto) FROM egresos WHERE fecha_egreso >= $1::date AND fecha_egreso < ($2::date + INTERVAL '1 day')),0)::numeric AS egresos`, [inicio, fin]);
  const totalsRow = totals[0];
  const saldo_inicial = Number(totalsRow.saldo_inicial_ingresos) - Number(totalsRow.saldo_inicial_egresos);
  const saldo_final = saldo_inicial + Number(totalsRow.ingresos) - Number(totalsRow.egresos);
  const [income, costs] = await Promise.all([
    pool.query(`SELECT p.id_pago,p.fecha_pago,p.monto_total_recibido,p.metodo_pago,p.referencia,u.nombre_completo,
      COALESCE(string_agg(DISTINCT c.concepto, ', '),'') AS conceptos
      FROM pagos p JOIN usuarios u ON u.id_usuario=p.id_usuario LEFT JOIN detalle_pagos d USING(id_pago) LEFT JOIN cargos c USING(id_cargo)
      WHERE p.fecha_pago >= $1::date AND p.fecha_pago < ($2::date + INTERVAL '1 day')
      GROUP BY p.id_pago,u.nombre_completo ORDER BY p.fecha_pago`, [inicio, fin]),
    pool.query(`SELECT * FROM egresos WHERE fecha_egreso >= $1::date AND fecha_egreso < ($2::date + INTERVAL '1 day') ORDER BY fecha_egreso`, [inicio, fin])
  ]);
  res.json({ inicio, fin, saldo_inicial, ingresos: Number(totalsRow.ingresos), egresos: Number(totalsRow.egresos), flujo_neto: Number(totalsRow.ingresos)-Number(totalsRow.egresos), saldo_final, detalle_ingresos: income.rows, detalle_egresos: costs.rows });
}));

app.get('/api/member/statement', auth, asyncRoute(async (req, res) => {
  if (req.user.rol !== 'MIEMBRO') return res.status(403).json({ error: 'Este estado de cuenta es exclusivo para miembros.' });
  const { rows: charges } = await pool.query(`SELECT c.id_cargo,c.tipo_cargo,c.concepto,c.fecha_emision,c.fecha_vencimiento,c.monto_total,c.monto_pagado,c.saldo_pendiente,c.estatus,
    COALESCE(json_agg(json_build_object('fecha',p.fecha_pago,'monto',d.monto_abonado,'metodo',p.metodo_pago,'referencia',p.referencia) ORDER BY p.fecha_pago) FILTER (WHERE p.id_pago IS NOT NULL),'[]') AS abonos
    FROM cargos c LEFT JOIN detalle_pagos d USING(id_cargo) LEFT JOIN pagos p USING(id_pago)
    WHERE c.id_usuario=$1 GROUP BY c.id_cargo ORDER BY c.fecha_emision DESC,c.id_cargo DESC`, [req.user.id]);
  res.json(charges);
}));

app.use((err, _req, res, _next) => {
  console.error(err.message);
  if (err.code === '23505') return res.status(409).json({ error: 'Ya existe un socio o cuota con esos datos.' });
  if (err.code === '23503') return res.status(400).json({ error: 'La operación hace referencia a un registro inexistente.' });
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Ocurrió un error interno. Revisa la configuración del servidor.' });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Sistema de control disponible en http://localhost:${port}`));
process.on('SIGTERM', async () => { await pool.end(); process.exit(0); });
