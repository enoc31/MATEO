import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CatalogosDialog, type CatalogosEnPantalla } from './CatalogosDialog';
import type { EditorDeCatalogo, ElementoEnPantalla } from './ListaDeCatalogo';

function editorFalso(elemento: string, elementos: ElementoEnPantalla[]): EditorDeCatalogo {
  return {
    elemento,
    elementos,
    crear: vi.fn().mockResolvedValue(undefined),
    cambiar: vi.fn().mockResolvedValue(undefined),
    mover: vi.fn().mockResolvedValue(undefined),
    borrar: vi.fn().mockResolvedValue(undefined),
  };
}

const TIPOS = [
  { id: 't-ministerio', nombre: 'Ministerio', orden: 1, activo: true },
  { id: 't-consejo', nombre: 'Consejo', orden: 2, activo: true },
  { id: 't-comite', nombre: 'Comité', orden: 3, activo: false },
];
const CARGOS = [
  { id: 'c-lider', nombre: 'Líder', orden: 1, activo: true, liderazgo: true },
  { id: 'c-anciano', nombre: 'Anciano', orden: 2, activo: true, liderazgo: false },
  { id: 'c-maestro', nombre: 'Maestro', orden: 3, activo: true, liderazgo: false },
];

function abrir(cargos: EditorDeCatalogo | null = editorFalso('Cargo', CARGOS)) {
  const catalogos: CatalogosEnPantalla = { tipos: editorFalso('Tipo de unidad', TIPOS), cargos };
  const onClose = vi.fn();
  render(
    <CatalogosDialog
      catalogos={catalogos}
      unidadesConTipo={(id) => ({ 't-ministerio': 6, 't-consejo': 1 })[id] ?? 0}
      personasConCargo={(id) => ({ 'c-lider': 4, 'c-anciano': 1 })[id] ?? 0}
      onClose={onClose}
    />,
  );
  return {
    catalogos,
    onClose,
    dialogo: screen.getByRole('dialog', { name: 'Catálogos del Organigrama' }),
  };
}

const fila = (lista: HTMLElement, nombre: string) => {
  const item = within(lista)
    .getAllByRole('listitem')
    .find((li) => li.querySelector('.org-catalogo-nombre')?.textContent === nombre);
  if (!item) throw new Error(`No row for «${nombre}»`);
  return item;
};

describe('CatalogosDialog: the catalogs of the Organigrama (#100)', () => {
  it('lists the Tipos de unidad in order, with where they are used and their state', () => {
    abrir();
    const tipos = screen.getByRole('list', { name: 'Tipos de unidad' });

    expect(
      within(tipos)
        .getAllByRole('listitem')
        .map((li) => li.querySelector('.org-catalogo-nombre')?.textContent),
    ).toEqual(['Ministerio', 'Consejo', 'Comité']);
    expect(fila(tipos, 'Ministerio')).toHaveTextContent('En 6 Unidades');
    expect(fila(tipos, 'Consejo')).toHaveTextContent('En 1 Unidad');
    expect(fila(tipos, 'Comité')).toHaveTextContent('Desactivado');
    // The first one goes no higher, the last one no lower.
    expect(screen.getByRole('button', { name: 'Subir Ministerio' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Bajar Comité' })).toBeDisabled();
  });

  it('offers to delete only what nothing on screen uses, and says what is done instead', () => {
    abrir();

    expect(screen.queryByRole('button', { name: 'Borrar Ministerio' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Borrar Comité' })).toBeInTheDocument();
    expect(
      screen.getByText(/Lo que está en uso no se borra: se renombra o se desactiva\./),
    ).toBeInTheDocument();
  });

  it('moves, deactivates and reactivates an element, and says what it did', async () => {
    const { catalogos } = abrir();

    fireEvent.click(screen.getByRole('button', { name: 'Bajar Ministerio' }));
    expect(await screen.findByRole('status')).toHaveTextContent('«Ministerio» bajó al lugar 2.');
    expect(catalogos.tipos.mover).toHaveBeenCalledWith('t-ministerio', 1);

    fireEvent.click(screen.getByRole('button', { name: 'Desactivar Consejo' }));
    await waitFor(() =>
      expect(catalogos.tipos.cambiar).toHaveBeenCalledWith('t-consejo', { activo: false }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reactivar Comité' }));
    await waitFor(() =>
      expect(catalogos.tipos.cambiar).toHaveBeenCalledWith('t-comite', { activo: true }),
    );
  });

  it('renames an element, refusing a name another one has', async () => {
    const { catalogos } = abrir();

    fireEvent.click(screen.getByRole('button', { name: 'Renombrar Consejo' }));
    const form = screen.getByRole('form', { name: 'Renombrar Consejo' });
    const nombre = within(form).getByLabelText('Nuevo nombre');
    expect(nombre).toHaveFocus();
    fireEvent.change(nombre, { target: { value: 'ministerio' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar nombre' }));

    expect(await within(form.parentElement as HTMLElement).findByRole('alert')).toHaveTextContent(
      'Ya hay un Tipo de unidad «Ministerio».',
    );
    expect(catalogos.tipos.cambiar).not.toHaveBeenCalled();

    fireEvent.change(nombre, { target: { value: '  Consejo de ancianos ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Guardar nombre' }));
    await waitFor(() =>
      expect(catalogos.tipos.cambiar).toHaveBeenCalledWith('t-consejo', {
        nombre: 'Consejo de ancianos',
      }),
    );
    expect(screen.queryByRole('form', { name: 'Renombrar Consejo' })).not.toBeInTheDocument();
  });

  it('deletes an element after confirming, and shows the database’s refusal', async () => {
    const { catalogos } = abrir();
    vi.mocked(catalogos.tipos.borrar).mockRejectedValueOnce(
      new Error(
        'El Tipo de unidad «Comité» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Borrar Comité' }));
    const confirmar = screen.getByRole('group', { name: 'Borrar Comité' });
    expect(confirmar).toHaveTextContent('Si alguna vez se usó, no se puede borrar');
    fireEvent.click(within(confirmar).getByRole('button', { name: 'Borrar Tipo de unidad' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El Tipo de unidad «Comité» está en uso: no se puede borrar. Puedes renombrarlo o desactivarlo.',
    );
    expect(catalogos.tipos.borrar).toHaveBeenCalledWith('t-comite');
  });

  it('creates an element at the end, checking its name first', async () => {
    const { catalogos } = abrir();
    const form = screen.getByRole('form', { name: 'Agregar Tipo de unidad' });

    fireEvent.click(within(form).getByRole('button', { name: 'Agregar' }));
    expect(within(form).getByText('Escribe el nombre del Tipo de unidad.')).toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText('Nuevo Tipo de unidad'), {
      target: { value: 'Célula' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Agregar' }));

    await waitFor(() => expect(catalogos.tipos.crear).toHaveBeenCalledWith('Célula', false));
    expect(await screen.findByRole('status')).toHaveTextContent(
      '«Célula» se agregó al final del catálogo.',
    );
    expect(within(form).getByLabelText('Nuevo Tipo de unidad')).toHaveValue('');
  });

  it('warns before changing the mark of leadership of a Cargo someone has', async () => {
    const { catalogos } = abrir();
    fireEvent.click(screen.getByRole('tab', { name: 'Cargos' }));
    const cargos = screen.getByRole('list', { name: 'Cargos' });
    expect(fila(cargos, 'Líder')).toHaveTextContent('De liderazgo');
    expect(fila(cargos, 'Líder')).toHaveTextContent('Lo tienen 4 Personas');

    fireEvent.click(screen.getByRole('button', { name: 'Marcar de liderazgo a Anciano' }));
    const aviso = screen.getByRole('group', { name: 'Liderazgo de Anciano' });
    expect(aviso).toHaveTextContent(
      'Hoy lo tiene 1 Persona. Si «Anciano» pasa a ser de liderazgo, se verán como líderes de sus Unidades en todo el Organigrama',
    );
    expect(catalogos.cargos?.cambiar).not.toHaveBeenCalled();
    fireEvent.click(within(aviso).getByRole('button', { name: 'Marcar de liderazgo' }));
    await waitFor(() =>
      expect(catalogos.cargos?.cambiar).toHaveBeenCalledWith('c-anciano', { liderazgo: true }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Quitar la marca de liderazgo a Líder' }));
    expect(screen.getByRole('group', { name: 'Liderazgo de Líder' })).toHaveTextContent(
      'Si «Líder» deja de ser de liderazgo, ya no se verán como líderes',
    );
  });

  it('changes the mark of a Cargo nobody has without a warning', async () => {
    const { catalogos } = abrir();
    fireEvent.click(screen.getByRole('tab', { name: 'Cargos' }));

    fireEvent.click(screen.getByRole('button', { name: 'Marcar de liderazgo a Maestro' }));

    await waitFor(() =>
      expect(catalogos.cargos?.cambiar).toHaveBeenCalledWith('c-maestro', { liderazgo: true }),
    );
    expect(screen.queryByRole('group', { name: 'Liderazgo de Maestro' })).not.toBeInTheDocument();
  });

  it('creates a Cargo de liderazgo', async () => {
    const { catalogos } = abrir();
    fireEvent.click(screen.getByRole('tab', { name: 'Cargos' }));
    const form = screen.getByRole('form', { name: 'Agregar Cargo' });

    fireEvent.change(within(form).getByLabelText('Nuevo Cargo'), { target: { value: 'Mentor' } });
    fireEvent.click(within(form).getByRole('checkbox', { name: 'De liderazgo' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Agregar' }));

    await waitFor(() => expect(catalogos.cargos?.crear).toHaveBeenCalledWith('Mentor', true));
  });

  it('moves between its tabs with the arrow keys, and says when the Cargos could not be read', () => {
    abrir(null);
    const tipos = screen.getByRole('tab', { name: 'Tipos de unidad' });

    tipos.focus();
    fireEvent.keyDown(tipos, { key: 'ArrowRight' });

    const cargos = screen.getByRole('tab', { name: 'Cargos' });
    expect(cargos).toHaveFocus();
    expect(cargos).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel', { name: 'Cargos' })).toHaveTextContent(
      'No pudimos cargar los Cargos de la Iglesia.',
    );
  });

  it('closes with its button', () => {
    const { onClose, dialogo } = abrir();

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }));

    expect(onClose).toHaveBeenCalled();
  });
});
