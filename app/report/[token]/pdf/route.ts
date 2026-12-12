import { NextRequest } from 'next/server';
import { proxyPdf } from '../../../lib-pdf-proxy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { token: string } }) {
  if (!/^[a-f0-9]{16,64}$/i.test(params.token)) return new Response('Not found', { status: 404 });
  return proxyPdf('get-report', { token: params.token, action: 'pdf' }, req.nextUrl.searchParams.get('download') === '1');
}
