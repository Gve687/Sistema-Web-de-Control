-- PostgreSQL 14+ | Sistema de control financiero de asociación
CREATE TABLE IF NOT EXISTS usuarios (
  id_usuario SERIAL PRIMARY KEY,
  numero_socio VARCHAR(20) UNIQUE,
  nombre_completo VARCHAR(120) NOT NULL,
  correo VARCHAR(100) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  rol VARCHAR(10) NOT NULL CHECK (rol IN ('ADMIN','MIEMBRO')),
  cuota_mensual_base NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (cuota_mensual_base >= 0),
  activo BOOLEAN NOT NULL DEFAULT TRUE,
  fecha_registro TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (rol <> 'MIEMBRO' OR numero_socio IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS cargos (
  id_cargo SERIAL PRIMARY KEY,
  id_usuario INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  tipo_cargo VARCHAR(20) NOT NULL CHECK (tipo_cargo IN ('CUOTA_MENSUAL','EXTRAORDINARIO')),
  concepto VARCHAR(150) NOT NULL,
  periodo_mes SMALLINT CHECK (periodo_mes BETWEEN 1 AND 12),
  periodo_anio SMALLINT CHECK (periodo_anio BETWEEN 2000 AND 2200),
  monto_total NUMERIC(10,2) NOT NULL CHECK (monto_total > 0),
  monto_pagado NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (monto_pagado >= 0),
  saldo_pendiente NUMERIC(10,2) NOT NULL,
  estatus VARCHAR(12) NOT NULL DEFAULT 'PENDIENTE' CHECK (estatus IN ('PENDIENTE','PARCIAL','LIQUIDADO')),
  fecha_emision DATE NOT NULL DEFAULT CURRENT_DATE,
  fecha_vencimiento DATE,
  CHECK (monto_pagado <= monto_total),
  CHECK (saldo_pendiente = monto_total - monto_pagado),
  CHECK ((tipo_cargo = 'CUOTA_MENSUAL' AND periodo_mes IS NOT NULL AND periodo_anio IS NOT NULL)
      OR tipo_cargo = 'EXTRAORDINARIO')
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cuota_mensual_periodo
  ON cargos(id_usuario, periodo_mes, periodo_anio) WHERE tipo_cargo = 'CUOTA_MENSUAL';

CREATE TABLE IF NOT EXISTS pagos (
  id_pago SERIAL PRIMARY KEY,
  id_usuario INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  registrado_por INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  fecha_pago TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  monto_total_recibido NUMERIC(10,2) NOT NULL CHECK (monto_total_recibido > 0),
  metodo_pago VARCHAR(20) NOT NULL CHECK (metodo_pago IN ('EFECTIVO','TRANSFERENCIA','TARJETA')),
  referencia VARCHAR(80)
);
CREATE TABLE IF NOT EXISTS detalle_pagos (
  id_detalle SERIAL PRIMARY KEY,
  id_pago INTEGER NOT NULL REFERENCES pagos(id_pago),
  id_cargo INTEGER NOT NULL REFERENCES cargos(id_cargo),
  monto_abonado NUMERIC(10,2) NOT NULL CHECK (monto_abonado > 0)
);
CREATE INDEX IF NOT EXISTS idx_pagos_fecha ON pagos(fecha_pago);
CREATE INDEX IF NOT EXISTS idx_pagos_usuario ON pagos(id_usuario);
CREATE INDEX IF NOT EXISTS idx_detalle_cargo ON detalle_pagos(id_cargo);

CREATE TABLE IF NOT EXISTS egresos (
  id_egreso SERIAL PRIMARY KEY,
  registrado_por INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  concepto VARCHAR(150) NOT NULL,
  categoria VARCHAR(60) NOT NULL,
  monto NUMERIC(10,2) NOT NULL CHECK (monto > 0),
  fecha_egreso TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  comprobante_ref VARCHAR(100)
);
CREATE INDEX IF NOT EXISTS idx_egresos_fecha ON egresos(fecha_egreso);

-- Los movimientos son históricos: se agregan nuevos registros, no se alteran ni borran.
CREATE OR REPLACE FUNCTION impedir_edicion_movimiento() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Los movimientos financieros son inmutables; registre un movimiento compensatorio.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_pagos_inmutables ON pagos;
CREATE TRIGGER trg_pagos_inmutables BEFORE UPDATE OR DELETE ON pagos
  FOR EACH ROW EXECUTE FUNCTION impedir_edicion_movimiento();
DROP TRIGGER IF EXISTS trg_detalle_pagos_inmutables ON detalle_pagos;
CREATE TRIGGER trg_detalle_pagos_inmutables BEFORE UPDATE OR DELETE ON detalle_pagos
  FOR EACH ROW EXECUTE FUNCTION impedir_edicion_movimiento();
DROP TRIGGER IF EXISTS trg_egresos_inmutables ON egresos;
CREATE TRIGGER trg_egresos_inmutables BEFORE UPDATE OR DELETE ON egresos
  FOR EACH ROW EXECUTE FUNCTION impedir_edicion_movimiento();

CREATE TABLE IF NOT EXISTS cortes_caja (
  id_corte SERIAL PRIMARY KEY,
  registrado_por INTEGER NOT NULL REFERENCES usuarios(id_usuario),
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  saldo_inicial NUMERIC(12,2) NOT NULL,
  ingresos NUMERIC(12,2) NOT NULL,
  egresos NUMERIC(12,2) NOT NULL,
  saldo_final NUMERIC(12,2) NOT NULL,
  fecha_registro TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (fecha_fin >= fecha_inicio)
);
DROP TRIGGER IF EXISTS trg_cortes_inmutables ON cortes_caja;
CREATE TRIGGER trg_cortes_inmutables BEFORE UPDATE OR DELETE ON cortes_caja
  FOR EACH ROW EXECUTE FUNCTION impedir_edicion_movimiento();
