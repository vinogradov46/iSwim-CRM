// Связка amoCRM и iSwim CRM, запускается по расписанию раз в 5 минут.
// Из amoCRM: записанные на пробное → заявки в CRM. Обратно: пришёл / не пришёл / купил абонемент → этап сделки.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const BASE = 'https://iswim.amocrm.ru/api/v4'
const PIPELINE = 9187338, BOOKED = 73816234, PAID = 87403234
// поле «Филиал» в amoCRM → филиал в CRM
const BRANCH: Record<number, string> = {
  766139: 'b3d1b978-23a1-41dc-bd4f-28994aef1e03', 766141: '4da2f922-3fca-4b19-8a96-773f20dad528', 766143: '5f4e79aa-c6b2-4a01-80d0-fc312c8561c8',
  766145: '385c6191-b82f-4a37-a693-a73b7e5a325f', 766147: '405899e0-e7cc-43ba-b9c0-65946734f15a', 766149: '90982e72-dea3-433d-89ca-b2d2e2422725',
  766197: 'f3dbe895-af10-4b79-8c33-852d05eed354' }
const STREET: [RegExp, number][] = [[/никифор/i, 766139], [/любимов/i, 766141], [/каролин/i, 766143], [/гарун/i, 766145], [/каховск/i, 766147], [/ратомк/i, 766149], [/жудро/i, 766197]]
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json' } })
async function amo(path: string, init: RequestInit = {}) {
  const r = await fetch(BASE + path, { ...init, headers: { authorization: 'Bearer ' + (Deno.env.get('AMOCRM_TOKEN') ?? '').trim(), 'content-type': 'application/json' } })
  if (r.status === 204) return null
  if (!r.ok) throw new Error(`amo ${r.status} ${path.split('?')[0]} ${(await r.text()).slice(0, 200)}`)
  return await r.json()
}
async function all(path: string, key: 'leads' | 'contacts') {
  const out: any[] = []
  for (let page = 1; page <= 20; page++) {
    const r = await amo(`${path}&limit=250&page=${page}`)
    const items = r?._embedded?.[key] ?? []
    out.push(...items)
    if (items.length < 250) break
  }
  return out
}
const field = (e: any, id: number) => e?.custom_fields_values?.find((f: any) => f.field_id === id)?.values?.[0]
function phone(raw: string) {
  const d = raw.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('375')) return '+' + d
  if (d.length === 11 && d.startsWith('80')) return '+375' + d.slice(2)
  if (d.length === 9) return '+375' + d
  return raw.trim()
}
const chunk = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
const must = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data }

Deno.serve(async (req) => {
  const { data: ok } = await db.rpc('tg_check_key', { p_key: req.headers.get('x-key') ?? '' })
  if (!ok) return json({ error: 'forbidden' }, 403)
  try {
    const q = [BOOKED, PAID].map((s, i) => `filter[statuses][${i}][pipeline_id]=${PIPELINE}&filter[statuses][${i}][status_id]=${s}`).join('&')
    const leads = await all(`/leads?with=contacts&${q}`, 'leads')
    const have = new Set(leads.map((l) => l.id))
    const watch = (must(await db.rpc('amo_watch')) as number[]).filter((id) => !have.has(id))
    for (const ids of chunk(watch, 50)) leads.push(...await all('/leads?with=contacts&' + ids.map((id) => `filter[id][]=${id}`).join('&'), 'leads'))
    const contactId = (l: any) => (l._embedded?.contacts?.find((c: any) => c.is_main) ?? l._embedded?.contacts?.[0])?.id
    const contacts = new Map<number, any>()
    for (const ids of chunk([...new Set(leads.map(contactId).filter(Boolean))], 50))
      for (const c of await all('/contacts?' + ids.map((id) => `filter[id][]=${id}`).join('&'), 'contacts')) contacts.set(c.id, c)
    const rows = leads.map((l) => {
      const c = contacts.get(contactId(l))
      const raw = c?.custom_fields_values?.find((f: any) => f.field_code === 'PHONE')?.values?.[0]?.value ?? ''
      const child = String(field(l, 1212599)?.value ?? '').trim()
      const place = String(field(l, 1212687)?.value ?? '')
      const enumId = field(l, 1212629)?.enum_id ?? STREET.find(([re]) => re.test(place))?.[1]
      return {
        id: l.id, status_id: l.status_id, parent: c?.name ?? '', child: /^(группов|индивидуал)/i.test(child) ? '' : child,
        phone: phone(String(raw)), age: field(l, 1212695)?.value ?? '', branch: BRANCH[enumId] ?? '',
        trial_at: field(l, 1212625)?.value ?? null, individual: field(l, 1212613)?.enum_id === 766133,
      }
    })
    const synced = must(await db.rpc('amo_sync_in', { p_leads: rows }))
    const moves = must(await db.rpc('amo_moves')) as { id: number; status_id: number }[]
    for (const part of chunk(moves, 50)) {
      await amo('/leads', { method: 'PATCH', body: JSON.stringify(part.map((m) => ({ id: m.id, status_id: m.status_id, pipeline_id: PIPELINE }))) })
      must(await db.rpc('amo_moved', { p_moves: part }))
    }
    return json({ synced, seen: rows.length, moved: moves.length })
  } catch (e) { return json({ error: String((e as Error).message) }, 500) }
})
