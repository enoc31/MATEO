import {
  condicionDe,
  condicionTexto,
  type Condicion,
  type MotivoInactividad,
} from '../../services/condicion';
import './Condicion.css';

interface CondicionBadgeProps {
  condicion?: Condicion;
  motivo?: MotivoInactividad | null;
}

/** The Condición de membresía of a Persona, with its motivo when Inactivo. */
export function CondicionBadge({ condicion, motivo }: CondicionBadgeProps) {
  const actual = condicionDe({ condicion });
  return (
    <span className={`condicion-badge condicion-badge--${actual}`}>
      {condicionTexto(actual, motivo)}
    </span>
  );
}
