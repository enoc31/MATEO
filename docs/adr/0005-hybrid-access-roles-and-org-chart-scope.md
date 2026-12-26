# ADR 0005: Hybrid access — Rol de sistema for capabilities, Organigrama for Alcance

## Status

Accepted

## Context

Each Usuario has a single `user_role`, checked directly by RLS and the menu. Roles such as `pastor` and `lider_ministerio` currently see data either church-wide or only their own records, because no data is tied to a ministry. Churches need ministry leaders to see only their own ministry's data, while treasurers, auditors and external accountants, who often hold no position in the church, need the whole Iglesia. Churches also name the same function differently (Pastor, Obispo, Sacerdote).

## Decision

Access has two independent axes. The **Rol de sistema** is a fixed set of capability bundles (Administrador, Tesorero, Auditor, Secretario, Pastor, Líder de ministerio) and decides which modules and actions a Usuario can use. The **Alcance** decides which Unidades' data they see. Alcance comes from the leadership Cargos of the Usuario's Persona in the Organigrama, and each Unidad included brings in every Unidad beneath it. Global roles (Administrador, Tesorero, Auditor, Secretario) always have the whole Iglesia as Alcance. Pastor and Líder de ministerio are scoped by Alcance; a Pastor leading the root Unidad sees the whole Iglesia.

A Usuario may hold several Roles de sistema. Capabilities add up, and **Alcance is evaluated per role, not per Usuario**: a Usuario who is both Secretario (global) and Líder de ministerio registers Personas church-wide but requests budgets only for the Unidades they lead. This one mechanism replaces the single `rol` for every tenant type (Iglesias and ONGs alike); ONGs simply keep one role per Usuario.

Each Iglesia may relabel any Rol de sistema (for example, Pastor shown as "Obispo") without changing its capabilities. The ecclesiastical position itself is recorded separately as a Cargo, from a catalog each Iglesia names freely.

## Considered Options

- **Organigrama only**: fails for a treasurer with no Cargo and for an external accountant who is not a Persona of the Iglesia.
- **Roles only (status quo)**: cannot limit a ministry leader to their own ministry's data.
- **Replacing `pastor`/`lider_ministerio` with neutral role names**: rejected; relabelling per Iglesia keeps familiar names without coupling capabilities to a church's vocabulary.

## Consequences

- Policies for scoped modules must check Alcance in addition to the role.
- Every existing check against the single `rol` (RLS via `get_user_role()`, menu, BFF) moved to a "has role" check, sequenced expand–contract. The single `rol` and `get_user_role()` no longer exist: `usuario_roles` is the only source of roles.
- A Usuario with a scoped role needs a linked Persona holding a leadership Cargo before scoped data becomes visible.
