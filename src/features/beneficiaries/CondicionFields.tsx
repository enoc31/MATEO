import {
  CONDICION_ETIQUETA,
  CONDICIONES,
  MOTIVO_ETIQUETA,
  MOTIVOS_INACTIVIDAD,
  type NuevaCondicion,
} from '../../services/condicion';

interface CondicionFieldsProps {
  /** Prefix for the ids of the fields, unique on the page. */
  idPrefix: string;
  label?: string;
  value: NuevaCondicion;
  onChange: (value: NuevaCondicion) => void;
  error?: string | null;
  disabled?: boolean;
}

/** The options of a Condición select, in their order. */
export function CondicionOptions() {
  return (
    <>
      {CONDICIONES.map((c) => (
        <option key={c} value={c}>
          {CONDICION_ETIQUETA[c]}
        </option>
      ))}
    </>
  );
}

/** Condición and, only when Inactivo, its motivo. */
export function CondicionFields({
  label = 'Condición de membresía',
  idPrefix,
  value,
  onChange,
  error,
  disabled,
}: CondicionFieldsProps) {
  const errorId = `${idPrefix}-error`;
  return (
    <div className="condicion-fields">
      <div>
        <label className="form-label" htmlFor={`${idPrefix}-condicion`}>
          {label}
        </label>
        <select
          id={`${idPrefix}-condicion`}
          className="app-input"
          value={value.condicion}
          disabled={disabled}
          onChange={(e) => {
            const condicion = e.target.value as NuevaCondicion['condicion'];
            onChange({ condicion, motivo: condicion === 'inactivo' ? value.motivo : null });
          }}
        >
          <CondicionOptions />
        </select>
      </div>
      {value.condicion === 'inactivo' && (
        <div>
          <label className="form-label" htmlFor={`${idPrefix}-motivo`}>
            Motivo de inactividad
          </label>
          <select
            id={`${idPrefix}-motivo`}
            className="app-input"
            value={value.motivo ?? ''}
            disabled={disabled}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) =>
              onChange({
                condicion: 'inactivo',
                motivo: (e.target.value || null) as NuevaCondicion['motivo'],
              })
            }
          >
            <option value="">Elige un motivo</option>
            {MOTIVOS_INACTIVIDAD.map((m) => (
              <option key={m} value={m}>
                {MOTIVO_ETIQUETA[m]}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p id={errorId} className="condicion-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
