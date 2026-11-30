import type { Cents } from '../../shared/money.js';

/** Contenido de un correo: texto plano y HTML simple en español (DC-12). */
export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

/** Datos mínimos de cada correo: el código de la reserva o del ticket, el nombre de pila y, en cancelaciones, el reembolso. */
export type EmailTemplate =
  | { kind: 'reserva_confirmada'; name: string; code: string }
  | { kind: 'reserva_cancelada'; name: string; code: string; refundCents: Cents }
  | { kind: 'ticket_respondido'; name: string; code: string }
  | { kind: 'empresa_certificada'; name: string }
  | { kind: 'empresa_rechazada'; name: string }
  | { kind: 'personal_aprobado'; name: string }
  | { kind: 'personal_rechazado'; name: string };

const FOOTER = 'Poppins · Limpieza · Organización · Ayuda';

/** `RD$ 1,234.50` (sin depender de la configuración regional del servidor). */
export function formatPesos(cents: Cents): string {
  const whole = Math.trunc(cents / 100);
  const fraction = String(Math.abs(cents % 100)).padStart(2, '0');
  return `RD$ ${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction}`;
}

const HTML_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]!);
}

interface Body {
  subject: string;
  heading: string;
  paragraphs: string[];
}

function bodyOf(t: EmailTemplate): Body {
  switch (t.kind) {
    case 'reserva_confirmada':
      return {
        subject: `Tu reserva ${t.code} está confirmada`,
        heading: 'Reserva confirmada',
        paragraphs: [`Tu reserva ${t.code} está confirmada.`, 'Puedes ver el detalle y el seguimiento en la app de Poppins.'],
      };
    case 'reserva_cancelada':
      return {
        subject: `Tu reserva ${t.code} fue cancelada`,
        heading: 'Reserva cancelada',
        paragraphs: [
          `La reserva ${t.code} fue cancelada.`,
          t.refundCents > 0
            ? `Te reembolsaremos ${formatPesos(t.refundCents)} por el mismo método de pago. Puede tardar unos días en reflejarse.`
            : 'Según la política de cancelación, esta reserva no tiene reembolso.',
        ],
      };
    case 'ticket_respondido':
      return {
        subject: `Soporte respondió tu ticket ${t.code}`,
        heading: 'Tu ticket tiene una respuesta',
        paragraphs: [`Soporte respondió tu ticket ${t.code}.`, 'Léelo y responde desde Poppins.'],
      };
    case 'empresa_certificada':
      return {
        subject: 'Tu empresa fue certificada en Poppins',
        heading: 'Empresa certificada',
        paragraphs: ['Revisamos los documentos de tu empresa y quedó certificada.', 'Ya puedes publicar tus servicios y recibir reservas desde el portal.'],
      };
    case 'empresa_rechazada':
      return {
        subject: 'No pudimos certificar tu empresa todavía',
        heading: 'Verificación no aprobada',
        paragraphs: ['Revisamos los documentos de tu empresa y no pudimos aprobarlos.', 'Entra al portal para ver las observaciones y volver a enviar la documentación.'],
      };
    case 'personal_aprobado':
      return {
        subject: 'Tu verificación en Poppins fue aprobada',
        heading: 'Verificación aprobada',
        paragraphs: ['Revisamos tus documentos y tu verificación fue aprobada.', 'Ya puedes recibir asignaciones desde la app de Poppins.'],
      };
    case 'personal_rechazado':
      return {
        subject: 'Tu verificación en Poppins no fue aprobada',
        heading: 'Verificación no aprobada',
        paragraphs: ['Revisamos tus documentos y no pudimos aprobar tu verificación.', 'Habla con tu empresa para corregir la documentación y enviarla otra vez.'],
      };
  }
}

/**
 * Plantilla de cada correo. Solo lleva el código de la reserva o del ticket y un texto claro: nunca datos de tarjeta,
 * ni la dirección, ni enlaces con tokens (DC-12, RS-17).
 */
export function renderEmail(t: EmailTemplate): EmailContent {
  const { subject, heading, paragraphs } = bodyOf(t);
  const greeting = t.name ? `Hola ${t.name},` : 'Hola,';
  const text = [greeting, '', ...paragraphs.flatMap((p) => [p, '']), FOOTER].join('\n');
  const html = [
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#2A1418">',
    `  <h2 style="color:#4F000B;font-size:22px;margin:0 0 12px">${escapeHtml(heading)}</h2>`,
    `  <p style="font-size:15px;line-height:1.6;margin:0 0 12px">${escapeHtml(greeting)}</p>`,
    ...paragraphs.map((p) => `  <p style="font-size:15px;line-height:1.6;margin:0 0 12px">${escapeHtml(p)}</p>`),
    `  <p style="font-size:12px;color:#6E5F5B;margin:24px 0 0">${escapeHtml(FOOTER)}</p>`,
    '</div>',
  ].join('\n');
  return { subject, text, html };
}
