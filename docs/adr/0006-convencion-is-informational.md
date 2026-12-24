# ADR 0006: The Convención is reference data, not a tenant or a Unidad

## Status

Accepted

## Context

Many churches answer to a Convención (denomination or council). That could be modelled as a real entity whose Usuarios supervise several Iglesias, as a Unidad at the top of an Iglesia's Organigrama, or as plain reference data.

## Decision

The root of every Organigrama is the Iglesia itself. A Convención is reference data of the Iglesia (name, contact) shown above that root. It is not a Unidad, holds no Cargos, has no Usuarios and cannot see any Iglesia's data, so each Iglesia stays fully isolated. Supervision of several Iglesias by a Convención is out of scope; if it is ever needed it is a separate effort, because it means deliberately crossing tenant isolation.

## Consequences

- Alcance over the root Unidad is exactly "the whole Iglesia", which is what global roles get.
