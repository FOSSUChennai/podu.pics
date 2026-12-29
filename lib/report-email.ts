import { appUrl, type ImageState } from '@/lib/r2-client';
import { REASONS } from '@/lib/report-reasons';
import { formatReportTime, reviewToken, type Report } from '@/lib/reports';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export async function sendReportEmail(key: string, report: Report, state: ImageState) {
  const { RESEND_API_KEY, REPORT_EMAIL_FROM, REPORT_EMAIL_TO } = process.env;
  if (!RESEND_API_KEY || !REPORT_EMAIL_FROM || !REPORT_EMAIL_TO) {
    throw new Error('RESEND_API_KEY, REPORT_EMAIL_FROM and REPORT_EMAIL_TO must be set');
  }

  const subject = `Reported: ${REASONS[report.reason].toLowerCase()}`;
  const reviewUrl = `${appUrl()}/review/${key}?token=${reviewToken(key)}`;
  const lines = [
    `Someone reported ${new URL(appUrl()).host}/${key} on ${formatReportTime(report.reportedAt)}.`,
    ...(report.note ? [`They wrote: "${report.note}"`] : []),
    `${state === 'held' ? 'The link is already off.' : 'The image is still up.'} Have a look and decide.`,
  ];
  const warning =
    'Only share this link with people you trust. Anyone who has it can take this image down.';

  const html = `<div style="max-width:480px;font:16px/1.45 sans-serif;color:#171717">
<h1 style="font-size:24px">${subject}</h1>
${lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n')}
<p><a href="${reviewUrl}" style="display:inline-block;padding:14px 24px;border-radius:12px;background:#171717;color:#fff;text-decoration:none">Review image</a></p>
<p style="font-size:14px;color:#666">${warning}</p>
</div>`;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: REPORT_EMAIL_FROM,
      to: REPORT_EMAIL_TO.split(',').map((address) => address.trim()),
      subject,
      html,
      text: [...lines, reviewUrl, warning].join('\n\n'),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Report email failed: ${response.status} ${await response.text()}`);
  }
}
