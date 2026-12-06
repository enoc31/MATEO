import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const SENDER_EMAIL = Deno.env.get('SENDER_EMAIL') || 'onboarding@resend.dev';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, traceparent, tracestate, baggage, x-supabase-api-version',
};

interface NotifyExpenseSignaturePayload {
  email?: string;
  recipientName?: string;
  numeroOp?: string;
  descripcion?: string;
  montoUsd?: number;
  modo?: 'exigir' | 'advertir';
  combinacionFirmantes?: string;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const payload = (await req.json()) as NotifyExpenseSignaturePayload;
    const {
      email = 'tesoreria@mateo-ekklesia.org',
      recipientName = 'Autorizador',
      numeroOp,
      descripcion,
      montoUsd,
      modo = 'advertir',
    } = payload;

    if (!numeroOp || !descripcion) {
      return new Response(
        JSON.stringify({ error: 'Faltan campos obligatorios: numeroOp o descripcion' }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 400,
        },
      );
    }

    if (!RESEND_API_KEY) {
      return new Response(
        JSON.stringify({
          error: 'La clave RESEND_API_KEY no está configurada en los Secretos de Supabase',
        }),
        {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 500,
        },
      );
    }

    let finalRecipient = email;
    let sandboxWarning = '';
    if (SENDER_EMAIL === 'onboarding@resend.dev') {
      finalRecipient = 'gerardoh31@gmail.com';
      sandboxWarning = `<p style="color: #ef4444; font-size: 12px; background: #fee2e2; padding: 8px; border-radius: 6px; margin-bottom: 16px;">
        <strong>[Modo Prueba Sandbox]</strong> Este correo originalmente iba dirigido a <code>${email}</code>, pero fue redirigido por limitaciones de la cuenta gratuita de Resend.
      </p>`;
    }

    const isExigir = modo === 'exigir';
    const subject = isExigir
      ? `Se requiere tu firma — ${numeroOp}`
      : `OP emitida sin segunda firma — ${numeroOp}`;

    const headline = isExigir ? 'Se requiere tu firma' : 'OP emitida sin segunda firma';
    const bodyText = isExigir
      ? `La Orden de Pago <strong>${numeroOp}</strong> requiere tu segunda firma autorizada antes de poder proceder con el desembolso.`
      : `La Orden de Pago <strong>${numeroOp}</strong> fue emitida en modo de advertencia sin segunda firma. Puedes revisarla y registrar tu firma de conformidad en el módulo de Gastos.`;

    const formattedMonto =
      typeof montoUsd === 'number' && Number.isFinite(montoUsd)
        ? `$${montoUsd.toFixed(2)} USD`
        : '';

    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: `MATEO <${SENDER_EMAIL}>`,
        to: finalRecipient,
        subject,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 30px; border: 1px solid #f1f5f9; border-radius: 12px; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);">
            <div style="text-align: center; margin-bottom: 25px;">
              <img src="https://mateo-wine.vercel.app/mateo_logo.png" alt="MATEO Logo" style="height: 64px; object-fit: contain; border-radius: 12px;" />
            </div>
            ${sandboxWarning}
            <h2 style="color: #0f172a; margin-bottom: 16px; font-size: 22px; font-weight: 700;">${headline}</h2>
            <p style="font-size: 16px; line-height: 1.6; color: #334155; margin-bottom: 16px;">
              Hola, <strong>${recipientName}</strong>. ${bodyText}
            </p>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
              <p style="margin: 0 0 6px 0; font-size: 14px; color: #475569;"><strong>Orden de Pago:</strong> ${numeroOp}</p>
              <p style="margin: 0 0 6px 0; font-size: 14px; color: #475569;"><strong>Descripción:</strong> ${descripcion}</p>
              ${formattedMonto ? `<p style="margin: 0; font-size: 14px; color: #0f172a;"><strong>Monto:</strong> ${formattedMonto}</p>` : ''}
            </div>
            <div style="text-align: center; margin: 28px 0;">
              <a href="https://mateo-wine.vercel.app/app/expenses" style="background-color: #1b5cb6; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 15px; display: inline-block;">
                Revisar en MATEO
              </a>
            </div>
            <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
            <p style="font-size: 12px; color: #64748b; text-align: center;">
              Este es un correo automático enviado por el sistema de control financiero MATEO.
            </p>
          </div>
        `,
      }),
    });

    const result = await response.json();
    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: response.status,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: msg }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});
