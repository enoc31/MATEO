# Especificación: Módulo de Gastos, Contabilidad por Partida Doble y Presupuesto (Mateo Ekklesia)

> **Estado:** Aprobada en sesión `/grill-me` (2026-12-04)  
> **Alcance:** 100% Mateo Ekklesia (independiente del esquema legacy de ONG)  
> **Agente Responsable:** `expenses-accounting-agent` (`.agents/agents/expenses-accounting-agent/`)

---

## 1. Objetivo

Permitir a las iglesias en **Mateo Ekklesia** registrar, aprobar, pagar y anular gastos con:

1. **Imputación contable automática bajo metodología de Partida Doble** (`SUM(debe) = SUM(haber) > 0`), con asientos inmutables y reversiones por contra-asiento.
2. **Afectación y rebaja presupuestaria atómica** sobre el presupuesto de la iglesia, con trazabilidad **1 a 1** entre cuenta contable de gasto (`5.x.x`) y partida presupuestaria.
3. **Soporte multimoneda VES/USD** con tasa BCV y registro automático de diferencial cambiario al liquidar cuentas por pagar en VES.

---

## 2. Reglas de Negocio y Roles (Ekklesia)

| Rol                |           Registrar gasto            | Contabilizar / Aprobar | Registrar pago CxP | Anular (contra-asiento) | Gestionar Plan de Cuentas / Presupuesto |
| :----------------- | :----------------------------------: | :--------------------: | :----------------: | :---------------------: | :-------------------------------------: |
| `admin_iglesia`    | Inmediato (contabiliza al registrar) |           Sí           |         Sí         |           Sí            |                   Sí                    |
| `tesorero`         | Inmediato (contabiliza al registrar) |           Sí           |         Sí         |           Sí            |                   Sí                    |
| `lider_ministerio` |   En estado `pendiente_aprobacion`   |           No           |         No         |           No            |              Solo lectura               |
| `pastor`           |       Solo lectura / consulta        |           No           |         No         |           No            |              Solo lectura               |
| `auditor_iglesia`  |       Solo lectura / auditoría       |           No           |         No         |           No            |              Solo lectura               |

### Momento de Afectación Contable y Presupuestaria

- **Registro directo por `tesorero` o `admin_iglesia`:** En una única transacción atómica (RPC PostgreSQL `SECURITY INVOKER`):
  1. Crea el gasto en `gastos_ekklesia` (`estado = 'contabilizado'` si es contado, o `'pendiente_pago'` si es devengado/por pagar).
  2. Genera el asiento contable en `asientos_contables` y sus líneas en `asientos_lineas` (`SUM(debe) = SUM(haber)`).
  3. Rebaja el presupuesto en `presupuestos_ekklesia` (`monto_ejecutado += monto_usd`), bloqueando la fila con `SELECT ... FOR UPDATE`.
- **Registro por `lider_ministerio`:**
  - Crea el gasto en estado `pendiente_aprobacion` **sin** generar asiento contable ni rebajar `monto_ejecutado`.
  - Cuando `tesorero` o `admin_iglesia` lo aprueba, se ejecuta la misma lógica atómica (asiento + rebaja presupuestaria).
  - Si se rechaza antes de contabilizar, pasa a `rechazado` con motivo obligatorio y sin impacto contable/presupuestario.

---

## 3. Plan de Cuentas Eclesiástico (`plan_cuentas_ekklesia`)

- Estructura jerárquica de **3 niveles** (`Clase → Grupo → Cuenta Imputable`), más **subcuentas automáticas de bancos** (`1.1.04.xx` VES y `1.1.05.xx` USD) vinculables a `cuentas_receptoras_iglesia.id`.
- Cada iglesia recibe la plantilla base mediante función idempotente `seed_plan_cuentas_ekklesia(p_ong_id UUID)`.
- Editable por `admin_iglesia` y `tesorero` (agregar, renombrar, desactivar). **No se permite eliminar** una cuenta con movimientos en `asientos_lineas`.

### Plantilla Base

- **1 Activo** (`deudora`)
  - `1.1` Activo Corriente / Disponible: `1.1.01` Caja General USD, `1.1.02` Caja General VES, `1.1.03` Caja Chica, `1.1.04` Bancos Nacionales (VES), `1.1.05` Bancos / Billeteras Digitales (USD), `1.1.06` Anticipos a Proveedores / Ministerios.
  - `1.2` Activo No Corriente: `1.2.01` Mobiliario y Equipos de Sonido / Media, `1.2.02` Inmuebles y Mejoras al Templo.
- **2 Pasivo** (`acreedora`)
  - `2.1` Pasivo Corriente: `2.1.01` Cuentas por Pagar — Proveedores, `2.1.02` Servicios Públicos por Pagar, `2.1.03` Asignaciones Pastorales / Personal por Pagar, `2.1.04` Fondos de Terceros por Remitir.
- **3 Patrimonio / Fondos** (`acreedora`)
  - `3.1.01` Fondo General Acumulado, `3.1.02` Fondo Restringido — Pro-Templo, `3.1.03` Fondo Restringido — Misiones, `3.2.01` Excedente / Déficit del Ejercicio.
- **4 Ingresos** (`acreedora`)
  - `4.1.01` Diezmos, `4.1.02` Ofrendas Generales, `4.1.03` Primicias, `4.1.04` Ofrendas para Misiones, `4.1.05` Ofrendas Pro-Templo, `4.1.06` Otros Ingresos y Donaciones, `4.1.07` Ganancia por Diferencial Cambiario.
- **5 Gastos — Base Presupuestable 1 a 1** (`deudora`)
  - `5.1` Personal y Liderazgo Pastoral: `5.1.01` Sostenimiento / Asignación Pastoral, `5.1.02` Personal Administrativo y de Apoyo, `5.1.03` Honorarios de Predicadores / Invitados.
  - `5.2` Operación y Mantenimiento del Templo: `5.2.01` Alquiler de Local / Templo, `5.2.02` Servicios Públicos, `5.2.03` Mantenimiento, Reparaciones y Limpieza, `5.2.04` Seguridad y Seguros.
  - `5.3` Ministerios y Actividades Eclesiásticas: `5.3.01` Ministerio de Alabanza, Sonido y Multimedia, `5.3.02` Escuela Dominical / Niños y Jóvenes, `5.3.03` Eventos, Retiros y Congresos, `5.3.04` Materiales de Enseñanza y Evangelismo.
  - `5.4` Misiones y Obra Social: `5.4.01` Apoyo a Misioneros y Plantación de Iglesias, `5.4.02` Ayuda Social / Benevolencia.
  - `5.5` Gastos Administrativos y Financieros: `5.5.01` Papelería, Insumos de Oficina y Software, `5.5.02` Comisiones Bancarias e Impuestos (IGTF), `5.5.03` Servicios Profesionales, `5.5.04` Gastos Imprevistos / Varios, `5.5.05` Pérdida por Diferencial Cambiario.

---

## 4. Contabilidad por Partida Doble y Multimoneda

### Invariantes Contables

1. **Cuadre obligatorio:** Todo asiento contabilizado tiene al menos 2 líneas con `SUM(debe) = SUM(haber)` y `SUM(debe) > 0`, verificado en TypeScript y en PostgreSQL.
2. **Inmutabilidad:** Los asientos contabilizados no se editan ni se borran. Toda anulación crea un **contra-asiento** (`tipo = 'reversa'`, `asiento_reversa_id`) invirtiendo Debe y Haber.
3. **Moneda funcional USD:** Todos los saldos de `asientos_lineas` y `presupuestos_ekklesia` se registran en `NUMERIC(15, 2)` USD, conservando `moneda_original` (`'USD' | 'VES'`), `monto_original` y `tasa_bcv` (`NUMERIC(14, 4)`).

### Asientos Automáticos

1. **Gasto Pagado de Contado:**
   - **Debe:** Cuenta de Gasto (`5.x.x`) — `monto_usd`
   - **Haber:** Cuenta de Activo Disponible (`1.1.x` Caja / Banco) — `monto_usd`
2. **Gasto Devengado (Por Pagar):**
   - _Al contabilizar gasto:_
     - **Debe:** Cuenta de Gasto (`5.x.x`) — `monto_usd_original`
     - **Haber:** Cuenta de Pasivo (`2.1.x` Cuentas por Pagar) — `monto_usd_original`
     - _(Rebaja presupuestaria ocurre aquí una sola vez)._
   - _Al ejecutar "Registrar Pago" (`pagar_gasto_ekklesia`):_
     - Si el pago es en USD o a la misma tasa BCV:
       - **Debe:** Cuenta de Pasivo (`2.1.x`) — `monto_usd_original`
       - **Haber:** Cuenta de Caja / Banco (`1.1.x`) — `monto_usd_original`
     - Si el gasto fue en VES y la tasa BCV al pagar genera un `monto_usd_pago` distinto a `monto_usd_original`:
       - Si `monto_usd_pago < monto_usd_original` (ganancia cambiaria = `monto_usd_original - monto_usd_pago`):
         - **Debe:** Pasivo (`2.1.x`) — `monto_usd_original`
         - **Haber:** Caja / Banco (`1.1.x`) — `monto_usd_pago`
         - **Haber:** Ganancia por Diferencial Cambiario (`4.1.07`) — `diferencia`
       - Si `monto_usd_pago > monto_usd_original` (pérdida cambiaria = `monto_usd_pago - monto_usd_original`):
         - **Debe:** Pasivo (`2.1.x`) — `monto_usd_original`
         - **Debe:** Pérdida por Diferencial Cambiario (`5.5.05`) — `diferencia`
         - **Haber:** Caja / Banco (`1.1.x`) — `monto_usd_pago`
3. **Anulación (`anular_gasto_ekklesia`):**
   - Genera contra-asiento del asiento de gasto (y del asiento de pago si ya había sido pagado).
   - Restaura `presupuestos_ekklesia.monto_ejecutado = GREATEST(0, monto_ejecutado - monto_usd)` en la misma transacción.
   - Marca el gasto como `anulado` con `motivo_anulacion`, `anulado_por` y `anulado_at`.

---

## 5. Presupuesto Ekklesia (`presupuestos_ekklesia`)

- Clave lógica por tenant: `(ong_id, cuenta_gasto_id, periodo, COALESCE(ministerio_o_fondo, ''))`.
- `tipo_periodo`: `'mensual'` (`YYYY-MM`) o `'anual'` (`YYYY`).
- Campos monetarios: `monto_asignado`, `monto_ejecutado`, y saldo derivado `saldo_disponible = monto_asignado - monto_ejecutado`.
- **Política de Sobregiro:**
  - Si `monto_usd > saldo_disponible` o no existe presupuesto configurado para la cuenta/período:
    - La UI muestra una **alerta de sobregiro** con el saldo antes y después.
    - La RPC exige `p_autorizar_sobregiro = TRUE` y `p_justificacion_sobregiro` no vacía (solo `tesorero` / `admin_iglesia`).
    - El gasto queda marcado con `en_sobregiro = TRUE` y `justificacion_sobregiro`, visible para `auditor_iglesia` y `pastor`.

---

## 6. Fases de Implementación

### Fase 1 — Base de Datos, RPCs Atómicas y Pruebas PostgreSQL

- Migración en `supabase/migrations/`:
  - Tablas: `plan_cuentas_ekklesia`, `presupuestos_ekklesia`, `asientos_contables`, `asientos_lineas`, `gastos_ekklesia`.
  - RLS estricta por `ong_id` y roles Ekklesia en todas las tablas.
  - Funciones `SECURITY INVOKER`:
    - `seed_plan_cuentas_ekklesia(p_ong_id UUID)` + sincronización de subcuentas desde `cuentas_receptoras_iglesia`.
    - `registrar_gasto_ekklesia(...)`
    - `aprobar_gasto_ekklesia(...)`
    - `pagar_gasto_ekklesia(...)`
    - `anular_gasto_ekklesia(...)`
- Fixtures y pruebas de atomicidad, partida doble, diferencial cambiario y sobregiro en `tests/local-postgres/`.

### Fase 2 — BFF y Módulo de Gastos (`/app/expenses`)

- Validadores estrictos y servicios en `src/services/` (sin `any`, soporte modo simulación/localStorage).
- Route handlers Next.js en `src/app/api/expenses/ekklesia/...` usando `authenticatedTenant`.
- UI en `src/features/expenses/`:
  - Formulario de registro con selección de cuenta de gasto (`5.x.x`), modalidad (Contado / Por Pagar), cuenta contrapartida (`1.1.x` / `2.1.x`), moneda VES/USD con tasa BCV, **vista previa en vivo del asiento contable (Debe/Haber)** y **vista previa del impacto presupuestario (saldo antes/después + alerta de sobregiro)**.
  - Bandeja de aprobación para gastos enviados por `lider_ministerio`.
  - Acciones de **Registrar Pago** (para CxP) y **Anular con contra-asiento**.
  - Pruebas unitarias e integración en Vitest + React Testing Library.

### Fase 3 — Contabilidad y Presupuesto Ekklesia (`/app/accounting`)

- Reemplazar el `ModuleHub` provisional de `/app/accounting` con pestañas:
  - **Plan de Cuentas** (árbol editable + enlace con cuentas bancarias).
  - **Libro Diario** (asientos de partida doble con filtros, cuadre y trazabilidad a gasto/reversa).
  - **Presupuesto Ekklesia** (asignación por cuenta `5.x.x` y período mensual/anual, barras de ejecución, indicadores de sobregiro).
  - Enlaces existentes a Conciliación Bancaria y EEFF.
- Pruebas en Vitest + React Testing Library, `npm run lint` y `npm run format`.
