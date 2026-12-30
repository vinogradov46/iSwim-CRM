import { useState, useEffect } from 'react'
import { rpc, money, lw, perLesson, priceFor, PRICE, DISCOUNTS, todayISO, isScoped, type Me } from '../lib'
import { Sheet, Err, toast } from '../ui'

type Plan = 'count' | 'single' | 'trial' | 'month' | 'annual' | 'event' | 'gift'
const REASONS = ['ЕПАМ', 'Второй ребёнок', 'Друг', 'Акция']
const off = (b: number, d: number) => Math.round(b * (100 - d)) / 100
/** Оплата: тренер — наличные в кассу, офис — EPOS (или из входящей оплаты) */
export default function PaySheet({ childId, me, onClose, incoming, plan: initPlan }: {
  childId: string; me: Me; onClose: (ok: boolean) => void; plan?: Plan
  incoming?: { id: string; amount: number; payer: string | null; lessons: number | null }
}) {
  const office = me.role !== 'coach'
  const [plan, setPlan] = useState<Plan>(initPlan ?? 'count')
  const [n, setN] = useState(incoming?.lessons || 8)
  const [disc, setDisc] = useState(0)
  const [reason, setReason] = useState('')
  const [amt, setAmt] = useState<string>(incoming ? String(incoming.amount) : initPlan === 'trial' ? String(PRICE.trial) : String(priceFor(8)))
  const [method, setMethod] = useState<'cash' | 'epos'>(incoming ? 'epos' : me.role === 'coach' ? 'cash' : 'epos')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [confirmOdd, setConfirmOdd] = useState(false)
  const [paidOn, setPaidOn] = useState('')
  const [annualOk, setAnnualOk] = useState(true)
  useEffect(() => { rpc<boolean>('annual_allowed', { p_child: childId }).then((v) => setAnnualOk(v !== false)).catch(() => {}) }, [childId])

  const canDisc = (p: Plan) => p === 'count' || p === 'single' || p === 'trial' || p === 'annual'
  const base = (p: Plan, k: number) => p === 'trial' ? PRICE.trial : p === 'single' ? PRICE.single * k : p === 'count' ? priceFor(k) : p === 'annual' ? (k === 8 ? PRICE.annual : 0) : 0
  const suggest = (p: Plan, k: number, d: number) => (canDisc(p) ? off(base(p, k), d) : 0)
  const dd = canDisc(plan) ? disc : 0
  function upd(p: Plan, k: number, d: number) {
    setPlan(p); setN(k); setDisc(d); setConfirmOdd(false); setErr(null)
    if (!incoming) setAmt(p === 'month' || p === 'event' || p === 'gift' || (p === 'annual' && k !== 8) ? '' : String(suggest(p, k, d)))
  }
  const dtxt = dd ? ` − ${dd}% = ${money(suggest(plan, n, dd))} BYN` : ''
  const calc = plan === 'count' ? `${n} × ${money(perLesson(n))} = ${money(priceFor(n))} BYN${dtxt}`
    : plan === 'trial' ? `Пробное: ${PRICE.trial} BYN${dtxt}` : plan === 'single' ? `Разовое: ${n} × ${PRICE.single} = ${money(PRICE.single * n)} BYN${dtxt}` : plan === 'annual' ? (n === 8 ? `Годовой: ${PRICE.annual} BYN в месяц${dtxt}, 8 занятий каждый месяц` : `Годовой: ${n} ${lw(n)} в месяц каждый месяц. Сумму введите вручную`) : plan === 'gift' ? `Подарок: ${n} ${lw(n)}, бесплатно, действует 60 дней` : plan === 'event' ? 'Соревнования и прочее: не влияет на абонемент и остаток занятий' : 'Месяц: сумма вручную'
  const a = parseFloat(amt.replace(',', '.'))
  const expected = suggest(plan, n, dd)
  const mismatch = incoming && canDisc(plan) && plan !== 'annual' && Math.abs(expected - a) > 0.5

  async function save() {
    if (plan === 'gift') {
      setBusy(true); setErr(null)
      try { await rpc('give_gift', { p_child: childId, p_lessons: n, p_note: note.trim() || null }); toast(`Подарок записан: ${n} ${lw(n)}`); onClose(true) }
      catch (e: any) { setErr(e.message); setBusy(false) }
      return
    }
    if (!(a > 0)) return setErr('Введите сумму больше нуля')
    if (office && dd > 0 && !reason.trim()) return setErr('Укажите причину скидки')
    if (plan === 'event' && !note.trim()) return setErr('Укажите, за что оплата (например: Соревнования 22.11)')
    if (plan === 'count' && !incoming && Math.abs(expected - a) > 0.5 && !confirmOdd) { setConfirmOdd(true); return setErr(`Сумма ${money(a)} не совпадает с прайсом (${money(expected)}). Нажмите «Записать» ещё раз, если всё верно`) }
    setBusy(true); setErr(null)
    try {
      // защита от двойного ввода: такая же сумма за этого ребёнка за последние сутки
      if (!incoming) {
        const [same] = await rpc<any[]>('recent_same_payment', { p_child: childId, p_amount: a }).catch(() => [])
        if (same && !window.confirm(`Такая оплата уже внесена: ${money(same.amount)} BYN, ${same.method === 'cash' ? 'касса' : 'EPOS'}, ${new Date(same.paid_at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${same.by_name ? ', ' + same.by_name : ''}.\n\nВнести ещё раз?`)) return setBusy(false)
      }
      if (plan === 'event') await rpc('record_event_payment', { p_child: childId, p_amount: a, p_method: method, p_note: note, p_bot_payment: incoming?.id ?? null })
      else await rpc('record_payment', { p_child: childId, p_amount: a, p_method: method, p_plan_type: plan,
        p_lessons: plan === 'count' || plan === 'single' || plan === 'annual' ? n : null, p_family_discount: false, p_bot_payment: incoming?.id ?? null,
        p_discount: office ? dd : 0, p_discount_reason: office && dd ? reason : null,
        p_paid_on: office && !incoming && paidOn && paidOn < todayISO() ? paidOn : null })
      toast(`Записано: ${money(a)} BYN`); onClose(true)
    } catch (e: any) { setErr(e.message); setBusy(false) }
  }
  return (
    <Sheet onClose={() => onClose(false)}>
      <h2>Оплата</h2>
      {incoming ? <p className="sub">EPOS {money(incoming.amount)} BYN{incoming.payer ? ` от ${incoming.payer}` : ''}</p>
        : me.role === 'coach' ? <p className="sub">Наличные в кассу</p>
        : plan === 'gift' ? <p className="sub">Без оплаты, в выручку не входит</p> : <div className="chips">{(['epos', 'cash'] as const).map((m) => <button key={m} className="chip" aria-pressed={method === m} onClick={() => setMethod(m)}>{m === 'epos' ? 'EPOS' : 'Касса'}</button>)}</div>}
      <div><span className="lbl">Что оплачено</span>
        <div className="chips">
          {([['count', 'Абонемент'], ['single', 'Разовое'], ['trial', 'Пробное'], ...(annualOk ? [['annual', 'Годовой']] : []), ['month', 'Месяц'], ['event', 'Соревнования / прочее'], ...(office && !incoming ? [['gift', '🎁 Подарок']] : [])] as [Plan, string][]).map(([p, l]) =>
            <button key={p} className="chip" aria-pressed={plan === p} onClick={() => upd(p, p === 'single' ? 1 : p === 'annual' ? 8 : p === 'count' && (plan === 'single' || plan === 'annual') ? 8 : n, canDisc(p) ? disc : 0)}>{l}</button>)}
        </div></div>
      {(plan === 'count' || plan === 'gift' || plan === 'single' || plan === 'annual') && <div>
        <span className="lbl">{plan === 'annual' ? 'Занятий в месяц' : 'Сколько занятий'}</span>
        <div className="stepper"><button onClick={() => n > 1 && upd(plan, n - 1, disc)} aria-label="Меньше">−</button><output>{n} {lw(n)}</output><button onClick={() => n < 40 && upd(plan, n + 1, disc)} aria-label="Больше">+</button></div>
        <div className="chips" style={{ marginTop: 8 }}>{(plan === 'annual' ? [1, 2, 4, 8] : plan === 'single' ? [1, 2, 3, 4] : plan === 'gift' ? [2, 4, 6, 8, 10, 12] : [4, 5, 6, 7, 8, 9, 10, 12, 16]).map((k) => <button key={k} className="chip" aria-pressed={n === k} onClick={() => upd(plan, k, disc)}>{k}</button>)}</div>
        <p className="sub" style={{ marginTop: 6 }}>{plan === 'single' ? 'Разовые занятия по 45 BYN, без скидки за количество. Действуют 30 дней' : plan === 'annual' ? 'Занятия начисляются 1 числа каждого месяца. Неиспользованные за месяц сгорают' : isScoped(me.role) ? 'Абонемент действует 30 дней' : 'Абонемент действует 30 дней. Оплата с 21-го числа: до конца следующего месяца (кроме Пингвина)'}</p>
      </div>}
      {office && canDisc(plan) && <div><span className="lbl">Скидка</span>
        <div className="chips">{DISCOUNTS.map((d) => <button key={d} className="chip" aria-pressed={disc === d} onClick={() => upd(plan, n, d)}>{d ? `${d}%` : 'Без скидки'}</button>)}</div>
        {disc > 0 && <>
          <div className="chips" style={{ marginTop: 8 }}>{REASONS.map((r) => <button key={r} className="chip" aria-pressed={reason === r} onClick={() => setReason(reason === r ? '' : r)}>{r}</button>)}</div>
          <input style={{ marginTop: 8 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Причина скидки (обязательно)" aria-label="Причина скидки" />
        </>}</div>}
      {plan === 'gift' && <div><label htmlFor="note">Комментарий</label><input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Победитель конкурса 10 лет iSwim" /></div>}
      {plan === 'event' && <div><label htmlFor="note">За что оплата</label><input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Соревнования 22.11" /></div>}
      {office && !incoming && plan !== 'gift' && plan !== 'event' && <div><label htmlFor="paidon">Дата оплаты</label><input id="paidon" type="date" max={todayISO()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        <p className="sub" style={{ marginTop: 6 }}>{paidOn && paidOn < todayISO() ? `Оплата от ${paidOn.split('-').reverse().join('.')}: срок считается от этой даты, выручка идёт в тот месяц${method === 'cash' ? '. Наличные считаются уже сданными' : ''}` : 'Если оплатили раньше, укажите дату. Иначе оставьте пустой — будет сегодня'}</p></div>}
      <div className="calc">{calc}</div>
      {plan !== 'gift' && <div><label htmlFor="amt">{incoming ? 'Пришло, BYN' : 'К оплате, BYN'}</label><input id="amt" inputMode="decimal" value={amt} readOnly={!!incoming} onChange={(e) => { setAmt(e.target.value); setConfirmOdd(false) }} /></div>}
      {mismatch && <div className="warnbox">Пришло {money(a)}, а по прайсу {money(expected)}. Проверьте, что оплачено.</div>}
      <Err e={err} />
      <button className="btn" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : plan === 'gift' ? 'Выдать подарок' : `Записать · ${method === 'cash' ? 'касса' : 'EPOS'}`}</button>
      <button className="btn ghost" onClick={() => onClose(false)}>Отмена</button>
    </Sheet>
  )
}
