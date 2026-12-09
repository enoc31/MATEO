import type { CargosDeIglesia } from '../../services/cargos';
import { iniciales, nombreDePersona } from './cargosTexto';

interface AvatarProps {
  nombre: string;
  fotoUrl: string | null;
}

/** A Persona's photo, or their initials. Decorative: the name is always said next to it. */
export function Avatar({ nombre, fotoUrl }: AvatarProps) {
  return fotoUrl ? (
    <img className="org-avatar" src={fotoUrl} alt="" aria-hidden="true" />
  ) : (
    <span className="org-avatar" aria-hidden="true">
      {iniciales(nombre)}
    </span>
  );
}

interface AvataresProps {
  cargos: CargosDeIglesia;
  unidadId: string;
  maximo: number;
}

/** The avatars of a Unidad's leaders, up to a number. */
export function AvataresDeLideres({ cargos, unidadId, maximo }: AvataresProps) {
  return (
    <span className="org-avatares" aria-hidden="true">
      {cargos
        .lideres(unidadId)
        .slice(0, maximo)
        .map((a) => (
          <Avatar
            key={a.id}
            nombre={nombreDePersona(cargos, a.personaId)}
            fotoUrl={cargos.persona(a.personaId)?.fotoUrl ?? null}
          />
        ))}
    </span>
  );
}
