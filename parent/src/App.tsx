import { useCallback, useEffect, useState } from 'react'
import { sb, call, BOT, type Child, type ParentMe } from './api'
import { dm, lw, plural, todayISO } from '../../src/lib'

const WD = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const hm = (t?: string) => (t ? t.slice(0, 5) : '')
const botUrl = BOT ? `https://t.me/${BOT}` : ''

type State =
  | { k: 'load' }
  | { k: 'out'; msg?: string }
  | { k: 'err'; msg: string }
  | { k: 'me'; me: ParentMe }

export default function App() {
  const [s, setS] = useState<State>({ k: 'load' })
  const [pol, setPol] = useState(() => location.hash === '#policy')
  useEffect(() => { const f = () => setPol(location.hash === '#policy'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])

  const load = useCallback(async () => {
    const { data } = await sb.auth.getSession()
    if (!data.session) return setS({ k: 'out' })
    try {
      const me = await call<ParentMe>('parent_me')
      if (!me?.consent) return setS({ k: 'out', msg: 'Этот аккаунт не привязан к семье. Войдите заново через Telegram.' })
      setS({ k: 'me', me })
    } catch (e) {
      const m = (e as Error).message
      if (/JWT|not authenticated|Not a parent|не привязан/i.test(m)) { await sb.auth.signOut(); setS({ k: 'out', msg: 'Сессия устарела. Войдите заново через Telegram.' }) }
      else setS({ k: 'err', msg: m })
    }
  }, [])

  useEffect(() => {
    (async () => {
      const m = location.hash.match(/[#&]t=([^&]+)/)
      if (m) {
        history.replaceState(null, '', location.pathname)
        const { error } = await sb.auth.verifyOtp({ token_hash: decodeURIComponent(m[1]), type: 'magiclink' })
        if (error) return setS({ k: 'out', msg: 'Ссылка устарела. Откройте бота и нажмите «Открыть приложение» ещё раз.' })
      }
      load()
    })()
  }, [load])

  if (pol) return <Policy />
  if (s.k === 'load') return <div className="p-center"><p className="sub">Загрузка…</p></div>
  if (s.k === 'err') return <div className="p-center"><p>{s.msg}</p><button className="btn" onClick={load}>Повторить</button></div>
  if (s.k === 'out') return <Login msg={s.msg} />
  const { me } = s
  if (!me.consent.ok) return <Consent me={me} onDone={load} />
  return <Home me={me} onChange={load} />
}

function Policy() {
  const [p, setP] = useState<{ title: string; text: string | null } | null>(null)
  useEffect(() => { call<{ title: string; text: string | null }>('parent_policy').then(setP).catch(() => setP({ title: 'Политика обработки персональных данных', text: null })) }, [])
  return (
    <div className="p-wrap">
      <div className="brand">i<span>Swim</span></div>
      <h2>{p?.title || 'Политика обработки персональных данных'}</h2>
      {!p ? <p className="sub">Загрузка…</p> : <div className="p-consent" style={{ maxHeight: 'none' }}>{p.text || 'Политика готовится к публикации.'}</div>}
      <button className="p-link" onClick={() => { history.replaceState(null, '', location.pathname); setHash() }}>← Назад</button>
    </div>
  )
}
const setHash = () => dispatchEvent(new HashChangeEvent('hashchange'))
const PolicyLink = () => <a className="p-link" href="#policy">Политика обработки персональных данных</a>

function Login({ msg }: { msg?: string }) {
  return (
    <div className="p-center">
      <div className="brand">i<span>Swim</span></div>
      <p style={{ maxWidth: 320 }}>Расписание, остаток занятий и всё о занятиях вашего ребёнка.</p>
      {msg && <p className="sub" style={{ maxWidth: 320 }}>{msg}</p>}
      {botUrl
        ? <a className="btn" style={{ maxWidth: 320 }} href={botUrl}>Войти через Telegram</a>
        : <p className="sub">Вход через Telegram-бота школы. Ссылка придёт от администратора.</p>}
      <p className="sub" style={{ maxWidth: 320 }}>Бот проверит ваш номер телефона. Если он не совпадёт с номером в школе, можно написать администратору прямо из бота.</p>
      <PolicyLink />
    </div>
  )
}

function Consent({ me, onDone }: { me: ParentMe; onDone: () => void }) {
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const accept = async () => {
    setBusy(true); setErr('')
    try { await call('parent_accept_consent', { p_version: me.consent.version }); onDone() }
    catch (e) { setErr((e as Error).message); setBusy(false) }
  }
  return (
    <div className="p-wrap">
      <div className="brand">i<span>Swim</span></div>
      <h2>{me.consent.title || 'Согласие на обработку персональных данных'}</h2>
      <div className="p-consent">{me.consent.text}</div>
      <PolicyLink />
      <label className="p-check">
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        <span>Я прочитал(а) и даю согласие на обработку моих персональных данных и данных моего ребёнка</span>
      </label>
      {err && <p className="sub" style={{ color: 'var(--bad)' }}>{err}</p>}
      <button className="btn" disabled={!ok || busy} onClick={accept}>Согласен(на), продолжить</button>
      <button className="p-link" onClick={() => sb.auth.signOut().then(() => location.reload())}>Не согласен(на), выйти</button>
    </div>
  )
}

function Home({ me, onChange }: { me: ParentMe; onChange: () => void }) {
  const [menu, setMenu] = useState(false)
  const kids = me.children ?? []
  return (
    <div className="p-wrap">
      <div className="p-top">
        <div className="brand">i<span>Swim</span></div>
        <button className="btn sm ghost" onClick={() => setMenu((x) => !x)}>{menu ? 'Закрыть' : 'Меню'}</button>
      </div>
      {menu && <Menu me={me} onChange={onChange} />}
      {!menu && (kids.length === 0
        ? <div className="p-card"><p>Пока нет детей в вашей семье. Если это ошибка, позвоните в школу.</p></div>
        : kids.map((c) => <KidCard key={c.id} c={c} />))}
      {!menu && <Contact kids={kids} />}
    </div>
  )
}

function Menu({ me, onChange }: { me: ParentMe; onChange: () => void }) {
  const [busy, setBusy] = useState(false)
  const revoke = async () => {
    if (!confirm('Отозвать согласие? Доступ к приложению закроется, пока вы не согласитесь снова.')) return
    setBusy(true)
    try { await call('parent_revoke_consent'); onChange() } finally { setBusy(false) }
  }
  return (
    <div className="p-card">
      <div className="p-kv"><span>Вы</span><span>{me.parent.name || '—'}</span></div>
      {me.parent.phone && <div className="p-kv"><span>Телефон</span><span>{me.parent.phone}</span></div>}
      {me.consent.accepted_at && <div className="p-kv"><span>Согласие дано</span><span>{new Date(me.consent.accepted_at).toLocaleDateString('ru-RU')}</span></div>}
      <button className="btn ghost" disabled={busy} onClick={revoke}>Отозвать согласие</button>
      <PolicyLink />
      <button className="btn ghost" onClick={() => sb.auth.signOut().then(() => location.reload())}>Выйти</button>
    </div>
  )
}

function KidCard({ c }: { c: Child }) {
  const today = todayISO()
  const frozen = c.frozen_until && c.frozen_until >= today
  const annual = c.plan_kind === 'annual'
  const certLong = c.cert_until && c.cert_until.startsWith('2099')
  const certBad = c.cert_until && !certLong && c.cert_until < today
  return (
    <div className="p-card">
      <div>
        <h2 style={{ margin: 0 }}>{c.name}</h2>
        {c.status === 'trial' && <span className="pill p-acc">Пробное занятие</span>}
        {c.status === 'reserve' && <span className="pill p-warn">В резерве</span>}
        {c.status === 'left' && <span className="pill p-mut">Не посещает</span>}
      </div>

      {c.status !== 'left' && (
        <div>
          {annual
            ? <><div className="p-big">Годовой</div><p className="sub">{c.annual_until ? `действует до ${dm(c.annual_until)}.${c.annual_until.slice(0, 4)}` : ''}</p></>
            : <><div className="p-big">{c.lessons_left}</div><p className="sub">{plural(c.lessons_left, 'занятие осталось', 'занятия осталось', 'занятий осталось')}{c.sub_end ? `, абонемент до ${dm(c.sub_end)}.${c.sub_end.slice(0, 4)}` : ''}</p></>}
          {frozen && <p className="sub">Заморозка до {dm(c.frozen_until)}</p>}
        </div>
      )}

      {c.makeup_credits > 0 && <div className="p-kv"><span>Отработки</span><span>{c.makeup_credits} {lw(c.makeup_credits)}</span></div>}
      {c.gift_left > 0 && <div className="p-kv"><span>Подарочные занятия</span><span>{c.gift_left}{c.gift_until ? ` до ${dm(c.gift_until)}` : ''}</span></div>}
      {c.status === 'active' && (!c.cert_until || certBad) && (
        <div className="p-card" style={{ background: 'var(--warn-soft)', borderColor: 'transparent', color: 'var(--warn)', padding: 12 }}>
          {c.cert_until ? 'Справка истекла.' : 'Справка не сдана.'} Передайте, пожалуйста, медицинскую справку тренеру на ближайшем занятии.
        </div>
      )}
      {c.cert_until && !certLong && <div className="p-kv"><span>Справка</span><span style={{ color: certBad ? 'var(--bad)' : undefined }}>{certBad ? 'истекла ' : 'до '}{dm(c.cert_until)}.{c.cert_until.slice(0, 4)}</span></div>}

      {c.groups.map((g) => (
        <div key={g.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>{g.title}{g.reserve ? ' (резерв)' : ''}</strong>
          <div className="p-kv"><span>Когда</span><span>{g.weekdays.map((d) => WD[d]).join(', ')} в {hm(g.start)}, {g.duration} мин</span></div>
          <div className="p-kv"><span>Где</span><span style={{ textAlign: 'right' }}>{g.branch}{g.address ? `, ${g.address}` : ''}</span></div>
          {g.coach && <div className="p-kv"><span>Тренер</span><span>{g.coach}</span></div>}
          {g.next?.length > 0 && (
            <div>
              <p className="sub" style={{ marginBottom: 6 }}>Ближайшие занятия</p>
              <div className="p-dates">{g.next.map((d) => <span key={d} className="pill p-acc">{WD[((new Date(d + 'T12:00:00').getDay() + 6) % 7) + 1]} {dm(d)}</span>)}</div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

const TOPICS: [string, string][] = [['makeup', 'Отработка'], ['cert', 'Справка'], ['other', 'Другой вопрос']]

function Contact({ kids }: { kids: Child[] }) {
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState('makeup')
  const [child, setChild] = useState(kids[0]?.id ?? '')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const send = async () => {
    setBusy(true); setMsg('')
    try {
      await call('parent_send_message', { p_topic: topic, p_body: text, p_child: child || null })
      setText(''); setOpen(false); setMsg('Сообщение отправлено. Администратор свяжется с вами.')
    } catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  if (!open) return (
    <>
      {msg && <p className="sub" style={{ textAlign: 'center' }}>{msg}</p>}
      <button className="btn ghost" onClick={() => { setMsg(''); setOpen(true) }}>Связь с администратором</button>
    </>
  )
  return (
    <div className="p-card">
      <strong>Написать администратору</strong>
      <div className="p-dates">
        {TOPICS.map(([k, l]) => <button key={k} className={`chip${topic === k ? ' on' : ''}`} aria-pressed={topic === k} onClick={() => setTopic(k)}>{l}</button>)}
      </div>
      {kids.length > 1 && (
        <select value={child} onChange={(e) => setChild(e.target.value)} style={{ font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--fg)' }}>
          {kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
      )}
      <textarea rows={4} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={topic === 'makeup' ? 'Какое занятие пропустили и когда удобно отработать' : topic === 'cert' ? 'Например: справка будет на следующей неделе' : 'Ваш вопрос'}
        style={{ font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface)', color: 'var(--fg)', resize: 'vertical' }} />
      {msg && <p className="sub" style={{ color: 'var(--bad)' }}>{msg}</p>}
      <button className="btn" disabled={busy || text.trim().length < 3} onClick={send}>Отправить</button>
      <button className="p-link" onClick={() => setOpen(false)}>Отмена</button>
    </div>
  )
}
