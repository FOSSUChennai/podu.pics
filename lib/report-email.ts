import { appUrl, type ImageState } from '@/lib/r2-client';
import { REASONS } from '@/lib/report-reasons';
import { formatReportTime, reviewToken, type Report } from '@/lib/reports';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export async function sendReportEmail(key: string, report: Report, state: ImageState) {
  const { EMAIL_ACCOUNT_ID, EMAIL_API_TOKEN, REPORT_EMAIL_FROM, REPORT_EMAIL_TO } = process.env;
  if (!EMAIL_ACCOUNT_ID || !EMAIL_API_TOKEN || !REPORT_EMAIL_FROM || !REPORT_EMAIL_TO) {
    throw new Error(
      'EMAIL_ACCOUNT_ID, EMAIL_API_TOKEN, REPORT_EMAIL_FROM and REPORT_EMAIL_TO must be set',
    );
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

  const recipients = REPORT_EMAIL_TO.split(',')
    .map((address) => address.trim())
    .filter(Boolean);
  if (recipients.length === 0) {
    throw new Error('REPORT_EMAIL_TO must contain at least one recipient address');
  }

  const sendUrl = `https://api.cloudflare.com/client/v4/accounts/${EMAIL_ACCOUNT_ID}/email/sending/send`;
  const response = await fetch(sendUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${EMAIL_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: { address: REPORT_EMAIL_FROM, name: 'podu.pics' },
      to: recipients,
      subject,
      html,
      text: [...lines, reviewUrl, warning].join('\n\n'),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Report email failed: ${response.status} ${await response.text()}`);
  }

  const { result } = await response.json();
  if (!result.delivered.length && !result.queued.length) {
    throw new Error(`Report email reached nobody: ${JSON.stringify(result)}`);
  }
}
