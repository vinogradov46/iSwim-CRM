import { rpc, dm, phonePretty } from '../lib'
import { useLoad, Err, Pill, toast } from '../ui'

export type Wait = { id: string; child_id: string; full_name: string; phone: string | null; group_id: string; group_name: string; free: number; note: string | null; since: string }

/** Лист ожидания по группам. onlyFree — только группы, где освободилось место. tick меняется, когда надо перечитать. */
export default function WaitList({ onlyFree, onCard, tick }: { onlyFree?: boolean; onCard: (id: string) => void; tick?: number }) {
  const { data, error, reload } = useLoad(() => rpc<Wait[]>('waitlist_list'), [tick])
  const list = (data || []).filter((w) => !onlyFree || w.free > 0)
  if (error) return <Err e={error} />
  if (!list.length) return null
  const groups = new Map<string, Wait[]>()
  list.forEach((w) => groups.set(w.group_id, [...(groups.get(w.group_id) || []), w]))
  async function remove(w: Wait) {
    if (!window.confirm(`Убрать из очереди: ${w.full_name}?`)) return
    try { await rpc('waitlist_remove', { p_id: w.id }); toast('Убран из очереди'); reload() } catch (e: any) { toast(e.message) }
  }
  return (
    <div className={onlyFree ? 'col freebox' : 'col'}>
      <h2>{onlyFree ? 'Освободилось место' : 'Лист ожидания'} · {onlyFree ? groups.size : list.length}</h2>
      {onlyFree && <p className="sub">Позвоните первому в очереди и зачислите через его карточку («Перевести», «Добавить группу» или «Из резерва в группу»). После зачисления он уйдёт из очереди сам.</p>}
      <div className="list">{[...groups.values()].map((g) => (
        <div className="miss" key={g[0].group_id}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span className="grow name">{g[0].group_name}</span>
            <Pill c={g[0].free > 0 ? 'p-ok' : 'p-mut'}>{g[0].free > 0 ? `свободно: ${g[0].free}` : 'мест нет'}</Pill></div>
          {g.map((w, i) => (
            <div key={w.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button className="kidname grow" onClick={() => onCard(w.child_id)}><span className="name">{i + 1}. {w.full_name}</span><br />
                <span className="meta">ждёт с {dm(w.since)}{w.phone ? ` · ${phonePretty(w.phone)}` : ''}{w.note ? ` · ${w.note}` : ''}</span></button>
              <button className="btn sm ghost" style={{ width: 'auto' }} onClick={() => remove(w)}>Убрать</button>
            </div>))}
        </div>))}
      </div>
    </div>
  )
}
