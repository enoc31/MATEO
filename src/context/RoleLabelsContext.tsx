import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { NO_ROLE_LABELS, RoleLabelsContext, type RoleLabelsValue } from './roleLabels';
import { roleLabelsApi, type RoleLabels } from '../services/roleLabelsApi';
import { getRoleLabel } from '../utils/rolePermissions';

/** Loads the role labels of the active Iglesia (#90) for every screen that shows a role. */
export const RoleLabelsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeOng } = useAuth();
  const ongId = activeOng?.id;
  const tipoOrganizacion = activeOng?.tipo_organizacion;
  const isEkklesia = tipoOrganizacion === 'ekklesia';
  const [labels, setLabels] = useState<RoleLabels>(NO_ROLE_LABELS);

  const refresh = useCallback(async () => {
    if (!ongId || !isEkklesia) {
      setLabels(NO_ROLE_LABELS);
      return;
    }
    try {
      setLabels(await roleLabelsApi.list(ongId));
    } catch (err) {
      console.warn(
        'No se pudieron cargar las etiquetas de los roles; se usan las predeterminadas.',
        err,
      );
      setLabels(NO_ROLE_LABELS);
    }
  }, [ongId, isEkklesia]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<RoleLabelsValue>(
    () => ({
      labels,
      labelFor: (rol, defaultLabel) =>
        labels[rol] ??
        defaultLabel ??
        getRoleLabel(rol, tipoOrganizacion === 'ekklesia' ? 'ekklesia' : 'ong'),
      refresh,
    }),
    [labels, refresh, tipoOrganizacion],
  );

  return <RoleLabelsContext.Provider value={value}>{children}</RoleLabelsContext.Provider>;
};
