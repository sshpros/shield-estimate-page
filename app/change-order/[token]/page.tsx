'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import type SignatureCanvasType from 'react-signature-canvas';

type Addition = {
  description: string;
  category: string;
  part_number: string;
  quantity: number;
  unit_price: number;
  /** Priced under retail: shown as retail minus this (Kyle 2026-11-13). */
  discount_amount?: number;
  discount_reason?: string | null;
  total: number;
};

/** A change to an existing invoice line — "4 → 5", "$1,200 → $1,800" (Kyle 2026-10-28). */
type Change = {
  description: string;
  old_quantity: number;
  new_quantity: number;
  old_unit_price: number;
  new_unit_price: number;
  old_total: number;
  new_total: number;
  delta: number;
};

type InvoiceItem = {
  description: string;
  category: string;
  quantity: number;
  unit_price: number;
  total: number;
  is_recurring: boolean;
  removed: boolean;
  /** Changed in place by this change order (shown with its new values). */
  changing?: boolean;
};

/** "Qty 4 → 5 (+1)", "$1,200.00 → $1,800.00 each". */
function changeText(c: Change): string {
  const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const parts: string[] = [];
  if (c.new_quantity !== c.old_quantity) {
    const d = c.new_quantity - c.old_quantity;
    parts.push(`Qty ${c.old_quantity} → ${c.new_quantity} (${d > 0 ? '+' : ''}${d})`);
  }
  if (Math.abs(c.new_unit_price - c.old_unit_price) > 0.004) parts.push(`${money(c.old_unit_price)} → ${money(c.new_unit_price)} each`);
  return parts.join(' · ') || 'Updated';
}

/** Dispatch fee / discount change (Kyle 2026-11-13); dispatch isn't a line item. */
type DispatchChange = {
  old_fee: number;
  old_discount: number;
  old_net: number;
  new_fee: number;
  new_discount: number;
  new_net: number;
  delta: number;
  reason: string | null;
};

function dispatchText(d: DispatchChange): string {
  const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  let t = `${money(d.old_net)} → ${money(d.new_net)}`;
  if (d.new_discount > 0.004) t += ` · −${money(d.new_discount)} discount`;
  if (d.reason) t += ` (${d.reason})`;
  return t;
}

type ChangeOrderData = {
  change_order: {
    number: string;
    status: string;
    reason: string;
    notes: string;
    net_amount_delta: number;
    created_by_name: string;
    /** Absent from servers before 2026-10-28. */
    changes?: Change[];
    additions: Addition[];
    dispatch_change?: DispatchChange | null;
  };
  invoice: {
    invoice_id: string;
    payment_url: string | null;
    invoice_number: string;
    customer_name: string;
    line_items: InvoiceItem[];
    /** Net dispatch before/after the change (absent on older servers). */
    dispatch_before?: number;
    dispatch_after?: number;
    total_before: number;
    total_after: number;
    tax_rate: number;
    balance_due: number;
  };
};

const LOGO_URL =
  'https://fzzpdojbuwgmylmadupm.supabase.co/storage/v1/object/public/public-assets/email/receipt-header-v1.png';

const DECLINE_REASONS = [
  'Price too high',
  'No longer needed',
  'Want different equipment',
  'Bad timing',
  'Other',
];

const fmt = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** A priced-under-retail addition's discount note: full price struck through
 *  → net, with the saving in green — the estimate-page/email style (Kyle
 *  2026-12-29), not a bare "− $X discount". Null when the line isn't discounted. */
function AdditionDiscount({ a }: { a: Addition }) {
  const gross = (a.quantity ?? 0) * (a.unit_price ?? 0);
  const disc = Math.max(0, Math.min(Number(a.discount_amount ?? 0), gross));
  if (!(disc > 0.005 && gross > a.total + 0.005)) return null;
  const nowUnit = a.total / Math.max(1, a.quantity ?? 1);
  const why = a.discount_reason && a.discount_reason !== 'Discount' ? ` — ${a.discount_reason}` : '';
  return (
    <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)' }}>
      {(a.quantity ?? 1) > 1 && (
        <>
          {a.quantity} × <span style={{ textDecoration: 'line-through' }}>{fmt(a.unit_price)}</span>{' '}
          <b style={{ color: 'var(--text)' }}>{fmt(nowUnit)}</b> each
        </>
      )}
      <span style={{ color: 'var(--green)', fontWeight: 700 }}>{(a.quantity ?? 1) > 1 ? ' · ' : ''}save {fmt(disc)}{why}</span>
    </span>
  );
}

export default function ChangeOrderPage() {
  const params = useParams<{ token: string }>();
  const search = useSearchParams();
  const isPreview = search.get('preview') === '1';

  const [data, setData] = useState<ChangeOrderData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState<'view' | 'approve' | 'decline' | 'changes'>('view');
  const [signatureName, setSignatureName] = useState('');
  const [declineReason, setDeclineReason] = useState(DECLINE_REASONS[0]);
  const [changeNotes, setChangeNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<{ status: string; payment_url?: string | null } | null>(null);

  const [SigCanvas, setSigCanvas] = useState<any>(null);
  const sigRef = useRef<SignatureCanvasType | null>(null);

  useEffect(() => {
    import('react-signature-canvas').then((mod) => setSigCanvas(() => mod.default));
  }, []);

  useEffect(() => {
    if (!params?.token) return;
    fetch('/api/get-change-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: params.token, preview: isPreview }),
    })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body?.error || 'Failed to load');
        setData(body);
        if (body?.invoice?.customer_name) setSignatureName(body.invoice.customer_name);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [params?.token, isPreview]);

  const submit = async (payload: Record<string, unknown>) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/submit-change-order-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: params.token, ...payload }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Submission failed');
      setOutcome({ status: body.status, payment_url: body.payment_url });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = () => {
    const canvas = sigRef.current;
    if (!signatureName.trim()) {
      setError('Please type your name before approving.');
      return;
    }
    if (!canvas || canvas.isEmpty()) {
      setError('Please sign before approving.');
      return;
    }
    const signature_base64 = canvas.toDataURL('image/png').split(',')[1];
    submit({ action: 'approve', customer_signature_name: signatureName.trim(), signature_base64 });
  };

  if (loading) {
    return (
      <div className="container">
        <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
          Loading change order…
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="container">
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <h2 style={{ marginBottom: 8 }}>Something went wrong</h2>
          <p style={{ color: 'var(--text-3)' }}>{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const co = data.change_order;
  const inv = data.invoice;
  // Once applied, a change's line already holds the new values — nothing left to show.
  const dc = co.dispatch_change ?? null;
  const changes = (co.changes ?? []).filter((c) => c.old_quantity !== c.new_quantity || Math.abs(c.old_unit_price - c.new_unit_price) > 0.004 || Math.abs(c.delta) > 0.004);
  const resolvedStatus = outcome?.status ?? co.status;
  const isResolved = ['Applied', 'Declined', 'Voided'].includes(resolvedStatus);
  const paymentUrl = outcome?.payment_url ?? inv.payment_url;
  const delta = inv.total_after - inv.total_before;

  const statusPillClass =
    resolvedStatus === 'Applied'
      ? 'status-accepted'
      : resolvedStatus === 'Declined' || resolvedStatus === 'Voided'
        ? 'status-declined'
        : 'status-sent';

  return (
    <div className="container">
      {isPreview && (
        <div
          style={{
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            background: 'rgba(139,92,246,.12)',
            border: '1px solid rgba(139,92,246,.35)',
            borderRadius: 12,
            padding: '10px 14px',
            marginBottom: 16,
          }}
        >
          <span style={{ fontSize: 18 }}>👁</span>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--violet)' }}>
              TECHNICIAN PREVIEW — READ ONLY
            </div>
            <div style={{ fontSize: 11, color: 'var(--violet)', marginTop: 2 }}>
              Responses are disabled in preview mode.
            </div>
          </div>
        </div>
      )}

      {/* Same brushed-silver hero card as the estimate page (Kyle 2026-12-12). */}
      <div className="hero">
      <div className="logo-wrap">
        <img src={LOGO_URL} alt="Shield Low Voltage" />
      </div>
      <div className="hero-rule-line" aria-hidden="true" />
      <div className="header">
        <h1>Change Order {co.number}</h1>
        <p>
          Invoice {inv.invoice_number} · {inv.customer_name}
        </p>
        <div style={{ marginTop: 8 }}>
          <span className={`status-pill ${statusPillClass}`}>{resolvedStatus}</span>
        </div>
      </div>
      </div>

      {co.reason && (
        <div className="card">
          <div className="card-title">Reason for Change</div>
          <div style={{ fontSize: 15, lineHeight: 1.5 }}>{co.reason}</div>
        </div>
      )}

      <div className="card">
        <div className="card-title">What&apos;s Changing</div>
        {changes.filter((c) => c.delta >= -0.004).map((c, i) => (
          <div className="info-row" key={`chg-${i}`}>
            <span>
              {c.description}
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)' }}>{changeText(c)}</span>
            </span>
            <span style={{ color: c.delta >= 0 ? 'var(--green)' : 'var(--red)', fontWeight: 600 }}>
              {c.delta >= 0 ? '+' : '−'}{fmt(Math.abs(c.delta))}
            </span>
          </div>
        ))}
        {dc && dc.delta >= -0.004 && (
          <div className="info-row">
            <span>
              Dispatch &mdash; Trip &amp; service call
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)' }}>{dispatchText(dc)}</span>
            </span>
            <span style={{ color: 'var(--green)', fontWeight: 600 }}>+{fmt(Math.abs(dc.delta))}</span>
          </div>
        )}
        {co.additions.map((a, i) => {
          // Priced under retail: show the full price struck through with the
          // net beneath and the saving in green — the same style as the
          // estimate page / email (Kyle 2026-12-29), not a bare "− $X discount".
          const gross = (a.quantity ?? 0) * (a.unit_price ?? 0);
          const disc = Math.max(0, Math.min(Number(a.discount_amount ?? 0), gross));
          const discounted = disc > 0.005 && gross > a.total + 0.005;
          const nowUnit = a.total / Math.max(1, a.quantity);
          const why = a.discount_reason && a.discount_reason !== 'Discount' ? ` — ${a.discount_reason}` : '';
          // A credit (removing an existing line) reads as a removal: orange,
          // with a "−", like the email (Kyle 2026-12-29).
          const credit = (a.total ?? 0) < 0;
          const lineColor = credit ? 'var(--orange)' : 'var(--green)';
          return (
            <div className="info-row" key={`add-${i}`}>
              <span style={{ color: lineColor }}>
                {credit ? '−' : '+'} {a.quantity} × {a.description}
                {!credit && (a.quantity ?? 1) > 1 && (
                  <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                    {a.quantity} ×{' '}
                    {discounted ? (
                      <>
                        <span style={{ textDecoration: 'line-through' }}>{fmt(a.unit_price)}</span>{' '}
                        <b style={{ color: 'var(--text)' }}>{fmt(nowUnit)}</b>
                      </>
                    ) : (
                      fmt(a.unit_price)
                    )}{' '}each
                  </span>
                )}
                {discounted && <span className="equipment-discount" style={{ display: 'block' }}>Save {fmt(disc)}{why}</span>}
              </span>
              <span className="equipment-price" style={{ color: lineColor }}>
                {discounted && (
                  <div style={{ fontSize: 12, fontWeight: 400, color: 'var(--text-3)', textDecoration: 'line-through' }}>{fmt(gross)}</div>
                )}
                <div style={{ fontWeight: 600 }}>{fmt(a.total)}</div>
              </span>
            </div>
          );
        })}
        {/* A change that lowers the price (6 → 5) reads as a removal (Kyle 2026-11-13). */}
        {changes.filter((c) => c.delta < -0.004).map((c, i) => (
          <div className="info-row" key={`red-${i}`}>
            <span style={{ color: 'var(--red)' }}>
              − {c.description}
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)' }}>{changeText(c)}</span>
            </span>
            <span style={{ color: 'var(--red)', fontWeight: 600 }}>−{fmt(Math.abs(c.delta))}</span>
          </div>
        ))}
        {dc && dc.delta < -0.004 && (
          <div className="info-row">
            <span style={{ color: 'var(--red)' }}>
              − Dispatch &mdash; Trip &amp; service call
              <span style={{ display: 'block', fontSize: 12, color: 'var(--text-3)' }}>{dispatchText(dc)}</span>
            </span>
            <span style={{ color: 'var(--red)', fontWeight: 600 }}>−{fmt(Math.abs(dc.delta))}</span>
          </div>
        )}
        {inv.line_items
          .filter((li) => li.removed)
          .map((li, i) => (
            <div className="info-row" key={`rem-${i}`}>
              <span style={{ color: 'var(--red)', textDecoration: 'line-through' }}>
                − {li.quantity} × {li.description}
              </span>
              <span style={{ color: 'var(--red)', fontWeight: 600 }}>−{fmt(li.total)}</span>
            </div>
          ))}
        {co.additions.length === 0 && changes.length === 0 && !dc && !inv.line_items.some((li) => li.removed) && (
          <div style={{ color: 'var(--text-3)', padding: '8px 0' }}>No line-item changes.</div>
        )}
      </div>

      <div className="card">
        <div className="card-title">Your Invoice After This Change</div>
        {inv.line_items
          .filter((li) => !li.is_recurring && !li.changing)
          .map((li, i) => (
            <div className="info-row" key={`cur-${i}`}>
              <span
                style={
                  li.removed
                    ? { color: 'var(--text-dim)', textDecoration: 'line-through' }
                    : undefined
                }
              >
                {li.quantity} × {li.description}
              </span>
              <span
                className="info-value"
                style={
                  li.removed
                    ? { color: 'var(--text-dim)', textDecoration: 'line-through', fontWeight: 400 }
                    : undefined
                }
              >
                {fmt(li.total)}
              </span>
            </div>
          ))}
        {changes.map((c, i) => (
          <div className="info-row" key={`chgd-${i}`}>
            <span>
              {c.new_quantity} × {c.description} <span style={{ fontSize: 11, color: 'var(--text-3)' }}>(changed)</span>
            </span>
            <span className="info-value">{fmt(c.new_total)}</span>
          </div>
        ))}
        {(inv.dispatch_after ?? 0) > 0.004 && (
          <div className="info-row">
            <span>
              Dispatch &mdash; Trip &amp; service call
              {dc && <span style={{ fontSize: 11, color: 'var(--text-3)' }}> (changed)</span>}
            </span>
            <span className="info-value">{fmt(inv.dispatch_after ?? 0)}</span>
          </div>
        )}
        {co.additions.map((a, i) => (
          <div className="info-row" key={`new-${i}`}>
            <span style={{ color: 'var(--green)' }}>
              {a.quantity} × {a.description} <span style={{ fontSize: 11 }}>(new)</span>
              <AdditionDiscount a={a} />
            </span>
            <span className="info-value" style={{ color: 'var(--green)' }}>
              {fmt(a.total)}
            </span>
          </div>
        ))}

        <div className="info-row" style={{ marginTop: 8 }}>
          <span className="info-label">Current Total</span>
          <span className="info-value" style={{ textDecoration: 'line-through', color: 'var(--text-3)' }}>
            {fmt(inv.total_before)}
          </span>
        </div>
        <div className="info-row">
          <span className="info-label" style={{ fontWeight: 700, color: 'var(--text)' }}>
            New Total
          </span>
          <span className="info-value" style={{ fontSize: 18, fontWeight: 700 }}>
            {fmt(inv.total_after)}
          </span>
        </div>
        <div className="info-row">
          <span className="info-label">Change</span>
          <span
            className="info-value"
            style={{ color: delta >= 0 ? 'var(--orange)' : 'var(--green)', fontWeight: 700 }}
          >
            {delta >= 0 ? '+' : '−'}
            {fmt(Math.abs(delta))}
          </span>
        </div>
      </div>

      {isResolved ? (
        <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>
            {resolvedStatus === 'Applied' ? '✅' : '❌'}
          </div>
          <h2 style={{ marginBottom: 8 }}>
            {resolvedStatus === 'Applied' ? 'Change Order Approved' : `Change Order ${resolvedStatus}`}
          </h2>
          <p style={{ color: 'var(--text-3)', marginBottom: 0 }}>
            {resolvedStatus === 'Applied'
              ? 'Your invoice has been updated with the approved changes.'
              : 'No changes were made to your invoice.'}
          </p>
          {resolvedStatus === 'Applied' && paymentUrl && (
            <a
              href={paymentUrl}
              className="btn btn-primary"
              style={{ display: 'block', marginTop: 20, textDecoration: 'none' }}
            >
              Pay Now
            </a>
          )}
        </div>
      ) : outcome ? (
        <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>📨</div>
          <h2 style={{ marginBottom: 8 }}>Request Sent</h2>
          <p style={{ color: 'var(--text-3)', marginBottom: 0 }}>
            We received your requested changes and will follow up with an updated change order.
          </p>
        </div>
      ) : isPreview ? null : (
        <>
          {mode === 'view' && (
            <div className="card">
              <button className="btn btn-primary" onClick={() => setMode('approve')}>
                Approve These Changes
              </button>
              <div className="btn-row">
                <button className="btn btn-danger" onClick={() => setMode('decline')}>
                  Decline
                </button>
                <button className="btn btn-secondary" onClick={() => setMode('changes')}>
                  Request Changes
                </button>
              </div>
            </div>
          )}

          {mode === 'approve' && (
            <div className="card">
              <div className="card-title">Approve &amp; Sign</div>
              <input
                type="text"
                value={signatureName}
                onChange={(e) => setSignatureName(e.target.value)}
                placeholder="Type your full name"
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  background: 'var(--input-bg)',
                  color: 'var(--text)',
                  fontSize: 15,
                  marginBottom: 12,
                }}
              />
              <div className="signature-wrap">
                {SigCanvas ? (
                  <SigCanvas
                    ref={sigRef}
                    penColor="#000"
                    canvasProps={{ className: 'signature-pad' }}
                  />
                ) : (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>
                    Loading signature pad…
                  </div>
                )}
              </div>
              <div className="signature-hint">Sign on the line with your finger, stylus or mouse</div>
              <button
                className="btn btn-secondary"
                style={{ marginBottom: 10 }}
                onClick={() => sigRef.current?.clear()}
              >
                Clear Signature
              </button>
              <button className="btn btn-primary" disabled={submitting} onClick={handleApprove}>
                {submitting ? 'Submitting…' : `Approve — New Total ${fmt(inv.total_after)}`}
              </button>
              <button
                className="btn btn-secondary"
                style={{ marginTop: 10 }}
                onClick={() => setMode('view')}
              >
                Back
              </button>
            </div>
          )}

          {mode === 'decline' && (
            <div className="card">
              <div className="card-title">Decline Change Order</div>
              <select
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  background: 'var(--input-bg)',
                  color: 'var(--text)',
                  fontSize: 15,
                  marginBottom: 12,
                }}
              >
                {DECLINE_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button
                className="btn btn-danger"
                disabled={submitting}
                onClick={() => submit({ action: 'decline', decline_reason: declineReason })}
              >
                {submitting ? 'Submitting…' : 'Confirm Decline'}
              </button>
              <button
                className="btn btn-secondary"
                style={{ marginTop: 10 }}
                onClick={() => setMode('view')}
              >
                Back
              </button>
            </div>
          )}

          {mode === 'changes' && (
            <div className="card">
              <div className="card-title">Request Changes</div>
              <textarea
                value={changeNotes}
                onChange={(e) => setChangeNotes(e.target.value)}
                placeholder="Tell us what you'd like adjusted…"
                rows={4}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border-strong)',
                  background: 'var(--input-bg)',
                  color: 'var(--text)',
                  fontSize: 15,
                  marginBottom: 12,
                  resize: 'vertical',
                }}
              />
              <button
                className="btn btn-primary"
                disabled={submitting || !changeNotes.trim()}
                onClick={() => submit({ action: 'request_changes', change_request_notes: changeNotes.trim() })}
              >
                {submitting ? 'Submitting…' : 'Send Request'}
              </button>
              <button
                className="btn btn-secondary"
                style={{ marginTop: 10 }}
                onClick={() => setMode('view')}
              >
                Back
              </button>
            </div>
          )}

          {error && (
            <div
              className="card"
              style={{ borderColor: 'rgba(239,68,68,.4)', color: 'var(--red)', fontSize: 14 }}
            >
              {error}
            </div>
          )}
        </>
      )}

      <p style={{ textAlign: 'center', color: 'var(--text-dim)', fontSize: 12, marginTop: 24 }}>
        Questions? Reply to the email this link came from and we&apos;ll get right back to you.
      </p>
    </div>
  );
}
