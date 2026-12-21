// Shapes + pure helpers for the pre-wire close-out package.

export type Cable = { label: string; wire: string; color: string; system: string; destination: string; est_ft: number | null; pulled: boolean };
export type Box = {
  id: string; floor_code: string; floor_name: string; room_code: string; room_name: string; design_plan_id: string;
  label: string; device: string; system: string; state: 'installed' | 'partial' | 'not_installed';
  x: number; y: number; moved: boolean; added: string | null; note: string;
  cables: Cable[]; photo: string | null; rack_photo: string | null; more_photos: string[];
};
export type Sheet = { design_plan_id: string; floor_code: string; floor_name: string; url: string; src_w: number; src_h: number };
export type Closeout = {
  plan: {
    title: string; address: string; gc: { name: string; company: string }; owner_name: string;
    issued_at: string | null; statement: string; sheets: Sheet[];
    racks: { letter: string; name: string; floor_name: string; room_name: string; ports: number }[];
  };
  stats: { locations: number; cables: number; feet: number; photos: number; first_day: string | null; last_day: string | null; moved: number; added: number };
  systems: { system: string; label: string; cables: number }[];
  devices: { device: string; count: number }[];
  wire: { wire: string; color: string; cables: number; feet: number }[];
  floors: { code: string; name: string; design_plan_id: string; rooms: { code: string; name: string; boxes: Box[] }[] }[];
  open: { label: string; device: string; floor_name: string; room_name: string; state: string; note: string; missing: string[] }[];
  removed: { label: string; device: string; floor_name: string; room_name: string }[];
  walkthroughs: {
    title: string; held_on: string | null; attendees: string; notes: string;
    items: { number: number; kind: string; note: string; floor_code: string; room_name: string; status: string; fix_note: string; fixed_at: string | null }[];
  }[];
  trades: { owner: string; title: string; detail: string; floor_code: string }[];
};

/** Pin and legend colors per system (fixed, readable on the white plan sheet). */
export const SYSTEM_COLOR: Record<string, string> = {
  data: '#2563eb', wap: '#16a34a', av: '#7c3aed', audio: '#64748b', cam: '#eab308', security: '#dc2626',
  josh: '#f97316', lighting: '#a855f7', access: '#0f172a', power: '#0891b2', conduit: '#94a3b8',
};
export const SYSTEM_LABEL: Record<string, string> = {
  security: 'Alarm & life safety', audio: 'Audio', data: 'Data', av: 'TV & video', wap: 'Wi-Fi access points',
  cam: 'Cameras', josh: 'Josh.ai control', lighting: 'Motorized shades', access: 'Gate & door entry',
  power: 'Low-voltage power', conduit: 'Conduit',
};

export const fmtDay = (d: string | null | undefined) =>
  d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
export const num = (n: number) => n.toLocaleString('en-US');
export const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

export const allBoxes = (d: Closeout): Box[] => d.floors.flatMap((f) => f.rooms.flatMap((r) => r.boxes));

/** Where a cable lands: a numbered patch port, another point at a head-end, or another location (daisy chain). */
export function landing(destination: string): { kind: 'port'; rack: string; panel: number; port: number } | { kind: 'rack'; rack: string; at: string } | { kind: 'other'; at: string } {
  const p = /^([A-Z])-P(\d+)-(\d+)$/.exec(destination);
  if (p) return { kind: 'port', rack: p[1], panel: Number(p[2]), port: Number(p[3]) };
  const r = /^([A-Z]) (.+)$/.exec(destination);
  if (r) return { kind: 'rack', rack: r[1], at: r[2] };
  return { kind: 'other', at: destination };
}

export type PatchRow = { panel: number; port: number; cable: Cable; box: Box };
/** Each head-end's patch ports in order, plus what else lands there. */
export function headEnds(d: Closeout) {
  return d.plan.racks.map((rack) => {
    const ports: PatchRow[] = [];
    const other = new Map<string, { cable: Cable; box: Box }[]>();
    for (const box of allBoxes(d)) for (const cable of box.cables) {
      if (!cable.pulled) continue;
      const l = landing(cable.destination);
      if (l.kind === 'port' && l.rack === rack.letter) ports.push({ panel: l.panel, port: l.port, cable, box });
      else if (l.kind === 'rack' && l.rack === rack.letter) (other.get(l.at) ?? other.set(l.at, []).get(l.at)!).push({ cable, box });
    }
    ports.sort((a, b) => a.panel - b.panel || a.port - b.port);
    return { rack, ports, other: [...other.entries()].sort((a, b) => b[1].length - a[1].length) };
  });
}

const csvCell = (v: string | number | null) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** The whole cable schedule as a spreadsheet. */
export function scheduleCsv(d: Closeout): string {
  const rows: (string | number | null)[][] = [['Cable label', 'Floor', 'Room', 'Device', 'Cable type', 'Jacket color', 'Runs to', 'Est. feet', 'Status']];
  for (const b of allBoxes(d)) for (const c of b.cables)
    rows.push([c.label, b.floor_name, b.room_name, b.device, c.wire, c.color, c.destination, c.est_ft, c.pulled ? 'Installed' : b.state === 'partial' ? 'Partly run' : 'Not installed']);
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}
