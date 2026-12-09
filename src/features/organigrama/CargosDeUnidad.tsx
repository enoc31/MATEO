import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import type { CargoEnHistorial, CargosDeIglesia } from '../../services/cargos';
import { CONDICION_ETIQUETA } from '../../services/condicion';
import { Avatar } from './Avatares';
import { FUERA_DEL_ALCANCE, fechaCorta, nombreDePersona } from './cargosTexto';

interface CargosDeUnidadProps {
  cargos: CargosDeIglesia;
  unidadId: string;
  /** Prefix for the ids of the section titles. */
  idBase: string;
  cargarHistorial: (unidadId: string) => Promise<CargoEnHistorial[]>;
}

/**
 * The Cargos in the detail of a Unidad (#96): its leaders for everyone; its
 * integrantes and its history only inside the Usuario's Alcance.
 */
export function CargosDeUnidad({ cargos, unidadId, idBase, cargarHistorial }: CargosDeUnidadProps) {
  const lideres = cargos.lideres(unidadId);
  const personas = cargos.personasConCargo(unidadId);
  const nombreDeCargo = (cargoId: string) => cargos.cargo(cargoId)?.nombre ?? 'Cargo';

  return (
    <>
      <section aria-labelledby={`${idBase}-lideres`}>
        <h3 id={`${idBase}-lideres`}>Líderes</h3>
        {lideres.length === 0 ? (
          <p className="org-modal-nota">Sin líder.</p>
        ) : (
          <ul className="org-modal-personas">
            {lideres.map((a) => (
              <li key={a.id}>
                <Avatar
                  nombre={nombreDePersona(cargos, a.personaId)}
                  fotoUrl={cargos.persona(a.personaId)?.fotoUrl ?? null}
                />
                <span className="org-modal-persona">{nombreDePersona(cargos, a.personaId)}</span>
                <span className="org-modal-nota">{nombreDeCargo(a.cargoId)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {personas === null ? (
        <p className="org-modal-candado">
          <Lock size={16} aria-hidden="true" />
          {FUERA_DEL_ALCANCE}
        </p>
      ) : (
        <>
          <section aria-labelledby={`${idBase}-integrantes`}>
            <h3 id={`${idBase}-integrantes`}>Integrantes · {personas}</h3>
            {personas === 0 ? (
              <p className="org-modal-nota">Nadie tiene un Cargo en esta Unidad.</p>
            ) : (
              <ul className="org-modal-personas">
                {cargos.integrantes(unidadId).map((a) => {
                  const persona = cargos.persona(a.personaId);
                  return (
                    <li key={a.id}>
                      <Avatar
                        nombre={nombreDePersona(cargos, a.personaId)}
                        fotoUrl={persona?.fotoUrl ?? null}
                      />
                      <span className="org-modal-persona">
                        {nombreDePersona(cargos, a.personaId)}
                      </span>
                      <span className="org-modal-nota">{nombreDeCargo(a.cargoId)}</span>
                      {persona && (
                        <span className="org-condicion">
                          {CONDICION_ETIQUETA[persona.condicion]}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <HistorialDeCargos
            cargos={cargos}
            unidadId={unidadId}
            idBase={idBase}
            cargarHistorial={cargarHistorial}
          />
        </>
      )}
    </>
  );
}

type Lectura =
  { estado: 'listo'; lineas: CargoEnHistorial[] } | { estado: 'error'; mensaje: string };

/** Who served in the Unidad and when: active first, then the newest. */
function HistorialDeCargos({ cargos, unidadId, idBase, cargarHistorial }: CargosDeUnidadProps) {
  // Keyed by what was read, so another Unidad or new Cargos show as loading.
  const [lectura, setLectura] = useState<{ de: unknown[]; lectura: Lectura } | null>(null);
  const [intento, setIntento] = useState(0);
  const clave = [unidadId, cargos, intento];
  const actual = lectura && lectura.de.every((v, i) => v === clave[i]) ? lectura.lectura : null;

  useEffect(() => {
    let vigente = true;
    const de = [unidadId, cargos, intento];
    cargarHistorial(unidadId).then(
      (lineas) => {
        if (vigente) setLectura({ de, lectura: { estado: 'listo', lineas } });
      },
      (error: unknown) => {
        console.warn('Could not load the history of Cargos:', error);
        if (vigente) {
          setLectura({
            de,
            lectura: {
              estado: 'error',
              mensaje:
                error instanceof Error
                  ? error.message
                  : 'No se pudo cargar el historial de Cargos de la Unidad.',
            },
          });
        }
      },
    );
    return () => {
      vigente = false;
    };
  }, [unidadId, cargos, intento, cargarHistorial]);

  const nombreDeCargo = (cargoId: string) => cargos.cargo(cargoId)?.nombre ?? 'Cargo';

  return (
    <section aria-labelledby={`${idBase}-historial`}>
      <h3 id={`${idBase}-historial`}>Historial de Cargos</h3>
      {actual === null && (
        <p className="org-modal-nota" role="status">
          Cargando el historial…
        </p>
      )}
      {actual?.estado === 'error' && (
        <div className="org-modal-error" role="alert">
          <p>{actual.mensaje}</p>
          <button type="button" className="btn btn-outline" onClick={() => setIntento(intento + 1)}>
            Reintentar
          </button>
        </div>
      )}
      {actual?.estado === 'listo' &&
        (actual.lineas.length === 0 ? (
          <p className="org-modal-nota">Esta Unidad todavía no ha tenido Cargos.</p>
        ) : (
          <ol className="org-modal-historial">
            {actual.lineas.map((linea) => (
              <li key={linea.id}>
                <span className="org-modal-persona">
                  {linea.personaNombre} · {nombreDeCargo(linea.cargoId)}
                </span>
                <span className="org-modal-nota">
                  {linea.hasta === null
                    ? `Desde el ${fechaCorta(linea.desde)} · activo`
                    : `Del ${fechaCorta(linea.desde)} al ${fechaCorta(linea.hasta)}`}
                </span>
                <span className="org-modal-nota">{autores(linea)}</span>
              </li>
            ))}
          </ol>
        ))}
    </section>
  );
}

/** «Asignado por Marta Ruiz · terminado por Elena Mora». */
function autores(linea: CargoEnHistorial): string {
  const texto = [
    linea.asignadoPor && `asignado por ${linea.asignadoPor}`,
    linea.terminadoPor && `terminado por ${linea.terminadoPor}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return texto.charAt(0).toLocaleUpperCase('es') + texto.slice(1);
}
