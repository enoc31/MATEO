import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import {
  atender,
  esClavePublica,
  exigirRol,
  leerToken,
  Rechazo,
  responder,
} from '../_shared/sesion.ts';
import { generateGoogleAccessToken } from './google.ts';

/**
 * Uploads a file to the bucket, in two requests:
 *
 * 1. `{ fileName, contentType }` answers the path of the new file and where to
 *    send it: this same function, with the key the caller came with.
 * 2. `?objeto=<path>` with the file as the body stores it.
 *
 * With an upload role, the file goes to the folder of the organization. The
 * public forms (/registro and the report of an aporte) go to uploads/publico/:
 * they are used without a session, or with one that has no upload role. A file
 * that exists is never replaced.
 */

/** The roles of the screens that upload: Personas, Gastos and the organization's profile. */
const ROLES = [
  'super_admin',
  'administrador',
  'admin_iglesia',
  'tesorero',
  'pastor',
  'secretario',
  'lider_ministerio',
  'director',
  'coordinador',
  'auxiliar_campo',
];

const MB = 1024 * 1024;
/** The largest file of each way in, in MB. */
const LIMITE_MB = { organizacion: 15, publico: 5 };

const EXTENSIONES: Record<string, string> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/pdf': 'pdf',
};

/** What the file really is, from its first bytes. */
function tipoReal(bytes: Uint8Array): string | undefined {
  const inicio = String.fromCharCode(...bytes.subarray(0, 12));
  if (inicio.startsWith('RIFF') && inicio.endsWith('WEBP')) return 'image/webp';
  if (inicio.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (inicio.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (inicio.startsWith('%PDF-')) return 'application/pdf';
  return undefined;
}

interface Destino {
  carpeta: string;
  maxMb: number;
}

async function elegirDestino(req: Request): Promise<Destino> {
  const publico = { carpeta: 'uploads/publico/', maxMb: LIMITE_MB.publico };
  if (esClavePublica(leerToken(req))) return publico;
  try {
    const { perfil } = await exigirRol(req, ROLES);
    return { carpeta: `uploads/${perfil.ong_id ?? 'plataforma'}/`, maxMb: LIMITE_MB.organizacion };
  } catch (error: unknown) {
    // A valid session without an upload role: someone filling in a public form.
    if (error instanceof Rechazo && error.status === 403) return publico;
    throw error;
  }
}

/** The body, read only up to the limit. */
async function leerHasta(req: Request, maxMb: number): Promise<Uint8Array<ArrayBuffer>> {
  const partes: Uint8Array[] = [];
  let total = 0;
  const lector = req.body?.getReader();
  for (let parte = await lector?.read(); parte?.value; parte = await lector?.read()) {
    total += parte.value.length;
    if (total > maxMb * MB) {
      await lector?.cancel();
      throw new Rechazo(413, `El archivo supera los ${maxMb} MB.`);
    }
    partes.push(parte.value);
  }
  const bytes = new Uint8Array(total);
  let desde = 0;
  for (const parte of partes) {
    bytes.set(parte, desde);
    desde += parte.length;
  }
  return bytes;
}

const NOMBRE_DE_OBJETO = /^[0-9a-f-]{36}\.(webp|jpg|png|pdf)$/;

function configuracion() {
  const cuenta = Deno.env.get('GCS_SERVICE_ACCOUNT_JSON');
  const bucket = Deno.env.get('GCS_BUCKET_NAME');
  if (!cuenta || !bucket) throw new Error('Missing GCS configuration');
  return { cuenta, bucket };
}

async function preparar(req: Request, { carpeta }: Destino): Promise<Response> {
  // The name of the file is not used: it may say whose it is.
  const { contentType } = await req.json();
  const extension = EXTENSIONES[contentType];
  if (!extension) throw new Rechazo(400, 'Solo se admiten imágenes JPG, PNG o WebP y PDF.');

  const objectPath = `${carpeta}${crypto.randomUUID()}.${extension}`;
  return responder(200, {
    uploadUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/gcs-signed-url?objeto=${encodeURIComponent(objectPath)}`,
    // The key the caller came with, under the name the app sends it back with.
    gcpAccessToken: leerToken(req),
    objectPath,
    bucket: configuracion().bucket,
  });
}

async function guardar(
  req: Request,
  { carpeta, maxMb }: Destino,
  objeto: string,
): Promise<Response> {
  if (!objeto.startsWith(carpeta) || !NOMBRE_DE_OBJETO.test(objeto.slice(carpeta.length))) {
    throw new Rechazo(403, 'Ese archivo no es de tu organización.');
  }
  const bytes = await leerHasta(req, maxMb);
  const tipo = tipoReal(bytes);
  // The extension is the real type. Only a browser that cannot write WebP sends
  // a PNG under that name: it is stored as the PNG it is.
  const coincide =
    tipo &&
    (objeto.endsWith(`.${EXTENSIONES[tipo]}`) ||
      (tipo === 'image/png' && objeto.endsWith('.webp')));
  if (!coincide) throw new Rechazo(400, 'Solo se admiten imágenes JPG, PNG o WebP y PDF.');

  const { cuenta, bucket } = configuracion();
  const googleToken = await generateGoogleAccessToken(cuenta);
  const subida = await fetch(
    `https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(objeto)}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${googleToken}`, 'Content-Type': tipo },
      body: bytes,
    },
  );
  if (!subida.ok) throw new Error(`GCS ${subida.status}: ${await subida.text()}`);
  return responder(200, { objectPath: objeto });
}

serve(
  atender('gcs-signed-url', async (req) => {
    const destino = await elegirDestino(req);
    const objeto = new URL(req.url).searchParams.get('objeto');
    return objeto === null ? preparar(req, destino) : guardar(req, destino, objeto);
  }),
);
