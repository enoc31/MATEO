import React, { useEffect, useRef, useState } from 'react';

/** How a step of the dialog ends: done with what it did, or cancelled; and while it saves. */
export interface SalidaDelPaso {
  onListo: (aviso: string) => void;
  onCancelar: () => void;
  onGuardando: (guardando: boolean) => void;
}

interface PasoFormularioProps extends Omit<SalidaDelPaso, 'onListo'> {
  etiqueta: string;
  textoEnviar: string;
  validar: () => string | null;
  enviar: () => Promise<void>;
  /** A step without fields focuses its button when it opens. */
  enfocarEnviar?: boolean;
  /** The id of what the button does, read with it: a confirmation's warning. */
  describeEnviar?: string;
  children?: React.ReactNode;
}

/** A step of the dialog: its fields, the error of the last try and its two buttons. */
export function PasoFormulario({
  etiqueta,
  textoEnviar,
  validar,
  enviar,
  onCancelar,
  onGuardando,
  enfocarEnviar = false,
  describeEnviar,
  children,
}: PasoFormularioProps) {
  const enviarRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (enfocarEnviar) enviarRef.current?.focus();
  }, [enfocarEnviar]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const marcar = (valor: boolean) => {
    setGuardando(valor);
    onGuardando(valor);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rechazo = validar();
    if (rechazo) {
      setError(rechazo);
      return;
    }
    setError(null);
    marcar(true);
    try {
      await enviar();
      onGuardando(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el cambio.');
      marcar(false);
    }
  };

  return (
    <form
      className="org-modal-body org-modal-form"
      aria-label={etiqueta}
      noValidate
      onSubmit={(e) => void onSubmit(e)}
    >
      <h3>{etiqueta}</h3>
      {children}
      {error && (
        <p className="org-modal-error" role="alert">
          {error}
        </p>
      )}
      <div className="org-modal-acciones">
        <button
          ref={enviarRef}
          type="submit"
          className="btn btn-primary"
          aria-describedby={describeEnviar}
          disabled={guardando}
        >
          {guardando ? 'Guardando…' : textoEnviar}
        </button>
        <button type="button" className="btn btn-outline" disabled={guardando} onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
