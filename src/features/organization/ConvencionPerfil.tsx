import {
  CONVENCION_CONTACTO_MAXIMO,
  CONVENCION_NOMBRE_MAXIMO,
  type Convencion,
} from '../../services/convencion';

/*
 * The Convención in the Perfil de la Iglesia (#92, ADR 0006): reference data
 * of the Iglesia, shown above the root of the Organigrama.
 */

/** The Convención as the profile shows it. */
export function ConvencionFicha({ convencion }: { convencion: Convencion | null }) {
  return (
    <section className="op-section-card" aria-labelledby="op-convencion-titulo">
      <h3 id="op-convencion-titulo" className="op-section-title">
        Convención
      </h3>
      {convencion ? (
        <>
          <div className="op-field-group">
            <span className="op-field-label">NOMBRE</span>
            <span className="op-field-value">{convencion.nombre}</span>
          </div>
          <div className="op-field-group">
            <span className="op-field-label">CONTACTO</span>
            <span className="op-field-value">{convencion.contacto || 'No registrado'}</span>
          </div>
          <p className="op-section-hint">Se muestra encima de la raíz del Organigrama.</p>
        </>
      ) : (
        <p className="op-section-hint">Sin Convención registrada.</p>
      )}
    </section>
  );
}

interface ConvencionCamposProps {
  nombre: string;
  contacto: string;
  /** Why what was typed cannot be saved, or null. */
  error: string | null;
  onNombre: (nombre: string) => void;
  onContacto: (contacto: string) => void;
}

/** The Convención's fields of the profile form. */
export function ConvencionCampos({
  nombre,
  contacto,
  error,
  onNombre,
  onContacto,
}: ConvencionCamposProps) {
  return (
    <div className="op-section-card">
      <h3 className="op-section-title">Convención</h3>
      <p className="op-section-hint">
        La Convención a la que rinde cuentas la Iglesia. Aparece encima de la raíz del Organigrama.
        Deja ambos campos vacíos si la Iglesia no pertenece a una.
      </p>
      <div className="op-convencion-campos">
        <div>
          <label className="form-label" htmlFor="op-convencion-nombre">
            Nombre de la Convención
          </label>
          <input
            id="op-convencion-nombre"
            type="text"
            className="app-input"
            value={nombre}
            maxLength={CONVENCION_NOMBRE_MAXIMO}
            aria-invalid={error !== null}
            aria-describedby={error ? 'op-convencion-error' : undefined}
            onChange={(e) => onNombre(e.target.value)}
            placeholder="Ej. Convención Bautista Regional"
          />
        </div>
        <div>
          <label className="form-label" htmlFor="op-convencion-contacto">
            Contacto de la Convención
          </label>
          <input
            id="op-convencion-contacto"
            type="text"
            className="app-input"
            value={contacto}
            maxLength={CONVENCION_CONTACTO_MAXIMO}
            onChange={(e) => onContacto(e.target.value)}
            placeholder="Ej. correo o teléfono de su secretaría"
          />
        </div>
      </div>
      {error && (
        <p id="op-convencion-error" className="op-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
