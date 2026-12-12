import { NextRequest } from 'next/server';
import { proxyPdf } from '../../../lib-pdf-proxy';

export const dynamic = 'force-dynamic';
// pdf-lib rendering upstream can take a few seconds.
export const maxDuration = 30;

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  if (!/^[a-f0-9]{16,64}$/i.test(params.token)) return new Response('Not found', { status: 404 });
  return proxyPdf('estimate-pdf', { token: params.token }, req.nextUrl.searchParams.get('download') === '1');
}
