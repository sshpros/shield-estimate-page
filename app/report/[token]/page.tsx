'use client';

// Client report page (Kyle 2026-12-12): estimate.sshpros.com/report/<token>.
// A branded home for a technology assessment / site audit PDF — view it,
// download it, and jump to the estimate that goes with it. Opening it (outside
// ?preview=1) is recorded so the office knows it was read.

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';

const LOGO_URL =
  'https://fzzpdojbuwgmylmadupm.supabase.co/storage/v1/object/public/public-assets/email/receipt-header-v1.png';

type ReportResponse = {
  report: { title: string; kind: string; summary: string; file_name: string; file_size: number; created_at: string; sent_at: string | null };
  customer_name: string;
  address: string;
  estimate_token: string | null;
};

function longDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export default function ReportPage() {
  const { token } = useParams<{ token: string }>();
  const search = useSearchParams();
  const isPreview = search.get('preview') === '1';
  const [data, setData] = useState<ReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/get-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, preview: isPreview }),
    })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!alive) return;
        if (!r.ok || !j?.report) setError(r.status === 404 ? 'This report link is no longer available.' : 'We could not load this report.');
        else setData(j as ReportResponse);
      })
      .catch(() => alive && setError('We could not load this report.'));
    return () => { alive = false; };
  }, [token, isPreview]);

  useEffect(() => {
    if (data) document.title = `${data.report.title} — Shield Low Voltage`;
  }, [data]);

  if (error) {
    return (
      <div className="container">
        <div className="logo-wrap"><img src={LOGO_URL} alt="Shield Low Voltage" /></div>
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 16, marginBottom: 8 }}>{error}</div>
          <div style={{ color: 'var(--text-3)', fontSize: 14 }}>Call us at (801) 458-7747 and we&apos;ll send a fresh link.</div>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="container">
        <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>Loading your report…</div>
      </div>
    );
  }

  const pdfUrl = `/report/${token}/pdf`;
  const { report } = data;
  return (
    <div className="container">
      {isPreview && (
        <div style={{ background: 'rgba(139,92,246,.12)', border: '1px solid rgba(139,92,246,.35)', borderRadius: 12, padding: '10px 14px', marginBottom: 16, fontSize: 13, fontWeight: 700, color: 'var(--violet)' }}>
          PREVIEW — this visit isn&apos;t counted as the customer opening it.
        </div>
      )}

      {/* Same brushed-silver hero card as the estimate page (Kyle 2026-12-12). */}
      <div className="hero">
      <div className="logo-wrap"><img src={LOGO_URL} alt="Shield Low Voltage" /></div>
      <div className="hero-rule-line" aria-hidden="true" />
      <div className="header">
        <h1>{report.title}</h1>
        <p>
          {[data.customer_name && `Prepared for ${data.customer_name}`, data.address, longDate(report.sent_at ?? report.created_at)]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      </div>

      {report.summary && (
        <div className="card">
          <div className="card-title">Summary</div>
          <div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{report.summary}</div>
        </div>
      )}

      <div className="card">
        <div className="card-title">Your {report.kind || 'report'}</div>
        <a className="btn btn-primary" href={pdfUrl} target="_blank" rel="noopener noreferrer" style={{ marginBottom: 10 }}>
          View the full report (PDF)
        </a>
        <a className="btn btn-secondary" href={`${pdfUrl}?download=1`}>
          Download PDF
        </a>
        <div className="report-frame">
          <iframe src={`${pdfUrl}#view=FitH`} title={report.title} />
        </div>
      </div>

      {data.estimate_token && (
        <div className="card" style={{ textAlign: 'center' }}>
          <div className="card-title">Your estimate</div>
          <p style={{ fontSize: 15, color: 'var(--text-2)', marginBottom: 14 }}>
            Our recommendations from this {(report.kind || 'report').toLowerCase()} are priced in your estimate.
          </p>
          <a className="btn btn-primary" href={`/estimate/${data.estimate_token}${isPreview ? '?preview=1' : ''}`}>
            Review your estimate →
          </a>
        </div>
      )}

      <p style={{ textAlign: 'center', color: 'var(--text-3)', fontSize: 13, marginTop: 24 }}>
        Questions? Call or text (801) 458-7747 · info@sshpros.com · shieldLV.com
      </p>
    </div>
  );
}
