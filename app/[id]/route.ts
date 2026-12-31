import { NextResponse } from 'next/server';
import { imageResponse } from '@/lib/image-response';
import { isImageKey } from '@/lib/r2-client';

type RouteContext = { params: Promise<{ id: string }> };

async function handleImageRequest(
  request: Request,
  { params }: RouteContext,
  headOnly: boolean
) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: 'Image ID is required' }, { status: 400 });
    }

    if (!isImageKey(id)) {
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }

    return await imageResponse(id, 'public, max-age=31536000, immutable', {
      headOnly,
      ifNoneMatch: request.headers.get('if-none-match'),
    });
  } catch (error) {
    console.error('Image fetch error:', error);
    return NextResponse.json({ error: 'Image not found' }, { status: 404 });
  }
}

export async function GET(request: Request, context: RouteContext) {
  return handleImageRequest(request, context, false);
}

export async function HEAD(request: Request, context: RouteContext) {
  return handleImageRequest(request, context, true);
}
