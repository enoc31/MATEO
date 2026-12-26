import { responder } from './sesion.ts';

const SITIO = 'https://mateo-wine.vercel.app';
const REMITENTE_DE_PRUEBA = 'onboarding@resend.dev';
/** The only address Resend delivers to while the sender is the test one. */
const BUZON_DE_PRUEBA = 'gerardoh31@gmail.com';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface Correo {
  para: string[];
  asunto: string;
  titulo: string;
  /** HTML: escape every value that comes from the base. */
  parrafos: string[];
  datos?: [etiqueta: string, valor: string][];
  boton: { texto: string; ruta: string };
}

/** Sends one email with the MATEO layout and answers what Resend answers. */
export async function enviarCorreo(correo: Correo): Promise<Response> {
  const para = [...new Set(correo.para.filter(Boolean))];
  if (para.length === 0) return responder(200, { enviado: false });

  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    return responder(500, {
      error: 'La clave RESEND_API_KEY no está configurada en los Secretos de Supabase',
    });
  }
  const remitente = Deno.env.get('SENDER_EMAIL') || REMITENTE_DE_PRUEBA;
  const esPrueba = remitente === REMITENTE_DE_PRUEBA;
  const aviso = esPrueba
    ? `<p style="color: #ef4444; font-size: 12px; background: #fee2e2; padding: 8px; border-radius: 6px;"><strong>[Modo Prueba Sandbox]</strong> Este correo iba dirigido a: <code>${escapeHtml(para.join(', '))}</code>.</p>`
    : '';
  const parrafo = (html: string) =>
    `<p style="font-size: 16px; line-height: 1.6; color: #334155; margin-bottom: 16px;">${html}</p>`;
  const datos = (correo.datos ?? [])
    .map(
      ([etiqueta, valor]) =>
        `<p style="margin: 0; font-size: 14px; color: #475569;"><strong>${etiqueta}:</strong> ${escapeHtml(valor)}</p>`,
    )
    .join('');

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      from: `MATEO <${remitente}>`,
      to: esPrueba ? [BUZON_DE_PRUEBA] : para,
      subject: correo.asunto,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 30px; border: 1px solid #f1f5f9; border-radius: 12px; background-color: #ffffff;">
          <div style="text-align: center; margin-bottom: 25px;">
            <img src="${SITIO}/mateo_logo.png" alt="MATEO" style="height: 64px; object-fit: contain; border-radius: 12px;" />
          </div>
          ${aviso}
          <h2 style="color: #0f172a; margin-bottom: 16px; font-size: 22px; font-weight: 700;">${correo.titulo}</h2>
          ${correo.parrafos.map(parrafo).join('')}
          ${datos && `<div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; line-height: 1.8;">${datos}</div>`}
          <div style="text-align: center; margin: 30px 0;">
            <a href="${SITIO}${correo.boton.ruta}" style="background-color: #800020; color: #ffffff; padding: 12px 30px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px; display: inline-block;">${correo.boton.texto}</a>
          </div>
          <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;" />
          <p style="font-size: 12px; color: #64748b; text-align: center;">Este es un correo automático de MATEO. Por favor, no respondas a este mensaje.</p>
        </div>`,
    }),
  });
  return responder(response.status, await response.json());
}
