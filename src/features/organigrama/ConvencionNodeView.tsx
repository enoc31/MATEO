import { Handle, Position, type NodeProps } from '@xyflow/react';
import type { ConvencionNode } from './orgLayout';

/**
 * The Convención above the root (#92, ADR 0006). It is reference data of the
 * Iglesia, not a Unidad: it opens nothing and is edited in the Perfil de la Iglesia.
 */
export function ConvencionNodeView({ data }: NodeProps<ConvencionNode>) {
  const { nombre, contacto } = data.convencion;
  return (
    <div className="org-box org-convencion">
      <div className="org-convencion-texto">
        <span className="org-box-type">Convención</span>
        <span className="org-box-name">{nombre}</span>
        {contacto && (
          <span className="org-convencion-contacto" title={contacto}>
            {contacto}
          </span>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="org-handle"
      />
    </div>
  );
}
