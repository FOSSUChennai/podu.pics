import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { appUrl, findImage, isImageKey } from '@/lib/r2-client';
import { REASONS } from '@/lib/report-reasons';
import { formatReportTime, getReport, isReviewToken, type Report } from '@/lib/reports';
import Review from './Review';

export const metadata: Metadata = {
  title: 'Review image - Podu.pics',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

function describeReports({ count, reportedAt }: Report) {
  const time = formatReportTime(reportedAt);
  if (count === 1) return `Reported once, ${time}`;
  return `Reported ${count === 2 ? 'twice' : `${count} times`}, last on ${time}`;
}

export default async function ReviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { id } = await params;
  const { token } = await searchParams;
  if (!isImageKey(id) || typeof token !== 'string' || !isReviewToken(id, token)) notFound();

  const [state, report] = await Promise.all([findImage(id), getReport(id)]);
  const isChild = report?.reason === 'child';
  const wasKept = report?.open ? report.kept : report?.keptBefore;

  return (
    <div className="min-h-dvh bg-black text-white font-sans flex justify-center md:items-center px-6 py-8">
      {state && report ? (
        <Review
          id={id}
          token={token}
          name={`${new URL(appUrl()).host}/${id}`}
          state={state}
          restoreTo={isChild && !wasKept ? 'held' : 'live'}
          decided={state === 'removed' || (state === 'live' && !report.open)}
          isChild={isChild}
          reason={REASONS[report.reason]}
          note={report.note}
          reported={describeReports(report)}
        />
      ) : (
        <main className="w-full max-w-[640px] self-center flex flex-col gap-6">
          <h1 className="font-[family-name:var(--font-instrument-serif)] text-[52px] leading-[1.05]">
            This one is done
          </h1>
          <p className="text-white/80">
            The image was taken down and deleted. There is nothing left to do.
          </p>
        </main>
      )}
    </div>
  );
}
