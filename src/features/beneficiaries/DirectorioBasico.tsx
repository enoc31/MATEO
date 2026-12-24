import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { SIN_ALCANCE } from '../../services/alcance';
import { condicionDe, type FiltroCondicion } from '../../services/condicion';
import { directorioApi, type TarjetaBasica } from '../../services/directorio';
import { iglesiaDe } from '../../services/organizacion';
import { CargosDePersona } from './CargosDePersona';
import { CondicionBadge } from './CondicionBadge';
import { CondicionOptions } from './CondicionFields';
import { useCargosDelDirectorio } from './useCargosDelDirectorio';
import './DirectorioBasico.css';

type Lectura =
  | { estado: 'cargando' }
  | { estado: 'error'; mensaje: string }
  | { estado: 'listo'; tarjetas: TarjetaBasica[] };

const CARGANDO: Lectura = { estado: 'cargando' };
const nombreDe = (p: TarjetaBasica) => `${p.nombre} ${p.apellido}`.trim();

/**
 * The directory of a Líder de ministerio (#103): the Personas with a Cargo in
 * their Alcance, each as a basic card, read only. It never has the cédula, the
 * address nor the health data: directorioApi.tarjetas() does not give them.
 */
export function DirectorioBasico() {
  const { activeOng, profile } = useAuth();
  const iglesia = iglesiaDe(activeOng);
  // Primitives, so a new profile object with the same data reads nothing again.
  const iglesiaId = iglesia?.id;
  const iglesiaNombre = iglesia?.nombre ?? '';
  const usuarioId = profile?.id;
  const roles = profile?.roles.join(',') ?? '';

  const [lectura, setLectura] = useState<Lectura>(CARGANDO);
  const [intento, setIntento] = useState(0);
  const [texto, setTexto] = useState('');
  const [condicion, setCondicion] = useState<FiltroCondicion>('todos');
  const cargos = useCargosDelDirectorio(iglesia, profile, intento);

  useEffect(() => {
    if (!iglesiaId || !usuarioId) return undefined;
    let vigente = true;
    directorioApi
      .tarjetas(
        { id: iglesiaId, nombre: iglesiaNombre },
        { id: usuarioId, roles: roles.split(',') },
      )
      .then(
        (tarjetas) => vigente && setLectura({ estado: 'listo', tarjetas }),
        (error: unknown) => {
          console.warn('No se pudo leer el directorio:', error);
          const mensaje =
            error instanceof Error ? error.message : 'No se pudo cargar el directorio.';
          if (vigente) setLectura({ estado: 'error', mensaje });
        },
      );
    return () => {
      vigente = false;
    };
  }, [iglesiaId, iglesiaNombre, usuarioId, roles, intento]);

  const visibles = useMemo(() => {
    if (lectura.estado !== 'listo') return [];
    const buscado = texto.trim().toLocaleLowerCase('es');
    return lectura.tarjetas.filter(
      (p) =>
        (condicion === 'todos' || condicionDe(p) === condicion) &&
        [nombreDe(p), p.telefono, p.email].some((dato) =>
          (dato ?? '').toLocaleLowerCase('es').includes(buscado),
        ),
    );
  }, [lectura, texto, condicion]);

  return (
    <div className="directorio-basico">
      <header>
        <h2>Personas de tu Alcance</h2>
        <p>Quienes tienen un Cargo en las Unidades que lideras y en las que cuelgan de ellas.</p>
      </header>

      {lectura.estado === 'cargando' && <p role="status">Cargando el directorio…</p>}
      {lectura.estado === 'error' && (
        <div className="cargos-persona-aviso" role="alert">
          <p>{lectura.mensaje}</p>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setLectura(CARGANDO);
              setIntento((n) => n + 1);
            }}
          >
            Reintentar
          </button>
        </div>
      )}
      {/* Whoever leads a Unidad has a Cargo there: with an Alcance, they see at least themselves. */}
      {lectura.estado === 'listo' && lectura.tarjetas.length === 0 && (
        <p className="cargos-persona-aviso" role="status">
          {SIN_ALCANCE}
        </p>
      )}

      {lectura.estado === 'listo' && lectura.tarjetas.length > 0 && (
        <>
          <div className="directorio-basico-filtros">
            <input
              type="search"
              className="app-input"
              aria-label="Buscar por nombre, teléfono o email"
              placeholder="Buscar por nombre, teléfono o email"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
            <select
              className="app-input"
              aria-label="Filtrar por Condición"
              value={condicion}
              onChange={(e) => setCondicion(e.target.value as FiltroCondicion)}
            >
              <option value="todos">Todas las Condiciones</option>
              <CondicionOptions />
            </select>
          </div>
          <p role="status" className="cargos-persona-nota">
            {visibles.length === 1 ? '1 Persona' : `${visibles.length} Personas`}
          </p>
          <ul className="directorio-basico-lista" aria-label="Personas de tu Alcance">
            {visibles.map((p) => (
              <li key={p.id} className="directorio-basico-tarjeta">
                <div className="directorio-basico-cabecera">
                  {p.foto_url ? (
                    <img src={p.foto_url} alt="" loading="lazy" />
                  ) : (
                    <span className="directorio-basico-iniciales" aria-hidden="true">
                      {`${p.nombre[0] ?? ''}${p.apellido[0] ?? ''}`.toLocaleUpperCase('es')}
                    </span>
                  )}
                  <div>
                    <h3>{nombreDe(p)}</h3>
                    <CondicionBadge condicion={p.condicion} />
                  </div>
                </div>
                <dl>
                  <div>
                    <dt>Teléfono</dt>
                    <dd>
                      {p.telefono ? <a href={`tel:${p.telefono}`}>{p.telefono}</a> : 'Sin teléfono'}
                    </dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{p.email ? <a href={`mailto:${p.email}`}>{p.email}</a> : 'Sin email'}</dd>
                  </div>
                  <div>
                    <dt>Cargos</dt>
                    <dd>
                      <CargosDePersona cargos={cargos} personaId={p.id} nombre={nombreDe(p)} />
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
