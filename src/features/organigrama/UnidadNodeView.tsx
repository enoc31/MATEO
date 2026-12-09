import { useId } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { tipoMeta, tonoClase, unidadLabel, useChartUi } from './chartUi';
import { AvataresDeLideres } from './Avatares';
import { LIDERES_EN_CAJA, resumenCargos, textoLideres, textoPersonas } from './cargosTexto';
import type { UnidadNode } from './orgLayout';

/**
 * One box of the chart: Tipo, name, its leaders and how many Personas have a
 * Cargo there (#96), and the +N / − toggle of its sub-Unidades.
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
  const personas = cargos ? cargos.personasConCargo(u.id) : null;
  const classes = [
    'org-box',
    tonoClase(ui.org, u),
    u.archivada ? 'is-archived' : '',
    cargos && personas === null ? 'is-fuera' : '',
    u.id === ui.focusUnit ? 'is-focus' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} data-unidad-id={u.id}>
      <Handle type="target" position={Position.Top} isConnectable={false} className="org-handle" />
      <button
        type="button"
        className="org-box-main"
        aria-label={unidadLabel(u.nombre, tipo, u.archivada)}
        aria-describedby={cargos ? resumenId : undefined}
        aria-pressed={u.id === ui.focusUnit}
        onClick={() => ui.abrir(u.id)}
      >
        <span className="org-box-type">{tipoMeta(tipo, u.archivada)}</span>
        <span className="org-box-name">{u.nombre}</span>
        {cargos && (
          <>
            <span className="org-box-lideres" aria-hidden="true">
              <AvataresDeLideres cargos={cargos} unidadId={u.id} maximo={LIDERES_EN_CAJA} />
              <span className="org-box-lideres-nombres">
                {textoLideres(cargos, u.id, LIDERES_EN_CAJA)}
              </span>
            </span>
            <span className="org-box-personas" aria-hidden="true">
              {textoPersonas(personas)}
            </span>
            <span id={resumenId} className="org-sr">
              {resumenCargos(cargos, u.id)}
            </span>
          </>
        )}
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
