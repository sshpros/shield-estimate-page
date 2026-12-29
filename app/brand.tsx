'use client';

// One source for the brand header plate and the company contact details on
// every customer-facing page (estimate, change order, report, proposal, GC
// project portal, pre-wire close-out, keypad engraving). The API does not
// return company contact details, so they live here. Change them here only.

import { useEffect, useState, type ReactNode } from 'react';

export const COMPANY = {
  name: 'Shield Low Voltage',
  /** Shown to customers. Dials (928) 843-7767. */
  phoneDisplay: '(928) THE-PROS',
  phoneHref: 'tel:+19288437767',
  smsHref: 'sms:+19288437767',
  websiteDisplay: 'www.shieldlowvoltage.com',
  websiteHref: 'https://www.shieldlowvoltage.com',
} as const;

/** The brushed-metal lockup plate shared with the emails and PDFs. */
export const BRAND_PLATE_URL =
  'https://fzzpdojbuwgmylmadupm.supabase.co/storage/v1/object/public/public-assets/email/receipt-header-v1.png';

/**
 * The header logo, for use inside a `.hero` block (styles in globals.css).
 * With no `src` it shows the shared plate full width. The estimate page passes
 * the logo its API returns, which keeps that page's own sizing; a logo that
 * fails to load falls back to the plate, then to the company name.
 */
export function BrandPlate({ src }: { src?: string | null }) {
  const [current, setCurrent] = useState<string>(src || BRAND_PLATE_URL);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setCurrent(src || BRAND_PLATE_URL);
    setFailed(false);
  }, [src]);

  return (
    <div className="logo-wrap">
      {!failed ? (
        <img
          src={current}
          alt={COMPANY.name}
          style={src === undefined ? undefined : {
            maxWidth: 220,
            maxHeight: 120,
            width: 'auto',
            height: 'auto',
            objectFit: 'contain',
            display: 'block',
          }}
          onError={() => {
            if (current !== BRAND_PLATE_URL) setCurrent(BRAND_PLATE_URL);
            else setFailed(true);
          }}
        />
      ) : (
        <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: 0.5, color: 'var(--text)' }}>
          {COMPANY.name}
        </div>
      )}
    </div>
  );
}

export function PhoneLink() {
  return <a href={COMPANY.phoneHref} style={{ whiteSpace: 'nowrap' }}>{COMPANY.phoneDisplay}</a>;
}

export function WebsiteLink() {
  return <a href={COMPANY.websiteHref} target="_blank" rel="noopener noreferrer">{COMPANY.websiteDisplay}</a>;
}

/** "Shield Low Voltage · (928) THE-PROS · www.shieldlowvoltage.com" */
export function ContactLine() {
  return <>{COMPANY.name} · <PhoneLink /> · <WebsiteLink /></>;
}

/** Page footer: an optional line of the page's own, then the contact line. */
export function BrandFooter({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <footer className={`footer-note${className ? ` ${className}` : ''}`}>
      {children ? <div style={{ marginBottom: 4 }}>{children}</div> : null}
      <div><ContactLine /></div>
    </footer>
  );
}
