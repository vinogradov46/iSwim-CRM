import { useMemo, useState } from 'react'
import { rpc, supabase, money, todayISO, dm } from '../lib'
import { useLoad, Loading, Err, Chips } from '../ui'

type Kid = { id: string; name: string; sum: number; epos: number; cash: number }
type Grp = { id: string | null; title: string; sum: number; epos: number; cash: number; n: number; kids: Kid[] }
type Row = { id: string | null; branch: string; sum: number; epos: number; cash: number; n: number; groups: Grp[] }
type Hand = { coach: string; sum: number; n: number; branches: string }
type R = { from: string; to: string; rows: Row[]; prev: number; prev_from: string; prev_to: string; handovers: Hand[] }
type Br = { id: string; name: string }

const PENGUIN = 'Центр Пингвин'
const pad = (n: number) => String(n).padStart(2, '0')
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s: string) => new Date(s + 'T12:00:00')
const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d) }
const ddmm = (s: string) => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(2, 4)}`

/** Границы «платёжного месяца»: с 25-го по 24-е. offset=0 — текущий (до сегодня), -1 — прошлый и т. д. */
function cycle(offset: number): [string, string] {
  const t = parse(todayISO())
  let y = t.getFullYear(), m = t.getMonth() // m: 0..11
  if (t.getDate() < 25) m -= 1
  m += offset
  const start = new Date(y, m, 25, 12)
  const end = new Date(y, m + 1, 24, 12)
  const to = offset === 0 ? todayISO() : iso(end)
  return [iso(start), to]
}
function calMonth(offset: number): [string, string] {
  const t = parse(todayISO())
  const start = new Date(t.getFullYear(), t.getMonth() + offset, 1, 12)
  const end = new Date(t.getFullYear(), t.getMonth() + offset + 1, 0, 12)
  const today = todayISO()
  return [iso(start), offset === 0 ? today : iso(end)]
}

/** Деньги по филиалам: период, филиалы, способ оплаты, подарочные. Только для директора. */
export default function MoneyReport({ onChild }: { onChild: (id: string) => void }) {
  const [d0, d1] = cycle(0)
  const [from, setFrom] = useState(d0)
  const [to, setTo] = useState(d1)
  const [method, setMethod] = useState<'all' | 'epos' | 'cash'>('all')
  const [gift, setGift] = useState(false)
  const [off, setOff] = useState<string[] | null>(null) // выключенные филиалы; null = по умолчанию (без Пингвина)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  const brs = useLoad(async () => ((await supabase.from('branches').select('id,name').eq('active', true).order('sort')).data || []) as Br[], [])
  const branches = brs.data || []
  const offIds = useMemo(() => off ?? branches.filter((b) => b.name === PENGUIN).map((b) => b.id), [off, branches])
  const picked = branches.filter((b) => !offIds.includes(b.id)).map((b) => b.id)
  const allOn = branches.length > 0 && picked.length === branches.length
  const valid = !!from && !!to && to >= from

  const { data: d, error } = useLoad(
    () => (brs.data && valid
      ? rpc<R>('money_report', { p_from: from, p_to: to, p_branches: allOn ? null : picked, p_gift: gift, p_method: method === 'all' ? null : method })
      : Promise.resolve(null)),
    [from, to, method, gift, picked.join(','), !!brs.data],
  )

  const toggle = (id: string) => setOff(offIds.includes(id) ? offIds.filter((x) => x !== id) : [...offIds, id])
  const preset = (r: [string, string]) => { setFrom(r[0]); setTo(r[1]) }
  const total = d ? d.rows.reduce((a, r) => a + Number(r.sum), 0) : 0
  const epos = d ? d.rows.reduce((a, r) => a + Number(r.epos), 0) : 0
  const cash = d ? d.rows.reduce((a, r) => a + Number(r.cash), 0) : 0
  const n = d ? d.rows.reduce((a, r) => a + Number(r.n), 0) : 0
  const delta = d && d.prev > 0 ? Math.round((100 * (total - d.prev)) / d.prev) : null
  const handed = d ? d.handovers.reduce((a, h) => a + Number(h.sum), 0) : 0
  const maxB = d ? Math.max(1, ...d.rows.map((r) => Number(r.sum))) : 1

  return (
    <>
      <h2>Деньги</h2>
      <div className="chips">
        <button className="chip" onClick={() => preset(cycle(0))}>с 25-го до сегодня</button>
        <button className="chip" onClick={() => preset(cycle(-1))}>прошлый 25–24</button>
        <button className="chip" onClick={() => preset(calMonth(0))}>этот месяц</button>
        <button className="chip" onClick={() => preset(calMonth(-1))}>прошлый месяц</button>
        <button className="chip" onClick={() => preset([addDays(todayISO(), -6), todayISO()])}>7 дней</button>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <input type="date" value={from} max={to || undefined} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="С даты" />
        <span className="meta">—</span>
        <input type="date" value={to} min={from || undefined} max={todayISO()} onChange={(e) => e.target.value && setTo(e.target.value)} aria-label="По дату" />
      </div>
      <Chips options={[['all', 'ЕРИП + касса'], ['epos', 'Только ЕРИП'], ['cash', 'Только касса']]} value={method} onChange={setMethod} />
      <div className="chips">
        {branches.map((b) => (
          <button key={b.id} className="chip" aria-pressed={!offIds.includes(b.id)} onClick={() => toggle(b.id)}>{b.name}</button>))}
        <button className="chip" aria-pressed={gift} onClick={() => setGift(!gift)}>🎁 подарочные</button>
      </div>
      <Err e={error} />
      {!valid && <p className="note">Дата «по» должна быть не раньше даты «с».</p>}
      {valid && !d ? <Loading /> : d && <>
        <div className="stats two">
          <div className="stat"><b>{money(total)}</b><small>BYN всего · {n} оплат{delta !== null ? ` · ${delta > 0 ? '+' : ''}${delta}% к ${ddmm(d.prev_from)}–${ddmm(d.prev_to)}` : ''}</small></div>
          <div className="stat"><b>{money(epos)}</b><small>BYN ЕРИП (EPOS)</small></div>
          <div className="stat"><b>{money(cash)}</b><small>BYN касса</small></div>
          <div className="stat"><b>{money(handed)}</b><small>BYN сдали тренеры (подтверждено)</small></div>
        </div>

        <div className="list">
          {d.rows.length === 0 && <div className="row meta">За период оплат нет</div>}
          {d.rows.map((r) => {
            const k = r.id || r.branch
            return (
              <div key={k}>
                <button className="row an-row" onClick={() => setOpen({ ...open, [k]: !open[k] })}>
                  <span className="grow"><span className="name">{open[k] ? '▾' : '▸'} {r.branch}</span><br />
                    <span className="meta">{r.n} оплат · ЕРИП {money(r.epos)} · касса {money(r.cash)}</span>
                    <span className="an-bar"><i style={{ width: `${(100 * Number(r.sum)) / maxB}%` }} /></span></span>
                  <b>{money(r.sum)}</b>
                </button>
                {open[k] && r.groups.map((g) => {
                  const gk = k + (g.id || g.title)
                  return (
                    <div key={gk} style={{ paddingLeft: 16 }}>
                      <button className="row an-row" onClick={() => setOpen({ ...open, [gk]: !open[gk] })}>
                        <span className="grow"><span className="name">{open[gk] ? '▾' : '▸'} {g.title}</span><br />
                          <span className="meta">{g.n} оплат · ЕРИП {money(g.epos)} · касса {money(g.cash)}</span></span>
                        <b>{money(g.sum)}</b>
                      </button>
                      {open[gk] && g.kids.map((c) => (
                        <button key={c.id} className="row" style={{ paddingLeft: 16 }} onClick={() => onChild(c.id)}>
                          <span className="grow"><span className="name">{c.name}</span><br />
                            <span className="meta">{Number(c.epos) ? `ЕРИП ${money(c.epos)} ` : ''}{Number(c.cash) ? `касса ${money(c.cash)}` : ''}</span></span>
                          <b>{money(c.sum)}</b>
                        </button>))}
                    </div>)
                })}
              </div>)
          })}
        </div>

        <h2>Сдали наличные тренеры</h2>
        <p className="sub">С {dm(from)} по {dm(to)}, только подтверждённые. В кассе по системе: {money(cash)} BYN.</p>
        <div className="list">
          {d.handovers.length === 0 && <div className="row meta">За период никто не сдавал</div>}
          {d.handovers.map((h) => (
            <div className="row" key={h.coach}>
              <span className="grow"><span className="name">{h.coach}</span><br /><span className="meta">{h.branches || '—'} · {h.n} сдач.</span></span>
              <b>{money(h.sum)}</b>
            </div>))}
        </div>
        <p className="note">Оплаты по дате в Минске, без отменённых. Филиал определяется по текущей группе ребёнка. Индивидуальные занятия сюда не входят.</p>
      </>}
    </>
  )
}
