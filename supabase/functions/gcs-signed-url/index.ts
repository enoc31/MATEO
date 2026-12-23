import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { atender, exigirRol, Rechazo, responder, type Sesion } from '../_shared/sesion.ts';
import { generateGoogleAccessToken } from './google.ts';

/**
 * Uploads a file of the organization to the bucket, in two requests:
 *
 * 1. `{ fileName, contentType }` answers the path of the new file and where to
 *    send it: this same function, with the session of the caller.
 * 2. `?objeto=<path>` with the file as the body stores it.
 *
 * The credential of the bucket stays here. Both requests ask for the session
 * and the role, the path belongs to the organization of the caller, and a file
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

const MAX_BYTES = 15 * 1024 * 1024;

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

const carpeta = ({ perfil }: Sesion) => `uploads/${perfil.ong_id ?? 'plataforma'}/`;
const NOMBRE_DE_OBJETO = /^\d+_[0-9a-f-]{36}_[a-zA-Z0-9_-]{1,80}\.(webp|jpg|png|pdf)$/;

function configuracion() {
  const cuenta = Deno.env.get('GCS_SERVICE_ACCOUNT_JSON');
  const bucket = Deno.env.get('GCS_BUCKET_NAME');
  if (!cuenta || !bucket) throw new Error('Missing GCS configuration');
  return { cuenta, bucket };
}

async function preparar(req: Request, sesion: Sesion): Promise<Response> {
  const { fileName, contentType } = await req.json();
  if (typeof fileName !== 'string' || !fileName || typeof contentType !== 'string') {
    throw new Rechazo(400, 'Faltan el nombre o el tipo del archivo.');
  }
  const extension = EXTENSIONES[contentType];
  if (!extension) throw new Rechazo(400, 'Solo se admiten imágenes JPG, PNG o WebP y PDF.');

  const nombre =
    fileName
      .replace(/\.[^.]*$/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 80) || 'archivo';
  const objectPath = `${carpeta(sesion)}${Date.now()}_${crypto.randomUUID()}_${nombre}.${extension}`;
  return responder(200, {
    uploadUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/gcs-signed-url?objeto=${encodeURIComponent(objectPath)}`,
    // The caller's own session, under the name the app sends it back with.
    gcpAccessToken: sesion.token,
    objectPath,
    bucket: configuracion().bucket,
  });
}

async function guardar(req: Request, sesion: Sesion, objeto: string): Promise<Response> {
  const prefijo = carpeta(sesion);
  if (!objeto.startsWith(prefijo) || !NOMBRE_DE_OBJETO.test(objeto.slice(prefijo.length))) {
    throw new Rechazo(403, 'Ese archivo no es de tu organización.');
  }
  const demasiado = new Rechazo(413, 'El archivo supera los 15 MB.');
  if (Number(req.headers.get('Content-Length')) > MAX_BYTES) throw demasiado;
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw demasiado;
  // Some browsers send a PNG where the app asks for WebP: the real type is the one stored.
  const tipo = tipoReal(bytes);
  if (!tipo) throw new Rechazo(400, 'Solo se admiten imágenes JPG, PNG o WebP y PDF.');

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
    const sesion = await exigirRol(req, ROLES);
    const objeto = new URL(req.url).searchParams.get('objeto');
    return objeto === null ? preparar(req, sesion) : guardar(req, sesion, objeto);
  }),
);
