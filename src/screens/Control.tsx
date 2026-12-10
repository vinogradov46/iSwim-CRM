import { useState } from 'react'
import { rpc, supabase, dm, phonePretty, type Me } from '../lib'
import { useLoad, Loading, Err, toast } from '../ui'
import ChildCard from './ChildCard'

type Row = { child_id: string; child: string; birth: string | null; parent: string; phone: string; branch: string; grp: string | null
  lessons_left: number; cert_until: string | null; last_payment: string | null; last_visit: string | null }
type Kind = 'debt' | 'zero' | 'cert'
const KINDS: [Kind, string][] = [['debt', 'Должники (в минусе)'], ['zero', 'Остаток 0 и меньше'], ['cert', 'Нет справки']]

/** Контроль: должники и справки по всем филиалам, таблица с фильтром по филиалу */
export default function Control({ me }: { me: Me }) {
  const [card, setCard] = useState<string | null>(null)
  const [kind, setKind] = useState<Kind>('debt')
  const [branch, setBranch] = useState<string>('')
  const branches = useLoad(async () => ((await supabase.from('branches').select('id,name').eq('active', true).order('sort')).data || []) as { id: string; name: string }[], [])
  const { data, error } = useLoad(() => rpc<Row[]>('control_report', { p_kind: kind, p_branch: branch || null }), [kind, branch])
  const cert = kind === 'cert'

  async function copy() {
    const head = ['Филиал', 'Группа', 'Ребёнок', 'Родитель', 'Телефон', cert ? 'Справка до' : 'Остаток', 'Последняя оплата', 'Последнее занятие']
    const lines = (data || []).map((r) => [r.branch, r.grp ?? '', r.child, r.parent, phonePretty(r.phone), cert ? (r.cert_until ?? 'нет') : r.lessons_left, r.last_payment ?? '', r.last_visit ?? ''].join('\t'))
    try { await navigator.clipboard.writeText([head.join('\t'), ...lines].join('\n')); toast('Скопировано — вставьте в Google Таблицу') } catch { toast('Не удалось скопировать') }
  }

  return (
    <>
      <h2>Контроль</h2>
      <div className="chips">{KINDS.map(([k, l]) => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div>
      <div className="chips"><button className="chip" aria-pressed={!branch} onClick={() => setBranch('')}>Все филиалы</button>
        {(branches.data || []).map((b) => <button key={b.id} className="chip" aria-pressed={branch === b.id} onClick={() => setBranch(b.id)}>{b.name}</button>)}</div>
      <Err e={error} />
      {!data ? <Loading /> : <>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="grow meta">{data.length} {cert ? 'без справки или с просроченной' : 'детей'}</span>
          {data.length > 0 && <button className="btn sm ghost" onClick={copy}>Скопировать таблицу</button>}
        </div>
        {data.length === 0 ? <div className="okbox">Никого нет</div> :
        <div className="tablewrap"><table>
          <thead><tr><th>Филиал</th><th>Группа</th><th>Ребёнок</th><th>Родитель</th><th>Телефон</th><th>{cert ? 'Справка' : 'Остаток'}</th><th>Оплата</th><th>Был</th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.child_id}>
              <td>{r.branch}</td>
              <td>{r.grp}</td>
              <td><a href="#" onClick={(e) => { e.preventDefault(); setCard(r.child_id) }}>{r.child}</a></td>
              <td>{r.parent}</td>
              <td><a href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>{phonePretty(r.phone)}</a></td>
              <td style={{ fontWeight: 600, color: !cert && r.lessons_left < 0 ? 'var(--bad, #c0392b)' : undefined }}>{cert ? (r.cert_until ? `до ${dm(r.cert_until)}` : 'нет') : r.lessons_left}</td>
              <td>{r.last_payment ? dm(r.last_payment) : '—'}</td>
              <td>{r.last_visit ? dm(r.last_visit) : '—'}</td>
            </tr>))}</tbody>
        </table></div>}
      </>}
      {card && <ChildCard key={card} id={card} me={me} onClose={() => setCard(null)} />}
    </>
  )
}
