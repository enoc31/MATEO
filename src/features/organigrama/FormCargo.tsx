import { useEffect, useId, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import { Lock } from 'lucide-react';
import {
  BUSQUEDA_MINIMA,
  CARGO_YA_TERMINADO,
  avisosDeAsignacion,
  avisosDeVisitanteConCargo,
  cargosActivos,
  nombreCompleto,
  validarAsignacion,
  validarVisitanteConCargo,
  type Cargo,
  type CargosDeIglesia,
  type NuevoVisitante,
  type PersonaBuscada,
} from '../../services/cargos';
import { CONDICION_ETIQUETA } from '../../services/condicion';
import type { Organizacion, Unidad } from '../../services/organizacion';
import { getCaracasDateParts } from '../../utils/formatters';
import { LIDERAZGO_BLOQUEADO } from './cargosTexto';
import type { EditorDeCargos } from './CargosDeUnidad';
import { PasoFormulario, type SalidaDelPaso } from './PasoFormulario';
import { useBusquedaDePersonas, type Busqueda } from './useBusquedaDePersonas';

interface PasoDeCargoProps extends SalidaDelPaso {
  datos: CargosDeIglesia;
  editor: EditorDeCargos;
  unidad: Unidad;
}

/** A Persona's name and her Condición. */
function PersonaConCondicion({ persona }: { persona: PersonaBuscada }) {
  return (
    <>
      <span className="org-modal-persona">{persona.nombre}</span>
      <span className="org-condicion">{CONDICION_ETIQUETA[persona.condicion]}</span>
    </>
  );
}

/**
 * Gives a Cargo in the Unidad (#96): a Persona of the whole Iglesia and a
 * Cargo of the catalog. It warns, without blocking, when a Cargo de liderazgo
 * goes to someone who is not a Miembro formal, and explains the replacement
 * when the Persona already has a Cargo there. Someone not in the Iglesia yet
 * is registered as Visitante with the Cargo, in one step (#98).
 */
export function FormCargo({
  org,
  datos,
  editor,
  unidad,
  onListo,
  onCancelar,
  onGuardando,
}: PasoDeCargoProps & { org: Organizacion }) {
  const catalogo = cargosActivos(datos);
  const { alcance } = datos;
  const bloqueado = (cargo: Cargo) => !alcance.puedeAsignarCargo(cargo);
  const [texto, setTexto] = useState('');
  const [persona, setPersona] = useState<PersonaBuscada | null>(null);
  const [cargoId, setCargoId] = useState('');
  // Someone not found: registered as Visitante with the Cargo (#98).
  const [visitante, setVisitante] = useState<NuevoVisitante | null>(null);
  const [guardando, setGuardando] = useState(false);
  const busquedaRef = useRef<HTMLInputElement>(null);
  const elegidaRef = useRef<HTMLDivElement>(null);
  const nombreRef = useRef<HTMLInputElement>(null);
  const busqueda = useBusquedaDePersonas(editor.buscarPersonas, texto);
  const registrando = visitante !== null;

  // The focus follows the step: the search while there is no Persona, then the
  // Persona chosen or the name of the new one, so the control that had it
  // never just disappears.
  useEffect(() => {
    if (registrando) nombreRef.current?.focus();
    else if (persona) elegidaRef.current?.focus();
    else busquedaRef.current?.focus();
  }, [persona, registrando]);

  const nueva = persona && cargoId ? { persona, unidadId: unidad.id, cargoId } : null;
  const actual = persona ? datos.cargoActivo(persona.id, unidad.id) : undefined;
  const avisos = nueva ? avisosDeAsignacion(datos, nueva) : null;
  const nombreDelCargo = datos.nombreDeCargo(cargoId);
  const nuevoVisitante = visitante && cargoId ? { visitante, unidadId: unidad.id, cargoId } : null;
  const liderazgoParaVisitante =
    registrando && avisosDeVisitanteConCargo(datos, cargoId).liderazgoSinMiembroFormal;

  return (
    <PasoFormulario
      etiqueta="Asignar Cargo"
      textoEnviar={registrando ? 'Registrar y asignar' : 'Asignar Cargo'}
      modo={registrando ? 'visitante' : persona ? 'persona' : 'busqueda'}
      validar={() => {
        if (registrando) {
          if (!nuevoVisitante) return 'Elige un Cargo.';
          return validarVisitanteConCargo(org, datos, nuevoVisitante);
        }
        if (!persona) return 'Busca y elige a la Persona.';
        if (!nueva) return 'Elige un Cargo.';
        // The service would change nothing; the form says why.
        if (actual?.cargoId === cargoId) {
          return `${persona.nombre} ya es ${nombreDelCargo} en esta Unidad.`;
        }
        return validarAsignacion(org, datos, nueva);
      }}
      enviar={async () => {
        if (nuevoVisitante) {
          await editor.registrarVisitante(nuevoVisitante);
          const { nombre, apellido } = nuevoVisitante.visitante;
          onListo(
            `Se registró a ${nombreCompleto({ nombre: nombre.trim(), apellido: apellido.trim() })} como Visitante; ahora es ${nombreDelCargo} en ${unidad.nombre}.`,
          );
          return;
        }
        if (!nueva) return;
        await editor.asignar(nueva);
        const reemplazo = avisos?.reemplaza
          ? ` Su Cargo de ${datos.nombreDeCargo(avisos.reemplaza.cargoId)} terminó hoy.`
          : '';
        onListo(
          `${nueva.persona.nombre} ahora es ${nombreDelCargo} en ${unidad.nombre}.${reemplazo}`,
        );
      }}
      onCancelar={onCancelar}
      onGuardando={(valor) => {
        setGuardando(valor);
        onGuardando(valor);
      }}
    >
      <p className="org-modal-nota">En {unidad.nombre}.</p>

      {visitante ? (
        <CamposDeVisitante
          visitante={visitante}
          nombreRef={nombreRef}
          bloqueado={guardando}
          onCambio={setVisitante}
          onBuscar={() => setVisitante(null)}
        />
      ) : persona ? (
        <div
          ref={elegidaRef}
          className="org-cargo-elegida"
          role="group"
          aria-label="Persona elegida"
          tabIndex={-1}
        >
          <PersonaConCondicion persona={persona} />
          <button
            type="button"
            className="org-modal-enlace"
            disabled={guardando}
            onClick={() => setPersona(null)}
          >
            Cambiar Persona
          </button>
          {actual && (
            <p className="org-modal-nota">
              {persona.nombre} ya es {datos.nombreDeCargo(actual.cargoId)} en esta Unidad.{' '}
              {datos.puedeTerminar(actual)
                ? 'Si eliges otro Cargo, ese termina hoy y empieza el nuevo.'
                : 'Es un Cargo de liderazgo: solo Administración lo reemplaza.'}
            </p>
          )}
        </div>
      ) : (
        <>
          <label className="form-label" htmlFor="org-cargo-persona">
            Persona
          </label>
          <input
            id="org-cargo-persona"
            ref={busquedaRef}
            type="search"
            className="app-input"
            autoComplete="off"
            value={texto}
            aria-describedby="org-cargo-pista"
            onChange={(e) => setTexto(e.target.value)}
          />
          <p id="org-cargo-pista" className="org-modal-nota">
            Escribe al menos {BUSQUEDA_MINIMA} letras del nombre. Buscas en toda la Iglesia para no
            duplicar a nadie; las Personas Inactivas no aparecen.
            {!alcance.esGlobal &&
              ' De quien está fuera de tu Alcance solo ves nombre y Condición. Si no existe, regístrala como Visitante nuevo.'}
          </p>
          <ResultadosDeBusqueda busqueda={busqueda} onElegir={setPersona} />
          {busqueda.estado === 'lista' && (
            <p className="org-modal-nota">
              Si está Inactiva, cambia su Condición en su ficha de «Miembros y Comunidad». Si no
              está en la Iglesia:{' '}
              <button
                type="button"
                className="org-modal-enlace"
                onClick={() => setVisitante(visitanteDesde(texto))}
              >
                Registrar Visitante nuevo
              </button>
            </p>
          )}
        </>
      )}

      <fieldset className="org-chips">
        <legend className="form-label">Cargo</legend>
        {catalogo.length === 0 ? (
          <p className="org-modal-nota">No hay Cargos activos en el catálogo.</p>
        ) : (
          catalogo.map((c) => (
            <label
              key={c.id}
              className={bloqueado(c) ? 'org-chip is-bloqueado' : 'org-chip'}
              title={bloqueado(c) ? LIDERAZGO_BLOQUEADO : undefined}
            >
              <input
                type="radio"
                name="org-cargo"
                value={c.id}
                checked={cargoId === c.id}
                disabled={guardando || bloqueado(c)}
                onChange={() => setCargoId(c.id)}
              />
              {bloqueado(c) && <Lock size={14} aria-hidden="true" />}
              <span>{c.nombre}</span>
            </label>
          ))
        )}
        {/* The title alone reaches neither a keyboard nor a touch screen. */}
        {catalogo.some(bloqueado) && <p className="org-modal-nota">{LIDERAZGO_BLOQUEADO}.</p>}
      </fieldset>

      {/* Always there, so a screen reader hears the warning when it appears. */}
      <div aria-live="polite">
        {liderazgoParaVisitante && (
          <p className="org-modal-advertencia">
            {nombreDelCargo} es un Cargo de liderazgo y la Persona nueva entra como Visitante, no
            Miembro formal. Puedes asignarlo igual.
          </p>
        )}
        {avisos?.liderazgoSinMiembroFormal && persona && (
          <p className="org-modal-advertencia">
            {nombreDelCargo} es un Cargo de liderazgo y {persona.nombre} es{' '}
            {CONDICION_ETIQUETA[persona.condicion]}, no Miembro formal. Puedes asignarlo igual.
          </p>
        )}
      </div>
    </PasoFormulario>
  );
}

/** The text searched, as the start of the new Visitante: her first name, then the rest. */
function visitanteDesde(texto: string): NuevoVisitante {
  const [nombre = '', ...resto] = texto.trim().split(/\s+/);
  return { nombre, apellido: resto.join(' '), fechaNacimiento: '' };
}

/** The minimum the directory asks of a new Persona (#98); she enters as Visitante. */
function CamposDeVisitante({
  visitante,
  nombreRef,
  bloqueado,
  onCambio,
  onBuscar,
}: {
  visitante: NuevoVisitante;
  nombreRef: RefObject<HTMLInputElement | null>;
  /** While she is being saved: nothing changes under the save. */
  bloqueado: boolean;
  onCambio: (visitante: NuevoVisitante) => void;
  onBuscar: () => void;
}) {
  const id = useId();
  const tituloId = `${id}-titulo`;
  const notaId = `${id}-nota`;
  const campo = (clave: keyof NuevoVisitante) => ({
    id: `${id}-${clave}`,
    className: 'app-input',
    'aria-required': true,
    disabled: bloqueado,
    value: visitante[clave],
    onChange: (e: ChangeEvent<HTMLInputElement>) =>
      onCambio({ ...visitante, [clave]: e.target.value }),
  });

  return (
    <div className="org-visitante" role="group" aria-labelledby={tituloId}>
      <p id={tituloId} className="org-visitante-titulo">
        Visitante nuevo
      </p>
      <p id={notaId} className="org-modal-nota">
        Entra al directorio como Visitante, con su primera Condición en el historial.
      </p>
      <label className="form-label" htmlFor={`${id}-nombre`}>
        Nombre
      </label>
      <input ref={nombreRef} autoComplete="off" aria-describedby={notaId} {...campo('nombre')} />
      <label className="form-label" htmlFor={`${id}-apellido`}>
        Apellido
      </label>
      <input autoComplete="off" {...campo('apellido')} />
      <label className="form-label" htmlFor={`${id}-fechaNacimiento`}>
        Fecha de nacimiento
      </label>
      <input type="date" max={getCaracasDateParts().dateString} {...campo('fechaNacimiento')} />
      <button
        type="button"
        className="org-modal-enlace org-visitante-buscar"
        disabled={bloqueado}
        onClick={onBuscar}
      >
        Buscar a la Persona en la Iglesia
      </button>
    </div>
  );
}

/** What a screen reader hears of the search, from a live region that is always there. */
function estadoDeBusqueda(busqueda: Busqueda): string {
  switch (busqueda.estado) {
    case 'buscando':
      return 'Buscando…';
    case 'lista':
      if (busqueda.personas.length === 0) return 'Nadie activo con ese nombre en la Iglesia.';
      return busqueda.personas.length === 1
        ? '1 Persona encontrada.'
        : `${busqueda.personas.length} Personas encontradas.`;
    default:
      return '';
  }
}

function ResultadosDeBusqueda({
  busqueda,
  onElegir,
}: {
  busqueda: Busqueda;
  onElegir: (persona: PersonaBuscada) => void;
}) {
  const estado = estadoDeBusqueda(busqueda);
  return (
    <>
      <p className={estado ? 'org-modal-nota' : 'org-sr'} role="status">
        {estado}
      </p>
      {busqueda.estado === 'error' && (
        <p className="org-modal-error" role="alert">
          {busqueda.mensaje}
        </p>
      )}
      {busqueda.estado === 'lista' && busqueda.personas.length > 0 && (
        <ul className="org-cargo-resultados" aria-label="Personas encontradas">
          {busqueda.personas.map((p) => (
            <li key={p.id}>
              <button type="button" className="org-cargo-resultado" onClick={() => onElegir(p)}>
                <PersonaConCondicion persona={p} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Ends a Cargo today, after saying whose and which; it stays in the history. */
export function FormTerminarCargo({
  datos,
  editor,
  unidad,
  asignacionId,
  onListo,
  onCancelar,
  onGuardando,
}: PasoDeCargoProps & { asignacionId: string }) {
  const asignacion = datos.integrantes(unidad.id).find((a) => a.id === asignacionId);
  const persona = asignacion ? datos.nombreDePersona(asignacion.personaId) : '';
  const cargo = asignacion ? datos.nombreDeCargo(asignacion.cargoId) : '';

  return (
    <PasoFormulario
      etiqueta="Terminar Cargo"
      textoEnviar="Terminar Cargo"
      enfocar="enviar"
      validar={() => (asignacion ? null : CARGO_YA_TERMINADO)}
      enviar={async () => {
        await editor.terminar(asignacionId);
        onListo(`El Cargo de ${cargo} de ${persona} terminó hoy.`);
      }}
      onCancelar={onCancelar}
      onGuardando={onGuardando}
    >
      <p>
        {asignacion
          ? `${persona} deja de ser ${cargo} en ${unidad.nombre}. El Cargo termina hoy y queda en el historial.`
          : CARGO_YA_TERMINADO}
      </p>
    </PasoFormulario>
  );
}
