import { NextRequest, NextResponse } from 'next/server';
import { findImage, moveImage } from '@/lib/r2-client';
import { sendReportEmail } from '@/lib/report-email';
import { isReason, MAX_NOTE_LENGTH } from '@/lib/report-reasons';
import { parseImageLink, updateReport, type Report } from '@/lib/reports';

const EMAIL_TIMEOUT = 60_000;

async function recordEmail(key: string, startedAt: number, result: Partial<Report>) {
  try {
    await updateReport(key, (current) =>
      current?.emailStartedAt === startedAt ? { ...current, ...result } : null
    );
  } catch (error) {
    console.error('Could not record the report email:', error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const { link, reason, note = '' } = body ?? {};

    if (typeof link !== 'string' || typeof note !== 'string' || note.length > MAX_NOTE_LENGTH) {
      return NextResponse.json({ error: 'Invalid report' }, { status: 400 });
    }

    if (!isReason(reason)) {
      return NextResponse.json({ error: 'Pick a reason' }, { status: 400 });
    }

    const key = parseImageLink(link.trim());
    let state = key && (await findImage(key));
    if (!key || !state || state === 'removed') {
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }

    const isChild = reason === 'child';
    const now = Date.now();
    let shouldEmail = false;

    const report = await updateReport(key, (previous) => {
      const wasOpen = previous?.open ?? false;
      const wasChild = wasOpen && previous?.reason === 'child';
      const isNew = !previous || !wasOpen || (isChild && !wasChild);
      shouldEmail = isNew || (!previous.emailed && now - previous.emailStartedAt > EMAIL_TIMEOUT);

      return {
        reason: wasChild ? 'child' : reason,
        note: note.trim() || previous?.note || '',
        count: (previous?.count ?? 0) + 1,
        reportedAt: new Date(now).toISOString(),
        open: true,
        kept: previous?.kept ?? false,
        keptBefore: previous?.keptBefore ?? false,
        emailed: !isNew && previous.emailed,
        emailStartedAt: shouldEmail ? now : previous!.emailStartedAt,
      };
    });

    try {
      if (report!.reason === 'child' && state === 'live' && !report!.kept) {
        await moveImage(key, 'live', 'held');
        state = 'held';
      }
      if (shouldEmail) await sendReportEmail(key, report!, state);
    } catch (error) {
      if (shouldEmail) await recordEmail(key, now, { emailStartedAt: 0 });
      throw error;
    }
    if (shouldEmail) await recordEmail(key, now, { emailed: true });

    return NextResponse.json({ success: true, hidden: state === 'held' });
  } catch (error) {
    console.error('Report error:', error);
    return NextResponse.json({ error: 'Failed to send the report' }, { status: 500 });
  }
}
