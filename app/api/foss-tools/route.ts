import { NextResponse } from 'next/server';
import fossToolsData from '@/data/foss-tools.json';

export async function GET() {
  return NextResponse.json(fossToolsData, {
    headers: {
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
