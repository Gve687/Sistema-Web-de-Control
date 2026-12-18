# Matriz de pruebas de seguridad y cuadre financiero

Las pruebas solicitadas se ejecutaron el 17 de diciembre de 2026 contra una base PostgreSQL temporal e independiente. La base temporal se eliminó al finalizar; no se modificó `control_asociacion`. El detalle de resultados está en [evidencia-punto-3.md](./evidencia-punto-3.md). Se pueden repetir con `npm.cmd run test:evidence`.

| ID | Escenario | Resultado | Evidencia |
|---|---|---|---|
| SEG-01/02 | Aislamiento entre socios y prevención de IDOR | APROBADO | El socio autenticado consultó su propio cargo; añadir el ID de otro socio a la URL no reveló su cargo. |
| SEG-03 | Socio intenta usar funciones administrativas | APROBADO | 4 de 4 rutas administrativas respondieron HTTP 403. |
| FIN-01/03 | Liquidación mediante varias parcialidades | APROBADO | Abonos de $25, $35 y $40: saldo parcial de $40 después de dos abonos; saldo $0 y estatus LIQUIDADO después del tercero. |
| FIN-02 | Rechazo de sobrepago | PENDIENTE | Caso adicional a los cuatro solicitados; aún no se ejecutó. |
| FIN-04 | Egreso reduce el fondo | APROBADO | Ingresos $160.00 - egreso $27.50 = fondo disponible $132.50. |
| FIN-05 | Cuadre exacto del corte por fechas | APROBADO | Saldo inicial $60.00 + ingresos $100.00 - egresos $27.50 = saldo final $132.50; flujo neto $72.50. |
| FIN-06 | Historial financiero inmutable | PENDIENTE | Caso adicional; aún no se ejecutó. |

## Fórmula de cuadre

```text
flujo neto = ingresos del periodo - egresos del periodo
saldo final = saldo inicial + flujo neto
```

Los cargos pendientes no se cuentan como ingresos; solo se consideran pagos efectivamente recibidos.
