'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import type SignatureCanvasType from 'react-signature-canvas';
import { LineIcon } from '../lineIcon';
import { normId, upgradeInfo, type UpgradeInfo } from '../upgrades';

// A Multi-Pay plan as get-estimate prices it. Deposit + balance plans
// (after_deposit) keep the normal deposit due today and split only the
// remaining balance; the financing % applies to the balance.
type MultiPayPlan = {
  months: number;
  monthly_amount: number;
  finance_pct?: number;
  finance_charge?: number;
  after_deposit?: boolean;
  deposit_amount?: number;
  financed_balance?: number;
};

type LineItem = {
  /** Line id — upgrade sections name the base lines they replace by id. */
  id?: string | null;
  name: string;
  quantity: number;
  unit_price: number;
  total?: number;
  discount_amount?: number;
  discount_reason?: string | null;
  tier_index?: number;
  section_name?: string | null;
  unit_type?: string | null;
  is_recurring?: boolean | null;
  category?: string | null;
  part_number?: string | null;
  primary_image_url?: string | null;
  gallery_image_urls?: string[];
  manufacturer?: string | null;
  model_number?: string | null;
  short_description?: string | null;
  features?: string[] | null;
  warranty_months?: number | null;
  warranty_description?: string | null;
  store_url?: string | null;
};

type Tier = {
  index: number;
  label: string;
  is_recommended: boolean;
  is_premium?: boolean;
  is_accepted: boolean;
  line_items: LineItem[];
  equipment_total: number;
  labor_total: number;
  labor_hours?: number | null;
  labor_rate?: number | null;
  /** Regular rate before an hourly discount — shown struck through. */
  labor_regular_rate?: number | null;
  labor_tech_count?: number | null;
  labor_is_flat?: boolean | null;
  dispatch_fee?: number;
  dispatch_discount?: number;
  dispatch_itemized?: boolean;
  subtotal: number;
  discount?: number;
  discount_reason?: string;
  tax_rate: number;
  tax_amount: number;
  total: number;
  deposit_percent: number;
  deposit_amount: number;
  monthly_total?: number;
  monthly_original?: number;
  multi_pay?: MultiPayPlan[];
};

type EstimateLink = {
  id: string;
  token: string;
  status: string;
  job_id: string;
  estimate_number?: string | null;
  issued_at?: string | null;
  expires_at?: string | null;
  opened_at?: string | null;
  sync_version?: number;
  deposit_required?: boolean;
  deposit_amount?: number | null;
  deposit_percent?: number | null;
  deposit_paid?: boolean;
  deposit_invoice_id?: string | null;
  customer_email?: string | null;
  subtotal?: number | null;
  tax_rate?: number | null;
  tax_amount?: number | null;
  labor_total?: number | null;
  equipment_total?: number | null;
  dispatch_fee?: number | null;
  dispatch_discount?: number | null;
  dispatch_itemized?: boolean | null;
  total_amount?: number | null;
};

type Job = {
  id: string;
  customer_id?: string | null;
  customer_name: string;
  address?: string | null;
  job_type?: string | null;
  platform?: string | null;
  originating_company?: string | null;
  estimate_notes?: string | null;
  estimated_labor_hours?: number | null;
  estimated_labor_cost?: number | null;
  estimated_labor_rate?: number | null;
  estimated_labor_tech_count?: number | null;
  estimated_labor_is_flat?: boolean | null;
  tax_rate?: number | null;
  estimate_discount_amount?: number | null;
  estimate_discount_percent?: number | null;
  estimate_discount_reason?: string | null;
  estimated_monthly_recurring?: number | null;
  mmr_discount_amount?: number | null;
  mmr_discount_reason?: string | null;
};

type LaborInfo = {
  total: number;
  hours?: number | null;
  rate?: number | null;
  regular_rate?: number | null;
  tech_count?: number | null;
  is_flat?: boolean | null;
};

type EstimateResponse = {
  estimate: EstimateLink;
  job: Job;
  /** Shared (non-tiered) labor with the crew math, from the edge function. */
  labor?: LaborInfo | null;
  line_items?: LineItem[] | null;
  /** Documents that go with this estimate (camera coverage plan, assessment). */
  documents?: { token: string; title: string; kind: string; summary: string }[] | null;
  estimate_sections?: { name: string; isReference?: boolean; customerAddable?: boolean; replacesItemIds?: string[] | null; description?: string | null }[] | null;
  logo_url?: string | null;
  expired?: boolean;
  is_tiered?: boolean;
  tiers?: Tier[] | null;
  recommended_tier_index?: number;
  accepted_tier_index?: number;
  tier_labels?: string[];
  dispatch_fee?: number | null;
  dispatch_discount?: number | null;
  dispatch_itemized?: boolean | null;
  multi_pay_offered?: boolean;
  multi_pay?: MultiPayPlan[];
  multi_pay_config?: {
    offered: boolean;
    mins: { m3: number; m6: number; m12: number };
    pcts: { p3: number; p6: number; p12: number };
    after_deposit?: boolean;
    /** Both ways to pay are offered: deposit + finance the rest, or finance it all. */
    both_ways?: boolean;
    prefers_after_deposit?: boolean;
  };
};

/** Supabase public-storage images through the resize endpoint: item photos were
 *  full-size PNGs (up to ~1 MB each) shown as thumbnails (Kyle 2026-11-20). The
 *  browser gets WebP when it supports it. Non-Supabase URLs pass through. */
function sizedImage(url: string, width: number): string {
  const marker = '/storage/v1/object/public/';
  if (!url || !url.includes(marker)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return url.replace(marker, '/storage/v1/render/image/public/') + `${sep}width=${width}&resize=contain&quality=75`;
}

/** Thumbnail that falls back to the original if the resize endpoint fails. */
function ItemImage({ src, alt, onOpen }: { src: string; alt: string; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <img
      src={failed ? src : sizedImage(src, 200)}
      alt={alt}
      className="equipment-img"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      onClick={onOpen}
      style={{ cursor: 'zoom-in' }}
    />
  );
}

const DEFAULT_LOGO_URL =
  'https://fzzpdojbuwgmylmadupm.supabase.co/storage/v1/object/public/public-assets/email/receipt-header-v1.png';
const PAYMENT_PAGE_URL =
  process.env.NEXT_PUBLIC_PAYMENT_PAGE_URL || 'https://shield-payment-page.vercel.app';

const DECLINE_REASONS = [
  'Price too high',
  'Going with another vendor',
  'No longer needed',
  'Bad timing',
  'Other',
];

function resolveLogoUrl(raw?: string | null): string {
  const val = (raw ?? '').trim();
  if (!val) return DEFAULT_LOGO_URL;
  if (/^https?:\/\//i.test(val)) return val;
  const path = val.replace(/^\/+/, '').replace(/^public-assets\//, '');
  return `https://fzzpdojbuwgmylmadupm.supabase.co/storage/v1/object/public/public-assets/${path}`;
}

function normalizeTaxRatePct(raw: number | null | undefined): number {
  const n = Number(raw ?? 0);
  if (!isFinite(n) || n <= 0) return 0;
  return n > 1 ? n : n * 100;
}

function Currency({ amount }: { amount: number }) {
  const formatted = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount ?? 0);
  const dot = formatted.indexOf('.');
  if (dot === -1) return <>{formatted}</>;
  return (
    <>
      {formatted.slice(0, dot)}
      <span style={{ fontSize: '0.65em', opacity: 0.72 }}>{formatted.slice(dot)}</span>
    </>
  );
}

// Add-on titles: the card and its tag already say "optional", so the prefix
// techs put on the section name ("Optional: …", "Reference — …") is dropped
// for display only (Kyle 2026-12-14). The stored name is unchanged.
function addonTitle(name: string): string {
  const t = name.replace(/^(optional|reference|only if needed)\s*[—–:-]\s*/i, '').trim();
  return t || name;
}

export default function EstimatePage() {
  const { token } = useParams<{ token: string }>();
  const searchParams = useSearchParams();
  const isPreview = searchParams.get('preview') === '1';
  const [data, setData] = useState<EstimateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'accept' | 'decline' | 'request'>('view');
  const [submitting, setSubmitting] = useState(false);
  const [signatureName, setSignatureName] = useState('');
  const [multiPayMonths, setMultiPayMonths] = useState(0);
  // Which way the chosen plan is paid: deposit today and finance the rest
  // (true), or finance the whole amount (false).
  const [multiPayAfterDeposit, setMultiPayAfterDeposit] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [declineNotes, setDeclineNotes] = useState('');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [logoSrc, setLogoSrc] = useState<string>(DEFAULT_LOGO_URL);
  const [logoFailed, setLogoFailed] = useState(false);
  const [selectedTierIndex, setSelectedTierIndex] = useState<number>(0);
  // Optional (reference) sections the customer has added into their total.
  const [addedSections, setAddedSections] = useState<string[]>([]);

  const [SigCanvas, setSigCanvas] = useState<any>(null);
  useEffect(() => {
    let mounted = true;
    import('react-signature-canvas').then((mod) => {
      if (mounted) setSigCanvas(() => mod.default);
    });
    return () => { mounted = false; };
  }, []);

  const sigRef = useRef<SignatureCanvasType | null>(null);

  useEffect(() => {
    if (!token) return;
    fetch('/api/get-estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, preview: isPreview }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res.error) setError(res.error);
        // Expired/superseded links come back as a slim payload with no job —
        // rendering it crashed the page (data.job.* in the totals memo).
        else if (res.expired || !res.job) setError('This estimate has expired. Please contact us for an updated one.');
        else {
          setData(res);
          const resolved = resolveLogoUrl(res?.logo_url);
          setLogoSrc(resolved);
          setLogoFailed(false);
          // Default to recommended tier, or accepted tier if already accepted
          if (res.is_tiered) {
            const accepted = res.accepted_tier_index ?? -1;
            const recommended = res.recommended_tier_index ?? 0;
            setSelectedTierIndex(accepted >= 0 ? accepted : recommended);
          }
        }
      })
      .catch(() => setError('Failed to load estimate.'))
      .finally(() => setLoading(false));
  }, [token]);

  const fmt = (n: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n ?? 0);

  // Labor lines never show a unit price — the customer would read it as our
  // hourly rate (Kyle 2026-11-19). Hourly labor reads "Est. 6 hrs", other
  // labor (per-camera install) reads "Qty 7". Mirrors the app's PDF
  // (EstimatePDFContent.laborQuantityText). Billing stays hourly T&M.
  const laborQuantityText = (item: LineItem): string | null => {
    const unit = (item.unit_type ?? '').trim().toLowerCase();
    const hourlyUnit = ['hr', 'hrs', 'hour', 'hours'].includes(unit);
    const isLabor = (item.category ?? '').trim().toLowerCase() === 'labor' || hourlyUnit;
    if (!isLabor) return null;
    // A line billed as one lump (quantity 1) can state its hours in the name,
    // "… (est. 6.75 hrs)". Show those hours, not "Est. 1 hr" (Kyle 2026-12-15).
    const stated = (item.name ?? '').match(/\(est\.\s*([\d.]+)\s*(?:hrs?|hours?)\)/i);
    if (stated && Number(stated[1]) > 0) { const h = Number(stated[1]); return `Est. ${h} ${h === 1 ? 'hr' : 'hrs'}`; }
    const qty = Math.round(Number(item.quantity ?? 0) * 100) / 100;
    if (hourlyUnit || /\b(hours?|hrs?)\b/i.test(item.name ?? '')) return `Est. ${qty} ${qty === 1 ? 'hr' : 'hrs'}`;
    return `Qty ${qty}`;
  };

  /** Same tag the estimate email shows: EQUIPMENT / LABOR / MONTHLY. */
  const itemKind = (item: LineItem): 'equipment' | 'labor' | 'monthly' => {
    if (item.is_recurring) return 'monthly';
    if (laborQuantityText(item) !== null) return 'labor';
    if (/\b(labor|installation|install labor|dispatch|programming|clean ?up)\b/i.test(item.name ?? '') && !item.part_number) return 'labor';
    return 'equipment';
  };

  const renderEquipmentRow = (item: LineItem, i: number, replacedBy?: string) => {
    const grossTotal = (item.quantity ?? 0) * (item.unit_price ?? 0);
    const itemDiscount = Math.max(0, Math.min(Number(item.discount_amount ?? 0), grossTotal));
    const lineTotal = item.total ?? (grossTotal - itemDiscount);
    const gallery = (item.gallery_image_urls ?? []).filter(Boolean);
    return (
      // A base line swapped out by an added upgrade stays visible, dimmed and
      // struck through, so the customer sees what the upgrade replaced.
      <div key={i} style={replacedBy ? { opacity: 0.5 } : undefined}>
              {replacedBy && (
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--green)', margin: '8px 0 -4px' }}>
                  ⇄ Replaced by {replacedBy}
                </div>
              )}
              <div className="equipment-item">
                {item.primary_image_url ? (
                  <ItemImage
                    src={item.primary_image_url}
                    alt={item.name}
                    onOpen={() => setLightboxImage(item.primary_image_url!)}
                  />
                ) : (
                  <LineIcon item={item} />
                )}
                <div className="equipment-details">
                  <div className="equipment-name">
                    <span className={`item-tag item-tag-${itemKind(item)}`}>{itemKind(item).toUpperCase()}</span>
                    {item.name}
                  </div>
                  {(item.manufacturer || item.model_number) && (
                    <div className="equipment-meta">
                      {[item.manufacturer, item.model_number].filter(Boolean).join(' · ')}
                      {item.warranty_months ? ` · ${item.warranty_months}mo warranty` : ''}
                    </div>
                  )}
                  {item.short_description && (
                    <div className="equipment-desc">{item.short_description}</div>
                  )}
                  {item.store_url && (
                    <a
                      href={item.store_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        marginTop: 6,
                        fontSize: 12,
                        fontWeight: 600,
                        color: 'var(--blue)',
                        textDecoration: 'none',
                        border: '1px solid rgba(59,130,246,0.35)',
                        borderRadius: 20,
                        padding: '4px 11px',
                      }}
                    >
                      View in our store ↗
                    </a>
                  )}
                  {item.features && item.features.length > 0 && (
                    <ul className="equipment-features">
                      {item.features.slice(0, 5).map((f, idx) => (
                        <li key={idx}>
                          <span className="feature-check">✓</span>
                          {f}
                        </li>
                      ))}
                    </ul>
                  )}
                  {gallery.length > 0 && (
                    <div className="gallery-strip">
                      {gallery.slice(0, 6).map((url, idx) => (
                        <img
                          key={idx}
                          src={sizedImage(url, 160)}
                          alt={`${item.name} ${idx + 1}`}
                          className="gallery-thumb"
                          loading="lazy"
                          decoding="async"
                          onClick={() => setLightboxImage(url)}
                        />
                      ))}
                    </div>
                  )}
                  <div className="equipment-qty" style={{ marginTop: 6 }}>
                    {laborQuantityText(item) ?? (
                      <>
                        Qty {item.quantity} × {fmt(item.unit_price)}
                        {item.is_recurring
                          ? '/mo'
                          : item.unit_type && item.unit_type !== 'Each'
                          ? `/${item.unit_type}`
                          : ''}
                      </>
                    )}
                  </div>
                  {item.is_recurring && (
                    <div
                      style={{
                        display: 'inline-block',
                        fontSize: 10,
                        fontWeight: 700,
                        color: 'var(--blue)',
                        background: 'rgba(59,130,246,0.15)',
                        padding: '3px 8px',
                        borderRadius: 20,
                        marginTop: 6,
                      }}
                    >
                      ↻ MONTHLY SERVICE
                    </div>
                  )}
                </div>
                <div className="equipment-price" style={replacedBy ? { textDecoration: 'line-through' } : undefined}>
                  {itemDiscount > 0.005 && (
                    <div style={{ fontSize: 12, color: 'var(--text-3)', textDecoration: 'line-through' }}>
                      {fmt(grossTotal)}
                    </div>
                  )}
                  <Currency amount={lineTotal} />
                  {item.is_recurring && (
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>/mo</span>
                  )}
                  {itemDiscount > 0.005 && (
                    <div className="equipment-discount">
                      −{fmt(itemDiscount)}{item.discount_reason ? ` ${item.discount_reason}` : ''}
                    </div>
                  )}
                </div>
              </div>
      </div>
    );
  };


  const isTiered = Boolean(data?.is_tiered && data?.tiers?.length);
  const tiers: Tier[] = isTiered ? (data!.tiers ?? []) : [];
  // Tiers are keyed by slot index, not position: a two-option estimate can
  // ship slots [0, 2] when the middle tier was removed.
  const activeTier: Tier | null = isTiered
    ? (tiers.find((t) => t.index === selectedTierIndex) ?? tiers[0] ?? null)
    : null;

  const lineItems: LineItem[] = useMemo(() => {
    if (isTiered && activeTier) return activeTier.line_items ?? [];
    return Array.isArray(data?.line_items) ? data!.line_items! : [];
  }, [data, isTiered, activeTier]);

  // Estimate sections (Alarm / Lighting / Audio…): group the equipment list
  // with per-section subtotals; reference sections show pricing but are
  // excluded from the totals (excluded server-side too) — unless the customer
  // adds them back in below.
  const lineAmount = (li: LineItem) =>
    li.total ?? Math.max(0, (li.quantity ?? 0) * (li.unit_price ?? 0) - Number(li.discount_amount ?? 0));

  const refSectionNames = useMemo(
    () => new Set((data?.estimate_sections ?? []).filter((s) => s.isReference).map((s) => s.name)),
    [data]
  );
  const addableSectionNames = useMemo(
    () =>
      new Set(
        (data?.estimate_sections ?? [])
          .filter((s) => s.isReference && s.customerAddable !== false)
          .map((s) => s.name)
      ),
    [data]
  );
  const addedSet = useMemo(
    () => new Set(addedSections.filter((n) => addableSectionNames.has(n))),
    [addedSections, addableSectionNames]
  );
  const toggleSection = (name: string) =>
    setAddedSections((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
    );

  // Upgrade sections: optional sections that REPLACE base lines
  // (replacesItemIds) are priced at their net change over the lines shown.
  const upgrades = useMemo(() => {
    const sections = data?.estimate_sections ?? [];
    const map = new Map<string, UpgradeInfo<LineItem>>();
    for (const s of sections) {
      if (s.isReference) map.set(s.name, upgradeInfo(s, lineItems, sections));
    }
    return map;
  }, [data, lineItems]);
  // Base line id → the added upgrade that replaces it (first one wins).
  const replacedByAdded = useMemo(() => {
    const m = new Map<string, string>();
    for (const name of Array.from(addedSet)) {
      for (const li of upgrades.get(name)?.replaced ?? []) {
        const id = normId(li.id);
        if (!m.has(id)) m.set(id, name);
      }
    }
    return m;
  }, [addedSet, upgrades]);
  const replacedBy = (li: LineItem) => (li.id ? replacedByAdded.get(normId(li.id)) : undefined);

  // Items that count toward the customer's total: everything outside reference
  // sections, plus reference sections they've added, minus base lines an added
  // upgrade replaces.
  const countedItems = useMemo(
    () =>
      lineItems.filter((li) => {
        const sec = li.section_name ?? '';
        if (li.id && replacedByAdded.has(normId(li.id))) return false;
        return !refSectionNames.has(sec) || addedSet.has(sec);
      }),
    [lineItems, refSectionNames, addedSet, replacedByAdded]
  );
  // What the added sections change on the server-computed base: their lines,
  // less the base lines they replace (can be negative for a downgrade).
  const addedSums = useMemo(() => {
    let oneTime = 0;
    let monthly = 0;
    for (const li of lineItems) {
      const sign = addedSet.has(li.section_name ?? '') ? 1
        : li.id && replacedByAdded.has(normId(li.id)) ? -1
        : 0;
      if (!sign) continue;
      if (li.is_recurring) monthly += sign * lineAmount(li);
      else oneTime += sign * lineAmount(li);
    }
    return { oneTime, monthly };
  }, [lineItems, addedSet, replacedByAdded]);

  type SectionHeaderInfo = {
    name: string;
    isReference: boolean;
    addable: boolean;
    added: boolean;
    subtotal: number;
  };
  const displayItems = useMemo<{ item: LineItem; header?: SectionHeaderInfo }[]>(() => {
    const sections = data?.estimate_sections ?? [];
    if (!sections.length || !lineItems.some((li) => li.section_name)) {
      return lineItems.map((item) => ({ item }));
    }
    const result: { item: LineItem; header?: SectionHeaderInfo }[] = [];
    const emit = (name: string, isReference: boolean, items: LineItem[]) => {
      if (!items.length) return;
      const subtotal = items.filter((li) => !li.is_recurring && !replacedBy(li)).reduce((s, li) => s + lineAmount(li), 0);
      const header: SectionHeaderInfo = {
        name,
        isReference,
        addable: isReference && addableSectionNames.has(name),
        added: isReference && addedSet.has(name),
        subtotal,
      };
      items.forEach((item, idx) => {
        result.push(idx === 0 ? { item, header } : { item });
      });
    };
    for (const s of sections) {
      // Reference sections render in their own Add-Ons card below the totals.
      if (s.isReference) continue;
      emit(s.name, false, lineItems.filter((li) => (li.section_name ?? '') === s.name));
    }
    emit('General', false, lineItems.filter(
      (li) => !li.section_name || !sections.some((s) => s.name === li.section_name)
    ));
    return result;
  }, [lineItems, data, addableSectionNames, addedSet, replacedByAdded]);

  // Reference sections: their own browse-and-add card under the Pricing card.
  const referenceBlocks = useMemo(
    () =>
      (data?.estimate_sections ?? [])
        .filter((s) => s.isReference)
        .map((s) => {
          const items = lineItems.filter((li) => (li.section_name ?? '') === s.name);
          const subtotal = items.filter((li) => !li.is_recurring).reduce((sum, li) => sum + lineAmount(li), 0);
          return { section: s, items, subtotal };
        })
        .filter((b) => b.items.length > 0),
    [data, lineItems]
  );

  const displayTaxRatePct = useMemo(
    () => normalizeTaxRatePct(data?.job?.tax_rate ?? data?.estimate?.tax_rate ?? 0),
    [data]
  );

  // The monthly charge is almost always alarm monitoring (23 of 26 estimates
  // with RMR on 2026-10-12), so name it that when the estimate has alarm gear.
  // Line-item categories are missing from link snapshots, so match on names
  // and section names. Anything else keeps the generic label.
  const monthlyLabel = useMemo(() => {
    const alarm = /alarm|monitoring|qolsys|\biq (pro|panel|remote)\b|powerg|security panel/i;
    return lineItems.some((li) => alarm.test(`${li.name ?? ''} ${li.section_name ?? ''}`))
      ? 'Alarm Monitoring'
      : 'Monthly Service';
  }, [lineItems]);

  const totals = useMemo(() => {
    if (!data)
      return { equipment: 0, labor: 0, laborHours: null, laborRate: null, laborRegularRate: null, laborTechs: 1, laborIsFlat: false, dispatch: 0, dispatchGross: 0, dispatchDiscount: 0, dispatchItemized: true, subtotal: 0, discount: 0, discountReason: '', tax: 0, total: 0, monthly: 0, monthlyOriginal: 0, lineDiscounts: 0 };

    if (isTiered && activeTier) {
      // Server tier totals already exclude reference sections. When the
      // customer adds one, rebuild the money column on top of the tier base
      // with the same formula the server uses (subtotal → discount → tax).
      const lineDiscounts = countedItems
        .filter((li) => li.is_recurring !== true)
        .reduce((s, li) => s + Math.max(0, Math.min(Number(li.discount_amount ?? 0), (li.quantity ?? 0) * (li.unit_price ?? 0))), 0);
      // Scope untouched → the server's tier numbers. (Checked on the set, not
      // the sums: an upgrade can net to zero or below.)
      if (addedSet.size === 0) {
        return {
          equipment: activeTier.equipment_total,
          labor: activeTier.labor_total,
          laborHours: activeTier.labor_hours ?? null,
          laborRate: activeTier.labor_rate ?? null,
          laborRegularRate: activeTier.labor_regular_rate ?? null,
          laborTechs: Math.max(1, Number(activeTier.labor_tech_count ?? 1)),
          laborIsFlat: activeTier.labor_is_flat === true,
          dispatch: Math.max(0, (activeTier.dispatch_fee ?? data.dispatch_fee ?? 0) - (activeTier.dispatch_discount ?? data.dispatch_discount ?? 0)),
          dispatchGross: activeTier.dispatch_fee ?? data.dispatch_fee ?? 0,
          dispatchDiscount: Math.min(activeTier.dispatch_discount ?? data.dispatch_discount ?? 0, activeTier.dispatch_fee ?? data.dispatch_fee ?? 0),
          dispatchItemized: activeTier.dispatch_itemized ?? data.dispatch_itemized ?? true,
          // Pre-discount subtotal so the Subtotal → Discount → Tax → Total column reconciles.
          subtotal: activeTier.subtotal,
          discount: activeTier.discount ?? 0,
          discountReason: activeTier.discount_reason ?? '',
          tax: activeTier.tax_amount,
          total: activeTier.total,
          monthly: activeTier.monthly_total ?? 0,
          monthlyOriginal: activeTier.monthly_original ?? 0,
          lineDiscounts,
        };
      }
      const subtotal = activeTier.subtotal + addedSums.oneTime;
      const discountPct = Number(data.job.estimate_discount_percent ?? 0);
      const discountAmt = Number(data.job.estimate_discount_amount ?? 0);
      const rawDiscount = discountPct > 0 ? subtotal * (discountPct / 100) : discountAmt;
      const discount = Math.max(0, Math.min(rawDiscount, subtotal));
      const taxRatePct = normalizeTaxRatePct(activeTier.tax_rate);
      const tax = (subtotal - discount) * (taxRatePct / 100);
      return {
        equipment: activeTier.equipment_total + addedSums.oneTime,
        labor: activeTier.labor_total,
        laborHours: activeTier.labor_hours ?? null,
        laborRate: activeTier.labor_rate ?? null,
        laborRegularRate: activeTier.labor_regular_rate ?? null,
        laborTechs: Math.max(1, Number(activeTier.labor_tech_count ?? 1)),
        laborIsFlat: activeTier.labor_is_flat === true,
        dispatch: Math.max(0, (activeTier.dispatch_fee ?? data.dispatch_fee ?? 0) - (activeTier.dispatch_discount ?? data.dispatch_discount ?? 0)),
        dispatchGross: activeTier.dispatch_fee ?? data.dispatch_fee ?? 0,
        dispatchDiscount: Math.min(activeTier.dispatch_discount ?? data.dispatch_discount ?? 0, activeTier.dispatch_fee ?? data.dispatch_fee ?? 0),
        dispatchItemized: activeTier.dispatch_itemized ?? data.dispatch_itemized ?? true,
        subtotal,
        discount,
        discountReason: activeTier.discount_reason ?? '',
        tax,
        total: subtotal - discount + tax,
        monthly: (activeTier.monthly_total ?? 0) + addedSums.monthly,
        monthlyOriginal: activeTier.monthly_original ?? 0,
        lineDiscounts,
      };
    }

    const equipment = countedItems
      .filter((li) => !li.is_recurring)
      .reduce((sum, li) => sum + lineAmount(li), 0);
    const rawMonthly = countedItems
      .filter((li) => li.is_recurring)
      .reduce((sum, li) => sum + lineAmount(li), 0)
      + Number(data.job.estimated_monthly_recurring ?? 0); // + system-level RMR
    // MMR discount: dollars off the monthly rate the customer actually pays.
    const mmrDiscount = Math.max(0, Number(data.job.mmr_discount_amount ?? 0));
    const monthly = Math.max(0, rawMonthly - (rawMonthly > 0 ? mmrDiscount : 0));
    const monthlyOriginal = mmrDiscount > 0 && rawMonthly > 0 ? rawMonthly : 0;
    // Labor is the SERVER's number (link snapshot, or the job's hours x rate x crew).
    // This used to recompute hours x rate here with no tech count, so a two-tech
    // estimate showed one tech's labor and a Subtotal that didn't add up to the
    // Total beneath it (Cody Jensen, 2026-09-24).
    const laborTechs = Math.max(1, Number(data.labor?.tech_count ?? data.job.estimated_labor_tech_count ?? 1));
    const laborIsFlat = (data.labor?.is_flat ?? data.job.estimated_labor_is_flat) === true;
    const laborHoursVal = Number(data.labor?.hours ?? data.job.estimated_labor_hours ?? 0) || 0;
    const laborRateVal = Number(data.labor?.rate ?? data.job.estimated_labor_rate ?? 0) || 0;
    const labor = Number(
      data.labor?.total ??
      data.estimate?.labor_total ??
      data.job.estimated_labor_cost ??
      laborHoursVal * laborRateVal * laborTechs
    ) || 0;
    const dispatchGross = data.dispatch_fee ?? data.estimate?.dispatch_fee ?? 0;
    const dispatchDiscount = Math.min(
      Number(data.dispatch_discount ?? data.estimate?.dispatch_discount ?? 0), dispatchGross);
    const dispatch = Math.max(0, dispatchGross - dispatchDiscount);
    const dispatchItemized =
      data.dispatch_itemized ?? data.estimate?.dispatch_itemized ?? true;
    const subtotal = equipment + labor + dispatch;

    // Global estimate discount (percent wins over flat), applied to the
    // pre-discount subtotal — mirrors the app/PDF and the tiered edge path.
    const discountPct = Number(data.job.estimate_discount_percent ?? 0);
    const discountAmt = Number(data.job.estimate_discount_amount ?? 0);
    const rawDiscount = discountPct > 0 ? subtotal * (discountPct / 100) : discountAmt;
    const discount = Math.max(0, Math.min(rawDiscount, subtotal));
    const discountReason = data.job.estimate_discount_reason ?? '';
    const discountedSubtotal = subtotal - discount;

    const taxRatePct = normalizeTaxRatePct(data.job.tax_rate);
    const serverTax = data.estimate?.tax_amount;
    // Recompute locally whenever the customer changed the scope (added
    // sections) or a discount must reconcile; otherwise trust the snapshot.
    const mustRecompute = discount > 0 || addedSet.size > 0;
    let tax: number;
    if (mustRecompute) {
      tax = discountedSubtotal * (taxRatePct / 100);
    } else if (serverTax != null && Number(serverTax) >= 0) {
      tax = Number(serverTax);
    } else {
      tax = discountedSubtotal * (taxRatePct / 100);
    }

    const serverTotal = data.estimate?.total_amount;
    const total =
      mustRecompute
        ? discountedSubtotal + tax
        : serverTotal != null && Number(serverTotal) > 0
          ? Number(serverTotal)
          : discountedSubtotal + tax;

    const lineDiscounts = countedItems
      .filter((li) => li.is_recurring !== true)
      .reduce((s, li) => s + Math.max(0, Math.min(Number(li.discount_amount ?? 0), (li.quantity ?? 0) * (li.unit_price ?? 0))), 0);
    return { equipment, labor, laborHours: laborIsFlat ? null : (laborHoursVal || null), laborRate: laborIsFlat ? null : (laborRateVal || null), laborRegularRate: laborIsFlat ? null : (Number(data.labor?.regular_rate ?? 0) > laborRateVal + 0.005 ? Number(data.labor?.regular_rate) : null), laborTechs, laborIsFlat, dispatch, dispatchGross, dispatchDiscount, dispatchItemized, subtotal, discount, discountReason, tax, total, monthly, monthlyOriginal, lineDiscounts };
  }, [data, lineItems, isTiered, activeTier, countedItems, addedSums, addedSet]);

  // How the labor number was built, in the customer's words: crew and hours
  // on site, never the hourly rate (Kyle 2026-11-19; billing is still hourly
  // T&M). Mirrors the PDF ("2 technicians, est. 9 hours on site (time &
  // materials)" / "Flat rate · crew of 2").
  const laborBreakdown = useMemo(() => {
    const techs = Math.max(1, Number(totals.laborTechs ?? 1));
    const crew = techs > 1 ? `${techs} technicians` : '1 technician';
    if (totals.laborIsFlat) return techs > 1 ? `Flat rate · crew of ${techs}` : 'Flat rate';
    const hrs = Math.round(Number(totals.laborHours ?? 0) * 100) / 100;
    if (hrs > 0) return `${crew}, est. ${hrs} ${hrs === 1 ? 'hour' : 'hours'} on site (time & materials)`;
    return techs > 1 ? `Crew of ${techs}` : '';
  }, [totals]);
  /** Dollars saved by an hourly labor discount, else null. The rates stay internal. */
  const laborDiscountSaved = useMemo(() => {
    const reg = Number(totals.laborRegularRate ?? 0);
    const rate = Number(totals.laborRate ?? 0);
    if (totals.laborIsFlat || !(reg > rate + 0.005) || rate <= 0) return null;
    const hrs = Number(totals.laborHours ?? 0);
    const techs = Math.max(1, Number(totals.laborTechs ?? 1));
    const saved = Math.round((reg - rate) * hrs * techs * 100) / 100;
    return saved > 0.005 ? saved : null;
  }, [totals]);
  const laborShortLabel = useMemo(() => {
    const techs = Math.max(1, Number(totals.laborTechs ?? 1));
    if (totals.laborIsFlat) return techs > 1 ? `flat rate, ${techs} techs` : 'flat rate';
    const hrs = Number(totals.laborHours ?? 0);
    if (hrs <= 0) return techs > 1 ? `${techs} techs` : '';
    return techs > 1 ? `${hrs} hrs × ${techs} techs` : `${hrs} hrs`;
  }, [totals]);

  const depositAmount = useMemo(() => {
    // Percentage deposits scale with the configured total when the customer
    // adds optional sections; fixed-dollar deposits stay as quoted.
    if (isTiered && activeTier) {
      if (addedSet.size > 0 && Number(activeTier.deposit_percent ?? 0) > 0) {
        return totals.total * (Number(activeTier.deposit_percent) / 100);
      }
      return activeTier.deposit_amount;
    }
    const pct = Number(data?.estimate?.deposit_percent ?? 0);
    if (addedSet.size > 0 && pct > 0) return totals.total * (pct / 100);
    return data?.estimate?.deposit_amount ?? null;
  }, [data, isTiered, activeTier, addedSet, totals]);

  // Multi-Pay plans for the currently configured total: server-computed when
  // the scope is untouched, recomputed from the raw config when sections were
  // added (eligibility can change as the total grows).
  const effectiveMultiPay = useMemo((): MultiPayPlan[] => {
    const serverPlans = (isTiered ? activeTier?.multi_pay : data?.multi_pay) ?? [];
    const cfg = data?.multi_pay_config;
    if (addedSet.size === 0 || !cfg?.offered) return serverPlans;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const total = totals.total;
    // Deposit + balance: same math as the server's quoteAfterDeposit — the
    // deposit stays due today, only (total − deposit) is financed.
    const dep = round2(Math.min(Math.max(0,
      Number(depositAmount ?? 0) > 0 ? Number(depositAmount) : Number(data?.estimate?.deposit_amount ?? 0)), round2(total)));
    const afterDeposit = cfg.after_deposit === true && dep > 0.005 && round2(total) - dep > 0.005;
    return (
      [
        [3, cfg.mins.m3, cfg.pcts.p3],
        [6, cfg.mins.m6, cfg.pcts.p6],
        [12, cfg.mins.m12, cfg.pcts.p12],
      ] as [number, number, number][]
    )
      .filter(([, min]) => total >= min)
      .flatMap(([months, , pct]): MultiPayPlan[] => {
        const financedTotal = round2(total * (1 + pct / 100));
        const classic: MultiPayPlan = {
          months,
          monthly_amount: round2(financedTotal / months),
          finance_pct: pct,
          finance_charge: round2(financedTotal - total),
        };
        if (!afterDeposit) return [classic];
        const balance = round2(round2(total) - dep);
        const charge = round2(balance * (pct / 100));
        const financed = round2(balance + charge);
        const withDeposit: MultiPayPlan = {
          months,
          monthly_amount: round2(financed / months),
          finance_pct: pct,
          finance_charge: charge,
          after_deposit: true,
          deposit_amount: dep,
          financed_balance: balance,
        };
        // Older estimates' data offers one way only; newer offers both.
        return cfg.both_ways ? [withDeposit, classic] : [withDeposit];
      });
  }, [data, isTiered, activeTier, addedSet, totals, depositAmount]);
  const plansWithDeposit = effectiveMultiPay.filter((p) => p.after_deposit === true);
  const plansFullAmount = effectiveMultiPay.filter((p) => p.after_deposit !== true);

  const submit = async (payload: any) => {
    // Preview mode: simulate the interaction without writing anything to the DB.
    if (isPreview) {
      setSubmitting(true);
      await new Promise((r) => setTimeout(r, 600));
      setSubmitting(false);
      setMode('view');
      alert(
        payload.action === 'accept'
          ? '✓ Preview: In live mode this would accept the estimate and create a deposit invoice.'
          : payload.action === 'decline'
          ? '✕ Preview: In live mode this would decline the estimate.'
          : '✎ Preview: In live mode this would submit a change request.'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/submit-response', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, ...payload }),
      });
      const result = await res.json();
      if (result.error) {
        alert(result.error);
        setSubmitting(false);
        return;
      }

      const refreshed = await fetch('/api/get-estimate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      }).then((r) => r.json());
      if (!refreshed.error) setData(refreshed);

      const estimate = (refreshed?.estimate ?? result?.estimate) as EstimateLink | undefined;
      const depositInvoiceId =
        estimate?.deposit_invoice_id ?? result?.deposit_invoice?.id ?? null;

      if (
        payload.action === 'accept' &&
        estimate?.deposit_required &&
        depositInvoiceId
      ) {
        const payUrl = `${PAYMENT_PAGE_URL}/api/payment?invoice_id=${depositInvoiceId}&return_token=${token}`;
        window.location.href = payUrl;
        return;
      }
      setMode('view');
    } catch {
      alert('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  /** Top-of-page shortcut: open the same panel as the bottom buttons and bring it into view. */
  const respond = (next: 'accept' | 'request') => {
    setMode(next);
    requestAnimationFrame(() =>
      document.getElementById('respond')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  // A plan picked on one option may not be offered on the option being
  // accepted; only a plan that is still offered is sent or named on the button.
  const planChosen = multiPayMonths > 0 && effectiveMultiPay.some(
    (p) => p.months === multiPayMonths && (p.after_deposit === true) === multiPayAfterDeposit);

  const handleAccept = () => {
    const pad = sigRef.current;
    if (!pad || pad.isEmpty()) {
      alert('Please sign to accept.');
      return;
    }
    if (!signatureName.trim()) {
      alert('Please type your full name.');
      return;
    }
    const canvas =
      typeof (pad as any).getTrimmedCanvas === 'function'
        ? (pad as any).getTrimmedCanvas()
        : pad.getCanvas();
    const signature_base64 = canvas.toDataURL('image/png').split(',')[1];
    submit({
      action: 'accept',
      signature_base64,
      customer_signature_name: signatureName.trim(),
      ...(isTiered ? { accepted_tier_index: selectedTierIndex } : {}),
      ...(addedSet.size > 0 ? { accepted_section_names: Array.from(addedSet) } : {}),
      ...(planChosen ? { multi_pay_months: multiPayMonths, multi_pay_after_deposit: multiPayAfterDeposit } : {}),
    });
  };

  const handleDecline = () => {
    if (!declineReason) {
      alert('Please choose a reason.');
      return;
    }
    submit({
      action: 'decline',
      decline_reason: declineReason,
      decline_notes: declineNotes,
    });
  };

  const handleRequest = () => {
    if (!declineNotes.trim()) {
      alert('Please describe what you would like changed.');
      return;
    }
    submit({ action: 'request_changes', decline_notes: declineNotes });
  };

  if (loading) return <div className="loading">Loading estimate…</div>;
  if (error || !data)
    return (
      <div className="error-state">
        <h2>Estimate Not Available</h2>
        <p>{error || 'This estimate could not be found.'}</p>
      </div>
    );

  const { estimate, job } = data;
  // In preview mode always show the full interactive view regardless of status.
  const terminal = !isPreview && [
    'Accepted',
    'Declined',
    'Expired',
    'Deposit Paid',
    'Changes Requested',
  ].includes(estimate.status);
  const statusClass = `status-pill status-${estimate.status
    .toLowerCase()
    .replace(/\s+/g, '-')}`;

  return (
    <div className="container">
      {isPreview && (
        <div style={{
          background: 'rgba(168,85,247,0.15)',
          border: '1px solid rgba(168,85,247,0.4)',
          borderRadius: 10,
          padding: '10px 16px',
          marginBottom: 12,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}>
          <span style={{ fontSize: 18 }}>👁</span>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--violet)' }}>TECHNICIAN PREVIEW — READ ONLY</div>
            <div style={{ fontSize: 11, color: 'var(--violet)', marginTop: 2 }}>
              You can interact with all flows. No changes will be saved.
            </div>
          </div>
        </div>
      )}
      <div className="hero">
      <div className="logo-wrap">
        {!logoFailed ? (
          <img
            src={logoSrc}
            alt="Shield Low Voltage"
            style={{
              maxWidth: 220,
              maxHeight: 120,
              width: 'auto',
              height: 'auto',
              objectFit: 'contain',
              display: 'block',
            }}
            onError={() => {
              if (logoSrc !== DEFAULT_LOGO_URL) {
                setLogoSrc(DEFAULT_LOGO_URL);
              } else {
                setLogoFailed(true);
              }
            }}
          />
        ) : (
          <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 0.5, color: 'var(--text)' }}>
            Shield Low Voltage
          </div>
        )}
      </div>
      <div className="hero-rule-line" aria-hidden="true" />
      <div className="header">
        <h1>Your Estimate</h1>
        <p>
          {estimate.estimate_number ? `#${estimate.estimate_number} · ` : ''}
          <span className={statusClass}>{estimate.status}</span>
        </p>
      </div>
      </div>

      {!terminal && mode === 'view' && (
        <div className="card quick-respond">
          <div className="card-title">Already reviewed it?</div>
          <p>
            If you&apos;ve gone through this estimate in your email or the PDF, you can respond right here.
            {isTiered ? ` Accepting here selects the ${activeTier?.label ?? ''} package — you can compare packages below first.` : ''}
            {' '}Nothing is final until you sign.
          </p>
          <div className="glow-wrap">
            <button className="btn btn-primary" onClick={() => respond('accept')}>
              {isTiered ? `Accept ${activeTier?.label ?? ''} Package` : 'Accept Estimate'}
            </button>
          </div>
          {/* Two equal buttons — no empty half-row (Kyle 2026-12-12). */}
          <div className="btn-row">
            <button className="btn btn-secondary" onClick={() => respond('request')}>
              Request Changes
            </button>
            <a className="btn btn-secondary" href="#estimate-details">
              Review Full Details ↓
            </a>
          </div>
        </div>
      )}

      <div id="estimate-details" />

      <div className="card">
        <div className="card-title">Customer</div>
        <div className="info-row">
          <span className="info-label">Name</span>
          <span className="info-value">{job.customer_name}</span>
        </div>
        {job.address && (
          <div className="info-row">
            <span className="info-label">Job Site</span>
            <span className="info-value">{job.address}</span>
          </div>
        )}
        {job.job_type && (
          <div className="info-row">
            <span className="info-label">Service</span>
            <span className="info-value">{job.job_type}</span>
          </div>
        )}
        {estimate.expires_at && (
          <div className="info-row">
            <span className="info-label">Expires</span>
            <span className="info-value">
              {new Date(estimate.expires_at).toLocaleDateString()}
            </span>
          </div>
        )}
      </div>

      {/* Documents that go with the estimate: a camera coverage plan, a
          technology assessment. Each opens its own branded page. */}
      {(data?.documents ?? []).length > 0 && (
        <div className="card">
          <div className="card-title">Included With Your Estimate</div>
          {(data?.documents ?? []).map((doc) => (
            <a
              key={doc.token}
              className="estimate-doc"
              href={`/report/${doc.token}${isPreview ? '?preview=1' : ''}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span className="estimate-doc-icon" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" />
                </svg>
              </span>
              <span className="estimate-doc-text">
                <span className="estimate-doc-title">{doc.title}</span>
                {doc.summary.trim() !== '' && <span className="estimate-doc-summary">{doc.summary.trim()}</span>}
              </span>
              <span className="estimate-doc-open">View →</span>
            </a>
          ))}
        </div>
      )}

      {/* Tier picker — only shown for tiered estimates */}
      {isTiered && tiers.length > 0 && (
        <div className="card">
          <div className="card-title">Choose Your Package</div>
          <div className="tier-picker">
            {tiers.map((tier) => (
              <button
                key={tier.index}
                className={[
                  'tier-btn',
                  selectedTierIndex === tier.index ? 'tier-btn-active' : '',
                  tier.is_recommended ? 'tier-btn-recommended' : '',
                  tier.is_premium && !tier.is_recommended ? 'tier-btn-premium' : '',
                ].filter(Boolean).join(' ')}
                onClick={() => setSelectedTierIndex(tier.index)}
                aria-pressed={selectedTierIndex === tier.index}
              >
                <span className="tier-label">{tier.label}</span>
                <span className="tier-total"><Currency amount={tier.total} /></span>
                {tier.is_recommended && (
                  <span className="tier-badge">Recommended</span>
                )}
                {tier.is_premium && !tier.is_recommended && (
                  <span className="tier-badge tier-badge-premium">Premium</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">{isTiered ? `${activeTier?.label ?? 'Selected'} — Equipment` : 'Equipment'}</div>
        {lineItems.length === 0 ? (
          <div style={{ color: 'var(--text-3)', padding: '8px 0' }}>
            No equipment listed on this estimate.
          </div>
        ) : displayItems.length === 0 && referenceBlocks.length > 0 ? (
          <div style={{ color: 'var(--text-3)', padding: '8px 0' }}>
            All equipment on this estimate is optional — browse the Add-Ons below.
          </div>
        ) : (
          displayItems.map(({ item, header }, i) => {
            return (
              <div key={i}>
              {header && (() => {
                // Structural heading, not a chip: full-width, left-aligned,
                // accent bar keyed to state, hairline rule separating sections.
                const accent = header.added ? 'var(--green)' : header.isReference ? 'var(--amber)' : 'var(--blue)';
                const status = header.added
                  ? '✓ Added to your total'
                  : header.isReference
                    ? 'Priced for reference — not included in total'
                    : null;
                return (
                  <div
                    style={{
                      marginTop: i === 0 ? 0 : 24, marginBottom: 6,
                      borderTop: i === 0 ? 'none' : '1px solid var(--border)',
                      paddingTop: i === 0 ? 0 : 18,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'stretch', justifyContent: 'space-between', gap: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, minWidth: 0 }}>
                        <span style={{ width: 4, borderRadius: 2, background: accent, flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 0.4, color: 'var(--text)', textTransform: 'uppercase' }}>
                            {header.name}
                          </div>
                          {status && (
                            <div style={{ fontSize: 11, fontWeight: 600, color: accent, marginTop: 2 }}>
                              {status}
                            </div>
                          )}
                        </div>
                      </div>
                      <span style={{ fontSize: 14, fontWeight: 700, color: accent, alignSelf: 'center', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                        {fmt(header.subtotal)}
                      </span>
                    </div>
                    {header.addable && !terminal && (
                      <button
                        onClick={() => toggleSection(header.name)}
                        style={{
                          marginTop: 10, width: '100%', padding: '9px 12px', borderRadius: 8,
                          fontSize: 12, fontWeight: 700, cursor: 'pointer',
                          background: header.added ? 'transparent' : 'rgba(34,197,94,0.15)',
                          border: `1px solid ${header.added ? 'rgba(139,147,167,0.4)' : 'rgba(34,197,94,0.4)'}`,
                          color: header.added ? 'var(--text-3)' : 'var(--green)',
                        }}
                      >
                        {header.added ? 'Remove from estimate' : `＋ Add to my estimate — ${fmt(header.subtotal)}`}
                      </button>
                    )}
                  </div>
                );
              })()}
              {renderEquipmentRow(item, i, replacedBy(item))}
              </div>
            );
          })
        )}
      </div>

      {(totals.labor > 0 || totals.dispatch > 0) && (
        <div className="card">
          <div className="card-title">{isTiered ? `${activeTier?.label ?? 'Selected'} — Labor & Service` : 'Labor & Service'}</div>
          {totals.labor + (totals.dispatchItemized ? 0 : totals.dispatch) > 0 && (
            <div className="service-row">
              <div className="service-icon" aria-hidden>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                </svg>
              </div>
              <div className="service-details">
                <div className="service-name">Professional Installation</div>
                <div className="service-meta">{laborBreakdown}</div>
                {laborDiscountSaved && (
                  // Hourly discount (Kyle 2026-10-24) shown as dollars saved;
                  // the rates themselves stay off the page (2026-11-19).
                  <div className="service-meta">
                    <strong style={{ color: 'var(--green)' }}>Labor discount</strong>
                    {' · you save '}{fmt(laborDiscountSaved)}
                  </div>
                )}
                {!totals.dispatchItemized && totals.dispatch > 0 && (
                  <div className="service-meta">Includes the trip &amp; service call</div>
                )}
              </div>
              <div className="service-price">{fmt(totals.labor + (totals.dispatchItemized ? 0 : totals.dispatch))}</div>
            </div>
          )}
          {totals.dispatchItemized && totals.dispatch > 0 && (
            <div className="service-row">
              <div className="service-icon" aria-hidden>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 17h4V5H2v12h3" /><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1" />
                  <circle cx="7.5" cy="17.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" />
                </svg>
              </div>
              <div className="service-details">
                <div className="service-name">Dispatch</div>
                <div className="service-meta">Trip &amp; service call — one-time, gets your crew and their tools on site</div>
              </div>
              <div className="service-price">
                {totals.dispatchDiscount > 0 && <s>{fmt(totals.dispatchGross)}</s>}
                {fmt(totals.dispatch)}
              </div>
            </div>
          )}
        </div>
      )}

      {job.estimate_notes && (
        <div className="card">
          <div className="card-title">Notes</div>
          <div className="notes-text">{job.estimate_notes}</div>
        </div>
      )}

      <div className="card">
        <div className="card-title">Time &amp; Materials</div>
        <div className="notes-text">
          Labor hours, cable and other time-and-materials (T&amp;M) items are estimates. They are billed for the
          actual time and materials used, so T&amp;M charges are subject to change. Labor is billed at our
          standard hourly rate for the actual time on site.
        </div>
      </div>

      <div className="card">
        <div className="card-title">Pricing</div>
        <div className="totals-row item equipment">
          <span>Equipment</span>
          <span>{fmt(totals.equipment)}</span>
        </div>
        {totals.lineDiscounts > 0.005 && (
          <div className="totals-row item" style={{ color: 'var(--green)' }}>
            <span>Item discounts (already applied)</span>
            <span>−{fmt(totals.lineDiscounts)}</span>
          </div>
        )}
        {totals.labor + (totals.dispatchItemized ? 0 : totals.dispatch) > 0 && (
          <div className="totals-row item labor">
            <span>
              Labor
              {laborShortLabel ? ` (${laborShortLabel})` : ''}
              {!totals.dispatchItemized && totals.dispatch > 0 ? ' + dispatch' : ''}
            </span>
            <span>{fmt(totals.labor + (totals.dispatchItemized ? 0 : totals.dispatch))}</span>
          </div>
        )}
        {totals.dispatchItemized && totals.dispatch > 0 && (
          <div className="totals-row item dispatch">
            <span>Dispatch</span>
            <span>
              {totals.dispatchDiscount > 0 && (
                <s style={{ opacity: 0.55, marginRight: 8, fontWeight: 400 }}>{fmt(totals.dispatchGross)}</s>
              )}
              {fmt(totals.dispatch)}
            </span>
          </div>
        )}
        {(totals.tax > 0 || totals.discount > 0) && (
          <div className="totals-row subtotal">
            <span>Subtotal</span>
            <span>{fmt(totals.subtotal)}</span>
          </div>
        )}
        {totals.discount > 0 && (
          <div className="totals-row discount">
            <span>Discount{totals.discountReason ? ` (${totals.discountReason})` : ''}</span>
            <span>−{fmt(totals.discount)}</span>
          </div>
        )}
        {totals.tax > 0 && (
          <div className="totals-row tax">
            <span>
              Tax {displayTaxRatePct > 0 ? `(${displayTaxRatePct.toFixed(2)}%)` : ''}
            </span>
            <span>{fmt(totals.tax)}</span>
          </div>
        )}
        <div className="totals-row grand">
          <span>Total</span>
          <span><Currency amount={totals.total} /></span>
        </div>
        {totals.monthly > 0 && (
          <div className="totals-row monthly">
            <span>↻ {monthlyLabel}</span>
            <span>
              {totals.monthlyOriginal > totals.monthly + 0.005 && (
                <span style={{ textDecoration: 'line-through', opacity: 0.55, marginRight: 8, fontWeight: 400 }}>
                  {fmt(totals.monthlyOriginal)}/mo
                </span>
              )}
              +{fmt(totals.monthly)}/mo
            </span>
          </div>
        )}
        {totals.monthly > 0 && (
          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6 }}>
            Recurring service billed monthly — not included in the total above.
          </div>
        )}
        {(() => {
          // Advertise Multi-Pay while the customer is still deciding — not
          // only at the accept step.
          const plans = (isTiered ? activeTier?.multi_pay : data?.multi_pay) ?? [];
          if (!plans.length || mode === 'accept') return null;
          const allZero = plans.every((p) => Number(p.finance_pct ?? 0) <= 0.005);
          const cheapest = plans.reduce((lo, p) => (p.monthly_amount < lo.monthly_amount ? p : lo), plans[0]);
          const withDep = plans.filter((p) => p.after_deposit === true);
          const fullAmt = plans.filter((p) => p.after_deposit !== true);
          const lengths = Array.from(new Set(plans.map((p) => p.months))).join(', ');
          return (
            <div style={{
              marginTop: 10, padding: '10px 12px', borderRadius: 10,
              background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)',
            }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--green)', letterSpacing: 0.3 }}>
                💳 MULTI-PAY AVAILABLE{allZero ? ' — 0% FINANCING' : ''}
              </span>
              <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 3 }}>
                {withDep.length && fullAmt.length
                  ? `Pay your ${fmt(withDep[0].deposit_amount ?? 0)} deposit and split the balance, or split the full amount, into ${lengths} monthly payments`
                  : withDep.length
                  ? `Pay your ${fmt(withDep[0].deposit_amount ?? 0)} deposit, then split the balance into ${lengths} monthly payments`
                  : `Split into ${lengths} monthly payments`}
                {cheapest ? ` — from ${fmt(cheapest.monthly_amount)}/mo` : ''}.
                {allZero ? ' No interest or fees.' : ' Financing charges shown per plan.'} Choose a plan when you accept.
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4 }}>
                Offered in-house by Shield Low Voltage as a courtesy. No credit check, no application and no third-party lender.
              </div>
            </div>
          );
        })()}
        {estimate.deposit_required && depositAmount != null && (
          <div className="deposit-badge">
            {(() => {
              // With Multi-Pay on the table the amount due at approval depends
              // on the plan the customer picks — don't promise a number.
              // Deposit + balance keeps one deposit for every option.
              const mpOffered = plansFullAmount.length > 0;
              if (estimate.deposit_paid) {
                return mpOffered ? '✓ First payment received' : `✓ Deposit of ${fmt(depositAmount)} received`;
              }
              return mpOffered
                ? 'A deposit is required to start work — the amount depends on the payment option you choose.'
                : `Deposit of ${fmt(depositAmount)} required to start work`;
            })()}
          </div>
        )}
      </div>

      {/* Accept right under the total, where people look for it; the add-ons
          and the full buttons follow below (Kyle 2026-12-15). */}
      {!terminal && mode === 'view' && referenceBlocks.length > 0 && (
        <div style={{ margin: '14px 0 18px' }}>
          <div className="glow-wrap">
            <button className="btn btn-primary" onClick={() => respond('accept')}>
              {isTiered ? `Accept ${activeTier?.label ?? ''} Package` : 'Accept Estimate'}
            </button>
          </div>
          <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
            Optional add-ons are just below. You can add one before or after you tap Accept. Nothing is final until you sign.
          </div>
        </div>
      )}

      {referenceBlocks.length > 0 && (
        <div className="card addons-card">
          <div className="card-title">Optional Add-Ons — Priced for Reference</div>
          <p className="addons-intro">
            These are <b>not part of your estimate total</b>. Browse pricing and tap Add to include one.
          </p>
          {referenceBlocks.map(({ section, items, subtotal }) => {
            const added = addedSet.has(section.name);
            const addable = addableSectionNames.has(section.name);
            const accent = added ? 'var(--green)' : 'var(--orange)';
            // Upgrade: priced at the net change, naming what it replaces.
            const upgrade = upgrades.get(section.name);
            const isUpgrade = !!upgrade && upgrade.replaced.length > 0;
            const signed = (n: number) => (n < -0.005 ? `−${fmt(-n)}` : `+${fmt(n)}`);
            const price = isUpgrade ? signed(upgrade!.net) : fmt(subtotal);
            // An upgrade reads as a swap (Kyle 2026-12-29): the base lines it
            // takes out, crossed out with their price coming off, then the
            // lines that replace them, then the difference. The line prices
            // alone left the customer to work out what the upgrade adds.
            const amt = (li: LineItem) => Number(li.total ?? (li.quantity ?? 0) * (li.unit_price ?? 0) - Number(li.discount_amount ?? 0));
            const swapLabel = { fontSize: 11, fontWeight: 700, letterSpacing: 0.6, color: 'var(--text-3)', textTransform: 'uppercase' as const, marginTop: 12 };
            return (
              <div key={section.name} className={added ? 'addon addon-added' : 'addon'}>
                <div style={{ display: 'flex', alignItems: 'stretch', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'stretch', gap: 10, minWidth: 0 }}>
                    <div style={{ minWidth: 0 }}>
                      <span className="addon-tag">{added ? 'Added' : 'Optional'}</span>
                      <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: 0.4, color: 'var(--text)', textTransform: 'uppercase' }}>{addonTitle(section.name)}</div>
                      <div style={{ fontSize: 11, fontWeight: 600, color: accent, marginTop: 2 }}>
                        {added ? '✓ Added to your total' : 'Priced for reference — not included in total'}
                      </div>
                    </div>
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 700, color: accent, alignSelf: 'center', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{price}</span>
                </div>
                {String(section.description ?? '').trim() !== '' && (
                  <p className="addon-note">{String(section.description).trim()}</p>
                )}
                {addable && !terminal && (
                  <button
                    onClick={() => toggleSection(section.name)}
                    style={{ marginTop: 10, width: '100%', padding: '9px 12px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer', background: added ? 'transparent' : 'rgba(34,197,94,0.15)', border: `1px solid ${added ? 'rgba(139,147,167,0.4)' : 'rgba(34,197,94,0.4)'}`, color: added ? 'var(--text-3)' : 'var(--green)' }}
                  >
                    {added ? 'Remove from estimate' : `＋ ${isUpgrade ? 'Upgrade' : 'Add to'} my estimate — ${price}`}
                  </button>
                )}
                {isUpgrade && (
                  <>
                    <div style={swapLabel}>Removed from your estimate</div>
                    {upgrade!.replaced.map((li, idx) => (
                      <div key={`rm-${idx}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', color: 'var(--text-3)', fontSize: 14 }}>
                        <span style={{ textDecoration: 'line-through', minWidth: 0 }}>
                          {(li.quantity ?? 1) > 1 ? `${li.quantity} × ` : ''}{li.name}
                        </span>
                        <span style={{ flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>−{fmt(amt(li))}{li.is_recurring ? '/mo' : ''}</span>
                      </div>
                    ))}
                    <div style={swapLabel}>Replaced with</div>
                  </>
                )}
                {items.map((item, idx) => renderEquipmentRow(item, idx))}
                {isUpgrade && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(139,147,167,0.3)', fontSize: 14, fontWeight: 700, color: accent }}>
                    <span>Total difference</span>
                    <span style={{ fontVariantNumeric: 'tabular-nums' }}>{price}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!terminal && mode === 'view' && (
        <>
          <div className="glow-wrap">
          <button className="btn btn-primary" onClick={() => setMode('accept')}>
            {isTiered ? `Accept ${activeTier?.label ?? ''} Package` : 'Accept Estimate'}
          </button>
          </div>
          <div className="btn-row">
            <button className="btn btn-secondary" onClick={() => setMode('request')}>
              Request Changes
            </button>
            <button className="btn btn-danger" onClick={() => setMode('decline')}>
              Decline
            </button>
          </div>
        </>
      )}

      {terminal && (
        <div className="card" style={{ textAlign: 'center', padding: '28px 20px' }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>
            {estimate.status === 'Accepted' || estimate.status === 'Deposit Paid'
              ? '✓'
              : estimate.status === 'Expired'
              ? '⏱'
              : '✕'}
          </div>
          <h2 style={{ marginBottom: 8 }}>{estimate.status}</h2>
          <p style={{ color: 'var(--text-3)', marginBottom: 0 }}>
            {estimate.status === 'Accepted' && estimate.deposit_required && !estimate.deposit_paid
              ? 'Your estimate has been accepted. Please complete your deposit payment to get started.'
              : estimate.status === 'Accepted'
              ? 'Thank you! We will be in touch shortly.'
              : estimate.status === 'Deposit Paid'
              ? 'Your deposit has been received. We will be in touch to schedule your job.'
              : estimate.status === 'Declined'
              ? 'We have recorded your response.'
              : estimate.status === 'Changes Requested'
              ? 'Your request has been sent. We will reach out shortly.'
              : estimate.status === 'Expired'
              ? 'This estimate has expired. Please contact us for a new one.'
              : ''}
          </p>
          {estimate.status === 'Accepted' &&
            estimate.deposit_required &&
            estimate.deposit_invoice_id &&
            !estimate.deposit_paid && (
              <a
                href={`${PAYMENT_PAGE_URL}/api/payment?invoice_id=${estimate.deposit_invoice_id}&return_token=${token}`}
                className="btn btn-primary"
                style={{ display: 'block', marginTop: 20, textDecoration: 'none' }}
              >
                {/* After acceptance the link holds the amount actually due
                    (the deposit, or a payment plan's first installment). The
                    page's own figure was the option total x deposit percent,
                    so a 12-month plan on $12,000 read "$6,000.00" beside an
                    invoice asking for $1,000.00. */}
                Pay Deposit — {fmt(Number(estimate.deposit_amount ?? 0) > 0 ? Number(estimate.deposit_amount) : (depositAmount ?? 0))}
              </a>
            )}
        </div>
      )}

      <div id="respond" />
      {mode === 'accept' && (
        <div className="card">
          <div className="card-title">
            {isTiered ? `Sign to Accept — ${activeTier?.label ?? ''} Package` : 'Sign to Accept'}
          </div>
          {addedSet.size > 0 && (
            <div style={{
              fontSize: 12, fontWeight: 600, color: 'var(--green)', marginBottom: 12,
              padding: '8px 12px', borderRadius: 8,
              background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)',
            }}>
              Includes optional add-on{addedSet.size === 1 ? '' : 's'}: {Array.from(addedSet).join(', ')} — total {fmt(totals.total)}
            </div>
          )}
          {(() => {
            const plans = effectiveMultiPay;
            if (!plans.length) return null;
            return (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8, color: 'var(--text)' }}>
                  How would you like to pay?
                </div>
                <button
                  className={`pay-pill pay-std ${multiPayMonths === 0 ? 'active' : ''}`}
                  onClick={() => setMultiPayMonths(0)}
                >
                  {/* Plain words (Kyle 2026-12-18): no "Standard" or "Multi-Pay", which are our names, not the customer's. */}
                  {estimate.deposit_required && depositAmount != null
                    ? `${fmt(depositAmount)} today, the rest when the work is done`
                    : 'Pay in full when the work is done'}
                </button>
                {([
                  ['Or spread the rest over monthly payments', plansWithDeposit],
                  ['Or spread the total over monthly payments', plansFullAmount],
                ] as [string, MultiPayPlan[]][]).filter(([, group]) => group.length > 0).map(([heading, group]) => (
                  <div key={heading}>
                    <div className={`pay-heading ${group[0]?.after_deposit ? 'pay-dep' : 'pay-full'}`}>
                      {heading}
                    </div>
                    {group.map((p) => {
                  const pct = Number(p.finance_pct ?? 0);
                  const zeroPct = pct <= 0.005;
                  return (
                    <button
                      key={`${p.months}-${p.after_deposit ? 'd' : 'f'}`}
                      className={`pay-pill ${p.after_deposit ? 'pay-dep' : 'pay-full'} ${multiPayMonths === p.months && (p.after_deposit === true) === multiPayAfterDeposit ? 'active' : ''}`}
                      onClick={() => { setMultiPayMonths(p.months); setMultiPayAfterDeposit(p.after_deposit === true); }}
                    >
                      {p.after_deposit
                        ? `${fmt(p.deposit_amount ?? 0)} today, then ${p.months} payments of ${fmt(p.monthly_amount)}`
                        : `${p.months} payments of ${fmt(p.monthly_amount)}`}
                      {zeroPct && (
                        <span style={{
                          display: 'inline-block', marginLeft: 8, padding: '2px 8px', borderRadius: 999,
                          background: 'rgba(34,197,94,0.15)', color: 'var(--green)',
                          fontSize: 11, fontWeight: 800, letterSpacing: 0.3,
                        }}>
                          0% FINANCING
                        </span>
                      )}
                      <span style={{ display: 'block', fontSize: 11, opacity: 0.7, marginTop: 2 }}>
                        {p.after_deposit
                          ? (zeroPct
                              ? 'Charged automatically each month, starting next month. No interest or fees.'
                              : `Charged automatically each month, starting next month. Includes ${pct}% financing (${fmt(p.finance_charge ?? 0)}).`)
                          : zeroPct
                          ? 'First payment today, then charged automatically each month. No interest or fees.'
                          : `First payment today, then charged automatically each month. Includes ${pct}% financing (${fmt(p.finance_charge ?? 0)}).`}
                      </span>
                    </button>
                  );
                    })}
                  </div>
                ))}
              </div>
            );
          })()}
          <div className="signature-label">Your signature</div>
          <div className="signature-wrap">
            {SigCanvas ? (
              <SigCanvas
                ref={sigRef}
                canvasProps={{ className: 'signature-pad' }}
                penColor="#000"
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
            style={{ marginBottom: 12 }}
            onClick={() => sigRef.current?.clear()}
          >
            Clear Signature
          </button>
          <input
            className="input"
            placeholder="Type your full name"
            value={signatureName}
            onChange={(e) => setSignatureName(e.target.value)}
          />
          <button
            className="btn btn-primary"
            onClick={handleAccept}
            disabled={submitting || !SigCanvas}
          >
            {submitting
              ? 'Submitting…'
              : planChosen && multiPayAfterDeposit
              ? 'Accept & Continue to Deposit'
              : planChosen
              ? 'Accept & Pay First Installment'
              : estimate.deposit_required
              ? 'Accept & Continue to Deposit'
              : 'Accept Estimate'}
          </button>
          <button
            className="btn btn-secondary"
            style={{ marginTop: 8 }}
            onClick={() => setMode('view')}
          >
            Cancel
          </button>
        </div>
      )}

      {mode === 'decline' && (
        <div className="card">
          <div className="card-title">Decline Estimate</div>
          <div style={{ marginBottom: 10 }}>
            {DECLINE_REASONS.map((r) => (
              <button
                key={r}
                className={`reason-pill ${declineReason === r ? 'active' : ''}`}
                onClick={() => setDeclineReason(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <textarea
            className="textarea"
            placeholder="Additional notes (optional)"
            value={declineNotes}
            onChange={(e) => setDeclineNotes(e.target.value)}
          />
          <button
            className="btn btn-danger"
            onClick={handleDecline}
            disabled={submitting}
          >
            {submitting ? 'Submitting…' : 'Submit Decline'}
          </button>
          <button
            className="btn btn-secondary"
            style={{ marginTop: 8 }}
            onClick={() => setMode('view')}
          >
            Cancel
          </button>
        </div>
      )}

      {mode === 'request' && (
        <div className="card">
          <div className="card-title">Request Changes</div>
          <textarea
            className="textarea"
            placeholder="What would you like to change?"
            value={declineNotes}
            onChange={(e) => setDeclineNotes(e.target.value)}
          />
          <button
            className="btn btn-primary"
            onClick={handleRequest}
            disabled={submitting}
          >
            {submitting ? 'Submitting…' : 'Submit Request'}
          </button>
          <button
            className="btn btn-secondary"
            style={{ marginTop: 8 }}
            onClick={() => setMode('view')}
          >
            Cancel
          </button>
        </div>
      )}

      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.92)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            cursor: 'zoom-out',
            padding: 20,
          }}
        >
          <img
            src={sizedImage(lightboxImage, 1400)}
            alt="Equipment"
            onError={(e) => {
              if (e.currentTarget.src !== lightboxImage) e.currentTarget.src = lightboxImage;
            }}
            style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
          />
        </div>
      )}

      <div className="footer-note">
        Shield Low Voltage · Questions? Reply to this message or call us.
      </div>
    </div>
  );
}
