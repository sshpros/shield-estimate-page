// Streams a PDF from one of our edge functions under estimate.sshpros.com, so
// customers only ever see our own domain (Kyle 2026-12-12).
export async function proxyPdf(fn: string, body: Record<string, unknown>, download: boolean): Promise<Response> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return new Response('Server misconfigured', { status: 500 });
  const upstream = await fetch(`${url}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, apikey: key },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!upstream.ok || !(upstream.headers.get('content-type') ?? '').includes('pdf')) {
    return new Response(upstream.status === 404 ? 'Not found' : 'Could not load this PDF', { status: upstream.status === 404 ? 404 : 502 });
  }
  const disp = upstream.headers.get('content-disposition') ?? 'inline; filename="document.pdf"';
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': download ? disp.replace(/^inline/, 'attachment') : disp,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}
