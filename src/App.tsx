import { useEffect, useState } from 'react'
import { supabase, rpc, phoneE164, cleanError, type Me } from './lib'
import { Toaster, Err, Loading, Sheet } from './ui'
import Today from './screens/Today'
import Groups from './screens/Groups'
import Children from './screens/Children'
import Payments from './screens/Payments'
import Cash from './screens/Cash'
import { Salary } from './screens/Director'
import Analytics from './screens/Analytics'
import Staff from './screens/Staff'
import Control from './screens/Control'
import Indiv from './screens/Indiv'
import Parents from './screens/Parents'
import { TgButton, TgBlock } from './screens/Tg'

const ROLE: Record<string, string> = { director: 'Директор', admin: 'Администратор', coach: 'Тренер', manager: 'Менеджер', branch_admin: 'Администратор филиала' }
const TABS: Record<string, [string, string][]> = {
  coach: [['today', 'Сегодня'], ['kids', 'Дети'], ['groups', 'Группы'], ['cash', 'Касса']],
  manager: [['today', 'Сегодня'], ['kids', 'Дети'], ['groups', 'Группы']],
  branch_admin: [['today', 'Сегодня'], ['kids', 'Дети'], ['groups', 'Группы']],
  admin: [['today', 'Сегодня'], ['kids', 'Дети'], ['pay', 'Оплаты'], ['control', 'Контроль'], ['indiv', 'Индивидуальные'], ['parents', 'Родители']],
  director: [['today', 'Сегодня'], ['kids', 'Дети'], ['pay', 'Оплаты'], ['control', 'Контроль'], ['indiv', 'Индивидуальные'], ['parents', 'Родители'], ['stats', 'Аналитика'], ['salary', 'Зарплата'], ['team', 'Команда']],
}
/** Вход по телефону: в Supabase это e-mail вида 375291234567@staff.iswim.by */
const staffEmail = (e164: string) => `${e164.slice(1)}@staff.iswim.by`

/** Прямые ссылки на группы: crm.iswim.by/#groups/penguin, #groups/gym и #groups/camp */
const DEEP: Record<string, string> = { '#groups/penguin': 'Центр Пингвин', '#groups/gym': 'Пингвин Гимнастика', '#groups/camp': 'Зимний лагерь Пингвин' }

export default function App() {
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deep, setDeep] = useState<string | null>(() => DEEP[window.location.hash] ?? null)
  const [tab, setTab] = useState(() => (DEEP[window.location.hash] ? 'groups' : 'today'))
  const [menu, setMenu] = useState(false)

  useEffect(() => {
    const go = () => { const b = DEEP[window.location.hash]; if (b) { setDeep(b); setTab('groups') } }
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [])

  async function loadMe() {
    try {
      const r = await rpc<Me[]>('whoami')
      if (!r.length) { setError('Этот номер не найден среди сотрудников iSwim'); await supabase.auth.signOut(); setMe(null) }
      else setMe(r[0])
    } catch (e: any) { setError(e.message) }
    setReady(true)
  }
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => (data.session ? loadMe() : setReady(true)))
    const { data: sub } = supabase.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') setMe(null) })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!ready) return <div className="app"><Loading /></div>
  if (!me) return <div className="app"><Login onIn={loadMe} error={error} /></div>
  if (me.must_change_password) return <div className="app"><NewPassword onDone={loadMe} /></div>

  const tabs = me.role === 'coach' && me.indiv_enabled ? [...TABS.coach.slice(0, 2), ['indiv', 'Индивидуальные'] as [string, string], ...TABS.coach.slice(2)] : TABS[me.role]
  const body = tab === 'today' ? <Today me={me} onPay={() => { setTab('pay'); window.scrollTo(0, 0) }} /> : tab === 'kids' ? <Children me={me} /> : tab === 'groups' ? <Groups key={deep ?? ''} me={me} initial={deep} /> : tab === 'pay' ? <Payments me={me} />
    : tab === 'control' ? <Control me={me} /> : tab === 'cash' ? <Cash me={me} /> : tab === 'stats' ? <Analytics /> : tab === 'salary' ? <Salary /> : tab === 'indiv' ? <Indiv me={me} /> : tab === 'parents' ? <Parents me={me} /> : <Staff />
  return (
    <>
      <div className="app">
        <header className="topbar mob-only">
          <img className="brandlock" src="/brand.png" alt="iSwim CRM" />
          <button className="topme" onClick={() => setMenu(true)} aria-label="Меню: Telegram и выход">
            <span className="name">{me.full_name}</span><span className="meta">{ROLE[me.role]} ▾</span>
          </button>
        </header>
        {menu && <Sheet onClose={() => setMenu(false)}>
          <h2>{me.full_name}</h2>
          <TgBlock staffId={null} self />
          <button className="btn ghost" onClick={() => { setMenu(false); supabase.auth.signOut() }}>Выйти</button>
        </Sheet>}
        {body}
      </div>
      <nav className="tabs">
        <div className="side-brand"><img className="brandlock" src="/brand.png" alt="iSwim CRM" /></div>
        <div className="side-me"><div className="name">{me.full_name}</div><div className="meta">{ROLE[me.role]}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}><TgButton /><button className="btn sm ghost" onClick={() => supabase.auth.signOut()}>Выйти</button></div></div>
        <div className={`tabs-in${tabs.length > 6 ? ' scroll' : ''}`} style={tabs.length > 6 ? undefined : { gridTemplateColumns: tabs.map(([, l]) => `${Math.max(l.length, 5)}fr`).join(' '), fontSize: tabs.length > 5 ? 11 : undefined }}>
          {tabs.map(([id, l]) => (
            <button key={id} className="tab" aria-current={tab === id ? 'page' : undefined} onClick={(e) => { setDeep(null); if (window.location.hash) window.history.replaceState(null, '', window.location.pathname); setTab(id); window.scrollTo(0, 0); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }}>{l}</button>
          ))}
        </div>
      </nav>
      <Toaster />
    </>
  )
}

function Login({ onIn, error }: { onIn: () => void; error: string | null }) {
  const [phone, setPhone] = useState('+375 ')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(error)
  const [busy, setBusy] = useState(false)
  async function go(e: React.FormEvent) {
    e.preventDefault()
    const p = phoneE164(phone)
    if (!p) return setErr('Введите номер: +375 и 9 цифр')
    setBusy(true); setErr(null)
    const { error } = await supabase.auth.signInWithPassword({ email: staffEmail(p), password: pw })
    setBusy(false)
    if (error) setErr(cleanError(error.message)); else onIn()
  }
  return (
    <form className="center" onSubmit={go}>
      <img className="loginlogo" src="/brand.png" alt="iSwim CRM" />
      <p className="sub" style={{ textAlign: 'center' }}>Вход для тренеров и администраторов</p>
      <div><label htmlFor="ph">Телефон</label><input id="ph" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
      <div><label htmlFor="pw">Пароль</label><input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <Err e={err} />
      <button className="btn" disabled={busy}>{busy ? 'Входим…' : 'Войти'}</button>
      <p className="note">Первый раз? Введите временный пароль, который дал администратор. Потом приложение попросит придумать свой.</p>
    </form>
  )
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [a, setA] = useState(''), [b, setB] = useState('')
  const [err, setErr] = useState<string | null>(null)
  async function go(e: React.FormEvent) {
    e.preventDefault()
    if (a.length < 6) return setErr('Пароль: не меньше 6 символов')
    if (a !== b) return setErr('Пароли не совпадают')
    const { error } = await supabase.auth.updateUser({ password: a })
    if (error) return setErr(cleanError(error.message))
    try { await rpc('password_changed'); onDone() } catch (e: any) { setErr(e.message) }
  }
  return (
    <form className="center" onSubmit={go}>
      <h2>Придумайте свой пароль</h2>
      <p className="sub">Временный пароль больше не понадобится.</p>
      <div><label htmlFor="a">Новый пароль</label><input id="a" type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></div>
      <div><label htmlFor="b">Ещё раз</label><input id="b" type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></div>
      <Err e={err} />
      <button className="btn">Сохранить</button>
    </form>
  )
}
