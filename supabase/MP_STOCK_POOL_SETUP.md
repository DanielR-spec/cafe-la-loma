# Configuración de pools de inventario para Checkout

**No ejecutar en producción ni habilitar Checkout todavía.** Este documento prepara
la configuración posterior de inventario; no incluye IDs de variantes y no modifica
el catálogo ni la tabla manual `inventory`.

La migración 005 introduce pools con unidades de reserva por variante:

- Pergamino: un pool compartido de **200.000 g**. Asociar cada variante de 1/5/10 kg
  con consumos de 1.000/5.000/10.000 g por paquete.
- Verde: otro pool compartido de **200.000 g**, con los mismos consumos por tamaño.
- Tostado 250 g, tostado 500 g, molido 250 g y molido 500 g: un pool separado por
  variante, cada uno con capacidad de **50 paquetes**, y consumo de una unidad por
  paquete.

No crear cantidades independientes para los paquetes crudos de 5 o 10 kg ni sumar
el stock compartido varias veces. `inventory.quantity` queda sin modificar; al
activar el checkout, la fuente transaccional es `inventory_pools.available_units`
y todas las variantes de tamaño se asocian al pool físico compartido.

Antes de ingresar esos saldos:

1. Verificar los IDs y nombres de todas las variantes publicadas en Supabase.
2. Confirmar físicamente saldos por lote/presentación y conciliar con el propietario.
   No copiar ni sumar automáticamente `inventory.quantity`.
3. Crear pools y asociaciones con una operación revisada; verificar que cada
   variante vendible tenga exactamente una asociación activa.
4. Realizar estas operaciones primero en una base aislada. No ejecutar el setup SQL
   en producción desde esta guía.

La migración no agrega pools ni asociaciones. Sin estos datos, la RPC de checkout
rechaza explícitamente el pedido. Reservar descuenta unidades de cada pool dentro
de la misma transacción que crea la orden; cancelación/rechazo confirmado las libera
y aprobación las compromete.

Los holds usan un vencimiento de un día, igual a `expiration_time: P1D` enviado a
Mercado Pago. el vencimiento local **no libera stock automáticamente**: debe
consultarse/cancelarse la order con Mercado Pago y reconciliar un estado terminal
confirmado antes de liberar. El reconciliador `reconcile-expired-checkouts` ya está
implementado localmente, pero aún requiere despliegue, programación periódica,
secreto de autorización y pruebas aisladas. Sin esa operación, algunas reservas
podrán quedar retenidas y no se debe abrir venta pública.
