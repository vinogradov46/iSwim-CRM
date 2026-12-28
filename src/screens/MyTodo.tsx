import { useEffect, useState } from 'react'
import { rpc, dm, hm, money, todayISO, type Me } from '../lib'
import { useLoad, toast } from '../ui'
import { EditIndiv, type L } from './Indiv'

type G = { session_id: string; date: string; start_time: string; name: string; can_mark: boolean }
type I = { id: string; date: string; start_time: string | null; client: string; kind: 'confirm' | 'pay'; debt: number; can_edit: boolean }

/** Красный блок при открытии: что тренер не внёс (занятия за 7 дней, индивидуальные за 30). */
export default function MyTodo({ me, onSession }: { me: Me; onSession: (id: string, date: string) => void }) {
  const { data, reload } = useLoad(() => rpc<{ groups: G[]; indiv: I[] }>('my_todo'), [])
  const [edit, setEdit] = useState<L | null>(null)
  useEffect(() => { // приложение открыли из фона: проверяем заново
    const f = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', f)
    return () => document.removeEventListener('visibilitychange', f)
  }, [reload])
  const n = data ? data.groups.length + data.indiv.length : 0
  async function openIndiv(x: I) {
    if (!x.can_edit) return toast('Прошло больше 7 дней: сообщите администратору')
    try {
      const r = await rpc<L[]>('indiv_list', { p_month: x.date.slice(0, 7) + '-01', p_coach: null })
      const l = r.find((y) => y.id === x.id); if (l) setEdit(l)
    } catch (e: any) { toast(e.message) }
  }
  const day = (d: string) => (d === todayISO() ? 'сегодня' : dm(d))
  return (
    <>
      {edit && <EditIndiv l={edit} me={me} onClose={(ok) => { setEdit(null); if (ok) reload() }} />}
      {data && n > 0 && <div className="todo" role="alert">
        <h2><span className="todo-dot" aria-hidden />Вы не внесли · {n}</h2>
        <div className="list">
          {data.groups.map((g) => <button className="row" key={g.session_id} onClick={() => g.can_mark ? onSession(g.session_id, g.date) : toast('Отметить уже может только администратор')}>
            <span className="grow"><span className="name">{day(g.date)} {hm(g.start_time)} · отметить занятие</span><br />
              <span className="meta">{g.name}{g.can_mark ? '' : ' · сообщите администратору'}</span></span><span className="todo-go">›</span>
          </button>)}
          {data.indiv.map((x) => <button className="row" key={x.id} onClick={() => openIndiv(x)}>
            <span className="grow"><span className="name">{day(x.date)} {x.start_time ? hm(x.start_time) : ''} · {x.kind === 'confirm' ? 'подтвердить индивидуальное' : `отметить оплату ${money(x.debt)} BYN`}</span><br />
              <span className="meta">{x.client}{x.can_edit ? '' : ' · сообщите администратору'}</span></span><span className="todo-go">›</span>
          </button>)}
        </div>
      </div>}
    </>
  )
}
