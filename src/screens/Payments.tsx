import { useState } from 'react'
import { rpc, supabase, money, dm, todayISO, hm, phonePretty, priceFor, PRICE, lw, type Me } from '../lib'
import { useLoad, useDebounced, Loading, Err, Pill, Chips, toast, Sheet } from '../ui'
import Indiv from './Indiv'
import { parseEposPdf } from '../epos'
import PaySheet from './PaySheet'
import ChildCard from './ChildCard'

export default function Payments({ me }: { me: Me }) {
  const [view, setView] = useState<'in' | 'groups' | 'cash' | 'indiv'>('in')
  return (
    <>
      <Chips options={[['in', 'Входящие EPOS'], ['groups', 'Кто оплатил'], ['cash', 'Наличные'], ['indiv', 'Индивидуальные']]} value={view} onChange={setView} />
      {view === 'in' ? <Incoming me={me} /> : view === 'groups' ? <ByGroup /> : view === 'indiv' ? <Indiv me={me} /> : <CashOverview />}
    </>
  )
}

function Incoming({ me }: { me: Me }) {
  const { data, error, reload } = useLoad(async () => {
    const { data, error } = await supabase.from('bot_payments').select('*').eq('status', 'new').order('paid_at')
    if (error) throw error
    const withMatch = await Promise.all((data || []).map(async (b: any) => ({ ...b, cands: await rpc<any[]>('match_bot_payment', { p_id: b.id }).catch(() => []), dupes: await rpc<any[]>('bot_existing_payments', { p_id: b.id }).catch(() => []) })))
    return withMatch
  }, [])
  const [busy, setBusy] = useState(false)
  const [pay, setPay] = useState<{ child: string; b: any } | null>(null)
  const [pick, setPick] = useState<any | null>(null)
  const [split, setSplit] = useState<any | null>(null)
  const [bulk, setBulk] = useState(false)
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const found = useLoad(() => (pick && dq.length >= 2 ? rpc<any[]>('search_children', { p_q: dq, p_limit: 10 }) : Promise.resolve([])), [dq, !!pick])

  async function upload(f: File) {
    setBusy(true)
    try {
      const { rows, total } = await parseEposPdf(f)
      const sum = Math.round(rows.reduce((a, r) => a + r.amount, 0) * 100) / 100
      if (!rows.length) throw new Error('В файле не найдено ни одной оплаты. Это точно реестр платежей EPOS в PDF?')
      if (total != null && Math.abs(sum - total) > 0.01) toast(`Внимание: сумма строк ${money(sum)} не совпала с итогом ${money(total)}`)
      const r: any = await rpc('import_epos_rows', { p_rows: rows })
      toast(`Загружено новых: ${r.added}. Уже были: ${r.already_loaded}. До старта учёта: ${r.before_start_date}`)
      reload()
    } catch (e: any) { toast(e.message) }
    setBusy(false)
  }
  async function link(b: any, paymentId: string) {
    try { await rpc('link_bot_payment', { p_bot: b.id, p_payment: paymentId }); toast('Привязано к уже проведённой оплате, не задвоено'); reload() } catch (e: any) { toast(e.message) }
  }
  async function already(b: any) {
    if (!window.confirm('Оплата уже внесена вручную, но я не нашёл её в списке? Тогда строка просто уберётся из очереди. Убрать?')) return
    try { await rpc('ignore_bot_payment', { p_id: b.id, p_reason: 'проведена вручную' }); toast('Убрано: оплата уже проведена'); reload() } catch (e: any) { toast(e.message) }
  }
  async function quick(b: any, childId: string) {
    if (b.dupes?.length && !window.confirm('Похоже, эта оплата уже проведена вручную. Всё равно провести ещё раз? (оплата задвоится)')) return
    const plan = (await rpc<any[]>('plan_from_amount', { p_amount: b.amount }))[0]
    if (!plan) return setPay({ child: childId, b })
    try {
      await rpc('record_payment', { p_child: childId, p_amount: b.amount, p_method: 'epos', p_plan_type: plan.plan_type, p_lessons: plan.lessons, p_family_discount: plan.family_discount, p_bot_payment: b.id })
      toast('Проведено'); reload()
    } catch (e: any) { toast(e.message) }
  }
  async function ignore(b: any) {
    try { await rpc('ignore_bot_payment', { p_id: b.id, p_reason: 'не за плавание / дубль' }); toast('Убрано из списка'); reload() } catch (e: any) { toast(e.message) }
  }
  return (
    <>
      <div className="note">Скачайте в кабинете EPOS «Реестр платежей» в PDF и загрузите сюда. Повторная загрузка того же периода ничего не задвоит.</div>
      <label className="btn" style={{ textAlign: 'center', textTransform: 'none', letterSpacing: 0, fontSize: 15, color: 'var(--accent-ink)' }}>
        {busy ? 'Читаю отчёт…' : 'Загрузить отчёт EPOS (PDF)'}
        <input type="file" accept="application/pdf" hidden disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      </label>
      <Err e={error} />
      <h2>Ждут разбора · {data?.length ?? '…'}</h2>
      {!!data && data.filter(sure).length > 1 && <button className="btn" onClick={() => setBulk(true)}>Провести все однозначные ({data.filter(sure).length})</button>}
      {!data ? <Loading /> : (
        <div className="list">
          {data.length === 0 && <div className="row meta">Всё разобрано</div>}
          {data.map((b: any) => (
            <div className="miss" key={b.id}>
              <div className="bot">{money(b.amount)} BYN · {b.paid_at ? new Date(b.paid_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}{'\n'}Плательщик: {b.payer || '(не указан)'}{b.lessons ? `\nПо сумме: ${b.lessons} зан.` : '\nСумма не по прайсу'}</div>
              {b.dupes?.length > 0 && <>
                <div className="warnbox">Похоже, уже проведена вручную. Нажмите на неё, чтобы привязать, и она не задвоится:</div>
                <div className="chips">{b.dupes.map((d: any) => <button key={d.payment_id} className="chip" onClick={() => link(b, d.payment_id)}>{d.child_name} · {money(d.amount)} · {dm(String(d.paid_at).slice(0, 10))}{d.name_match ? ' ✓' : ''}</button>)}</div>
              </>}
              {b.cands.length === 1 ? <>
                <div className="okbox">{b.cands[0].child_name} · {b.cands[0].reason}</div>
                <div className="acts"><button className="btn sm okb" onClick={() => quick(b, b.cands[0].child_id)}>Провести</button><button className="btn sm ghost" onClick={() => { setPick(b); setQ('') }}>Другой ребёнок</button><button className="btn sm ghost" onClick={() => already(b)}>Уже проведена</button></div>
              </> : b.cands.length > 1 ? <>
                <div className="warnbox">Подходят несколько. За кого оплата?</div>
                <div className="chips">{b.cands.map((c: any) => <button key={c.child_id} className="chip" onClick={() => quick(b, c.child_id)}>{c.child_name}</button>)}<button className="chip" onClick={() => { setPick(b); setQ('') }}>Другой…</button><button className="chip" onClick={() => already(b)}>Уже проведена</button></div>
              </> : <>
                <div className="warnbox">Ребёнок не найден автоматически</div>
                <div className="acts"><button className="btn sm" onClick={() => { setPick(b); setQ(b.payer?.split(' ')[0] || '') }}>Выбрать ребёнка</button><button className="btn sm ghost" onClick={() => already(b)}>Уже проведена</button><button className="btn sm ghost" onClick={() => ignore(b)}>Не за плавание</button></div>
              </>}
              <button className="btn sm ghost" onClick={() => setSplit(b)}>Разделить на нескольких детей</button>
              {pick?.id === b.id && <>
                <input autoFocus placeholder="Фамилия ребёнка или родителя" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="list">{(found.data || []).map((c: any) => <button key={c.child_id} className="row" onClick={() => { setPick(null); setPay({ child: c.child_id, b }) }}><span className="grow"><span className="name">{c.full_name}</span><br /><span className="meta">{c.groups} · {phonePretty(c.phone)}</span></span></button>)}</div>
              </>}
            </div>
          ))}
        </div>
      )}
      {bulk && data && <BulkSheet items={data.filter(sure)} onClose={(ok) => { setBulk(false); if (ok) reload() }} />}
      {split && <SplitSheet b={split} onClose={(ok) => { setSplit(null); if (ok) reload() }} />}
      {pay && <PaySheet childId={pay.child} me={me} incoming={{ id: pay.b.id, amount: Number(pay.b.amount), payer: pay.b.payer, lessons: pay.b.lessons }} onClose={(ok) => { setPay(null); if (ok) reload() }} />}
    </>
  )
}

/** Фамилия и имя плательщика точно совпали с ребёнком (ё = е). */
const nameKey = (s: string) => s.trim().toLowerCase().replace(/ё/g, 'е').split(/\s+/).slice(0, 2).join(' ')
const exactName = (payer: string | null, child: string) => !!payer && payer.trim().split(/\s+/).length >= 2 && nameKey(payer) === nameKey(child)

/** Платёж, который можно провести без раздумий: один кандидат, сумма по прайсу, не дубль уже внесённого вручную. */
const sure = (b: any) => b.cands?.length === 1 && !!b.lessons && !(b.dupes?.length)

function BulkSheet({ items, onClose }: { items: any[]; onClose: (ok: boolean) => void }) {
  // совпадение по плательщику или ФИО родителя включено сразу; совпадение только по фамилии ребёнка нужно отметить самим
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(items.map((b) => [b.id, b.cands[0].tier <= 2 || exactName(b.payer, b.cands[0].child_name)])))
  const [busy, setBusy] = useState(false)
  const chosen = items.filter((b) => on[b.id])
  const sum = chosen.reduce((a, b) => a + Number(b.amount), 0)
  async function run() {
    setBusy(true)
    let ok = 0; const bad: string[] = []
    for (const b of chosen) {
      try {
        const plan = (await rpc<any[]>('plan_from_amount', { p_amount: b.amount }))[0]
        if (!plan) throw new Error('сумма не по прайсу')
        await rpc('record_payment', { p_child: b.cands[0].child_id, p_amount: b.amount, p_method: 'epos', p_plan_type: plan.plan_type, p_lessons: plan.lessons, p_family_discount: plan.family_discount, p_bot_payment: b.id })
        ok++
      } catch (e: any) { bad.push(`${b.cands[0].child_name}: ${e.message}`) }
    }
    setBusy(false)
    toast(bad.length ? `Проведено ${ok}, не вышло ${bad.length}: ${bad.slice(0, 2).join('; ')}` : `Проведено: ${ok}`)
    onClose(ok > 0)
  }
  return (
    <Sheet onClose={() => !busy && onClose(false)}>
      <h2>Провести однозначные</h2>
      <div className="note">Проверьте список. Платёж пройдёт как оплата EPOS за выбранного ребёнка, число занятий по сумме. Совпадения только по фамилии ребёнка отключены, включите их вручную, если уверены. Если фамилия и имя совпали точно, галочка уже стоит.</div>
      <div className="list">
        {items.map((b) => (
          <label className="row" key={b.id} style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={!!on[b.id]} onChange={(e) => setOn({ ...on, [b.id]: e.target.checked })} style={{ width: 22, height: 22, padding: 0, flex: 'none' }} />
            <span className="grow cols"><span className="name">{b.cands[0].child_name}</span>
              <span className="meta">{money(b.amount)} BYN · {b.lessons} {lw(b.lessons)} · {b.cands[0].reason}</span>
              <span className="meta">плательщик: {b.payer}</span></span>
          </label>
        ))}
      </div>
      <button className="btn" disabled={busy || !chosen.length} onClick={run}>{busy ? 'Провожу…' : `Провести ${chosen.length} · ${money(sum)} BYN`}</button>
    </Sheet>
  )
}

function ByGroup() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const sum = useLoad(() => rpc<any[]>('payment_summary', { p_month: month + '-01' }), [month])
  const [open, setOpen] = useState<string | null>(null)
  const [card, setCard] = useState<string | null>(null)
  const det = useLoad(() => (open ? rpc<any[]>('payment_status', { p_month: month + '-01', p_group: open }) : Promise.resolve([])), [open, month])
  const ST: Record<string, [string, string]> = { paid: ['Оплачено', 'p-ok'], balance: ['Есть остаток', 'p-acc'], frozen: ['Заморожен', 'p-mut'], unpaid: ['Не оплачено', 'p-bad'] }
  return (
    <>
      <input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setOpen(null) }} aria-label="Месяц" />
      <Err e={sum.error} />
      {!sum.data ? <Loading /> : (
        <div className="list">
          {sum.data.map((g: any) => (
            <div key={g.group_id}>
              <button className="row" onClick={() => setOpen(open === g.group_id ? null : g.group_id)}>
                <span className="time">{hm(g.start_time)}</span>
                <span className="grow"><span className="name">{g.branch} · {g.coach || ''}</span><br />
                  <span className="meta">{g.total} детей: оплатили {g.paid}, остаток {g.balance}, не оплатили {g.unpaid}{g.frozen ? `, заморожено ${g.frozen}` : ''}</span><br />
                  <span className="meta">касса {money(g.cash)} · EPOS {money(g.epos)}</span></span>
                <Pill c={g.unpaid ? 'p-bad' : 'p-ok'}>{g.unpaid ? `не опл. ${g.unpaid}` : 'все'}</Pill>
              </button>
              {open === g.group_id && (det.data ? det.data.map((c: any) => (
                <button className="row" key={c.child_id} style={{ paddingLeft: 28 }} onClick={() => setCard(c.child_id)}>
                  <span className="grow"><span className="name">{c.child_name}</span><br />
                    <span className="meta">{Number(c.paid_cash) ? `касса ${money(c.paid_cash)} ` : ''}{Number(c.paid_epos) ? `EPOS ${money(c.paid_epos)} ` : ''}{c.last_paid_at ? `· ${dm(c.last_paid_at.slice(0, 10))}` : ''}{c.state === 'balance' ? `остаток ${c.lessons_left}` : ''}</span><br />
                    <span className="meta phone">{phonePretty(c.phone)}</span></span>
                  <Pill c={ST[c.state][1]}>{ST[c.state][0]}</Pill>
                </button>)) : <Loading />)}
            </div>
          ))}
          {sum.data.length === 0 && <div className="row meta">Нет групп</div>}
        </div>
      )}
      {card && <ChildCard id={card} onClose={() => setCard(null)} />}
    </>
  )
}

function CashOverview() {
  const { data, error, reload } = useLoad(() => rpc<any[]>('cash_overview'), [])
  const total = (data || []).reduce((a, r) => a + Number(r.on_hand) + Number(r.pending), 0)
  const [who, setWho] = useState<any>(null)
  return (
    <>
      <p className="sub">Сколько наличных сейчас у каждого сотрудника: принято в кассу минус сдано. «Ждёт» — сдал, но получение ещё не подтверждено (подтверждается на вкладке «Сегодня»). Нажмите на сотрудника, чтобы увидеть историю сдач или отметить, что он сдал наличные.</p>
      <Err e={error} />
      {!data ? <Loading /> : <div className="list">
        {data.length === 0 && <div className="row meta">Наличных оплат ещё не было</div>}
        {data.map((r: any) => <button className="row" key={r.staff_id} onClick={() => setWho(r)}>
          <span className="grow"><span className="name">{r.full_name}</span><br />
            <span className="meta">{Number(r.pending) ? `ждёт подтверждения ${money(r.pending)} BYN · ` : ''}{r.last_handover ? `последняя сдача ${dm(r.last_handover.slice(0, 10))}` : 'ещё не сдавал(а)'}</span></span>
          <Pill c={Number(r.on_hand) > 0 ? 'p-warn' : 'p-ok'}>{money(r.on_hand)} BYN</Pill>
        </button>)}
      </div>}
      <div className="calc">Всего вне кассы: {money(total)} BYN</div>
      {who && <CashSheet who={who} onClose={() => setWho(null)} onDone={() => { setWho(null); reload() }} />}
    </>
  )
}

function CashSheet({ who, onClose, onDone }: { who: any; onClose: () => void; onDone: () => void }) {
  const hist = useLoad(() => rpc<any[]>('cash_history', { p_coach: who.staff_id }), [])
  const [amt, setAmt] = useState(String(Number(who.on_hand) > 0 ? Number(who.on_hand) : ''))
  const [busy, setBusy] = useState(false)
  const [date, setDate] = useState(todayISO())
  const on = Number(who.on_hand)
  async function cancel(h: any) {
    const reason = window.prompt(`Отменить сдачу ${money(h.amount)} BYN от ${dm(h.created_at.slice(0, 10))}? Напишите причину:`)
    if (reason === null) return
    if (!reason.trim()) return toast('Укажите причину отмены')
    setBusy(true)
    try { await rpc('cancel_handover', { p_id: h.id, p_reason: reason }); toast('Сдача отменена'); onDone() } catch (e: any) { toast(e.message); setBusy(false) }
  }
  async function receive() {
    const v = parseFloat(amt.replace(',', '.'))
    if (!(v > 0) || v > on + 0.001) return toast(`Сумма от 0 до ${money(on)} BYN`)
    setBusy(true)
    try { await rpc('office_receive_cash_on', { p_coach: who.staff_id, p_amount: v, p_date: date || null }); toast('Сдача записана'); onDone() } catch (e: any) { toast(e.message); setBusy(false) }
  }
  return (
    <Sheet onClose={onClose}>
      <h2>{who.full_name}</h2>
      <p className="sub">На руках {money(on)} BYN{Number(who.pending) ? `, ещё ${money(who.pending)} BYN ждёт подтверждения` : ''}.</p>
      {on > 0 && <>
        <div><label htmlFor="rc">Сдал(а) сейчас, BYN</label><input id="rc" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></div>
        <div><label htmlFor="rd">Дата сдачи</label><input id="rd" type="date" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <button className="btn" disabled={busy} onClick={receive}>Принял(а) наличные</button>
      </>}
      <h2>История сдач</h2>
      {!hist.data ? <Loading /> : <div className="list">{hist.data.length === 0 && <div className="row meta">Ещё не сдавал(а)</div>}
        {hist.data.map((h: any) => <div className="row" key={h.id}><span className="grow"><span className="name">{money(h.amount)} BYN</span><br />
          <span className="meta">{dm(h.created_at.slice(0, 10))}{h.confirmed_by_name ? ` · принял(а) ${h.confirmed_by_name}` : ''}</span></span>
          <span className={`pill ${h.status === 'confirmed' ? 'p-ok' : 'p-warn'}`}>{h.status === 'confirmed' ? 'Получено' : 'Ждёт'}</span>
          <button className="btn ghost" style={{ width: 'auto', marginLeft: 8 }} disabled={busy} onClick={() => cancel(h)}>Отменить</button></div>)}</div>}
      <button className="btn ghost" onClick={onClose}>Закрыть</button>
    </Sheet>
  )
}

/** по сумме платежа понять, что оплачено: пробное, разовое или абонемент на N занятий (в т.ч. со скидкой семьи) */
function guessPlan(a: number): { plan: string; lessons: number; fam: boolean } | null {
  if (Math.abs(a - PRICE.trial) < 0.01) return { plan: 'trial', lessons: 1, fam: false }
  for (let n = 1; n <= 40; n++) if (Math.abs(priceFor(n, false) - a) <= 0.5) return { plan: n === 1 ? 'single' : 'count', lessons: n, fam: false }
  return null
}

type Part = { child: { id: string; name: string } | null; amount: string; lessons: string }

function SplitRow({ p, onChange, onRemove, canRemove }: { p: Part; onChange: (x: Part) => void; onRemove: () => void; canRemove: boolean }) {
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const found = useLoad(() => (!p.child && dq.length >= 2 ? rpc<any[]>('search_children', { p_q: dq, p_limit: 6 }) : Promise.resolve([])), [dq, !!p.child])
  const a = parseFloat(p.amount.replace(',', '.'))
  const g = a > 0 ? guessPlan(a) : null
  return (
    <div className="miss">
      {p.child ? <div className="okbox">{p.child.name} <button className="chip" onClick={() => onChange({ ...p, child: null })}>Другой</button></div> : <>
        <input placeholder="Фамилия ребёнка" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="list">{(found.data || []).map((c: any) => <button key={c.child_id} className="row" onClick={() => { onChange({ ...p, child: { id: c.child_id, name: c.full_name } }); setQ('') }}><span className="grow"><span className="name">{c.full_name}</span><br /><span className="meta">{c.groups}</span></span></button>)}</div>
      </>}
      <label>Сколько за этого ребёнка, BYN</label>
      <input inputMode="decimal" value={p.amount} onChange={(e) => onChange({ ...p, amount: e.target.value })} />
      {a > 0 && (g ? <p className="sub">{g.plan === 'trial' ? 'Пробное' : g.plan === 'single' ? 'Разовое занятие' : `Абонемент: ${g.lessons} ${lw(g.lessons)}${g.fam ? ' со скидкой семьи' : ''}`}</p>
        : <><div className="warnbox">Сумма не по прайсу. Укажите, сколько занятий оплачено</div><input inputMode="numeric" placeholder="Занятий" value={p.lessons} onChange={(e) => onChange({ ...p, lessons: e.target.value })} /></>)}
      {canRemove && <button className="btn sm ghost" onClick={onRemove}>Убрать</button>}
    </div>
  )
}

function SplitSheet({ b, onClose }: { b: any; onClose: (ok: boolean) => void }) {
  const total = Number(b.amount)
  const [parts, setParts] = useState<Part[]>([{ child: null, amount: '', lessons: '' }, { child: null, amount: '', lessons: '' }])
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const sum = Math.round(parts.reduce((x, p) => x + (parseFloat(p.amount.replace(',', '.')) || 0), 0) * 100) / 100
  const left = Math.round((total - sum) * 100) / 100
  function setPart(i: number, x: Part) {
    const next = parts.map((p, k) => (k === i ? x : p))
    // для двоих: вторая сумма подставляется как остаток
    if (next.length === 2 && i === 0) { const a = parseFloat(x.amount.replace(',', '.')); if (a > 0 && a < total) next[1] = { ...next[1], amount: String(Math.round((total - a) * 100) / 100) } }
    setParts(next)
  }
  async function save() {
    const items: any[] = []
    for (const p of parts) {
      const a = parseFloat(p.amount.replace(',', '.'))
      if (!p.child) return setErr('Выберите ребёнка в каждой строке')
      if (!(a > 0)) return setErr('Укажите сумму для каждого ребёнка')
      const g = guessPlan(a)
      const n = g ? g.lessons : parseInt(p.lessons)
      if (!n || n < 1) return setErr(`Для ${p.child.name} укажите число занятий`)
      items.push({ child: p.child.id, amount: a, plan_type: g ? g.plan : n === 1 ? 'single' : 'count', lessons: n, family_discount: g?.fam ?? false })
    }
    if (new Set(items.map((x) => x.child)).size !== items.length) return setErr('Один ребёнок выбран дважды')
    if (Math.abs(left) > 0.009) return setErr(`Сумма частей ${money(sum)} не равна платежу ${money(total)}`)
    setBusy(true); setErr(null)
    try { await rpc('record_split_payment', { p_bot: b.id, p_items: items }); toast(`Проведено на ${items.length} детей`); onClose(true) }
    catch (e: any) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet onClose={() => onClose(false)}>
      <h2>Разделить оплату</h2>
      <p className="sub">EPOS {money(total)} BYN{b.payer ? ` от ${b.payer}` : ''}. Разнесите сумму по детям.</p>
      {parts.map((p, i) => <SplitRow key={i} p={p} onChange={(x) => setPart(i, x)} canRemove={parts.length > 2} onRemove={() => setParts(parts.filter((_, k) => k !== i))} />)}
      {parts.length < 5 && <button className="btn sm ghost" onClick={() => setParts([...parts, { child: null, amount: left > 0 ? String(left) : '', lessons: '' }])}>+ ещё ребёнок</button>}
      <div className={left === 0 ? 'okbox' : 'warnbox'}>{left === 0 ? 'Сумма сошлась' : left > 0 ? `Осталось разнести: ${money(left)} BYN` : `Лишнее: ${money(-left)} BYN`}</div>
      <Err e={err} />
      <button className="btn" disabled={busy} onClick={save}>{busy ? 'Проводим…' : 'Провести'}</button>
      <button className="btn ghost" onClick={() => onClose(false)}>Отмена</button>
    </Sheet>
  )
}
