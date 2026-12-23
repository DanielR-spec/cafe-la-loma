## Estado en producción (2026-12-23)

Estas notas prevalecen sobre las secciones históricas de abajo, escritas antes del
despliegue. El propietario aprobó activar pagos reales.

- Migraciones 005 y 006 aplicadas y pools cargados: 200 kg de pergamino, 200 kg de trillado
  y 50 bolsas de cada presentación tostada o molida. La 006 guarda `orders.contact_email`
  y da al rol de servicio lectura sobre productos, variantes y perfiles.
- El 2026-12-23 se verificó en producción, sin pagar: creación de la Order, consulta
  periódica en estado `created` y, en una transacción revertida, la aprobación.
- Desplegadas `create-preference`, `reconcile-expired-checkouts` y
  `reconcile-manual-checkout`. `payment-webhook` **no** está desplegada.
- El pago se confirma consultando `/v1/orders/{id}`: el job `pg_cron`
  `confirm-mercado-pago-payments` corre cada 2 minutos.
- Apagar ventas: secreto de función `CHECKOUT_ENABLED=false` y variable de Actions
  `VITE_CHECKOUT_ENABLED=false` (seguida de un nuevo despliegue del sitio).
- Pendiente: primera compra real verificada, webhook, alertas sobre respuestas 502
  del job, un usuario administrador para la revisión manual y la revisión
  independiente del cambio de CORS y de la versión final. Reembolsos y contracargos
  posteriores a la aprobación se revisan en el panel de Mercado Pago.

# Mercado Pago: estado de la migración a Orders

**No desplegar ni habilitar pagos.** El checkout del navegador permanece deshabilitado
por configuración. La función `create-preference` solo procesa solicitudes cuando
`CHECKOUT_ENABLED=true` está configurado como secreto de la función; sin ese secreto,
responde 503. La migración local 005 y el webhook aún no se han aplicado, desplegado
ni verificado en una base Supabase aislada.

Checkout Pro con Orders utiliza `POST /v1/orders`, `type: online`,
`processing_mode: manual`, un `X-Idempotency-Key` por intento y `checkout_url`.
La orden consultada mediante `GET /v1/orders/{id}` debe corresponder al intento
guardado, con referencia, moneda e importe coincidentes. Solo `processed` /
`accredited` y un `total_paid_amount` íntegro permiten reconocer pago; reembolsos
parciales y contracargos requieren conciliación, no una devolución total automática.
Un reembolso total observado antes de la aprobación deja la reserva comprometida,
no reservada: no devuelve mercancía al stock sin verificar su retorno físico.
Los retornos del navegador no confirman pagos.

El checkout usa localmente Orders, reserva atómica y claves persistentes por
solicitud. El webhook consulta `/v1/orders/{id}` y llama una RPC transaccional que
verifica el intento local, importe/moneda, idempotencia del evento y estados antes de
actualizar el pago y la orden. Los pools de stock no están sembrados. Las
migraciones 001–005 y las pruebas SQL de 005 se ejecutaron en PostgreSQL embebido
PGlite 19 y en PostgreSQL 17 nativo, sin conexión a Supabase. En PostgreSQL 17 se
probaron con conexiones concurrentes la respuesta frente al webhook en ambos
órdenes, dos solicitudes de una misma cuenta, eventos duplicados, última unidad
y liberación concurrente. También se ejecutaron las Edge Functions reales contra
PostgreSQL local, un PostgREST simulado y un proveedor falso. No sustituyen pruebas
en Supabase ni confirman el comportamiento real de Mercado Pago.

Stripe está bloqueado explícitamente en el servidor aunque exista
`STRIPE_SECRET_KEY` y el interruptor global esté habilitado; la interfaz tampoco
lo muestra. No retirar este bloqueo hasta integrar y validar todo su ciclo.

## Gateway y autenticación por función

La política propuesta está en [config.toml](./config.toml). Todas las funciones
tienen `enabled = false`: el CLI debe omitirlas al servirlas o desplegarlas con
esta configuración. El `project_id` es solo un identificador local, no una
referencia de producción. Este archivo no cambia ni elimina funciones ya
desplegadas y no restringe métodos de despliegue que lo ignoren. No modificar esos
flags ni desplegar sin aprobación expresa y revisión de seguridad.

| Función | `verify_jwt` propuesto | Autenticación obligatoria en el handler |
| --- | --- | --- |
| `create-preference` | `true` | Sesión de usuario comprobada con `auth.getUser`, origen permitido y `CHECKOUT_ENABLED=true`. |
| `payment-webhook` | `false` | Firma de Mercado Pago con secreto propio; consulta independiente al proveedor y conciliación. |
| `reconcile-expired-checkouts` | `false` | `x-reconciliation-secret` comparado con `RECONCILIATION_SECRET`; una clave ausente o incorrecta falla antes de acceder a datos. |
| `reconcile-manual-checkout` | `true` | Sesión comprobada con `auth.getUser` y rol `admin` comprobado en base de datos. |
| `stripe-webhook` | `true` por bloqueo | No desplegar ni activar Stripe; una futura integración tendría que revisar este valor y verificar la firma de Stripe. |

`verify_jwt = false` significa que el gateway no exige JWT: si se despliega,
el endpoint será alcanzable externamente y la autenticación del handler será
imprescindible. El scheduler debe enviar su secreto en la cabecera indicada,
por HTTPS, nunca en URL ni logs. Mantener el secreto en almacenamiento seguro,
alertar sobre fallos y considerar controles de acceso y límites adicionales.
La propia plataforma puede aceptar claves API en el gateway por compatibilidad;
`verify_jwt = true` no sustituye la verificación de identidad y permisos del
handler. Una clave publicable sola no es una sesión de usuario.

La configuración TOML se ha comprobado localmente y las funciones se han probado
directamente con Auth, proveedor y datos simulados, incluidos secretos ausentes o
incorrectos. **No se ha probado el gateway real de Supabase**: faltan verificar
el comportamiento de la versión de CLI/plataforma, cabeceras, JWT y rutas bajo
la configuración aprobada. No usar `--no-verify-jwt` globalmente, pues puede
sobrescribir la política por función.

Para repetir estas comprobaciones locales, con Python 3.11+ y Deno disponibles:

```sh
python3 supabase/tests/gateway_config_test.py
deno test --config supabase/functions/create-preference/deno.json --allow-env supabase/tests/gateway_auth_deno.ts
```

La prueba Deno sustituye Auth y las llamadas de red con respuestas simuladas; no
crea un servidor ni realiza peticiones reales a Supabase o Mercado Pago.

### Contrato pendiente: notificaciones de Checkout Pro Orders

La [tabla oficial de webhooks](https://www.mercadopago.com.co/developers/es/docs/checkout-pro-orders/resources/notifications/webhooks)
asocia `payment` a Checkout Pro y `orders` a Checkout API. Sin embargo, la página
específica de [estados de Checkout Pro Orders](https://www.mercadopago.com.co/developers/es/docs/checkout-pro-orders/payment-management/status/order-status)
indica esperar un webhook con tema `orders_v2`. La relación entre esos temas y
el `type`/`data.id` efectivo del payload no está explicada de forma consistente.
El handler no acepta `orders_v2` por suposición. Para `payment`,
documenta `data.id` y la consulta
[`GET /v1/payments/{id}`](https://www.mercadopago.com.co/developers/es/reference/online-payments/checkout-pro/get-payment/get):
el ID es numérico y la respuesta incluye `external_reference`, `currency_id`
y `transaction_amount`. La referencia de
[`GET /v1/orders/{order_id}`](https://www.mercadopago.com.co/developers/es/reference/online-payments/checkout-pro/get-order/get)
muestra una lista `transactions.payments` con ID `PAY...` y `reference_id`;
no documenta que ninguno corresponda al ID numérico del webhook ni garantiza
que el `external_reference` del pago sea el de la Order creada con Checkout Pro.
La [búsqueda de Orders](https://www.mercadopago.com.co/developers/es/reference/online-payments/checkout-pro/search-orders/get)
admite `external_reference`, pero tampoco establece esa asociación. Coincidir
en referencia o importe no demuestra por sí solo que el pago pertenezca a la Order.

El handler aislado comprueba firma, tema e ID; para `payment` consulta el pago y
verifica su ID, pero responde **503** sin reconciliar ni registrar el evento en
base de datos: Mercado Pago debe reintentar y la operación necesita una alerta
externa. No es una integración funcional de notificaciones de pago.
Para `orders`/`order` consulta una Order `ORD...`; ambos tópicos y el formato
son provisionales y requieren confirmación del proveedor. Tipos desconocidos,
IDs incompatibles o discrepancias se rechazan. No configurar suscripciones de
producción ni activar ventas suponiendo que alguno esté verificado.

Solicitar a soporte de Mercado Pago, para **Checkout Pro Orders en Colombia**:
tópicos `payment`/`orders`/`orders_v2`, su disponibilidad en el panel y payload
reales para creación, aprobación, rechazo, reembolso y
contracargo; campo exacto que vincula el ID numérico de pago con `ORD...` y
`transactions.payments` (`PAY...`/`reference_id`); si esa relación es única y
estable con múltiples intentos; propagación de `external_reference`, moneda e
importes; firma y tiempos de reintento. Tras recibir contrato verificable, adaptar
la asociación y probar discrepancias, duplicados, estados y respuesta tardía.
El simulador oficial puede comprobar entrega y firma sin cobrar, cuando se
autorice la configuración, pero no demuestra por sí solo el ciclo real.

## Dependencias y runtime

Las cuatro funciones fijan `npm:@supabase/supabase-js@2.121.0`. Cada directorio
contiene `deno.json` y `deno.lock` congelado con versiones e integridad de
dependencias transitivas. Las pruebas locales se ejecutaron con Deno 2.9.10; esa
versión no fija el runtime alojado de Supabase. El método concreto de despliegue
debe comprobar que incluye y aplica cada configuración y lock, incluidas las
dependencias compartidas entre directorios. La plataforma alojada controla su
runtime y no se ha verificado un mecanismo para fijarlo por función. No afirmar
reproducibilidad remota ni desplegar sin resolver y verificar estos límites.

## Plan de producción para revisión; no ejecutar todavía

El propietario autorizó previamente aplicar 005 y desplegar las cuatro funciones
con checkout cerrado y sin operaciones financieras, pero después se ordenó
detener esos cambios hasta revisar un snapshot y verificar la integración.
La autorización anterior no cubre automáticamente el código modificado tras
esa revisión ni retira la pausa. Confirmar expresamente el alcance y revisar
un snapshot exacto antes de aplicar 005 o desplegar. La autorización separada
para credenciales y webhook también está condicionada a revisión y coordinación;
no autoriza activar ventas, configurar cron, modificar stock o crear cobros.
No se ha ejecutado ninguna de esas operaciones desde esta copia aislada.

1. Revisar el código y los resultados en el worktree aislado. Confirmar que
   `VITE_CHECKOUT_ENABLED` permanezca sin definir o en `false` en el build público
   y que `CHECKOUT_ENABLED` permanezca sin definir o en `false` en el servidor.
   Stripe sigue bloqueado. Estos flags impiden crear checkout, **no desactivan el
   webhook**: una notificación auténtica puede modificar un pedido existente.
2. Comparar en modo de solo lectura el esquema y el historial de migraciones con
   005. Las migraciones 002 y 003 se aplicaron manualmente; no usar `db push`
   ni `supabase pull` a ciegas: este último puede modificar el historial remoto.
   Aplicar cambios de base o reconciliar el historial solo tras aprobación
   específica y revisión de dependencias, respaldo y recuperación.
3. El propietario confirmó que `MP_ACCESS_TOKEN` ya fue guardado. Tras revisión
   y coordinación, configurar los secretos faltantes de la aplicación
   **Cafe La Loma**, sin tocar OMP, incluido `MP_WEBHOOK_SECRET`.
   No enviarlos por chat, código,
   variables `VITE_*`, argumentos de consola, historial ni logs. Confirmar solo
   su presencia y ámbito, sin mostrar valores. El scheduler requerirá además
   `RECONCILIATION_SECRET` y autorización para su configuración. Supabase inyecta
   variables `SUPABASE_*`; verificar que las claves compatibles requeridas por
   estas funciones estén disponibles sin copiarlas al cliente.
4. Antes de registrar un tópico en producción, confirmar con Mercado Pago para
   Checkout Pro **Orders en Colombia**: nombre exacto de evento y tópico, tipo de
   recurso, formato de `data.id`, cabeceras de firma, URL de consulta, estados,
   reintentos y ámbito de aplicación. El handler actual interpreta `data.id` como
   ID de Order y consulta `/v1/orders/{id}`: si recibe un ID de `payment`, no
   resolverá el pago correctamente. En ese caso hay que implementar y probar la
   asociación verificada correspondiente antes de registrar dicho tópico.
   Si el panel exige seleccionar un tópico para generar la clave del webhook,
   resolver primero esta discrepancia; no elegir uno por conjetura.
5. Si luego se autoriza el despliegue, revisar cada función de manera individual,
   cambiar explícitamente solo sus entradas `enabled` y preservar los valores
   `verify_jwt` de la tabla anterior; no usar `--no-verify-jwt` globalmente.
   Confirmar en los metadatos reales del proyecto la versión y política aplicada:
   el archivo local no modifica funciones existentes ni controla despliegues que
   lo ignoren. No desplegar Stripe. Configurar el webhook únicamente tras contar
   con un endpoint revisado y sus dependencias, para no recibir eventos reales en
   una ruta incapaz de procesarlos.
6. Verificar de forma controlada el gateway, permisos, alertas y scheduler sin
   crear órdenes ni cobros; coordinar y autorizar por separado cualquier operación
   sobre datos productivos. Comprobar los pools y existencias reales antes de
   pensar en apertura. Las pruebas locales no demuestran entrega real, firma ni
   semántica del proveedor; sin un flujo real verificado permanece riesgo abierto.
   **No habilitar ninguno de los dos flags de checkout como parte de este plan.**

## Solicitudes ambiguas

El correo del comprador se valida antes de reservar. Antes de enviar una order,
la función adquiere una sola vez el estado `dispatching` bajo control transaccional.
Reintentos con la misma clave no envían otro POST mientras el resultado sea incierto.
La clave en `sessionStorage` puede sobrevivir una recarga de la misma pestaña,
pero no se comparte de forma fiable entre pestañas ni dispositivos. Por eso la RPC
serializa por cuenta y rechaza una clave nueva si esa cuenta ya tiene una orden
pendiente o un intento en revisión. La interfaz indica consultar el pedido o soporte.
Esto no identifica al mismo comprador cuando usa otra cuenta y no impide
operaciones directas de un administrador privilegiado: no es deduplicación global.
No hay recuperación automática del intento en una pestaña o dispositivo nuevos.
El hash de solicitud vincula proveedor, variantes, cantidades y envío, no precios
actuales. Antes de consultar el catálogo se busca la solicitud del mismo usuario
y clave: una URL guardada puede reanudarse aunque cambie el catálogo, mientras
una solicitud nueva sigue validando precio, disponibilidad y stock en el servidor.
Cambiar carrito o envío con la misma clave se rechaza.

Un fallo de red, respuesta rechazada o inválida, o error al guardar el resultado
marca `manual_review` con `recovery_reason`; nunca libera stock. Si el proceso cae
antes de registrar ese resultado, el reconciliador marca `reserved` o `dispatching`
sin referencia como revisión tras 15 minutos. El despacho reclamado registra un
marcador permanente; una solicitud con despacho incierto nunca se libera por
timeout. El reconciliador responde 502 y
registra conteos mientras existan casos en revisión; debe existir una alerta
operativa sobre esa respuesta. La consulta privilegiada a `checkout_requests`
permite identificar `order_id`, `request_key`, `status`, `recovery_reason` y
`updated_at`; no exponer datos del comprador ni credenciales en las alertas.

Una notificación Order autenticada y verificable podría recuperar la referencia y
reconciliar el intento, pero su tópico para esta integración no está confirmado.
Si ya hay referencia, el reconciliador consulta al proveedor.
Sin referencia ni webhook verificable, un operador autorizado debe investigar en
Mercado Pago usando la referencia externa de la orden, si el proveedor permite
localizarla, y confirmar el estado por canales oficiales. No se hace búsqueda
automática por referencia externa ni se presupone que una respuesta vacía pruebe
ausencia de pago. No repetir el POST, crear otro pedido ni liberar inventario por
timeout o por una búsqueda inconcluyente.

Si el reconciliador marca `dispatch_not_confirmed`, un administrador podrá
solicitar `{ "orderId": "...", "action": "release_unclaimed" }` a la función
manual cuando esté aprobada y desplegada. La RPC bloquea el intento y comprueba
atómicamente que el despacho nunca fue reclamado, no exista referencia ni URL,
el pedido y pago sigan pendientes y las reservas sean consistentes. Solo entonces
cancela el pedido, libera stock una vez y registra al actor en
`checkout_unclaimed_releases`. Un despacho reclamado o cualquier inconsistencia
se rechaza y conserva stock; ni el administrador ni un 404 son prueba de ausencia
de cobro. La configuración de permisos y alertas sigue pendiente.
Si el comprador conserva en esa pestaña la clave del intento liberado, el servidor
devuelve `checkout_released_unclaimed` solo tras comprobar la liberación auditada
y la ausencia de despacho. La interfaz elimina únicamente esa clave coincidente y
permite un nuevo intento manual; no reintenta automáticamente. Ningún resultado
incierto autoriza borrar la clave ni crear otra orden.
También devuelve `checkout_verified_terminal` cuando el pago, el pedido, el evento
verificado y las reservas concuerdan en un resultado aprobado, rechazado,
cancelado o reembolsado. La interfaz elimina solo la clave coincidente, muestra el
resultado y no inicia otro pago automáticamente. Para pagos aprobados o
reembolsados indica revisar los pedidos antes de volver a pagar. La URL de retorno
no elimina claves: podría referirse a otro pedido. Una revisión manual, reserva
inconsistente o referencia contradictoria impide emitir el resultado terminal.
Un rechazo, vencimiento o cancelación con importe pagado distinto de cero queda
en revisión y registra una contradicción en `checkout_terminal_conflicts`.
Aunque una revisión posterior falle por moneda u otro importe, los eventos
automáticos no pueden levantarla. Una consulta posterior con importe pagado
cero tampoco resuelve por sí sola la evidencia histórica de fondos.
Se conserva el evento original y, cuando corresponda, el actor y evento de resolución.
Si el estado terminal verificado del proveedor contradice el estado terminal ya
registrado, la conciliación mantiene ambos bajo revisión sin alterar el pago,
pedido ni reserva; no presenta la regla monotónica como confirmación. La única
transición terminal distinta admitida automáticamente es aprobado a reembolsado.
Un administrador puede resolver `rejected` y `cancelled` como terminales
equivalentes solo tras una nueva consulta verificada con importe pagado cero,
referencias y montos coherentes, pedido cancelado y reservas de todos los artículos
ya liberadas. La operación no mueve inventario y registra actor y evento.
Si el historial contiene evidencia o una observación que pueda indicar pago,
esta excepción no se aplica, aunque el conflicto anterior esté resuelto.
Las observaciones automáticas recibidas durante una revisión quedan registradas;
una que no pueda comprobarse como terminal sin pago impide esta excepción.
La misma protección se aplica al volver al estado negativo original: evidencia
de fondos, aprobación, reembolso u observaciones no verificadas en el historial
impiden cerrar el conflicto con un resultado negativo, incluso si algún registro
histórico figura resuelto. El endpoint actual no ofrece una resolución manual
alternativa para esos casos; requieren investigación y un procedimiento revisado,
no ajustes directos ni un nuevo cobro.

Si un webhook pendiente llega antes de la respuesta de creación y aún no hay URL,
el intento queda en revisión. La respuesta posterior solo puede recuperar la URL
para la misma referencia y un estado coherente, con pago pendiente y reserva
intacta; otros motivos de revisión no se levantan de esa manera.

El reconciliador consulta mediante `GET /v1/orders/{id}` todos los intentos
Mercado Pago pendientes con referencia, incluso antes de su vencimiento, y los
intentos con referencia que estén en revisión. El retorno del navegador no es
prueba de pago. Solo concilia cuando el ID y la referencia externa devueltos
coinciden y la solicitud y el intento son inequívocos; la RPC vuelve a verificar
la asociación, moneda, importes, estado y reserva. Ante solicitudes ausentes o
cerradas, referencias contradictorias o múltiples intentos para un pedido, consulta
la referencia pero registra un fallo sin conciliar ni modificar inventario.
La comprobación de unicidad y estado también se repite en la transacción para
proteger cambios entre el listado y la conciliación.

El barrido usa cursor persistente por UUID de **intento**, páginas de 50, un máximo
de 200 consultas por invocación y un presupuesto aproximado de 80 segundos.
Como propuesta operativa, ejecutar cada cinco minutos, sin solapar ejecuciones,
después de aprobar y probar el scheduler y el gateway. No hay garantía de
finalización en cinco minutos: medir la carga, los límites del proveedor y la
duración completa del barrido; alertar y aumentar capacidad solo tras revisión.
Se acumulan fallos durante todo el barrido, incluso entre invocaciones interrumpidas.
Una página corta no significa que el barrido haya terminado. Si se agota el
presupuesto o hay errores, responde sin éxito y conserva el progreso;
dos ejecuciones concurrentes detectan el conflicto de cursor. Los intentos nuevos
con UUID anterior al cursor se procesan en el siguiente barrido. Un fallo después
de consultar al proveedor y antes de guardar el cursor puede repetir la conciliación,
que debe ser idempotente. Cada fallo registra `scan_id`, `attempt_id` y `order_id` junto con el
avance; al terminar se guarda un informe durable antes de iniciar otro barrido.
Un resultado con fallos o revisiones pendientes mantiene el estado HTTP 502 en
barridos posteriores hasta que un administrador reconozca ese informe concreto.
Los informes y sus órdenes fallidas permanecen registrados tras el reconocimiento.

Este polling **no sustituye un webhook cuya asociación haya sido verificada**.
No encuentra automáticamente un intento sin referencia y no sigue vigilando los
terminales, por lo que no detecta por sí solo reembolsos ni contracargos posteriores.
Se necesitan procedimientos operativos para ambos casos y un monitor independiente.
Los resultados actuales corresponden a un proveedor falso y PostgreSQL local:
el contrato real de Orders, el scheduler alojado y el gateway no están verificados.

El monitor independiente debe leer con acceso privilegiado
`checkout_reconciliation_scan` (`started_at`, `last_invoked_at`,
`last_advanced_at`) y `checkout_reconciliation_reports` (`completed_at`,
`failures`, `unresolved`, `acknowledged_at`) y alertar ante falta de invocaciones,
avance o finalización durante los umbrales definidos según la frecuencia aprobada.
La RPC `get_checkout_reconciliation_health(p_max_idle_seconds)` proporciona
`never_invoked`, `missing_invocation`, `stale_progress`, última finalización y
conteo de informes problemáticos sin reconocer; acepta umbrales entre 60 y
86.400 segundos y solo tiene permiso `service_role`.
Para la primera ejecución usar `started_at` si `last_invoked_at` es nulo.
También debe alertar sobre informes con `acknowledged_at is null` y fallos o
revisiones. Un scheduler ausente no puede alertar por sí mismo: este monitor y su
programación siguen pendientes de autorización y configuración.

Un operador debe investigar cada orden de `checkout_reconciliation_failures` y las
revisiones pendientes, resolver o escalar la incidencia y registrar la decisión.
Solo después, un administrador autenticado podrá invocar la función manual con
`{ "action": "acknowledge_scan", "scanId": "..." }`. La RPC comprueba el rol y
registra el actor y la hora; el reconocimiento es idempotente y no altera pagos,
pedidos ni existencias. No reconocer informes automáticamente al recibir HTTP
502: perder la respuesta o una invocación no debe borrar el incidente. La operación
y el monitor todavía no están desplegados ni aprobados para producción.

### Procedimiento para una solicitud ambigua

La función `reconcile-manual-checkout` y este procedimiento se probaron solo con
un proveedor falso y PostgreSQL local. No están desplegados ni aprobados para
producción; requieren revisión operativa y pruebas contra el proveedor real.

1. Abrir una incidencia y conservar la reserva. Con acceso autorizado de solo
   lectura, localizar en `checkout_requests` la orden `manual_review`, su
   `order_id`, `request_key`, `recovery_reason` y posible `provider_reference`.
   No publicar datos del comprador ni tokens en la incidencia o chat.
2. Obtener por un canal oficial de Mercado Pago el identificador de la Order
   correspondiente a esa referencia externa. El endpoint oficial
   [Buscar order](https://www.mercadopago.com.co/developers/es/reference/online-payments/checkout-pro/search-orders/get)
   documenta filtros `external_reference`, `begin_date` y `end_date` obligatorios,
   con intervalos máximos de 30 días y paginación. Su uso debe hacerse desde un
   entorno autorizado con la credencial protegida; aún no está integrado aquí ni
   se han verificado consistencia, permisos o resultados reales. Revisar todas las
   páginas y escalar si hay más de una coincidencia. Si no puede identificarse la
   Order, mantener la incidencia abierta y el stock reservado. Ni un 404 ni una
   búsqueda sin resultado prueban que no existió cobro.
3. Solo después de que se autoricen despliegue y acceso, un administrador
   autenticado invoca `POST /functions/v1/reconcile-manual-checkout` con su sesión
   de Supabase y el cuerpo JSON `{ "orderId": "...", "providerOrderId": "..." }`.
   Usar el mecanismo seguro de autenticación del entorno, nunca pegar sesiones,
   claves ni cabeceras en chat. La función comprueba el rol de administrador,
   consulta la Order directamente a Mercado Pago y verifica la asociación antes de
   ejecutar la RPC; esta valida importe, moneda, estados y reserva. La tabla
   restringida `payment_manual_reconciliations` registra cada actor, evento y
   resultado. Cada invocación usa un evento manual propio y vuelve a evaluar el
   estado actual; si se reutiliza el identificador de un evento manual, la RPC
   también vuelve a evaluarlo y registra otro resultado.
4. Interpretar el resultado: `pending` conserva la reserva y requiere una URL de
   checkout válida recuperada o previamente guardada; sin ella permanece en
   revisión. `approved` compromete
   stock y marca el pedido pagado; `rejected` o `cancelled` liberan únicamente ante
   estado terminal verificado; `refunded` registra el reembolso y no repone
   automáticamente existencias. `duplicate` o cualquier resultado inesperado no
   constituye confirmación y la función responde 409. `manual_review`, 409, 502 o resultados contradictorios
   exigen mantener la incidencia y escalar: no alterar saldos ni estados a mano.
   Una respuesta 401/403 requiere resolver permisos, no usar credenciales ajenas.
5. Registrar en la incidencia el identificador interno, la decisión y el resultado
   sin secretos. Las consultas fallidas anteriores a la RPC no crean una fila de
   auditoría: la bitácora operativa debe registrarlas por separado. Verificar el
   pedido, el intento y la reserva en una lectura posterior antes de comunicar
   cualquier resultado al comprador.

La autorización de administradores, la instrumentación de alertas, el acceso a la
función y el procedimiento de soporte aún requieren revisión y aprobación. La
documentación describe la búsqueda por referencia externa, pero ninguna prueba
falsa confirma sus resultados reales ni el formato del webhook en esta cuenta.

Antes de habilitar o desplegar:

1. Revisar y ejecutar la migración 005 solo en un proyecto aislado; las migraciones
   002 y 003 ya fueron aplicadas manualmente en producción según el propietario. No
   reaplicar esas migraciones ni editar el catálogo o `inventory.quantity`.
2. Confirmar los IDs de variantes y conciliar existencias físicas; preparar pools y
   asociaciones según [MP_STOCK_POOL_SETUP.md](./MP_STOCK_POOL_SETUP.md). No aplicar
   el setup de stock en producción sin autorización específica.
3. Verificar en Supabase la migración, permisos y carreras; los resultados locales
   no validan la configuración real. Revisar la resolución operativa de incidencias.
4. Confirmar con Mercado Pago el evento/topic, formato, firma, respuesta de Orders,
   estados, recuperación por referencia externa y comportamiento de idempotencia.
   La tabla de notificaciones asocia el tópico `orders` principalmente a Checkout
   API. No se ha verificado un flujo real; omitir sandbox no elimina ese riesgo.
5. Tras aprobación y validación, configurar la ejecución periódica de
   `reconcile-expired-checkouts` y su monitor independiente. Pese a su nombre,
   consulta todos los intentos pendientes con referencia; no libera una reserva
   por vencimiento. Si una order sigue pendiente o no puede verificarse, conserva
   la reserva y requiere conciliación posterior. No está desplegada ni programada.
6. Tras la revisión y coordinación indicadas, la autorización existente cubre
   guardar credenciales y configurar el webhook; obtener aprobación específica
   adicional antes de desplegar funciones, modificar permisos o activar servicios.
   Nunca enviar secretos por chat. Serán necesarios `MP_ACCESS_TOKEN`,
   `MP_WEBHOOK_SECRET`, `RECONCILIATION_SECRET`, el origen permitido y, solo tras
   validación y aprobación separada, los flags de checkout. La función manual usa
   una sesión de administrador; la clave de servicio permanece solo en servidor.
7. Conciliar las existencias físicas sin duplicar pools. No crear órdenes en
   producción, publicar stock adicional ni realizar cobros durante esta revisión.

La historia de Supabase CLI aún requiere reconciliación; no inferir el estado de
producción desde Git.

Fuentes oficiales:
[configuración de funciones Supabase](https://supabase.com/docs/guides/functions/function-configuration),
[cabeceras de autorización Supabase](https://supabase.com/docs/guides/functions/auth-headers),
[crear order](https://www.mercadopago.com.co/developers/es/docs/checkout-pro-orders/create-order),
[consultar order](https://www.mercadopago.com.co/developers/es/reference/online-payments/checkout-pro/get-order/get),
[estados](https://www.mercadopago.com.co/developers/es/docs/checkout-api-orders/payment-management/status/order-status),
[webhooks](https://www.mercadopago.com.co/developers/es/docs/checkout-pro-orders/resources/notifications/webhooks).
