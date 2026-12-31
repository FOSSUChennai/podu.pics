import { NextRequest, NextResponse } from 'next/server';
import { imageResponse } from '@/lib/image-response';
import {
  findImage,
  imagePath,
  isImageKey,
  isImageState,
  moveImage,
  type ImageState,
} from '@/lib/r2-client';
import { isReviewToken, updateReport } from '@/lib/reports';

type Context = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: 'Image not found' }, { status: 404 });

const isMissingObject = (error: unknown) =>
  (error as { name?: string })?.name === 'NoSuchKey' ||
  (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404;

async function findReviewedImage(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const token =
    request.headers.get('x-review-token') ?? request.nextUrl.searchParams.get('token');
  if (!isImageKey(id) || !isReviewToken(id, token)) return null;

  const state = await findImage(id);
  return state && { id, state };
}

async function moveReviewedImage(id: string, from: ImageState, to: ImageState): Promise<boolean> {
  try {
    await moveImage(id, from, to);
    return true;
  } catch (error) {
    if (!isMissingObject(error)) throw error;

    // Re-check current R2 prefix when another moderator or child report moved the object first.
    const current = await findImage(id);
    if (!current) return false;
    if (current === to) return true;

    await moveImage(id, current, to);
    return true;
  }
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

    const moved = await moveReviewedImage(image.id, image.state, to);
    if (!moved) return notFound();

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
