import { NextRequest, NextResponse } from 'next/server';
import { findImage, moveImage } from '@/lib/r2-client';
import { sendReportEmail } from '@/lib/report-email';
import { isReason, MAX_NOTE_LENGTH } from '@/lib/report-reasons';
import { getReport, parseImageLink, saveReport, type Report } from '@/lib/reports';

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

    const previous = await getReport(key);
    const isChild = reason === 'child';

    if (isChild && state === 'live' && !previous?.kept) {
      await moveImage(key, 'live', 'held');
      state = 'held';
    }

    const wasOpen = previous?.open ?? false;
    const wasChild = wasOpen && previous?.reason === 'child';
    const report: Report = {
      reason: wasChild ? 'child' : reason,
      note: note.trim() || previous?.note || '',
      count: (previous?.count ?? 0) + 1,
      reportedAt: new Date().toISOString(),
      open: true,
      kept: previous?.kept ?? false,
    };

    if (!wasOpen || (isChild && !wasChild)) {
      await sendReportEmail(key, report, state);
    }
    await saveReport(key, report);

    return NextResponse.json({ success: true, hidden: state === 'held' });
  } catch (error) {
    console.error('Report error:', error);
    return NextResponse.json({ error: 'Failed to send the report' }, { status: 500 });
  }
}
