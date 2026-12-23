import React, { useContext, useEffect, useRef, useState } from 'react';
import { FalloDelPaso } from './falloDelPaso';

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
  /**
   * A step without fields focuses a button when it opens: an irreversible one,
   * «Cancelar», so a held key does not confirm it.
   */
  enfocar?: 'enviar' | 'cancelar';
  /** Ends something for good: its button looks so. */
  irreversible?: boolean;
  /** The id of what the step does, read with its buttons: a confirmation's warning. */
  describe?: string;
  /**
   * Which part of the step is on screen, when it has several. Changing it
   * clears the error of the last try, which spoke of the other part.
   */
  modo?: string;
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
  enfocar,
  irreversible = false,
  describe,
  modo,
  children,
}: PasoFormularioProps) {
  const alFallar = useContext(FalloDelPaso);
  const enviarRef = useRef<HTMLButtonElement>(null);
  const cancelarRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (enfocar === 'enviar') enviarRef.current?.focus();
    if (enfocar === 'cancelar') cancelarRef.current?.focus();
  }, [enfocar]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modoDelError, setModoDelError] = useState(modo);
  if (modo !== modoDelError) {
    setModoDelError(modo);
    setError(null);
  }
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
      const mensaje = err instanceof Error ? err.message : 'No se pudo guardar el cambio.';
      setError(mensaje);
      marcar(false);
      alFallar?.(mensaje);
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
          className={irreversible ? 'btn btn-soft-danger' : 'btn btn-primary'}
          aria-describedby={describe}
          disabled={guardando}
        >
          {guardando ? 'Guardando…' : textoEnviar}
        </button>
        <button
          ref={cancelarRef}
          type="button"
          className="btn btn-outline"
          aria-describedby={describe}
          disabled={guardando}
          onClick={onCancelar}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
