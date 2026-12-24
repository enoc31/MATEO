import { useEffect, useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import type { Alcance } from '../../services/alcance';
import type {
  CargoEnHistorial,
  CargosDeIglesia,
  NuevaAsignacion,
  PersonaBuscada,
  VisitanteConCargo,
} from '../../services/cargos';
import { CONDICION_ETIQUETA } from '../../services/condicion';
import { formatDateForFrontEnd } from '../../utils/formatters';
import { AvatarDePersona } from './Avatares';
import { INTEGRANTES_FUERA_DE_ALCANCE } from './cargosTexto';

/**
 * What a Usuario who gives Cargos does with them (#96); the screen updates
 * itself. Where, and with which Cargos, is up to their Alcance (#102).
 */
export interface EditorDeCargos {
  asignar(nueva: NuevaAsignacion): Promise<void>;
  /** Registers someone not in the Iglesia yet as Visitante, with the Cargo (#98). */
  registrarVisitante(nueva: VisitanteConCargo): Promise<void>;
  terminar(asignacionId: string): Promise<void>;
  /** Personas of the whole Iglesia, without the Inactivas. Stable between renders. */
  buscarPersonas(texto: string): Promise<PersonaBuscada[]>;
}

/** The Cargos on screen (#96): what the Usuario reads, and a Unidad's history on demand. */
export interface CargosEnPantalla {
  datos: CargosDeIglesia;
  historial(unidadId: string, alcance: Alcance): Promise<CargoEnHistorial[]>;
  /** Null for whoever only reads the Cargos, wherever they are. */
  editor: EditorDeCargos | null;
}

interface CargosDeUnidadProps {
  cargos: CargosEnPantalla;
  unidadId: string;
  /** Prefix for the ids of the section titles. */
  idBase: string;
}

interface CargosDeUnidadConAccionesProps extends CargosDeUnidadProps {
  /** Opens the step that ends a Cargo; null when the Usuario ends none. */
  onTerminar: ((asignacionId: string) => void) | null;
}

/** Who leads the Unidad: every Usuario reads it. */
export function LideresDeUnidad({ cargos, unidadId, idBase }: CargosDeUnidadProps) {
  const { datos } = cargos;
  const lideres = datos.lideres(unidadId);
  return (
    <section aria-labelledby={`${idBase}-lideres`}>
      <h3 id={`${idBase}-lideres`}>Líderes</h3>
      {lideres.length === 0 ? (
        <p className="org-modal-nota">Sin líder.</p>
      ) : (
        <ul className="org-modal-personas">
          {lideres.map((a) => (
            <li key={a.id}>
              <AvatarDePersona cargos={datos} personaId={a.personaId} />
              <span className="org-modal-persona">{datos.nombreDePersona(a.personaId)}</span>
              <span className="org-modal-nota">{datos.nombreDeCargo(a.cargoId)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What a Unidad outside the Alcance shows instead of its integrantes and its history (#102). */
export function AvisoFueraDeAlcance() {
  return (
    <p className="org-modal-candado">
      <Lock size={16} aria-hidden="true" />
      {INTEGRANTES_FUERA_DE_ALCANCE}
    </p>
  );
}

/** Everyone with a Cargo in a Unidad of the Alcance. */
export function IntegrantesDeUnidad({
  cargos,
  unidadId,
  idBase,
  onTerminar,
}: CargosDeUnidadConAccionesProps) {
  const { datos } = cargos;
  const integrantes = datos.integrantes(unidadId);
  return (
    <section aria-labelledby={`${idBase}-integrantes`}>
      <h3 id={`${idBase}-integrantes`}>Integrantes ({integrantes.length})</h3>
      {integrantes.length === 0 ? (
        <p className="org-modal-nota">Nadie tiene un Cargo en esta Unidad.</p>
      ) : (
        <ul className="org-modal-personas">
          {integrantes.map((a) => {
            const condicion = datos.persona(a.personaId)?.condicion;
            return (
              <li key={a.id}>
                <AvatarDePersona cargos={datos} personaId={a.personaId} />
                <span className="org-modal-persona">{datos.nombreDePersona(a.personaId)}</span>
                <span className="org-modal-nota">{datos.nombreDeCargo(a.cargoId)}</span>
                {condicion && (
                  <span className="org-condicion">{CONDICION_ETIQUETA[condicion]}</span>
                )}
                {onTerminar && datos.puedeTerminar(a) && (
                  <button
                    type="button"
                    className="org-modal-enlace org-terminar"
                    aria-label={`Terminar el Cargo de ${datos.nombreDePersona(a.personaId)} (${datos.nombreDeCargo(a.cargoId)})`}
                    onClick={() => onTerminar(a.id)}
                  >
                    Terminar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * The Cargos in the detail of a Unidad (#96): its leaders for everyone; its
 * integrantes and its history within the Alcance (#102).
 */
export function CargosDeUnidad(props: CargosDeUnidadConAccionesProps) {
  const { cargos, unidadId, idBase } = props;
  return (
    <>
      <LideresDeUnidad cargos={cargos} unidadId={unidadId} idBase={idBase} />
      {cargos.datos.personasConCargo(unidadId) === null ? (
        <AvisoFueraDeAlcance />
      ) : (
        <>
          <IntegrantesDeUnidad {...props} />
          <HistorialDeCargos cargos={cargos} unidadId={unidadId} idBase={idBase} />
        </>
      )}
    </>
  );
}

type Lectura =
  { estado: 'listo'; lineas: CargoEnHistorial[] } | { estado: 'error'; mensaje: string };

/** What the history was read for: another Unidad, new Cargos or a retry read it again. */
interface Pedido {
  unidadId: string;
  datos: CargosDeIglesia;
  historial: CargosEnPantalla['historial'];
  intento: number;
}

/** Who served in the Unidad and when: active first, then the newest. */
export function HistorialDeCargos({ cargos, unidadId, idBase }: CargosDeUnidadProps) {
  const [intento, setIntento] = useState(0);
  const { datos, historial } = cargos;
  const pedido = useMemo<Pedido>(
    () => ({ unidadId, datos, historial, intento }),
    [unidadId, datos, historial, intento],
  );
  const [leido, setLeido] = useState<{ pedido: Pedido; lectura: Lectura } | null>(null);
  // Until the history of this request arrives, it is loading.
  const lectura = leido?.pedido === pedido ? leido.lectura : null;

  useEffect(() => {
    let vigente = true;
    pedido.historial(pedido.unidadId, pedido.datos.alcance).then(
      (lineas) => {
        if (vigente) setLeido({ pedido, lectura: { estado: 'listo', lineas } });
      },
      (error: unknown) => {
        console.warn('No se pudo cargar el historial de Cargos:', error);
        if (vigente) {
          const mensaje =
            error instanceof Error
              ? error.message
              : 'No se pudo cargar el historial de Cargos de la Unidad.';
          setLeido({ pedido, lectura: { estado: 'error', mensaje } });
        }
      },
    );
    return () => {
      vigente = false;
    };
  }, [pedido]);

  return (
    <section aria-labelledby={`${idBase}-historial`}>
      <h3 id={`${idBase}-historial`}>Historial de Cargos</h3>
      {lectura === null && (
        <p className="org-modal-nota" role="status">
          Cargando el historial…
        </p>
      )}
      {lectura?.estado === 'error' && (
        <div className="org-modal-error" role="alert">
          <p>{lectura.mensaje}</p>
          <button type="button" className="btn btn-outline" onClick={() => setIntento(intento + 1)}>
            Reintentar
          </button>
        </div>
      )}
      {lectura?.estado === 'listo' &&
        (lectura.lineas.length === 0 ? (
          <p className="org-modal-nota">Esta Unidad todavía no ha tenido Cargos.</p>
        ) : (
          <ol className="org-modal-historial">
            {lectura.lineas.map((linea) => {
              const quienes = autores(linea);
              return (
                <li key={linea.id}>
                  <span className="org-modal-persona">
                    {linea.personaNombre} · {datos.nombreDeCargo(linea.cargoId)}
                  </span>
                  <span className="org-modal-nota">
                    {linea.hasta === null
                      ? `Desde el ${formatDateForFrontEnd(linea.desde)} · activo`
                      : `Del ${formatDateForFrontEnd(linea.desde)} al ${formatDateForFrontEnd(linea.hasta)}`}
                  </span>
                  {quienes && <span className="org-modal-nota">{quienes}</span>}
                </li>
              );
            })}
          </ol>
        ))}
    </section>
  );
}

/** «Asignado por Marta Ruiz · terminado por Elena Mora», or empty when no author is known. */
function autores(linea: CargoEnHistorial): string {
  const texto = [
    linea.asignadoPor && `asignado por ${linea.asignadoPor}`,
    linea.terminadoPor && `terminado por ${linea.terminadoPor}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return texto.charAt(0).toLocaleUpperCase('es') + texto.slice(1);
}
