import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, dayNumber, formatDate, fromDayNumber, weekStart } from '../core/dates';

export interface Series {
  name: string;
  kind: 'line' | 'dots' | 'bars' | 'dash';
  /** A CSS custom property name. */
  color: string;
  points: { date: string; value: number }[];
}
interface Props {
  title: string;
  note?: string;
  series: Series[];
  from: string;
  to: string;
  format: (value: number) => string;
  /** A labelled dashed line, such as a target. */
  limit?: { name: string; value: number };
  fromZero?: boolean;
  /** Days each bar covers. */
  barDays?: number;
  empty: string;
}

const HEIGHT = 200;
const PAD = { top: 16, right: 12, bottom: 24, left: 44 };

function ticks(min: number, max: number): number[] {
  const rough = (max - min) / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

export function Chart({ title, note, series, from, to, format, limit, fromZero, barDays = 1, empty }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(260, e!.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const shown = series.filter((s) => s.points.length > 0);
  const dates = [...new Set(shown.flatMap((s) => s.points.map((p) => p.date)))].sort();
  const values = shown.flatMap((s) => s.points.map((p) => p.value)).concat(limit ? [limit.value] : []);
  const scale = ticks(fromZero ? 0 : Math.min(...values), Math.max(...values, fromZero ? 1 : -Infinity));
  const [lo, hi] = [scale[0]!, scale.at(-1)!];
  // Weekly bars need room for whole weeks at both ends.
  const start = dayNumber(barDays > 1 ? weekStart(from) : from);
  const span = Math.max(1, dayNumber(barDays > 1 ? addDays(weekStart(to), 6) : to) - start);
  const inner = width - PAD.left - PAD.right;
  const hasBars = shown.some((s) => s.kind === 'bars');
  const slot = (inner / (span + 1)) * barDays;
  // Bars sit in the middle of the days they cover; points sit on their day.
  const x = (date: string) =>
    PAD.left + (hasBars ? ((dayNumber(date) - start + barDays / 2) / (span + 1)) * inner : ((dayNumber(date) - start) / span) * inner);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * (HEIGHT - PAD.top - PAD.bottom);
  const labels = [from, fromDayNumber(start + Math.round(span / 2)), to];

  function nearest(clientX: number) {
    const left = box.current!.getBoundingClientRect().left;
    let best = dates[0]!;
    for (const d of dates) if (Math.abs(x(d) - (clientX - left)) < Math.abs(x(best) - (clientX - left))) best = d;
    setActive(best);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = active ? dates.indexOf(active) : dates.length;
    setActive(dates[Math.min(dates.length - 1, Math.max(0, i + (e.key === 'ArrowLeft' ? -1 : 1)))]!);
  }

  const when = (date: string) => (barDays > 1 ? `Week of ${formatDate(date)}` : formatDate(date));
  const at = (date: string) => shown.flatMap((s) => {
    const p = s.points.find((q) => q.date === date);
    return p ? [{ s, value: p.value }] : [];
  });

  return (
    <section class="chart">
      <h2>{title}</h2>
      {note && <p>{note}</p>}
      {shown.length > 1 && (
        <ul class="legend">
          {shown.map((s) => <li key={s.name}><i class={s.kind} style={{ '--c': `var(${s.color})` } as never} />{s.name}</li>)}
        </ul>
      )}
      <div ref={box} class="plot">
        {shown.length === 0 ? <p class="empty">{empty}</p> : (
          <>
            <svg
              width={width} height={HEIGHT} tabIndex={0} role="img"
              aria-label={`${title}, ${formatDate(from)} to ${formatDate(to)}. Use the arrow keys to read values, or open the table below.`}
              onPointerMove={(e) => nearest(e.clientX)} onPointerDown={(e) => nearest(e.clientX)}
              onPointerLeave={() => setActive(null)} onBlur={() => setActive(null)} onKeyDown={onKey}
            >
              {scale.map((v) => (
                <g key={v}>
                  <line class={v === 0 ? 'axis' : 'grid'} x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} />
                  <text x={PAD.left - 8} y={y(v) + 4} text-anchor="end">{format(v)}</text>
                </g>
              ))}
              {labels.map((d, i) => (
                <text key={i} x={PAD.left + (i / 2) * inner} y={HEIGHT - 6} text-anchor={i === 0 ? 'start' : i === 1 ? 'middle' : 'end'}>{formatDate(d)}</text>
              ))}
              {shown.filter((s) => s.kind === 'bars').map((s) => s.points.map((p) => {
                const w = Math.max(1, Math.min(24, slot - 2));
                const h = Math.max(0, y(lo) - y(p.value));
                const r = Math.min(4, w / 2, h);
                return <path key={p.date} fill={`var(${s.color})`} opacity={active && active !== p.date ? 0.55 : 1}
                  d={`M${x(p.date) - w / 2},${y(lo)}v${r - h}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z`} />;
              }))}
              {limit && (
                <g>
                  <line class="limit" x1={PAD.left} x2={width - PAD.right} y1={y(limit.value)} y2={y(limit.value)} />
                  <text class="limit-label" x={width - PAD.right} y={y(limit.value) - 5} text-anchor="end">{limit.name} {format(limit.value)}</text>
                </g>
              )}
              {active && !hasBars && <line class="axis" x1={x(active)} x2={x(active)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />}
              {shown.filter((s) => s.kind === 'dots').map((s) => s.points.map((p) => <circle key={p.date} cx={x(p.date)} cy={y(p.value)} r={dates.length > 60 ? 2.5 : 4} fill={`var(${s.color})`} class="dot" />))}
              {shown.filter((s) => s.kind === 'line' || s.kind === 'dash').map((s) => (
                <g key={s.name}>
                  <polyline class={s.kind} stroke={`var(${s.color})`} points={s.points.map((p) => `${x(p.date)},${y(p.value)}`).join(' ')} />
                  {s.kind === 'line' && s.points.length > 0 && <circle class="dot" r={4} fill={`var(${s.color})`} cx={x(s.points.at(-1)!.date)} cy={y(s.points.at(-1)!.value)} />}
                </g>
              ))}
            </svg>
            {active && (
              <div class="tip" style={x(active) > width / 2 ? { right: `${width - x(active) + 10}px` } : { left: `${x(active) + 10}px` }}>
                <small>{when(active)}</small>
                {at(active).map(({ s, value }) => <p key={s.name}><i style={{ background: `var(${s.color})` }} /><b>{format(value)}</b> {s.name}</p>)}
                {limit && <p><i class="dashkey" /><b>{format(limit.value)}</b> {limit.name}</p>}
              </div>
            )}
          </>
        )}
      </div>
      {shown.length > 0 && (
        <details>
          <summary>Show as a table</summary>
          <div class="scroll">
            <table>
              <thead><tr><th>{barDays > 1 ? 'Week of' : 'Date'}</th>{shown.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
              <tbody>
                {[...dates].reverse().map((d) => (
                  <tr key={d}><td>{formatDate(d)}</td>{shown.map((s) => {
                    const p = s.points.find((q) => q.date === d);
                    return <td key={s.name}>{p ? format(p.value) : ''}</td>;
                  })}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {limit && <p>{limit.name}: {format(limit.value)}</p>}
        </details>
      )}
    </section>
  );
}
