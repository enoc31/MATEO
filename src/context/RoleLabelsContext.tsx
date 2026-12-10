import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { NO_ROLE_LABELS, RoleLabelsContext, type RoleLabelsValue } from './roleLabels';
import { roleLabelsApi, type RoleLabels } from '../services/roleLabelsApi';
import { getRoleLabel } from '../utils/rolePermissions';

const LOAD_ERROR =
  'No se pudieron cargar los nombres propios de los roles. Se muestran los predeterminados.';

interface LoadedLabels {
  ongId: string;
  labels: RoleLabels;
  loadError: string | null;
}

/** Loads the role labels of the active Iglesia (#90) for every screen that shows a role. */
export const RoleLabelsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeOng } = useAuth();
  const tipo = activeOng?.tipo_organizacion === 'ekklesia' ? 'ekklesia' : 'ong';
  // ONGs have no own labels, so there is nothing to load for them.
  const ongId = tipo === 'ekklesia' ? activeOng?.id : undefined;
  const [loaded, setLoaded] = useState<LoadedLabels | null>(null);
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    if (!ongId) return;
    try {
      const labels = await roleLabelsApi.list(ongId);
      if (request === latestRequest.current) setLoaded({ ongId, labels, loadError: null });
    } catch (err) {
      if (request !== latestRequest.current) return;
      console.warn(LOAD_ERROR, err);
      setLoaded({ ongId, labels: NO_ROLE_LABELS, loadError: LOAD_ERROR });
    }
  }, [ongId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A slow answer for an Iglesia that is no longer active never shows.
  const current = loaded && loaded.ongId === ongId ? loaded : null;
  const labels = current?.labels ?? NO_ROLE_LABELS;
  const loadError = current?.loadError ?? null;

  const value = useMemo<RoleLabelsValue>(
    () => ({
      labels,
      loadError,
      labelFor: (rol, defaultLabel) => labels[rol] ?? defaultLabel ?? getRoleLabel(rol, tipo),
      refresh,
    }),
    [labels, loadError, refresh, tipo],
  );

  return <RoleLabelsContext.Provider value={value}>{children}</RoleLabelsContext.Provider>;
};
