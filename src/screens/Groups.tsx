import { useState } from 'react'
import { rpc, supabase, hm, gshort, isScoped, type Me } from '../lib'
import { useLoad, Loading, Err, Sheet, Pill, toast } from '../ui'
import GroupJournal from './GroupJournal'
import ChildCard from './ChildCard'
import WaitList from './WaitList'

type G = { id: string; branch_id: string; branch: string; title: string | null; pool: 'big' | 'small'; weekdays: number[]; start_time: string; duration_min: number
  capacity: number; coach_id: string | null; coach_name: string | null; active_kids: number; reserve_kids: number; active: boolean }
const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const days = (w: number[]) => w.map((d) => DAYS[d - 1]).join('/')

/** Группы: вместимость, расписание, новые группы. Офис. */
export default function Groups({ me, onBack, initial }: { me: Me; onBack?: () => void; initial?: string | null }) {
  const office = me.role !== 'coach'
  const { data, error, reload } = useLoad(() => rpc<G[]>('groups_overview'), [])
  const [edit, setEdit] = useState<G | 'new' | null>(null)
  const [jr, setJr] = useState<G | null>(null)
  const [card, setCard] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [branch, setBranch] = useState<string>(initial ?? 'all') // название филиала
  const todo = useLoad(() => (me.role === 'coach' || isScoped(me.role) ? Promise.resolve([] as { group_id: string; n: number }[]) : rpc<{ group_id: string; n: number }[]>('days_todo')), [])
  const todoN = new Map((todo.data || []).map((t) => [t.group_id, t.n]))
  const todoAll = [...todoN.values()].reduce((a, b) => a + b, 0)
  const list = (data || []).filter((g) => branch === 'all' || g.branch === branch)
  const branches = [...new Set([...(data || []).map((g) => g.branch), ...(branch === 'all' ? [] : [branch])])]
  if (jr) return <GroupJournal g={jr} me={me} onBack={() => setJr(null)} />
  return (
    <>
      {onBack && <button className="back" onClick={onBack}>← Назад</button>}
      <h2>{office ? 'Группы и расписание' : 'Мои группы'}</h2>
      {office && <button className="btn" onClick={() => setEdit('new')}>+ Новая группа</button>}
      {office && todoAll > 0 && <div className="warnbox">Не указаны дни у {todoAll} детей в группах с несколькими днями. Пока дни не указаны, программа считает, что ребёнок ходит на все занятия, и ночью может поставить ложный пропуск. Откройте группу с пометкой «дни: N» и отметьте, кто когда ходит.</div>}
      {branches.length > 1 && <div className="chips">
        <button className="chip" aria-pressed={branch === 'all'} onClick={() => setBranch('all')}>Все</button>
        {branches.map((n) => <button key={n} className="chip" aria-pressed={branch === n} onClick={() => setBranch(n)}>{n}</button>)}
      </div>}
      {office && <WaitList onCard={setCard} tick={tick} />}
      {card && <ChildCard id={card} me={me} onClose={() => { setCard(null); setTick((n) => n + 1); reload() }} />}
      <Err e={error} />
      {!data ? <Loading /> : <div className="list">
        {list.length === 0 && <div className="row meta">Групп нет</div>}
        {list.map((g) => {
          const full = g.active_kids >= g.capacity
          return (
            <div className="row" key={g.id} style={g.active ? {} : { opacity: 0.55 }}>
              <button className="time" onClick={() => setJr(g)} aria-label="Журнал группы" style={{ background: 'none', border: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}>{hm(g.start_time)}</button>
              <button className="grow" onClick={() => setJr(g)} style={{ background: 'none', border: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', padding: 0 }}><span className="name">{g.branch} · {gshort(g.title) || days(g.weekdays)}</span><br />
                <span className="meta">{days(g.weekdays)} · {g.duration_min} мин · {/Пингвин/.test(g.branch) ? '' : (g.pool === 'big' ? 'большая вода' : 'малая вода') + ' · '}{g.coach_name || 'без тренера'}</span>
                {g.reserve_kids > 0 && <><br /><span className="meta">В резерве: {g.reserve_kids}</span></>}</button>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                {!g.active ? <Pill c="p-mut">закрыта</Pill> : <Pill c={full ? 'p-bad' : g.capacity - g.active_kids <= 2 ? 'p-warn' : 'p-ok'}>{g.active_kids}/{g.capacity}</Pill>}
                {(todoN.get(g.id) || 0) > 0 && <Pill c="p-warn">дни: {todoN.get(g.id)}</Pill>}
                {office && <button className="btn sm ghost" onClick={() => setEdit(g)}>Изменить</button>}
              </span>
            </div>)
        })}
      </div>}
      {office ? <>
        <p className="note">Нажмите на группу — откроется журнал: список детей, посещения по датам и оплата. Кнопка «Изменить» — расписание, вместимость, дни детей.</p>
        <p className="note">Если группа заполнена (красная), нового ребёнка туда не записать — только в резерв. Чтобы добавить места, откройте группу и увеличьте вместимость.</p>
      </> : <p className="note">Нажмите на группу — откроется журнал за месяц: все дети, как они ходят по датам и сколько занятий осталось. Число рядом с группой — сколько детей занимается из мест.</p>}
      {edit && <EditGroup g={edit === 'new' ? null : edit} me={me} preset={branch === 'all' ? null : branch} onClose={(ok) => { setEdit(null); todo.reload(); if (ok) reload() }} />}
    </>
  )
}

function EditGroup({ g, me, preset, onClose }: { g: G | null; me: Me; preset: string | null; onClose: (ok: boolean) => void }) {
  const branches = useLoad(async () => (await supabase.from('branches').select('id,name').eq('active', true).order('sort')).data || [], [])
  const coaches = useLoad(() => rpc<any[]>('staff_directory'), [])
  const [picked, setBranch] = useState(g?.branch_id ?? '')
  // администратору филиала доступны только разделы Пингвина
  const options: any[] = (branches.data || []).filter((b: any) => !isScoped(me.role) || /Пингвин/.test(b.name))
  const branch = picked || options.find((b) => b.name === preset)?.id || ''
  const [title, setTitle] = useState(g?.title ?? '')
  const penguin = (branches.data || []).find((b: any) => b.id === branch)?.name?.includes('Пингвин')
  const [pool, setPool] = useState<'big' | 'small'>(g?.pool ?? 'big')
  const [wd, setWd] = useState<number[]>(g?.weekdays ?? [])
  const [start, setStart] = useState(g ? hm(g.start_time) : '18:00')
  const [dur, setDur] = useState(String(g?.duration_min ?? 45))
  const [cap, setCap] = useState(String(g?.capacity ?? 12))
  const [coach, setCoach] = useState<string | null>(g?.coach_id ?? null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const director = me.role === 'director'
  async function save() {
    if (!branch) return setErr('Выберите филиал (кнопки вверху формы)')
    setBusy(true); setErr(null)
    try {
      await rpc('group_save', { p_id: g?.id ?? null, p_branch: branch || null, p_title: title, p_pool: pool, p_weekdays: wd, p_start: start,
        p_duration: parseInt(dur, 10) || null, p_capacity: parseInt(cap, 10) || null, p_coach: coach })
      toast(g ? 'Группа сохранена' : 'Группа создана, занятия на 2 недели вперёд добавлены'); onClose(true)
    } catch (e: any) { setErr(e.message); setBusy(false) }
  }
  async function setActive(v: boolean) {
    setBusy(true); setErr(null)
    try { await rpc('group_set_active', { p_group: g!.id, p_active: v }); toast(v ? 'Группа открыта' : 'Группа закрыта'); onClose(true) } catch (e: any) { setErr(e.message); setBusy(false); setSure(false) }
  }
  return (
    <Sheet onClose={() => onClose(false)}>
      <h2>{g ? 'Группа' : 'Новая группа'}</h2>
      {g && <p className="sub">Сейчас занимаются {g.active_kids}{g.reserve_kids ? `, в резерве ${g.reserve_kids}` : ''}</p>}
      <div><span className="lbl">Филиал</span><div className="chips">{options.map((b: any) => <button key={b.id} className="chip" aria-pressed={branch === b.id} onClick={() => setBranch(b.id)}>{b.name}</button>)}</div></div>
      <div><label htmlFor="gt">Название (как в журнале)</label><input id="gt" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="БВ Пн/Чт 18:30" /></div>
      {!penguin && <div><span className="lbl">Бассейн</span><div className="chips">
        <button className="chip" aria-pressed={pool === 'big'} onClick={() => setPool('big')}>Большая вода</button>
        <button className="chip" aria-pressed={pool === 'small'} onClick={() => setPool('small')}>Малая вода</button></div></div>}
      <div><span className="lbl">Дни</span><div className="chips">{DAYS.map((d, i) => <button key={d} className="chip" aria-pressed={wd.includes(i + 1)} onClick={() => setWd(wd.includes(i + 1) ? wd.filter((x) => x !== i + 1) : [...wd, i + 1].sort())}>{d}</button>)}</div></div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
        <div><label htmlFor="gs">Начало</label><input id="gs" type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div><label htmlFor="gd">Минут</label><input id="gd" inputMode="numeric" value={dur} onChange={(e) => setDur(e.target.value)} /></div>
        <div><label htmlFor="gc">Мест</label><input id="gc" inputMode="numeric" value={cap} onChange={(e) => setCap(e.target.value)} /></div>
      </div>
      {(director || !g) && <div><span className="lbl">Тренер</span><div className="chips">{(coaches.data || []).filter((x: any) => x.role === 'coach').map((x: any) =>
        <button key={x.id} className="chip" aria-pressed={coach === x.id} onClick={() => setCoach(x.id)}>{x.full_name}</button>)}</div></div>}
      {g && !director && <p className="sub">Тренер: {g.coach_name || '—'} (меняет директор)</p>}
      {g && g.weekdays.length > 1 && <GroupDays g={g} />}
      {g && <p className="note">Если убрать день недели, будущие занятия в этот день удалятся (если в них нет отметок и отработок).</p>}
      <Err e={err} />
      <button className="btn" disabled={busy} onClick={save}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
      {g && (g.active
        ? (sure ? <button className="btn bad" disabled={busy} onClick={() => setActive(false)}>Да, закрыть группу</button>
                : <button className="btn ghost" onClick={() => setSure(true)}>Закрыть группу</button>)
        : <button className="btn ghost" disabled={busy} onClick={() => setActive(true)}>Открыть группу снова</button>)}
      {sure && <p className="note">Закрыть можно только пустую группу. Будущие занятия удалятся, история останется.</p>}
      <button className="btn ghost" onClick={() => onClose(false)}>Отмена</button>
    </Sheet>
  )
}

/** Кто в какие дни ходит (для групп с несколькими днями) */
function GroupDays({ g }: { g: G }) {
  const { data, error, reload } = useLoad(() => rpc<{ child_id: string; full_name: string; status: string; days: number[] | null; days_set: boolean }[]>('group_members', { p_group: g.id }), [g.id])
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  async function confirmAll() {
    try { const n: any = await rpc('confirm_group_days', { p_group: g.id }); toast(`Подтверждено: ${n} — ходят на все дни`); reload() } catch (e: any) { toast(e.message) }
  }
  async function set(cid: string, days: number[] | null) {
    setBusy(cid)
    try { await rpc('set_enrollment_days', { p_child: cid, p_group: g.id, p_days: days }); reload() } catch (e: any) { toast(e.message) }
    setBusy(null)
  }
  const list = (data || []).filter((k) => k.status === 'active')
  const unset = list.filter((k) => !k.days_set).length
  const per = g.weekdays.map((d) => [d, list.filter((k) => !k.days || k.days.includes(d)).length])
  return (
    <div className="miss">
      <span className="lbl">Кто в какие дни ходит</span>
      <p className="sub">{per.map(([d, n]) => `${DAYS[d - 1]}: ${n} детей`).join(' · ')}</p>
      {data && unset > 0 && <div className="warnbox">Дни не указаны у {unset} из {list.length} детей</div>}
      {!open ? <button className="btn sm ghost" onClick={() => setOpen(true)}>Настроить дни для детей</button> : <>
        <p className="note">Если ребёнок ходит не во все дни группы — отметьте его дни. На занятии тренер увидит только тех, кто должен прийти в этот день.</p>
        <Err e={error} />
        {unset > 0 && <button className="btn sm okb" onClick={confirmAll}>Остальные ({unset}) ходят на все дни — подтвердить</button>}
        {!data ? <Loading /> : <div className="list">{[...list].sort((a, b) => Number(a.days_set) - Number(b.days_set)).map((k) => (
          <div className="row" key={k.child_id} style={{ flexWrap: 'wrap', gap: 6 }}>
            <span className="grow name" style={{ minWidth: 140 }}>{k.full_name}{!k.days_set && <span className="meta" style={{ color: 'var(--warn)' }}> · не указано</span>}</span>
            <span className="chips" style={{ flexWrap: 'nowrap' }}>
              <button className="chip" disabled={busy === k.child_id} aria-pressed={k.days_set && !k.days} onClick={() => set(k.child_id, null)}>Все</button>
              {g.weekdays.map((d) => <button key={d} className="chip" disabled={busy === k.child_id} aria-pressed={!!k.days && k.days.length === 1 && k.days[0] === d} onClick={() => set(k.child_id, [d])}>только {DAYS[d - 1]}</button>)}
            </span>
          </div>))}</div>}
      </>}
    </div>
  )
}
