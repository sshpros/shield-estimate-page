'use client';

// Pre-wire close-out package: the final deliverable for the general contractor
// and the owner once rough-in is finished. It is the as-built record — where
// every cable starts and ends, what it is, and a photo of each location before
// drywall — and it stands on its own whether or not the finish phase goes
// ahead. Read-only. No pricing and no technician names anywhere on this page.

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  allBoxes, fmtDay, headEnds, num, scheduleCsv, SYSTEM_COLOR, SYSTEM_LABEL, titleCase,
  type Box, type Closeout,
} from './closeout';

const FN = 'https://fzzpdojbuwgmylmadupm.supabase.co/functions/v1/get-prewire-closeout';

const TABS = ['overview', 'plans', 'schedule', 'headend', 'photos', 'walkthrough', 'changes'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview', plans: 'As-built plans', schedule: 'Cable schedule', headend: 'Head-ends',
  photos: 'In-wall photos', walkthrough: 'Walkthrough', changes: 'Changes & open items',
};
const tabFromHash = (): Tab => {
  const h = window.location.hash.slice(1);
  return (TABS as readonly string[]).includes(h) ? (h as Tab) : 'overview';
};

const STATE_TEXT: Record<string, string> = { installed: 'Installed', partial: 'Partly run', not_installed: 'Not installed' };

export default function CloseoutPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<Closeout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [printPhotos, setPrintPhotos] = useState(false);

  useEffect(() => {
    fetch(`${FN}?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error ?? 'Could not load the close-out package.');
        setData(j as Closeout);
      })
      .catch((e) => setError((e as Error).message));
  }, [token]);

  useEffect(() => {
    const sync = () => setTab(tabFromHash());
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const go = (t: Tab) => { window.location.hash = t; setTab(t); window.scrollTo({ top: 0 }); };

  if (error) return <main className="pp"><div className="pp-err">{error}</div></main>;
  if (!data) return <main className="pp"><div className="pp-err">Loading the close-out package…</div></main>;

  const p = data.plan;
  const gc = [p.gc.name && titleCase(p.gc.name), p.gc.company && titleCase(p.gc.company)].filter(Boolean).join(' · ');
  const openRedlines = data.walkthroughs.reduce((s, w) => s + w.items.filter((i) => i.status !== 'fixed' && i.status !== 'verified').length, 0);
  const openCount = data.open.length + openRedlines;
  // On screen one section shows at a time; in print every section prints.
  const sec = (t: Tab) => `co-sec ${tab === t ? 'on' : ''} ${t === 'photos' && !printPhotos ? 'co-noprint' : ''}`;

  return (
    <main className="pp co">
      <header className="pp-head">
        <div className="pp-brand">SHIELD <em>LOW&nbsp;VOLTAGE</em><span>PRE-WIRE CLOSE-OUT</span></div>
        <div className="pp-meta">
          {p.address}
          {p.owner_name ? <><br />Owner: <b>{p.owner_name}</b></> : null}
          {gc ? <><br />GC: <b>{gc}</b></> : null}
        </div>
      </header>

      <h1 className="pp-title">{p.title}</h1>
      <p className="pp-sub">
        Low-voltage pre-wire, as built
        {data.stats.first_day && data.stats.last_day ? ` · ${fmtDay(data.stats.first_day)} to ${fmtDay(data.stats.last_day)}` : ''}
        {p.issued_at ? ` · Issued ${fmtDay(p.issued_at)}` : ''}
      </p>

      <nav className="pp-nav co-noprint-el">
        {TABS.map((t) => (
          <a key={t} href={`#${t}`} className={tab === t ? 'on' : ''} aria-current={tab === t ? 'page' : undefined}
            onClick={(e) => { e.preventDefault(); go(t); }}>
            {TAB_LABEL[t]}{t === 'changes' && openCount ? ` (${openCount})` : ''}
          </a>
        ))}
      </nav>

      <section className={sec('overview')}>
        <div className="pp-lede">
          {p.statement || 'This package is the as-built record of the low-voltage pre-wire: where every cable starts and ends, what kind of cable it is, and a photo of each location taken before drywall. Keep it with the records for the home. It is complete on its own, whether or not the finish phase goes ahead with us.'}
        </div>
        <div className="gc-kpis">
          <Kpi label="Locations wired" value={num(data.stats.locations)} />
          <Kpi label="Cables pulled" value={num(data.stats.cables)} />
          <Kpi label="Cable installed" value={`${num(data.stats.feet)} ft`} sub="Estimated from plan measurements" />
          <Kpi label="Photos on file" value={num(data.stats.photos)} />
        </div>

        <div className="pp-band">What was wired</div>
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Location type</th><th className="n">Locations</th></tr></thead>
          <tbody>
            {data.devices.map((d) => <tr key={d.device}><td>{d.device}</td><td className="n">{d.count}</td></tr>)}
            <tr className="pp-total-row"><td>Total</td><td className="n">{num(data.stats.locations)}</td></tr>
          </tbody>
        </table></div>

        <div className="pp-band">Cable by type</div>
        <p className="pp-note">The jacket color tells you what a cable is for at a glance. Footage is estimated from the plans, not measured off the reel.</p>
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Cable</th><th>Jacket</th><th className="n">Cables</th><th className="n">Est. feet</th></tr></thead>
          <tbody>
            {data.wire.map((w) => <tr key={w.wire + w.color}><td>{w.wire}</td><td>{w.color}</td><td className="n">{w.cables}</td><td className="n">{num(Math.round(w.feet))}</td></tr>)}
            <tr className="pp-total-row"><td colSpan={2}>Total</td><td className="n">{num(data.stats.cables)}</td><td className="n">{num(data.stats.feet)}</td></tr>
          </tbody>
        </table></div>

        <div className="pp-band">How to read a cable label</div>
        <div className="pp-card co-pad">
          <p>Every cable is labeled at both ends with the same ID, in the form <b className="gc-mono">FLOOR-ROOM-DEVICE</b>. For example <b className="gc-mono">2-BD3-TV01-B</b> is the Upper Level, Bedroom 3, TV location 1, cable B. A location with one cable has no letter.</p>
          <p className="co-codes">{data.floors.map((f) => <span key={f.code}><b className="gc-mono">{f.code}</b> {f.name}</span>)}</p>
          <p>Network and video cables land on numbered patch ports at a head-end, written as <b className="gc-mono">A-P3-01</b>: head-end A, patch panel 3, port 1. Speaker, alarm and shade cables land at the amplifier, alarm panel or shade power location in the same room.</p>
        </div>

        <div className="pp-band">Head-end locations</div>
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Head-end</th><th>Where</th><th className="n">Patch ports</th></tr></thead>
          <tbody>{p.racks.map((r) => <tr key={r.letter}><td><b>{r.letter}</b> · {r.name}</td><td>{r.floor_name}, {r.room_name}</td><td className="n">{r.ports}</td></tr>)}</tbody>
        </table></div>

        <div className="co-print co-noprint-el">
          <button className="gc-btn" onClick={() => window.print()}>Print or save as PDF</button>
          <label><input type="checkbox" checked={printPhotos} onChange={(e) => setPrintPhotos(e.target.checked)} /> Include all {num(data.stats.photos)} photos (many pages)</label>
        </div>
      </section>

      <section className={sec('plans')}>
        <div className="pp-band">As-built plans</div>
        <p className="pp-note">Each dot is a location, shown where it was actually installed. {data.stats.moved} locations were moved from the design position during rough-in and are shown at their final spot.</p>
        <Plans data={data} />
      </section>

      <section className={sec('schedule')}>
        <div className="pp-band">Cable schedule</div>
        <Schedule data={data} />
      </section>

      <section className={sec('headend')}>
        <div className="pp-band">Head-end patch map</div>
        <p className="pp-note">What lands on each patch port, in port order. Ports are assigned in blocks by type so like cables sit together.</p>
        <HeadEnds data={data} />
      </section>

      <section className={sec('photos')}>
        <div className="pp-band">In-wall photos</div>
        <p className="pp-note">One photo of each location before drywall, showing its labeled cables, and one of the same cables where they land at the head-end. Tap a photo to open it full size.</p>
        <Photos data={data} />
      </section>

      <section className={sec('walkthrough')}>
        <div className="pp-band">Walkthrough</div>
        {data.walkthroughs.length === 0 && <div className="pp-card gc-empty">No walkthrough on file.</div>}
        {data.walkthroughs.map((w) => {
          const closed = w.items.filter((i) => i.status === 'fixed' || i.status === 'verified').length;
          return (
            <div key={w.title + w.held_on}>
              <p className="pp-note"><b>{w.title}</b>{w.held_on ? ` · ${fmtDay(w.held_on)}` : ''}{w.attendees ? ` · with ${titleCase(w.attendees)}` : ''} · {closed} of {w.items.length} items completed</p>
              {w.notes && <div className="pp-lede">{w.notes}</div>}
              <div className="pp-card pp-tw"><table>
                <thead><tr><th className="q">#</th><th>Where</th><th>Requested</th><th>Status</th></tr></thead>
                <tbody>{w.items.map((i) => {
                  const done = i.status === 'fixed' || i.status === 'verified';
                  return (
                    <tr key={i.number}>
                      <td className="q">{i.number}</td>
                      <td>{data.floors.find((f) => f.code === i.floor_code)?.name ?? i.floor_code}<br /><span className="pp-room">{i.room_name}</span></td>
                      <td>{i.note}{i.fix_note ? <div className="gc-item-meta">Done: {i.fix_note}</div> : null}</td>
                      <td><span className={`gc-pill ${done ? 'ok' : 'warn'}`}>{done ? `Completed${i.fixed_at ? ` ${fmtDay(i.fixed_at)}` : ''}` : 'Open'}</span></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            </div>
          );
        })}
      </section>

      <section className={sec('changes')}>
        <Changes data={data} />
      </section>

      <footer className="co-foot">
        Shield Low Voltage · (801) 458-7747 · www.shieldLV.com
      </footer>
    </main>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="gc-kpi">
      <div className="gc-kpi-label">{label}</div>
      <div className="gc-kpi-value">{value}</div>
      {sub && <div className="gc-kpi-sub">{sub}</div>}
    </div>
  );
}

function boxesOnSheet(data: Closeout, floorCode: string): Box[] {
  return data.floors.find((f) => f.code === floorCode)?.rooms.flatMap((r) => r.boxes) ?? [];
}

function SheetView({ data, floorCode, zoom, pick, onPick, system }: {
  data: Closeout; floorCode: string; zoom: number; pick?: string | null; onPick?: (id: string | null) => void; system?: string;
}) {
  const sheet = data.plan.sheets.find((s) => s.floor_code === floorCode);
  if (!sheet) return null;
  const boxes = boxesOnSheet(data, floorCode).filter((b) => !system || b.system === system);
  return (
    <div className="gc-plan-scroll">
      <div className="gc-plan" style={{ width: `${zoom * 100}%` }}>
        <img src={sheet.url} alt={`${sheet.floor_name} plan`} loading="lazy" />
        {boxes.map((b) => (
          <button key={b.id} aria-label={`${b.label} ${b.device}`}
            className={`gc-mark ${pick === b.id ? 'lit' : pick ? 'dim' : ''} ${b.state === 'installed' ? '' : 'co-hollow'}`}
            style={{ left: `${(b.x / sheet.src_w) * 100}%`, top: `${(b.y / sheet.src_h) * 100}%`, background: SYSTEM_COLOR[b.system] ?? '#fff', color: SYSTEM_COLOR[b.system] ?? '#fff' }}
            onClick={() => onPick?.(b.id === pick ? null : b.id)} />
        ))}
      </div>
    </div>
  );
}

function Plans({ data }: { data: Closeout }) {
  const sheets = data.plan.sheets;
  const [floor, setFloor] = useState(sheets[0]?.floor_code ?? '');
  const [zoom, setZoom] = useState(1);
  const [pick, setPick] = useState<string | null>(null);
  const [system, setSystem] = useState('');
  const systems = useMemo(() => [...new Set(boxesOnSheet(data, floor).map((b) => b.system))], [data, floor]);
  const picked = boxesOnSheet(data, floor).find((b) => b.id === pick);
  if (!sheets.length) return <div className="pp-card gc-empty">Plan sheets have not been published for this project.</div>;
  return (
    <>
      <div className="co-screen">
        <div className="gc-plan-bar">
          <select className="gc-input" value={floor} onChange={(e) => { setFloor(e.target.value); setPick(null); setSystem(''); }} aria-label="Floor">
            {sheets.map((s) => <option key={s.floor_code} value={s.floor_code}>{s.floor_name}</option>)}
          </select>
          <select className="gc-input" value={system} onChange={(e) => { setSystem(e.target.value); setPick(null); }} aria-label="System">
            <option value="">All systems</option>
            {systems.map((s) => <option key={s} value={s}>{SYSTEM_LABEL[s] ?? s}</option>)}
          </select>
          <div className="gc-seg">
            <button onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Zoom out">−</button>
            <button onClick={() => setZoom((z) => Math.min(4, z + 0.5))} aria-label="Zoom in">+</button>
          </div>
        </div>
        <Legend systems={systems} />
        <SheetView data={data} floorCode={floor} zoom={zoom} pick={pick} onPick={setPick} system={system || undefined} />
        {picked && <BoxCard box={picked} />}
      </div>
      <div className="co-printonly">
        {sheets.map((s) => (
          <div key={s.floor_code} className="co-sheet-page">
            <h3>{s.floor_name}</h3>
            <Legend systems={[...new Set(boxesOnSheet(data, s.floor_code).map((b) => b.system))]} />
            <SheetView data={data} floorCode={s.floor_code} zoom={1} />
          </div>
        ))}
      </div>
    </>
  );
}

function Legend({ systems }: { systems: string[] }) {
  return (
    <div className="gc-legend">
      {systems.map((s) => <span key={s}><i style={{ background: SYSTEM_COLOR[s] ?? '#fff' }} />{SYSTEM_LABEL[s] ?? s}</span>)}
      <span><i className="co-hollow-key" />To be completed</span>
      <span className="gc-legend-hint co-noprint-el">Tap a dot for details</span>
    </div>
  );
}

function BoxCard({ box }: { box: Box }) {
  return (
    <div className="pp-card co-pad">
      <b>{box.room_name}</b> · {box.device} <span className="gc-mono">{box.label}</span>
      <div className="gc-item-meta">
        {box.note || STATE_TEXT[box.state]}{box.moved ? ' · moved from the design position' : ''}{box.added ? ' · added during pre-wire' : ''}
      </div>
      <ul className="co-cables">
        {box.cables.map((c) => (
          <li key={c.label}><span className="gc-mono">{c.label}</span> {c.wire}, {c.color.toLowerCase()} jacket{c.destination ? <> → <b>{c.destination}</b></> : null}{c.pulled || box.state === 'partial' ? '' : ' (not installed)'}</li>
        ))}
      </ul>
      <PhotoRow box={box} />
    </div>
  );
}

function PhotoRow({ box }: { box: Box }) {
  const shots = [
    box.photo && { url: box.photo, cap: 'At the location' },
    box.rack_photo && { url: box.rack_photo, cap: 'At the head-end' },
    ...box.more_photos.map((u) => ({ url: u, cap: 'More' })),
  ].filter(Boolean) as { url: string; cap: string }[];
  if (!shots.length) return null;
  return (
    <div className="co-shots">
      {shots.map((s) => (
        <a key={s.url} href={s.url} target="_blank" rel="noreferrer">
          <img src={s.url} alt={`${box.label} ${s.cap.toLowerCase()}`} loading="lazy" />
          <span>{s.cap}</span>
        </a>
      ))}
    </div>
  );
}

function Schedule({ data }: { data: Closeout }) {
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (b: Box) => !words.length || words.every((w) =>
    `${b.label} ${b.room_name} ${b.device} ${b.floor_name} ${b.cables.map((c) => `${c.wire} ${c.color} ${c.destination}`).join(' ')}`.toLowerCase().includes(w));
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([scheduleCsv(data)], { type: 'text/csv' }));
    a.download = `${data.plan.title.replace(/[^A-Za-z0-9]+/g, '-')}-cable-schedule.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <div className="gc-plan-bar co-noprint-el">
        <input className="gc-input grow" placeholder="Search a room, device, cable type or port" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the cable schedule" />
        <button className="gc-btn ghost" onClick={download}>Download spreadsheet</button>
      </div>
      {data.floors.map((f) => {
        const rooms = f.rooms.map((r) => ({ ...r, boxes: r.boxes.filter(hit) })).filter((r) => r.boxes.length);
        if (!rooms.length) return null;
        return (
          <div key={f.code} className="pp-card pp-tw co-floor">
            <table>
              <thead>
                <tr className="pp-floor-head"><td colSpan={5}>{f.name}</td></tr>
                <tr><th>Cable</th><th>Location</th><th>Cable type</th><th>Runs to</th><th className="n">Est. ft</th></tr>
              </thead>
              <tbody>
                {rooms.map((r) => [
                  <tr key={r.code} className="pp-sub-row"><td colSpan={5}>{r.name}</td></tr>,
                  ...r.boxes.flatMap((b) => b.cables.map((c) => (
                    <tr key={c.label} className={c.pulled || b.state === 'partial' ? '' : 'co-off'}>
                      <td className="gc-mono co-label">{c.label}</td>
                      <td>{b.device}{b.added ? <span className="pp-tag">Added</span> : null}</td>
                      <td>{c.wire}<div className="gc-item-meta">{c.color} jacket{c.pulled ? '' : b.state === 'partial' ? ' · partly run' : ' · not installed'}</div></td>
                      <td>{c.destination || '—'}</td>
                      <td className="n">{c.est_ft ?? '—'}</td>
                    </tr>
                  ))),
                ])}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

function HeadEnds({ data }: { data: Closeout }) {
  const ends = useMemo(() => headEnds(data), [data]);
  return (
    <>
      {ends.map(({ rack, ports, other }) => (
        <div key={rack.letter}>
          <h2 className="pp-h2">{rack.letter} · {rack.name}</h2>
          <p className="pp-note">{rack.floor_name}, {rack.room_name} · {ports.length} of {rack.ports} patch ports used</p>
          {ports.length > 0 && (
            <div className="pp-card pp-tw"><table>
              <thead><tr><th>Port</th><th>Cable</th><th>Goes to</th><th>Cable type</th></tr></thead>
              <tbody>
                {ports.map((r, i) => [
                  (i === 0 || ports[i - 1].panel !== r.panel) && <tr key={`p${r.panel}`} className="pp-sub-row"><td colSpan={4}>Patch panel {r.panel}</td></tr>,
                  <tr key={r.cable.label}>
                    <td className="gc-mono co-label">{r.cable.destination}</td>
                    <td className="gc-mono co-label">{r.cable.label}</td>
                    <td>{r.box.floor_name} · {r.box.room_name}<div className="gc-item-meta">{r.box.device}</div></td>
                    <td>{r.cable.wire}<div className="gc-item-meta">{r.cable.color} jacket</div></td>
                  </tr>,
                ])}
              </tbody>
            </table></div>
          )}
          {other.length > 0 && (
            <div className="pp-card pp-tw"><table>
              <thead><tr><th>Also lands at this head-end</th><th className="n">Cables</th><th>Cable type</th></tr></thead>
              <tbody>{other.map(([at, list]) => (
                <tr key={at}><td>{at}</td><td className="n">{list.length}</td><td>{[...new Set(list.map((x) => x.cable.wire))].join(', ')}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      ))}
    </>
  );
}

function Photos({ data }: { data: Closeout }) {
  const [floor, setFloor] = useState(data.floors[0]?.code ?? '');
  const withPhotos = (b: Box) => b.photo || b.rack_photo || b.more_photos.length;
  return (
    <>
      <div className="gc-plan-bar co-noprint-el">
        <select className="gc-input" value={floor} onChange={(e) => setFloor(e.target.value)} aria-label="Floor">
          {data.floors.map((f) => <option key={f.code} value={f.code}>{f.name}</option>)}
        </select>
      </div>
      {data.floors.map((f) => (
        <div key={f.code} className={f.code === floor ? '' : 'co-printonly'}>
          <h2 className="pp-h2">{f.name}</h2>
          {f.rooms.map((r) => {
            const boxes = r.boxes.filter(withPhotos);
            if (!boxes.length) return null;
            return (
              <div key={r.code} className="pp-card co-pad co-room">
                <div className="gc-walls-room">{r.name}</div>
                {boxes.map((b) => (
                  <div key={b.id} className="co-photo-box">
                    <div className="co-photo-head">{b.device} <span className="gc-mono">{b.label}</span></div>
                    <PhotoRow box={b} />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}

function Changes({ data }: { data: Closeout }) {
  const boxes = useMemo(() => allBoxes(data), [data]);
  const added = boxes.filter((b) => b.added);
  const moved = boxes.filter((b) => b.moved);
  const where = (b: { floor_name: string; room_name: string }) => <>{b.floor_name}<br /><span className="pp-room">{b.room_name}</span></>;
  return (
    <>
      <div className="pp-band">To be completed<span>{data.open.length}</span></div>
      <p className="pp-note">Runs that were started during rough-in and finish later, and any location on the plan that was not installed.</p>
      {data.open.length === 0 ? <div className="pp-card gc-empty">Every location on the plan was installed.</div> : (
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Location</th><th>Where</th><th>Status</th></tr></thead>
          <tbody>{data.open.map((o) => (
            <tr key={o.label}>
              <td>{o.device}<div className="gc-mono co-label">{o.label}</div></td>
              <td>{where(o)}</td>
              <td>{o.note || (STATE_TEXT[o.state] ?? o.state)}{o.state === 'partial' && o.missing.length ? <div className="gc-item-meta">Missing: {o.missing.join(', ')}</div> : null}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}

      <div className="pp-band">Added during pre-wire<span>{added.length}</span></div>
      {added.length === 0 ? <div className="pp-card gc-empty">Nothing was added to the original plan.</div> : (
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Location</th><th>Where</th><th>How</th></tr></thead>
          <tbody>{added.map((b) => (
            <tr key={b.id}>
              <td>{b.device}<div className="gc-mono co-label">{b.label}</div></td>
              <td>{where(b)}</td>
              <td>{b.added === 'courtesy' ? 'Added at no charge' : 'Change order'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}

      <div className="pp-band">Moved from the design position<span>{moved.length}</span></div>
      {moved.length === 0 ? <div className="pp-card gc-empty">Every location is where the design showed it.</div> : (
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Location</th><th>Where</th></tr></thead>
          <tbody>{moved.map((b) => (
            <tr key={b.id}><td>{b.device}<div className="gc-mono co-label">{b.label}</div></td><td>{where(b)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {moved.length > 0 && <p className="pp-note">The as-built plans show each of these at its final position.</p>}

      {data.removed.length > 0 && <>
        <div className="pp-band">Removed from the plan<span>{data.removed.length}</span></div>
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Location</th><th>Where</th></tr></thead>
          <tbody>{data.removed.map((r) => (
            <tr key={r.label}><td>{r.device}<div className="gc-mono co-label">{r.label}</div></td><td>{where(r)}</td></tr>
          ))}</tbody>
        </table></div>
      </>}

      {data.trades.length > 0 && <>
        <div className="pp-band">Needed from other trades before finish<span>{data.trades.length}</span></div>
        <p className="pp-note">Items the low-voltage equipment depends on. They are listed here so they are not lost between rough-in and finish.</p>
        <div className="pp-card pp-tw"><table>
          <thead><tr><th>Trade</th><th>Item</th><th>Where</th></tr></thead>
          <tbody>{data.trades.map((t, i) => (
            <tr key={i}><td>{t.owner}</td><td>{t.title}{t.detail ? <div className="gc-item-meta">{t.detail}</div> : null}</td><td>{data.floors.find((f) => f.code === t.floor_code)?.name ?? 'Whole project'}</td></tr>
          ))}</tbody>
        </table></div>
      </>}
    </>
  );
}
