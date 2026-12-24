import type { Beneficiary } from '../../services/api';
import { formatFullAddress, parseFullAddress } from '../../data/venezuelaLocations';

/** What the form to edit a Persona holds: the empty data come as it shows them. */
export function valoresDelFormulario(p: Beneficiary) {
  const lugar = parseFullAddress(p.direccion);
  return {
    nombre: p.nombre || '',
    apellido: p.apellido || '',
    cedula: p.cedula || '',
    sexo: p.sexo === 'Femenino' || p.sexo === 'Masculino' ? p.sexo : '',
    fecha_nacimiento: p.fecha_nacimiento || '',
    direccion: formatFullAddress(
      lugar.estado,
      lugar.municipio,
      lugar.parroquia,
      lugar.direccionDetalle,
    ),
    telefono: p.telefono || '',
    email: p.email || '',
    redes_sociales: p.redes_sociales || '',
    foto_url: p.foto_url || null,
    foto_cedula_url: p.foto_cedula_url || null,
    bautizado: Boolean(p.bautizado),
    grado_instruccion: p.grado_instruccion || 'Universitario',
    enfermedad: p.enfermedad || '',
    fecha_membresia: p.fecha_membresia || '',
    areas_ministeriales: p.areas_ministeriales || [],
  } satisfies Partial<Beneficiary>;
}

/**
 * Only what was edited. What the form does not show, or shows with a value of
 * its own for lack of data, is not sent.
 */
export function cambiosDeFicha(
  persona: Beneficiary,
  formulario: Partial<Beneficiary>,
): Partial<Beneficiary> {
  const antes: Partial<Beneficiary> = valoresDelFormulario(persona);
  return Object.fromEntries(
    Object.entries(formulario).filter(
      ([campo, valor]) =>
        JSON.stringify(valor) !== JSON.stringify(antes[campo as keyof Beneficiary]),
    ),
  );
}
