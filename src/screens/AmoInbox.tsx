import { useState } from 'react'
import { rpc, dm, phonePretty, type Me } from '../lib'
import { useLoad, toast } from '../ui'
import { Enroll } from './Children'

export type AmoLead = { lead_id: number; parent: string | null; child: string | null; phone: string | null; age: string | null
  branch_id: string | null; branch: string | null; trial_at: string | null; paid: boolean; known: string | null }

/** Записанные на пробное в amoCRM, которых ещё нет в CRM. */
export default function AmoInbox({ me, tick }: { me: Me; tick: unknown }) {
  const { data, reload } = useLoad(() => rpc<AmoLead[]>('amo_inbox'), [tick])
  const [lead, setLead] = useState<AmoLead | null>(null)
  async function dismiss(l: AmoLead) {
    if (!window.confirm('Убрать заявку из списка? В amoCRM она останется.')) return
    try { await rpc('amo_dismiss', { p_lead: l.lead_id }); reload() } catch (e: any) { toast(e.message) }
  }
  return (
    <>
      {!!data?.length && <>
        <h2>Заявки из amoCRM · {data.length}</h2>
        <div className="list">{data.map((l) => (
          <div className="miss" key={l.lead_id}>
            <span className="grow"><span className="name">{l.child || 'Имя ребёнка не указано'}</span>{l.paid && <> <span className="pill p-ok">пробное оплачено</span></>}<br />
              <span className="meta">{[l.parent, l.age, l.branch, l.trial_at && `пробное ${dm(l.trial_at.slice(0, 10))}`].filter(Boolean).join(' · ')}</span><br />
              <span className="meta phone">{phonePretty(l.phone || '')}</span>
              {l.known && <><br /><span className="meta">По этому телефону уже есть: {l.known}</span></>}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button className="btn sm" onClick={() => setLead(l)}>Записать</button>
              <button className="btn sm ghost" onClick={() => dismiss(l)}>Убрать</button>
            </span>
          </div>))}
        </div></>}
      {lead && <Enroll me={me} lead={lead} onClose={() => { setLead(null); reload() }} />}
    </>
  )
}
