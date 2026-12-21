import { useMemo, useState } from 'react'
import { rpc, supabase, dm, type Me } from '../lib'
import { useLoad, Loading, Err, Pill, toast } from '../ui'

type Cand = { family_id: string; parent_name: string; phone: string; kids: string }
type Req = {
  id: string; status: 'new' | 'linked' | 'rejected'; created_at: string; tg_id: number; tg_username: string | null; tg_name: string | null
  tg_phone: string | null; comment: string | null; reject_reason: string | null; family_id: string | null; candidates: Cand[]
}
type Fam = { family_id: string; parent: string; phone: string; kids: string; linked: boolean; consent: boolean; revoked: boolean; last_seen?: string | null }
type Msg = { id: string; status: 'new' | 'done'; topic: 'makeup' | 'cert' | 'other'; body: string; created_at: string; parent: string; phone: string; child: string | null; kids: string }
const TOPIC: Record<string, string> = { makeup: 'Отработка', cert: 'Справка', other: 'Вопрос' }
type Cons = { version: string; families: Fam[] }

const FN = 'https://rpvzjqlhihphspaxocqx.supabase.co/functions/v1/parent-bot'

async function botCall(action: string, body: unknown) {
  const { data } = await supabase.auth.getSession()
  const r = await fetch(`${FN}?action=${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token}`, apikey: 'sb_publishable_e8DIJER-PQXio6ps13dzIQ_xIk889dx' },
    body: JSON.stringify(body),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || 'Ошибка бота')
  return j
}

type Legal = { operator: Record<string, string | null>; missing: string[]; live_consent: string; draft_consent: string; history: { version: string; published_at: string; accepted: number }[] }
const OPF: [string, string][] = [['address', 'Юридический адрес'], ['email', 'E-mail для обращений'], ['phone', 'Телефон'], ['responsible', 'Кто отвечает за защиту данных (ФИО, должность)']]

/** Согласие и политика: данные оператора, публикация новой версии, история. Правит только директор. */
function LegalBlock({ me, onPublished }: { me: Me; onPublished: () => void }) {
  const st = useLoad(() => rpc<Legal>('legal_status'), [])
  const [f, setF] = useState<Record<string, string> | null>(null)
  const [busy, setBusy] = useState(false)
  const d = st.data
  const director = me.role === 'director'
  const vals = f ?? Object.fromEntries(OPF.map(([k]) => [k, d?.operator?.[k] ?? '']))
  const save = async () => {
    setBusy(true)
    try { await rpc('legal_set_operator', { p_address: vals.address, p_email: vals.email, p_phone: vals.phone, p_responsible: vals.responsible }); toast('Сохранено'); setF(null); st.reload() }
    catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  const publish = async () => {
    if (!confirm(`Опубликовать согласие v${d?.draft_consent} и политику? Все родители увидят новый текст и должны будут согласиться заново. Юрист этот текст уже смотрел?`)) return
    setBusy(true)
    try { await rpc('legal_publish'); toast('Опубликовано'); st.reload(); onPublished() }
    catch (e: any) { toast(e.message) } finally { setBusy(false) }
  }
  if (!d) return <Loading />
  const draftNew = d.draft_consent !== d.live_consent
  return <>
    <h2 style={{ marginTop: 16 }}>Согласие и политика</h2>
    <Err e={st.error} />
    <p className="sub">Сейчас у родителей согласие версии {d.live_consent}. {draftNew ? `Готов черновик версии ${d.draft_consent} вместе с Политикой обработки данных.` : 'Черновика новее нет.'}
      {' '}Политика открывается по ссылке <b>crm.iswim.by/parent/#policy</b>.</p>
    {draftNew && d.missing.length > 0 && <p className="note">Чтобы опубликовать, заполните данные оператора. Не хватает: {d.missing.map((k) => OPF.find(([x]) => x === k)?.[1] || k).join(', ')}.</p>}
    {director && <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {OPF.map(([k, l]) => <div key={k}><label htmlFor={'op' + k}>{l}</label><input id={'op' + k} value={vals[k]} onChange={(e) => setF({ ...vals, [k]: e.target.value })} /></div>)}
      <div className="acts">
        <button className="btn sm" disabled={busy || !f} onClick={save}>Сохранить данные</button>
        {draftNew && <button className="btn sm okb" disabled={busy || d.missing.length > 0 || !!f} onClick={publish}>Опубликовать v{d.draft_consent}</button>}
      </div>
    </div>}
    {d.history.length > 0 && <div className="list">{d.history.map((h) => (
      <div key={h.version} className="row" style={{ cursor: 'default' }}>
        <div className="grow"><div>Версия {h.version}{h.version === d.live_consent ? ' (действует)' : ''}</div><div className="meta">опубликована {dm(h.published_at.slice(0, 10))}</div></div>
        <Pill c="p-ok">Согласились: {h.accepted}</Pill>
      </div>))}</div>}
  </>
}

/** Родители: заявки на вход в приложение и статус согласий на обработку данных. */
export default function Parents({ me }: { me: Me }) {
  const reqs = useLoad(() => rpc<Req[]>('parent_requests_list'), [])
  const msgs = useLoad(() => rpc<Msg[]>('parent_messages_list'), [])
  const cons = useLoad(() => rpc<Cons>('parent_consent_status'), [])
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<Record<string, string>>({})
  const [search, setSearch] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const fams = cons.data?.families ?? []
  const found = (rid: string) => {
    const t = (search[rid] || '').trim().toLowerCase()
    if (t.length < 3) return []
    return fams.filter((f) => `${f.kids} ${f.parent} ${f.phone}`.toLowerCase().includes(t)).slice(0, 6)
  }
  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return fams.filter((f) => !t || `${f.kids} ${f.parent} ${f.phone}`.toLowerCase().includes(t))
  }, [fams, q])
  const stat = { linked: fams.filter((f) => f.linked).length, ok: fams.filter((f) => f.linked && f.consent).length }

  const approve = async (r: Req, family: string) => {
    setBusy(r.id)
    try { await botCall('approve', { request: r.id, family }); toast('Готово, родителю отправили ссылку в Telegram'); reqs.reload(); cons.reload() }
    catch (e: any) { toast(e.message) } finally { setBusy(null) }
  }
  const reject = async (r: Req) => {
    const reason = prompt('Причина (родитель её не увидит, это для истории). Можно оставить пустой:') ?? null
    if (reason === null) return
    setBusy(r.id)
    try {
      await rpc('parent_request_reject', { p_request: r.id, p_reason: reason || null })
      botCall('notify_reject', { tg_id: r.tg_id }).catch(() => {})
      toast('Заявка отклонена'); reqs.reload()
    } catch (e: any) { toast(e.message) } finally { setBusy(null) }
  }

  const connect = async () => {
    setBusy('setup')
    try { const r = await botCall('setup', {}); toast(r.hook?.ok ? `Бот @${r.bot} подключён` : `Не вышло: ${r.hook?.description || 'ошибка'}`) }
    catch (e: any) { toast(e.message) } finally { setBusy(null) }
  }
  const doneMsg = async (m: Msg) => {
    try { await rpc('parent_message_done', { p_id: m.id }); msgs.reload() } catch (e: any) { toast(e.message) }
  }
  const fresh = (reqs.data || []).filter((r) => r.status === 'new')
  const done = (reqs.data || []).filter((r) => r.status !== 'new')

  return (
    <div className="stack">
      <div className="acts"><button className="btn sm ghost" disabled={busy === 'setup'} onClick={connect}>Подключить бота (один раз)</button></div>
      <h2>Сообщения от родителей</h2>
      {msgs.error && <Err e={msgs.error} />}
      {!msgs.data ? <Loading /> : msgs.data.filter((m) => m.status === 'new').length === 0 ? <p className="sub">Новых сообщений нет.</p>
        : msgs.data.filter((m) => m.status === 'new').map((m) => (
          <div key={m.id} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div><Pill c="p-acc">{TOPIC[m.topic]}</Pill> <strong>{m.child || m.kids}</strong></div>
            <div className="meta">{m.parent} · {m.phone} · {dm(m.created_at.slice(0, 10))}</div>
            <div style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{m.body}</div>
            <div className="acts"><button className="btn sm okb" onClick={() => doneMsg(m)}>Ответили</button></div>
          </div>
        ))}
      <h2 style={{ marginTop: 16 }}>Заявки на вход</h2>
      {reqs.error && <Err e={reqs.error} />}
      {!reqs.data ? <Loading /> : fresh.length === 0 ? <p className="sub">Новых заявок нет.</p> : fresh.map((r) => (
        <div key={r.id} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div><strong>{r.tg_name || 'Без имени'}</strong> {r.tg_username && <span className="meta">@{r.tg_username}</span>}</div>
          <div className="meta">Телефон в Telegram: <strong>{r.tg_phone || 'не передан'}</strong> · {dm(r.created_at.slice(0, 10))}</div>
          <div style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{r.comment}</div>
          {r.candidates.length > 0 && <span className="lbl">Возможные семьи</span>}
          {r.candidates.map((c) => (
            <label key={c.family_id} className="row" style={{ border: 0, padding: '4px 0' }}>
              <input type="radio" style={{ width: 'auto' }} name={r.id} checked={pick[r.id] === c.family_id} onChange={() => setPick({ ...pick, [r.id]: c.family_id })} />
              <span>{c.kids} <span className="meta">· {c.parent_name}, {c.phone}</span></span>
            </label>
          ))}
          <input placeholder="Найти другую семью: фамилия ребёнка или телефон" value={search[r.id] || ''} onChange={(e) => setSearch({ ...search, [r.id]: e.target.value })} />
          {found(r.id).map((f) => (
            <label key={f.family_id} className="row" style={{ border: 0, padding: '4px 0' }}>
              <input type="radio" style={{ width: 'auto' }} name={r.id} checked={pick[r.id] === f.family_id} onChange={() => setPick({ ...pick, [r.id]: f.family_id })} />
              <span>{f.kids} <span className="meta">· {f.parent}, {f.phone}</span></span>
            </label>
          ))}
          <p className="note">Номер из Telegram сохранится у семьи как второй телефон, если он отличается.</p>
          <div className="acts">
            <button className="btn sm okb" disabled={!pick[r.id] || busy === r.id} onClick={() => approve(r, pick[r.id])}>Привязать</button>
            <button className="btn sm ghost" disabled={busy === r.id} onClick={() => reject(r)}>Отклонить</button>
          </div>
        </div>
      ))}
      {done.length > 0 && <>
        <span className="lbl">Обработанные за 14 дней</span>
        <div className="list">{done.map((r) => (
          <div key={r.id} className="row" style={{ cursor: 'default' }}>
            <div className="grow"><div>{r.tg_name || 'Без имени'} <span className="meta">{r.tg_phone}</span></div>{r.reject_reason && <div className="meta">{r.reject_reason}</div>}</div>
            <Pill c={r.status === 'linked' ? 'p-ok' : 'p-mut'}>{r.status === 'linked' ? 'Привязан' : 'Отклонён'}</Pill>
          </div>
        ))}</div>
      </>}

      <LegalBlock me={me} onPublished={cons.reload} />
      <h2 style={{ marginTop: 16 }}>Согласия на обработку данных</h2>
      {cons.error && <Err e={cons.error} />}
      {!cons.data ? <Loading /> : <>
        <p className="sub">Версия согласия {cons.data.version}. Вошли в приложение: {stat.linked} из {fams.length} семей, согласились: {stat.ok}.</p>
        <input placeholder="Поиск: ребёнок, родитель, телефон" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="list">{list.slice(0, 80).map((f) => (
          <div key={f.family_id} className="row" style={{ cursor: 'default' }}>
            <div className="grow"><div>{f.kids}</div><div className="meta">{f.parent} · {f.phone}</div></div>
            {!f.linked ? <Pill c="p-mut">Не входил</Pill> : f.revoked ? <Pill c="p-bad">Отозвано</Pill> : f.consent ? <Pill c="p-ok">Согласие есть</Pill> : <Pill c="p-warn">Ждёт согласия</Pill>}
          </div>
        ))}</div>
        {list.length > 80 && <p className="meta">Показаны первые 80, уточните поиск.</p>}
      </>}
    </div>
  )
}
