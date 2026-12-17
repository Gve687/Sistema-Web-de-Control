# Matriz de pruebas de seguridad y cuadre financiero

Esta matriz propone validaciones manuales para documentar la evidencia del proyecto. No marca resultados como aprobados: deben ejecutarse en la instalación local y anotarse con fecha, responsable y capturas o folios de recibo/corte.

| ID | Escenario | Preparación / pasos | Resultado esperado | Evidencia a registrar | Estado |
|---|---|---|---|---|---|
| SEG-01 | Acceso de socio a datos propios | Iniciar sesión como `socio@asociacion.local`; abrir “Mi estado de cuenta”. | Solo aparecen los cargos y abonos del socio autenticado. | Captura del portal y usuario usado. | Pendiente |
| SEG-02 | Prevención de IDOR | En sesión de socio, solicitar `GET /api/member/statement` con DevTools. Intentar añadir `?id_usuario=otro_id`. | La API ignora identificadores del cliente y continúa entregando únicamente los datos del token. | Respuesta JSON (sin datos de terceros). | Pendiente |
| SEG-03 | Bloqueo de acciones financieras para socio | Con token de socio, intentar `POST /api/admin/payments`, `/api/admin/expenses`, `/api/admin/charges` y `/api/admin/members`. | Cada endpoint devuelve HTTP 403 y no crea registros. | Respuestas HTTP y conteo antes/después. | Pendiente |
| FIN-01 | Abono parcial | Usar el cargo de cuota de demostración (total $350, abonado $100) y registrar un abono de $50 desde administrador. | El cargo conserva saldo de $200 y estatus `PARCIAL`; se crea detalle histórico por $50. | Recibo y captura del estado del cargo. | Pendiente |
| FIN-02 | Rechazo de sobrepago | Intentar abonar al mismo cargo un importe superior a su saldo pendiente. | HTTP 400; la transacción se revierte y no cambia ni el recibo, ni el detalle, ni el saldo. | Mensaje de error y conteos antes/después. | Pendiente |
| FIN-03 | Liquidación con varias parcialidades | Abonar $200 restantes en dos movimientos (por ejemplo $80 y $120). | Al concluir, saldo $0 y estatus `LIQUIDADO`; quedan los dos abonos en el historial. | Recibos y listado de abonos. | Pendiente |
| FIN-04 | Egreso afecta el fondo | Registrar un egreso de $75.50 y comparar el resumen antes/después. | El total de egresos aumenta $75.50 y el fondo disponible disminuye $75.50. | Capturas de resumen y egreso. | Pendiente |
| FIN-05 | Cuadre por rango | Registrar movimientos conocidos dentro y antes del periodo; consultar corte con inicio y fin definidos. | `saldo inicial + ingresos - egresos = saldo final`; se incluyen ambos días límite y el detalle coincide con los recibos/gastos. | CSV exportado y comprobación aritmética. | Pendiente |
| FIN-06 | Integridad del historial | Intentar actualizar o borrar un pago, detalle, egreso o corte mediante SQL con usuario de aplicación. | El trigger de PostgreSQL rechaza la mutación; se conservan movimientos históricos. | Error SQL y consulta de verificación. | Pendiente |

## Registro de evidencia

| Fecha | Responsable | IDs ejecutados | Resultado general | Ubicación de capturas / archivos |
|---|---|---|---|---|
|  |  |  |  |  |

## Cuadre de referencia

Para un corte con saldo inicial de `$S`, ingresos de `$I` y egresos de `$E`, verificar:

```text
flujo_neto = I - E
saldo_final = S + flujo_neto
```

Los ingresos considerados son pagos recibidos, no cargos emitidos. Así, un cargo pendiente no se cuenta como dinero disponible.
