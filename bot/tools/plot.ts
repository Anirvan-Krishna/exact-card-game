/** Draws small line charts with error bars as SVG files. */
interface Panel { title: string; points: { x: number; y: number; margin: number }[] }
const INK = '#191919', SOFT = '#666666', GRID = '#e7e7e7', BLUE = '#257de0';

/** Panels sit side by side. All use the same y span, so slopes can be compared. */
export function lineChart(title: string, note: string, panels: Panel[], pick: number): string {
  const W = 400, H = 260, L = 62, TOP = 118, GAP = 60, width = L + panels.length * (W + GAP);
  const range = (p: Panel) => [Math.min(...p.points.map((q) => q.y - q.margin)), Math.max(...p.points.map((q) => q.y + q.margin))];
  const need = Math.max(...panels.map((p) => range(p)[1] - range(p)[0]));
  const step = [0.5, 1, 2, 5, 10].find((s) => need / s <= 5) ?? 20;
  const floor = (p: Panel) => Math.floor(range(p)[0] / step) * step;
  const ticks = Math.max(...panels.map((p) => Math.ceil((range(p)[1] - floor(p)) / step)));
  const text = (x: number, y: number, s: string, more = '') => `<text x="${x}" y="${y}" ${more}>${s}</text>`;
  let out = '';
  panels.forEach((p, n) => {
    const x0 = L + n * (W + GAP), base = floor(p);
    const xs = p.points.map((q) => q.x), xMax = Math.max(...xs);
    const X = (v: number) => x0 + 16 + v / xMax * (W - 32), Y = (v: number) => TOP + H - (v - base) / (ticks * step) * H;
    out += text(x0, TOP - 20, p.title, `font-size="15" font-weight="600" fill="${INK}"`);
    for (let t = 0; t <= ticks; t++) {
      const v = base + t * step;
      out += `<line x1="${x0}" x2="${x0 + W}" y1="${Y(v)}" y2="${Y(v)}" stroke="${GRID}"/>`;
      out += text(x0 - 8, Y(v) + 4, `${Number(v.toFixed(1))}%`, `text-anchor="end" font-size="12" fill="${SOFT}"`);
    }
    for (const q of p.points) out += text(X(q.x), TOP + H + 20, String(q.x), `text-anchor="middle" font-size="12" fill="${SOFT}"`);
    out += text(x0 + W / 2, TOP + H + 42, 'Spite (λ)', `text-anchor="middle" font-size="12" fill="${SOFT}"`);
    for (const q of p.points) out += `<line x1="${X(q.x)}" x2="${X(q.x)}" y1="${Y(q.y - q.margin)}" y2="${Y(q.y + q.margin)}" stroke="${BLUE}" stroke-opacity="0.35" stroke-width="2"/>`;
    out += `<polyline points="${p.points.map((q) => `${X(q.x)},${Y(q.y)}`).join(' ')}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>`;
    for (const q of p.points) {
      const chosen = q.x === pick;
      out += `<circle cx="${X(q.x)}" cy="${Y(q.y)}" r="${chosen ? 7 : 4.5}" fill="${BLUE}" stroke="#ffffff" stroke-width="2"/>`;
      if (chosen) out += text(X(q.x), Y(q.y + q.margin) - 10, `λ = ${q.x}: ${q.y.toFixed(1)}%`, `text-anchor="${q.x === xMax ? 'end' : q.x === 0 ? 'start' : 'middle'}" font-size="13" font-weight="600" fill="${INK}"`);
    }
  });
  const height = TOP + H + 62;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui, 'Segoe UI', sans-serif">`
    + `<rect width="100%" height="100%" fill="#ffffff"/>${text(24, 36, title, `font-size="20" font-weight="600" fill="${INK}"`)}`
    + `${text(24, 60, note, `font-size="13" fill="${SOFT}"`)}${out}</svg>\n`;
}
