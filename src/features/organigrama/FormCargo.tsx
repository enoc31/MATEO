import { useEffect, useRef, useState } from 'react';
import {
  BUSQUEDA_MINIMA,
  CARGO_YA_TERMINADO,
  avisosDeAsignacion,
  cargosActivos,
  validarAsignacion,
  type CargosDeIglesia,
  type PersonaBuscada,
} from '../../services/cargos';
import { CONDICION_ETIQUETA } from '../../services/condicion';
import type { Organizacion, Unidad } from '../../services/organizacion';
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
 * when the Persona already has a Cargo there.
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
  const [texto, setTexto] = useState('');
  const [persona, setPersona] = useState<PersonaBuscada | null>(null);
  const [cargoId, setCargoId] = useState('');
  const busquedaRef = useRef<HTMLInputElement>(null);
  const elegidaRef = useRef<HTMLDivElement>(null);
  const busqueda = useBusquedaDePersonas(editor.buscarPersonas, texto);

  // The focus follows the step: the search while there is no Persona, then the
  // Persona chosen, so the control that had it never just disappears.
  useEffect(() => {
    if (persona) elegidaRef.current?.focus();
    else busquedaRef.current?.focus();
  }, [persona]);

  const nueva = persona && cargoId ? { persona, unidadId: unidad.id, cargoId } : null;
  const actual = persona ? datos.cargoActivo(persona.id, unidad.id) : undefined;
  const avisos = nueva ? avisosDeAsignacion(datos, nueva) : null;
  const nombreDelCargo = datos.nombreDeCargo(cargoId);

  return (
    <PasoFormulario
      etiqueta="Asignar Cargo"
      textoEnviar="Asignar Cargo"
      validar={() => {
        if (!persona) return 'Busca y elige a la Persona.';
        if (!nueva) return 'Elige un Cargo.';
        // The service would change nothing; the form says why.
        if (actual?.cargoId === cargoId) {
          return `${persona.nombre} ya es ${nombreDelCargo} en esta Unidad.`;
        }
        return validarAsignacion(org, datos, nueva);
      }}
      enviar={async () => {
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
      onGuardando={onGuardando}
    >
      <p className="org-modal-nota">En {unidad.nombre}.</p>

      {persona ? (
        <div
          ref={elegidaRef}
          className="org-cargo-elegida"
          role="group"
          aria-label="Persona elegida"
          tabIndex={-1}
        >
          <PersonaConCondicion persona={persona} />
          <button type="button" className="org-modal-enlace" onClick={() => setPersona(null)}>
            Cambiar Persona
          </button>
          {actual && (
            <p className="org-modal-nota">
              {persona.nombre} ya es {datos.nombreDeCargo(actual.cargoId)} en esta Unidad. Si eliges
              otro Cargo, ese termina hoy y empieza el nuevo.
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
          </p>
          <ResultadosDeBusqueda busqueda={busqueda} onElegir={setPersona} />
        </>
      )}

      <fieldset className="org-chips">
        <legend className="form-label">Cargo</legend>
        {catalogo.length === 0 ? (
          <p className="org-modal-nota">No hay Cargos activos en el catálogo.</p>
        ) : (
          catalogo.map((c) => (
            <label key={c.id} className="org-chip">
              <input
                type="radio"
                name="org-cargo"
                value={c.id}
                checked={cargoId === c.id}
                onChange={() => setCargoId(c.id)}
              />
              <span>{c.nombre}</span>
            </label>
          ))
        )}
      </fieldset>

      {/* Always there, so a screen reader hears the warning when it appears. */}
      <div aria-live="polite">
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

/** What a screen reader hears of the search, from a live region that is always there. */
function estadoDeBusqueda(busqueda: Busqueda): string {
  switch (busqueda.estado) {
    case 'buscando':
      return 'Buscando…';
    case 'lista':
      if (busqueda.personas.length === 0) return 'Nadie con ese nombre en la Iglesia.';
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
