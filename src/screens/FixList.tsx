import { rpc } from '../lib'
import { useLoad, Loading, Err } from '../ui'
import { useState } from 'react'
import ChildCard from './ChildCard'

type R = { child_id: string; child_name: string; group_label: string | null; branch: string | null; kind: 'negative' | 'nodays'; detail: string }
const KINDS: [R['kind'], string, string][] = [
  ['negative', 'Минус по занятиям', 'Ребёнок ходил больше, чем оплачено. Проверьте оплату или отметки.'],
  ['nodays', 'Не выбраны дни посещения', 'Группа ходит несколько дней в неделю, а ребёнку дни не указаны. Откройте карточку и выберите дни.'],
]

/** Список того, что стоит поправить в данных: минус по занятиям и дети без дней. */
export default function FixList({ onBack }: { onBack: () => void }) {
  const { data, error, reload } = useLoad(() => rpc<R[]>('fix_list'), [])
  const [card, setCard] = useState<string | null>(null)
  return (
    <>
      <button className="btn ghost" onClick={onBack}>← Назад</button>
      <h2>Что исправить</h2>
      <Err e={error} />
      {!data ? <Loading /> : KINDS.map(([k, title, hint]) => {
        const rows = data.filter((r) => r.kind === k)
        return (
          <div key={k}>
            <h2>{title} · {rows.length}</h2>
            <div className="note">{hint}</div>
            <div className="list">
              {rows.length === 0 && <div className="row meta">Всё в порядке</div>}
              {rows.map((r) => (
                <button className="row" key={r.child_id + k + (r.group_label || '')} onClick={() => setCard(r.child_id)}>
                  <span className="grow cols"><span className="name">{r.child_name}</span><span className="meta">{[r.branch, r.group_label].filter(Boolean).join(' · ') || 'без группы'}</span></span>
                  <span className="meta">{r.kind === 'negative' ? r.detail : ''}</span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
      {card && <ChildCard id={card} onClose={() => { setCard(null); reload() }} />}
    </>
  )
}
