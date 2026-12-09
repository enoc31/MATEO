import type { CargosDeIglesia } from '../../services/cargos';
import { iniciales } from './cargosTexto';

/** A Persona's photo, or their initials. Decorative: the name is always said next to it. */
export function Avatar({ nombre, fotoUrl }: { nombre: string; fotoUrl: string | null }) {
  return fotoUrl ? (
    <img className="org-avatar" src={fotoUrl} alt="" />
  ) : (
    <span className="org-avatar" aria-hidden="true">
      {iniciales(nombre)}
    </span>
  );
}

/** The avatar of a Persona with a Cargo. */
export function AvatarDePersona({
  cargos,
  personaId,
}: {
  cargos: CargosDeIglesia;
  personaId: string;
}) {
  return (
    <Avatar
      nombre={cargos.nombreDePersona(personaId)}
      fotoUrl={cargos.persona(personaId)?.fotoUrl ?? null}
    />
  );
}

/** «+2»: how many more there are than are shown. */
export function MasLideres({ cuantos }: { cuantos: number }) {
  return cuantos > 0 ? (
    <span className="org-avatar org-avatar--mas" aria-hidden="true">
      +{cuantos}
    </span>
  ) : null;
}

/** The avatars of a Unidad's leaders, up to a number, and «+N» for the rest. */
export function AvataresDeLideres({
  cargos,
  unidadId,
  maximo,
}: {
  cargos: CargosDeIglesia;
  unidadId: string;
  maximo: number;
}) {
  const lideres = cargos.lideres(unidadId);
  return (
    <span className="org-avatares" aria-hidden="true">
      {lideres.slice(0, maximo).map((a) => (
        <AvatarDePersona key={a.id} cargos={cargos} personaId={a.personaId} />
      ))}
      <MasLideres cuantos={lideres.length - maximo} />
    </span>
  );
}
