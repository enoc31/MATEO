# MATEO Ekklesia

Gestión administrativa, financiera y organizativa de iglesias: quiénes forman parte de la comunidad, cómo se estructuran y qué puede hacer cada quien en el sistema.

## Organización

**Iglesia**:
La organización eclesial que usa el sistema; todo lo demás (Personas, Unidades, finanzas) pertenece a exactamente una Iglesia.
_Avoid_: comunidad eclesial, ONG, organización

**Organigrama**:
Árbol de Unidades que describe cómo se estructura una Iglesia. Su raíz es siempre la propia Iglesia, y cada Iglesia arma el resto a su manera, vertical u horizontal.
_Avoid_: estructura, jerarquía

**Unidad**:
Nodo del Organigrama, como un Consejo, un Pastorado o un Ministerio. Cuelga de exactamente una Unidad superior (salvo la raíz) y puede ser dirigida por varias Personas a la vez.
_Avoid_: nodo, área, departamento, grupo

**Unidad archivada**:
Unidad cerrada que conserva su historial: se puede leer, pero no editar, y ya no admite Cargos nuevos.
_Avoid_: unidad eliminada

**Tipo de unidad**:
Clasificación de una Unidad que cada Iglesia nombra a su manera (Pastorado, Consejo, Ministerio, Comité…).

**Ministerio**:
Tipo de Unidad dedicado a un servicio de la Iglesia, como Jóvenes o Alabanza; puede contener sub-ministerios.
_Avoid_: departamento

**Convención**:
Entidad externa a la que la Iglesia rinde cuentas. Es un dato de referencia de la Iglesia, no una Unidad, y no tiene acceso al sistema.
_Avoid_: denominación, concilio

**Cargo**:
Función que una Persona ocupa en una Unidad, como Pastor en el Pastorado o Líder en un Ministerio. Una Persona puede tener Cargos en varias Unidades, o ninguno.
_Avoid_: rol, puesto, cargo eclesiástico

**Cargo de liderazgo**:
Cargo que da Alcance sobre su Unidad. Cada Iglesia decide cuáles de sus Cargos lo son.

## Personas

**Persona**:
Individuo que forma parte de la comunidad de una Iglesia, tenga o no acceso al sistema.
_Avoid_: beneficiario, usuario, miembro (como término genérico)

**Ficha limitada**:
Lo que Tesorero y Auditor leen de una Persona de su Iglesia: su ficha con la cédula, pero sin la dirección ni los datos de salud. Quien además es Pastor lee completa la de las Personas de su Alcance.
_Avoid_: tarjeta básica

**Condición de membresía**:
Grado de pertenencia de una Persona a la Iglesia; cada Persona tiene exactamente una, independiente de sus Cargos. Las condiciones posibles son las mismas en todas las Iglesias.
_Avoid_: estatus, estado eclesiástico

**Visitante**:
Condición de membresía de quien asiste ocasionalmente, sin compromiso regular con la Iglesia.

**Congregante**:
Condición de membresía de quien asiste regularmente sin ser Miembro formal.
_Avoid_: comunidad eclesial, asistente, simpatizante

**Miembro formal**:
Condición de membresía de quien ha sido reconocido oficialmente como miembro de la Iglesia.
_Avoid_: miembro general, miembro oficial

**Inactivo**:
Condición de membresía de quien ya no participa en la Iglesia, con un motivo: trasladado, fallecido, apartado u otro.
_Avoid_: dado de baja, eliminado

## Acceso

**Usuario**:
Cuenta con acceso al sistema. Está vinculada como máximo a una Persona y puede no tener ninguna (por ejemplo, un auditor externo).
_Avoid_: perfil, cuenta

**Rol de sistema**:
Qué módulos y acciones puede usar un Usuario: Administrador, Tesorero, Auditor, Secretario, Pastor o Líder de ministerio. Un Usuario puede tener varios y sus capacidades se suman. Es independiente de los Cargos de la Persona, y cada Iglesia puede mostrarlo con su propia etiqueta (por ejemplo, Pastor como "Obispo").
_Avoid_: cargo, perfil

**Alcance**:
Conjunto de Unidades sobre las que un Rol de sistema de un Usuario puede actuar. Para un Rol global es toda la Iglesia; para los demás, las Unidades donde su Persona tiene Cargos de liderazgo. Incluir una Unidad incluye todas las que cuelgan de ella.

**Rol global**:
Rol de sistema cuyo Alcance es siempre toda la Iglesia: Administrador, Tesorero, Auditor y Secretario.
