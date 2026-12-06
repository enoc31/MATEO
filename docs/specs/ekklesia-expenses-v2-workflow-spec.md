# Especificación: Gastos, Órdenes de Pago, Tesorería y Tableros (Mateo Ekklesia) — v3

> **Estado:** Acordada en sesión `/grill-me` (2026-12-05). Pendiente de implementación.
> **Reemplaza:** `ekklesia-expenses-accounting-spec.md` y la v2 de este documento.
> **Principio rector:** quien registra un gasto no necesita saber contabilidad. Todo lo contable (cuentas, Debe/Haber, diferencia por tasa) se deriva de catálogos configurados una sola vez.
> **Regla de plataforma:** nada del flujo ONG existe para Ekklesia (sección 14).

---

## 1. Dos formas de hacer un gasto

|                                                          | **Gasto directo**                                            | **Solicitud de un líder**                 |
| :------------------------------------------------------- | :----------------------------------------------------------- | :---------------------------------------- |
| Quién lo inicia                                          | Administrador o Tesorero                                     | Líder de ministerio con acceso al sistema |
| Qué aporta                                               | Tipo de gasto, proveedor, monto, partida, documento soporte  | Lo mismo, con el soporte ya en mano       |
| Quién emite la OP (y con ella compromete el presupuesto) | Quien lo hace, en el mismo acto                              | Administrador o Tesorero                  |
| Emisión de la Orden de Pago                              | En el acto                                                   | Cuando Administrador o Tesorero la emiten |
| Pago                                                     | Se registra **en el mismo acto** (banco o caja y referencia) | Lo ejecuta el Tesorero desde Tesorería    |

- El líder solo solicita cuando ya tiene el soporte. Si necesita dinero antes de comprar, Tesorería le hace un **Anticipo**, que luego se aplica al gasto.
- El Tesorero también atiende las solicitudes de los líderes.

## 2. Flujo y estados

```mermaid
flowchart LR
  L[Solicitud del líder] --> F{¿Modo Exigir?}
  D[Gasto directo] --> F
  F -->|Sí| S[Pendiente de firmas<br/>dos perfiles del par]
  S -->|dos firmas completas| C
  F -->|No, modo Advertir| C
  C[OP emitida OP-AAAA-NNNNN<br/>presupuesto comprometido] -->|Tesorería ejecuta el pago| P[Pagada]
  D -.->|pago en el mismo acto, si no faltan firmas| P
  L -->|rechaza| R[Rechazada]
  C -->|anula| A[Anulada]
  P -->|Tesorero reversa el pago| C
```

| Etapa                                            | Estado                 | Presupuesto                       | Contabilidad                                | Banco o caja |
| :----------------------------------------------- | :--------------------- | :-------------------------------- | :------------------------------------------ | :----------: |
| Solicitud del líder                              | Solicitada             | —                                 | —                                           |      No      |
| Firmas (solo si la iglesia configuró **Exigir**) | Pendiente de firmas    | —                                 | —                                           |      No      |
| Emisión de la OP (compromete el presupuesto)     | OP emitida / por pagar | **Comprometido**                  | Debe gasto / Haber cuentas por pagar        |      No      |
| Pago total                                       | Pagada                 | Comprometido pasa a **Ejecutado** | Debe cuentas por pagar / Haber banco o caja |    **Sí**    |
| Pago parcial                                     | Parcialmente pagada    | La parte pagada pasa a Ejecutado  | Idem por la parte pagada                    |    **Sí**    |

- **La emisión de la OP es lo que compromete el presupuesto** y equivale a aprobarla. La ejecución es la acción del Tesorero (el pago).
- En el gasto directo, emitir la OP y pagar ocurren en el mismo acto.
- Se **elimina** "Modalidad de pago" y el vocabulario contable de las pantallas de registro.

## 3. Presupuesto

Cifras por partida: `Asignado`, `Comprometido`, `Ejecutado` y `Disponible = Asignado − Comprometido − Ejecutado`.

- **Comprometido** incluye las OP emitidas sin pagar y los anticipos pendientes de aplicar.
- **Ejecutado** es lo efectivamente pagado.
- Si un anticipo se aplica a un gasto de otra partida, la reserva se mueve a la partida del gasto, con aviso claro.
- **Sobregiro:** aviso con saldo antes/después, justificación obligatoria y marca "en sobregiro" visible para Pastor y Auditoría.

## 4. Documento soporte

- **Obligatorio**: sin soporte no se guarda el gasto ni la solicitud.
- Tipos aceptados: **factura, recibo o nota de entrega**.
- Un gasto puede no tener factura fiscal, pero siempre debe tener un soporte documental.
- Datos: tipo, número, fecha y archivo adjunto (foto o PDF; se puede tomar desde el celular).
- La Orden de Pago **no** es un documento soporte: es el resultado del gasto.

## 5. Orden de Pago (OP)

- Cada gasto genera una OP. **Emitir la OP compromete el presupuesto.**
- **Número correlativo único:** `OP-AAAA-NNNNN` (ej. `OP-2026-00001`), único por iglesia y reiniciado cada año.
- Se asigna al emitirse la OP. **Nunca se reutiliza:** una OP anulada conserva su número y queda como "Anulada".
- La OP **refleja la imputación**: cuenta contable de gasto, partida de presupuesto, proveedor o beneficiario, monto y moneda, documento soporte y estado de firmas.
- Tesorería gestiona las OP desde Tesorería → Pagos pendientes.

## 6. Pagos

- Se hacen desde **Tesorería → Pagos pendientes**, salvo los registrados y pagados en el mismo acto (gasto directo).
- Un pago puede cubrir **una o varias OP del mismo proveedor**, y una OP puede pagarse en partes (abonos). Cada OP muestra `Pagado` y `Saldo pendiente`.
- Un anticipo aplicado cuenta como pago de esa parte.
- Se escoge de una sola lista de **Cuentas de pago** (bancos y cajas). Cada una trae su moneda y su cuenta contable.

**Referencia (para conciliar con el estado de cuenta):**

- En pagos por banco la referencia es **obligatoria** y **no se repite dentro de la misma cuenta de pago**.
- Un pago que cubre varias OP lleva una sola referencia.
- En pagos desde caja se pide un **número de comprobante de caja**, sin referencia bancaria.
- La Conciliación bancaria existente empareja el pago con el movimiento del extracto por esa referencia.

**Moneda y tasa:**

- El gasto conserva su moneda original.
- Al pagar se indica el monto en la moneda de la cuenta y se propone la tasa BCV del día del pago (editable con aviso).
- Si por la tasa el pago equivale a más o menos USD que el gasto, el sistema muestra "Diferencia por tasa de cambio" y la registra automáticamente (cuentas 4.1.07 / 5.5.05).

## 7. Segunda firma o certificación (opcional y configurable)

Cada iglesia configura en Gastos → Configuración:

1. **Par de perfiles que certifica:** Administrador y Tesorero, Administrador y Pastor, o Tesorero y Pastor.
2. **Modo:**
   - **Exigir:** bloquea el pago hasta tener ambas firmas.
   - **Advertir:** permite pagar, pero el gasto y la OP quedan marcados **"Sin segunda firma"** hasta completarse, con advertencia visible en el pago y en el gasto.
3. **Monto mínimo en USD** (opcional) a partir del cual aplica.

Reglas:

- **Modo Exigir:** **no se puede emitir la OP** hasta que existan las dos firmas. Como emitir la OP compromete el presupuesto, tampoco se compromete ni se paga antes. Esto incluye al gasto directo: no se emite OP ni se paga "en el mismo acto" si faltan firmas.
  - El gasto directo y la solicitud del líder quedan en **"Pendiente de firmas"** hasta completarse; solo entonces se emite la OP.
- **Modo Advertir:** la OP se emite y se puede pagar; queda marcada "Sin segunda firma" hasta completarse. Quien emite la OP cuenta como la primera firma.
- Las dos firmas deben ser de **dos personas distintas**, una de cada perfil del par.
- **Quien registra y pertenece al par:** firma en el mismo acto como primera firma y **solicita la segunda firma** al otro perfil del par. Si no pertenece al par (ej. un Tesorero cuando el par es Administrador y Pastor), solicita ambas firmas.

### 7.1 Notificaciones por correo al par

Tanto la exigencia como su ausencia se **notifican por correo al par asignado**:

| Modo         | Correo                         | Contenido                                                                                                                                                     |
| :----------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Exigir**   | "Se requiere tu firma"         | Qué se firma (gasto o solicitud), proveedor, monto, partida, quién lo registró y enlace directo para firmar. La OP no se emite hasta completar las dos firmas |
| **Advertir** | "OP emitida sin segunda firma" | Mismos datos, con el número de OP y enlace para certificarla. El pago puede hacerse mientras tanto                                                            |

- **Destinatarios:** los usuarios activos con cada uno de los dos perfiles del par en esa iglesia, excepto quien registró.
- Se reutiliza la infraestructura de Edge Functions de notificación por correo ya existente.
- Si el envío falla, el gasto no se bloquea: se muestra un aviso y se puede reenviar.

## 8. Anticipos (Tesorería → Anticipos)

- No son gasto: son un pago a proveedor o beneficiario que **compromete presupuesto** de una partida.
- Contablemente: Debe 1.1.06 Anticipos / Haber banco o caja.
- Se aplican total o parcialmente a una o varias OP del mismo proveedor o beneficiario, mostrando siempre su saldo disponible.
- Si el gasto es mayor, lo restante se paga normal. Si es menor, el resto queda como saldo para otro gasto o para devolverlo.
- Al aplicar, esa parte pasa de Comprometido a Ejecutado.
- **Devolución de un anticipo:** la realiza **solo el administrador** (`administrador`, `admin_iglesia`). Devuelve el saldo no aplicado a una cuenta de pago (banco o caja), con la referencia de la entrada bancaria o el comprobante de caja. Libera el Comprometido de la partida. Contablemente: Debe banco o caja / Haber 1.1.06 Anticipos.

## 9. Catálogos (Gastos → Configuración y Tesorería)

- **Tipo de gasto:** una cuenta contable de gasto y una partida de presupuesto por defecto (modificable al registrar).
- **Partida de presupuesto:** catálogo propio, con monto por período (mensual o anual) y ministerio/fondo opcional. Varios tipos de gasto pueden compartir una partida.
- **Proveedores y beneficiarios:** catálogo único (nombre, RIF o cédula, teléfono opcional, vínculo opcional a un miembro). Se crean desde el mismo formulario.
- **Cuentas de pago:** bancos (desde `cuentas_receptoras_iglesia`) y cajas, con moneda y cuenta contable asociadas.
- **Catálogo inicial editable:** ~20 tipos de gasto, 5 partidas (Personal pastoral, Operación del templo, Ministerios y actividades, Misiones y obra social, Administración) y cajas (efectivo USD, efectivo Bs., caja chica).

## 10. Roles

| Rol                              | Gasto directo | Emitir OP de solicitudes | Pagar y anticipar |      Firmar       |  Consultar   |
| :------------------------------- | :-----------: | :----------------------: | :---------------: | :---------------: | :----------: |
| `administrador`, `admin_iglesia` |      Sí       |            Sí            |        Sí         | Si está en el par |      Sí      |
| `tesorero`                       |      Sí       |            Sí            |        Sí         | Si está en el par |      Sí      |
| `pastor`                         |      No       |            No            |        No         | Si está en el par |      Sí      |
| `auditor_iglesia`, `auditor`     |      No       |            No            |        No         |        No         |      Sí      |
| `lider_ministerio`               |      No       |      Solo solicita       |        No         |        No         | Solo lo suyo |

- **Reversar un pago:** Tesorero y administrador.
- **Devolución de un anticipo:** solo administrador (`administrador`, `admin_iglesia`).
- **Emitir una OP en modo Exigir:** nadie puede hacerlo hasta tener las dos firmas (sección 7).

## 11. Correcciones

- Botón **"Corregir"**: mientras la OP no tenga pagos, la anula (el sistema genera el contra-asiento y libera el compromiso) y abre el formulario con los datos precargados.
- Si ya tiene pagos, primero se anulan esos pagos en Tesorería.
- **Reversar un pago:** lo puede hacer el **Tesorero** (y el administrador), con motivo obligatorio. Genera el contra-asiento del pago, devuelve a la OP su saldo pendiente y el monto vuelve de Ejecutado a Comprometido.
- Nada se borra: el historial muestra lo anulado.

## 12. Pantallas

| Módulo                                              | Pantallas                                                                                                                                                                                        |
| :-------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ingresos y Gastos → Gastos**                      | Tablero · Lista de gastos y solicitudes · Registrar gasto (pantalla aparte) · Configuración (Tipos de gasto, Partidas con su monto por período, Proveedores y beneficiarios, Política de firmas) |
| **Tesorería** (ya existe con _Bancos_ y _Efectivo_) | Tablero · Pagos pendientes (OP) · Anticipos · Cuentas de pago. _Bancos_ y _Efectivo_ no cambian                                                                                                  |
| **Contabilidad**                                    | Libro diario y Plan de cuentas, solo para quien lo necesite                                                                                                                                      |

El Líder de ministerio ve en Gastos solo la lista de sus propias solicitudes y su estado (solicitada, con OP emitida, pagada, rechazada).

## 13. Tableros de módulo y Tablero principal

**Arquitectura:** cada tablero se arma con tarjetas. El Tablero principal muestra automáticamente las **destacadas**, reutilizando las mismas tarjetas y datos (una sola fuente de cifras), filtradas por rol. El tablero es la pantalla de entrada del módulo y su primer submenú.

| Módulo            | Tarjeta                                                                                | Destacada |
| :---------------- | :------------------------------------------------------------------------------------- | :-------: |
| Tesorería         | Saldos por cuenta de pago con total en USD                                             |           |
| Tesorería         | Pagos pendientes (cantidad, monto y más antiguos)                                      |           |
| Tesorería         | Anticipos con saldo por aplicar                                                        |           |
| Tesorería         | Movimientos bancarios sin conciliar                                                    |           |
| Tesorería         | Efectivo: saldo en caja y último arqueo                                                |           |
| Tesorería         | Flujo de caja del mes: entradas contra salidas                                         |    ✅     |
| Ingresos y Gastos | Ingresos del mes por categoría                                                         |    ✅     |
| Ingresos y Gastos | Gastos del mes por partida                                                             |           |
| Ingresos y Gastos | Ejecución del presupuesto (Asignado, Comprometido, Ejecutado, Disponible) con semáforo |    ✅     |
| Ingresos y Gastos | Solicitudes por atender (sin OP emitida)                                               |           |
| Ingresos y Gastos | Aportes por verificar                                                                  |           |
| Ingresos y Gastos | Partidas en sobregiro o cerca del límite                                               |    ✅     |

- **Período:** selector (mes actual por defecto; mes anterior, trimestre, año) aplicado a todas las tarjetas.
- **Moneda:** USD, con el equivalente en Bs. (tasa BCV del día) junto a saldos y totales principales.
- **Quién ve tableros:** `tesorero`, `administrador`, `admin_iglesia`, `pastor`, `auditor_iglesia`, `auditor`. El `lider_ministerio` no ve tablero financiero.
- Fuera de alcance por decisión: pagos vencidos y próximos pagos (exigirían fecha de vencimiento), gastos por proveedor, comparativo anual y gráfico de 6 meses.

## 14. Retiro del flujo ONG en Ekklesia

> **Regla acordada:** no debe quedar nada de ONG en Ekklesia. Las organizaciones tipo ONG siguen existiendo, por eso el retiro es **por tipo de organización** (`tipo_organizacion = 'ekklesia'`), no un borrado de código ni de tablas.

| Elemento ONG                                                                                             | Decisión para Ekklesia                                                                     |
| :------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| Solicitudes de gasto (`/app/requisitions`)                                                               | Se retira; la reemplaza la solicitud del líder (sección 1)                                 |
| Comprobantes y gastos (`/app/field-entry`)                                                               | Se retira; el soporte es el documento del gasto (sección 4)                                |
| Presupuestos y proyectos (`/app/budgets`)                                                                | Se retira; lo reemplazan las Partidas de presupuesto                                       |
| Estructura y Ministerios (`/app/jornadas`)                                                               | Se retira. Mientras no exista catálogo de ministerios, `ministerio_o_fondo` es texto libre |
| Estados Financieros (`/app/audit`)                                                                       | Se retira y se desarrolla uno nuevo para Ekklesia (fase aparte)                            |
| Tablero (`/app/dashboard`)                                                                               | Se retira y se reemplaza por el nuevo (sección 13)                                         |
| APIs `/api/expenses` y `/api/expenses/audit`                                                             | Se bloquean para Ekklesia                                                                  |
| Tablas legacy (`proyectos`, `partidas_gasto`, `presupuestos`, `solicitudes_gasto`, `comprobantes_gasto`) | No se tocan: las sigue usando el tipo ONG                                                  |

Bloqueo en **tres capas**: menú, rutas (acceso directo por URL) y API. Hasta que existan Estados Financieros y Tablero nuevos, el menú de Ekklesia no los muestra.

## 15. Impacto técnico previsto

- **Tablas nuevas:** `tipos_gasto_ekklesia`, `partidas_ekklesia`, `terceros_ekklesia`, `cuentas_pago_ekklesia`, `solicitudes_gasto_ekklesia`, `documentos_gasto`, `ordenes_pago_ekklesia` (con correlativo), `pagos_ekklesia`, `pagos_aplicaciones`, `anticipos_ekklesia`, `anticipos_aplicaciones`, `firmas_gasto`, `politica_firmas_ekklesia`.
- **Cambios existentes:** `gastos_ekklesia` guarda `tipo_gasto_id`, `partida_id`, `tercero_id`, `documento_id` y `monto_pagado`, y se retira `modalidad_pago`. `presupuestos_ekklesia` apunta a partidas y suma `monto_comprometido`.
- **RPCs:** solicitar, emitir OP (compromete el presupuesto y asigna el correlativo), gasto directo (emitir OP + pagar), pagar (multi-OP, abonos, referencia única por cuenta), anticipar, aplicar anticipo, firmar, anular, corregir, seed del catálogo.
- **Reutilizable:** inmutabilidad y cuadre de asientos, RLS por `ong_id`, sobregiro, diferencia por tasa, conciliación bancaria.
- **Conciliación:** adaptar el motor existente para emparejar `pagos_ekklesia` con movimientos del extracto por referencia.
- **Notificaciones:** nueva Edge Function de correo para solicitar firma y avisar OP sin segunda firma (sección 7.1). Por la regla de `AGENTS.md`, se debe registrar en `scripts/sync-agents-canvas.cjs` (junto al "Notification Email Agent") y sincronizar el Canvas de Slack.
- **Datos existentes:** verificado en producción (2026-12-05): `gastos_ekklesia`, `solicitudes_gasto` y `comprobantes_gasto` tienen 0 filas; la migración no arriesga datos.
- **Migraciones:** fechar los archivos antes de `20261123000000` mientras esas migraciones sigan pendientes en producción, y alinear los números de versión con el historial remoto.

## 16. Fases propuestas

1. **Base de datos:** catálogos, solicitudes, documentos, OP con correlativo, pagos, anticipos, firmas, presupuesto con comprometido, RPCs y pruebas SQL.
2. **Gastos:** registro en pantalla aparte (directo y solicitud del líder), lista, Configuración y tablero de Ingresos y Gastos.
3. **Tesorería:** Pagos pendientes, Anticipos, Cuentas de pago y tablero de Tesorería; adaptar la conciliación.
4. **Contabilidad y presupuesto:** ajustar a partidas y mostrar Comprometido, Ejecutado y Disponible.
5. **Retiro de lo ONG en Ekklesia** (menú, rutas y API).
6. **Estados Financieros de Ekklesia** (nuevo, con su propia especificación).
7. **Tablero principal de Ekklesia:** compone las tarjetas destacadas (sección 13).

## 17. Decisiones operativas cerradas

- **Edición de datos no contables:** se permite editar descripción y adjunto sin pasar por "Corregir" (mientras la OP no esté anulada).
- **Primera firma en modo Exigir:** quien registra y pertenece al par firma en el mismo acto como primera firma y solicita la segunda al otro perfil (sección 7).
- **Destinatarios del correo de firma:** se notifica a todos los usuarios activos con cada perfil del par en la iglesia, excepto quien registró.
- **Referencia de un pago reversado:** la referencia permanece bloqueada en el historial para trazabilidad y auditoría (no se reutiliza).
