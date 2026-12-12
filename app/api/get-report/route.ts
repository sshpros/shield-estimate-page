import { NextRequest, NextResponse } from 'next/server';

// Client report details by token (Kyle 2026-12-12) — proxies the get-report
// edge function. The PDF itself is served by /report/<token>/pdf.
export async function POST(req: NextRequest) {
  try {
    const { token, preview } = await req.json();
    if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_ANON_KEY;
    if (!url || !key) return NextResponse.json({ error: 'Server misconfigured' }, { status: 500 });
    const upstream = await fetch(`${url}/functions/v1/get-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, apikey: key },
      body: JSON.stringify({ token, preview: preview === true }),
      cache: 'no-store',
    });
    const text = await upstream.text();
    try {
      return NextResponse.json(JSON.parse(text), { status: upstream.status });
    } catch {
      return NextResponse.json({ error: 'Upstream returned non-JSON' }, { status: 502 });
    }
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Server error' }, { status: 500 });
  }
}
