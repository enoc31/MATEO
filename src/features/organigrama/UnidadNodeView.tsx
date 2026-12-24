import { useId } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AvatarDePersona, MasLideres } from './Avatares';
import { FUERA_DE_TU_ALCANCE, LIDERES_EN_CAJA, resumenCargos, textoPersonas } from './cargosTexto';
import { tipoMeta, tonoClase, unidadLabel, useChartUi } from './chartUi';
import type { UnidadNode } from './orgLayout';

/**
 * One box of the chart: Tipo, name, up to two leaders and «+N» (#96), how many
 * Personas have a Cargo there or that it is outside the Alcance (#102), and the
 * +N / − toggle of its sub-Unidades.
 */
export function UnidadNodeView({ data }: NodeProps<UnidadNode>) {
  const ui = useChartUi();
  const resumenId = useId();
  const u = ui.org.unidad(data.unidadId);
  if (!u) return null;
  const kids = ui.org.hijos(u.id, ui.showArchived);
  const isOpen = ui.expanded.has(u.id);
  const tipo = ui.org.tipoNombre(u);
  const { cargos } = ui;
  // Highlighted for the Persona chosen in the navigator (#99), with her Cargo here.
  const cargoResaltado = ui.resaltadas.get(u.id);
  const cargoResaltadoId = `${resumenId}-persona`;
  const classes = [
    'org-box',
    tonoClase(ui.org, u),
    u.archivada ? 'is-archived' : '',
    cargos && cargos.personasConCargo(u.id) === null ? 'is-fuera' : '',
    u.id === ui.focusUnit ? 'is-focus' : '',
    cargoResaltado ? 'is-persona' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} data-unidad-id={u.id}>
      <Handle type="target" position={Position.Top} isConnectable={false} className="org-handle" />
      {cargoResaltado && (
        <>
          <span className="org-box-cargo" aria-hidden="true">
            {cargoResaltado}
          </span>
          <span id={cargoResaltadoId} className="org-sr">
            {`${ui.personaResaltada ?? 'La Persona elegida'} es ${cargoResaltado}.`}
          </span>
        </>
      )}
      <button
        type="button"
        className="org-box-main"
        aria-label={unidadLabel(u.nombre, tipo, u.archivada)}
        aria-describedby={
          [cargoResaltado ? cargoResaltadoId : null, cargos ? resumenId : null]
            .filter(Boolean)
            .join(' ') || undefined
        }
        aria-pressed={u.id === ui.focusUnit}
        onClick={() => ui.abrir(u.id)}
      >
        <span className="org-box-type">{tipoMeta(tipo, u.archivada)}</span>
        <span className="org-box-name">{u.nombre}</span>
        {cargos && <CargosDeLaCaja unidadId={u.id} resumenId={resumenId} />}
      </button>
      {kids.length > 0 && (
        <button
          type="button"
          className="org-box-toggle"
          aria-expanded={isOpen}
          aria-label={
            isOpen
              ? `Ocultar las sub-unidades de ${u.nombre}`
              : `Mostrar ${kids.length} ${kids.length === 1 ? 'sub-unidad' : 'sub-unidades'} de ${u.nombre}`
          }
          onClick={() => ui.toggle(u.id)}
        >
          {isOpen ? '−' : `+${kids.length}`}
        </button>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="org-handle"
      />
    </div>
  );
}

/**
 * The leaders, one per line, and the Personas. Shown, not read: a screen
 * reader hears the summary, every leader included, as the box's description.
 */
function CargosDeLaCaja({ unidadId, resumenId }: { unidadId: string; resumenId: string }) {
  const { cargos } = useChartUi();
  if (!cargos) return null;
  const lideres = cargos.lideres(unidadId);
  const visibles = lideres.slice(0, LIDERES_EN_CAJA);
  const personas = cargos.personasConCargo(unidadId);
  return (
    <>
      <span className="org-box-lideres" aria-hidden="true">
        {visibles.length === 0 && <span className="org-box-sin-lider">Sin líder</span>}
        {visibles.map((a, i) => (
          <span key={a.id} className="org-box-lider">
            <AvatarDePersona cargos={cargos} personaId={a.personaId} />
            <span className="org-box-lider-nombre">{cargos.nombreDePersona(a.personaId)}</span>
            {i === visibles.length - 1 && <MasLideres cuantos={lideres.length - visibles.length} />}
          </span>
        ))}
      </span>
      <span className="org-box-personas" aria-hidden="true">
        {personas === null ? FUERA_DE_TU_ALCANCE : textoPersonas(personas)}
      </span>
      <span id={resumenId} className="org-sr">
        {resumenCargos(cargos, unidadId)}
      </span>
    </>
  );
}
