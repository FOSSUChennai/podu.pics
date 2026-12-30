import { NextRequest, NextResponse } from 'next/server';
import { imageResponse } from '@/lib/image-response';
import { findImage, imagePath, isImageKey, isImageState, moveImage } from '@/lib/r2-client';
import { isReviewToken, updateReport } from '@/lib/reports';

type Context = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: 'Image not found' }, { status: 404 });

async function findReviewedImage(request: NextRequest, { params }: Context) {
  const { id } = await params;
  if (!isImageKey(id) || !isReviewToken(id, request.nextUrl.searchParams.get('token'))) return null;

  const state = await findImage(id);
  return state && { id, state };
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const image = await findReviewedImage(request, context);
    if (!image) return notFound();

    return await imageResponse(imagePath(image.id, image.state), 'private, no-store');
  } catch (error) {
    console.error('Review image error:', error);
    return NextResponse.json({ error: 'Failed to load the image' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    const image = await findReviewedImage(request, context);
    if (!image) return notFound();

    const body = await request.json().catch(() => null);
    const to = body?.to;
    const undo = body?.undo === true;
    if (!isImageState(to)) {
      return NextResponse.json({ error: 'Invalid state' }, { status: 400 });
    }

    await moveImage(image.id, image.state, to);

    await updateReport(image.id, (report) => {
      if (!report) return null;
      const keptBefore = report.open ? report.kept : report.keptBefore;
      if (undo) return { ...report, open: true, kept: keptBefore };
      return { ...report, open: false, kept: to === 'live' || report.kept, keptBefore };
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Review error:', error);
    return NextResponse.json({ error: 'Failed to update the image' }, { status: 500 });
  }
}
