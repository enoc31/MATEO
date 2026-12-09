import React, { useEffect, useId, useRef } from 'react';
import type { Asignacion, CargosDeIglesia } from '../../services/cargos';
import { validarArchivo, type Organizacion, type Unidad } from '../../services/organizacion';
import { PasoFormulario, type SalidaDelPaso } from './PasoFormulario';

interface FormArchivarProps extends Omit<SalidaDelPaso, 'onListo'> {
  org: Organizacion;
  unidad: Unidad;
  /** The Cargos of the Iglesia; null when they could not be read. */
  cargos: CargosDeIglesia | null;
  archivar: (unidadId: string) => Promise<Organizacion>;
  /** Done: what to say, and the Organigrama with the Unidad archived. */
  onArchivada: (aviso: string, archivada: Organizacion) => void;
  /** Opens another Unidad: the active sub-Unidades that block archiving. */
  onAbrir: (unidadId: string) => void;
}

/**
 * Archives a Unidad (#97): never deleted, it hides with its history. While it
 * has active sub-Unidades the step only says why; otherwise it names the
 * Cargos that end today before confirming.
 */
export function FormArchivar({
  org,
  unidad,
  cargos,
  archivar,
  onAbrir,
  onArchivada,
  onCancelar,
  onGuardando,
}: FormArchivarProps) {
  const avisoId = useId();
  const bloqueo = validarArchivo(org, unidad.id);
  if (bloqueo !== null) {
    return (
      <ArchivoBloqueado
        motivo={bloqueo}
        activas={org.hijos(unidad.id, false)}
        onAbrir={onAbrir}
        onVolver={onCancelar}
      />
    );
  }
  const terminan = cargos?.integrantes(unidad.id) ?? null;

  return (
    <PasoFormulario
      etiqueta="Archivar Unidad"
      textoEnviar="Archivar"
      enfocar="cancelar"
      irreversible
      describe={avisoId}
      validar={() => validarArchivo(org, unidad.id)}
      enviar={async () => {
        const archivada = await archivar(unidad.id);
        onArchivada(avisoDeArchivo(unidad.nombre, terminan?.length ?? null), archivada);
      }}
      onCancelar={onCancelar}
      onGuardando={onGuardando}
    >
      <div id={avisoId} className="org-archivar-aviso">
        <p>
          {unidad.nombre} no se borra: queda oculta en el Organigrama, con su historial, y se ve con
          «Archivadas». No admite Cargos ni sub-Unidades nuevas.
        </p>
        <CargosQueTerminan cargos={cargos} terminan={terminan} />
      </div>
    </PasoFormulario>
  );
}

/** What archiving ends: every active Cargo of the Unidad, today. */
function CargosQueTerminan({
  cargos,
  terminan,
}: {
  cargos: CargosDeIglesia | null;
  terminan: Asignacion[] | null;
}) {
  if (cargos === null || terminan === null) {
    return (
      <p className="org-modal-advertencia">
        No pudimos leer sus Cargos: los que tenga activos terminarán hoy.
      </p>
    );
  }
  if (terminan.length === 0) return <p className="org-modal-nota">No tiene Cargos activos.</p>;
  return (
    <div className="org-modal-advertencia">
      <p>
        {terminan.length === 1
          ? 'Este Cargo termina hoy y queda en su historial:'
          : `Estos ${terminan.length} Cargos terminan hoy y quedan en su historial:`}
      </p>
      <ul>
        {terminan.map((a) => (
          <li key={a.id}>
            {cargos.nombreDePersona(a.personaId)}, {cargos.nombreDeCargo(a.cargoId)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Why the Unidad cannot be archived yet, with its active sub-Unidades to open. */
function ArchivoBloqueado({
  motivo,
  activas,
  onAbrir,
  onVolver,
}: {
  motivo: string;
  activas: Unidad[];
  onAbrir: (unidadId: string) => void;
  onVolver: () => void;
}) {
  const tituloId = useId();
  const motivoId = useId();
  const listaId = useId();
  const volverRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    volverRef.current?.focus();
  }, []);

  return (
    <section className="org-modal-body org-modal-form" aria-labelledby={tituloId}>
      <h3 id={tituloId}>Archivar Unidad</h3>
      <p id={motivoId} className="org-modal-advertencia">
        {motivo}
      </p>
      {activas.length > 0 && (
        <>
          <p id={listaId} className="org-modal-nota">
            Sub-Unidades activas
          </p>
          <ul className="org-modal-subunidades" aria-labelledby={listaId}>
            {activas.map((h) => (
              <li key={h.id}>
                <button type="button" className="org-modal-enlace" onClick={() => onAbrir(h.id)}>
                  {h.nombre}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="org-modal-acciones">
        <button
          ref={volverRef}
          type="button"
          className="btn btn-primary"
          aria-describedby={motivoId}
          onClick={onVolver}
        >
          Volver
        </button>
      </div>
    </section>
  );
}

/** What the detail of the Unidad superior says once the Unidad is archived. */
function avisoDeArchivo(nombre: string, terminados: number | null): string {
  if (terminados === null) return `Se archivó ${nombre}. Si tenía Cargos activos, terminaron hoy.`;
  if (terminados === 0) return `Se archivó ${nombre}.`;
  if (terminados === 1) return `Se archivó ${nombre}. Su Cargo activo terminó hoy.`;
  return `Se archivó ${nombre}. Sus ${terminados} Cargos activos terminaron hoy.`;
}
