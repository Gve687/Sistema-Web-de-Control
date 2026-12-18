# Evidencia de pruebas de seguridad y cuadre financiero

Ejecución: 2026-12-17T21:21:03.111Z

Las pruebas se ejecutaron contra una base temporal aislada asoc_evidencia_1797542454787_21808, creada para esta ejecución; no se modificó la base original control_asociacion. La base temporal se eliminó al finalizar.

| Caso | Resultado | Evidencia observada |
|---|---|---|
| SEG-01/02/03 | APROBADO | Estado de cuenta autenticado mostró el cargo propio e ignoró id_usuario de la URL; 4/4 rutas administrativas respondieron HTTP 403. |
| FIN-01/03 | APROBADO | Abonos de $25, $35 y $40: tras los dos primeros quedó $40 y PARCIAL; el tercero dejó $0, LIQUIDADO y 3 detalles. |
| FIN-04 | APROBADO | Ingresos $160.00 menos egreso $27.50 = fondo disponible $132.50. |
| FIN-05 | APROBADO | Rango del día de prueba: saldo inicial $60.00 + ingresos $100.00 - egresos $27.50 = saldo final $132.50; flujo neto $72.50. |

## Cuadre verificado

60.00 + 100.00 - 27.50 = 132.50

## Alcance

Se verificó autorización y aislamiento por API, liquidación mediante parcialidades, afectación del fondo por egresos y cálculo del corte diario. La exportación CSV del navegador no forma parte de esta ejecución automatizada.
