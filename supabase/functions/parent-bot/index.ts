// Telegram-бот для родителей iSwim: вход в приложение по номеру телефона и заявки администратору.
// Секреты: PARENT_BOT_TOKEN (токен из BotFather), PARENT_APP_URL (необязательно, адрес приложения).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4'

const TOKEN = Deno.env.get('PARENT_BOT_TOKEN') ?? ''
const APP = (Deno.env.get('PARENT_APP_URL') ?? 'https://crm.iswim.by/parent/').replace(/\/?$/, '/')
const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const api = (m: string, body: unknown) =>
  fetch(`https://api.telegram.org/bot${TOKEN}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } })

async function hookSecret() {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('iswim-parent:' + TOKEN))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48)
}

/** Любой формат белорусского номера → «+375 29 123-45-67», иначе null */
function phonePretty(p?: string | null) {
  let d = (p ?? '').replace(/\D/g, '')
  if (d.length === 9) d = '375' + d
  if (d.length === 11 && d.startsWith('80')) d = '375' + d.slice(2)
  if (d.length !== 12 || !d.startsWith('375')) return null
  return `+375 ${d.slice(3, 5)} ${d.slice(5, 8)}-${d.slice(8, 10)}-${d.slice(10, 12)}`
}

/** Привязывает Telegram к семье и возвращает ссылку одноразового входа в приложение */
async function linkAndLoginUrl(tg: { id: number; username?: string; first_name?: string; last_name?: string }, familyId: string | null) {
  const email = `tg${tg.id}@parents.iswim.by`
  const { data: existing } = await db.from('parent_links').select('id,family_id,auth_user_id').eq('tg_id', tg.id).maybeSingle()
  if (!existing) {
    if (!familyId) throw new Error('Нет семьи для привязки')
    await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { parent: true, tg_id: tg.id } })
  }
  const { data: gl, error } = await db.auth.admin.generateLink({ type: 'magiclink', email })
  if (error || !gl?.properties?.hashed_token || !gl.user?.id) throw new Error(error?.message ?? 'Не удалось создать ссылку входа')
  const name = [tg.first_name, tg.last_name].filter(Boolean).join(' ') || null
  if (!existing) {
    const { error: e2 } = await db.from('parent_links').insert({ family_id: familyId, auth_user_id: gl.user.id, tg_id: tg.id, tg_username: tg.username ?? null, tg_name: name })
    if (e2) throw new Error(e2.message)
  } else if (familyId && existing.family_id !== familyId) {
    await db.from('parent_links').update({ family_id: familyId }).eq('id', existing.id)
  }
  return `${APP}#t=${gl.properties.hashed_token}`
}

const openKb = (url: string) => ({ inline_keyboard: [[{ text: 'Открыть приложение', url }]] })
const contactKb = { keyboard: [[{ text: 'Поделиться номером телефона', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }
const reqKb = { inline_keyboard: [[{ text: 'Написать администратору', callback_data: 'req' }]] }

async function handleStart(chat: number, from: any) {
  const { data: link } = await db.from('parent_links').select('id').eq('tg_id', from.id).maybeSingle()
  if (link) {
    const url = await linkAndLoginUrl(from, null)
    await api('sendMessage', { chat_id: chat, text: 'Здравствуйте! Нажмите кнопку, чтобы открыть приложение iSwim.', reply_markup: openKb(url) })
    return
  }
  await api('sendMessage', {
    chat_id: chat,
    text: 'Здравствуйте! Это приложение школы плавания iSwim: расписание, остаток занятий и всё о занятиях вашего ребёнка.\n\nЧтобы войти, поделитесь номером телефона кнопкой ниже. Он должен совпадать с номером, который вы оставляли в школе.',
    reply_markup: contactKb,
  })
}

async function handleContact(chat: number, from: any, contact: any) {
  if (contact.user_id !== from.id) {
    await api('sendMessage', { chat_id: chat, text: 'Нужен именно ваш номер. Нажмите кнопку «Поделиться номером телефона».', reply_markup: contactKb })
    return
  }
  const p = phonePretty(contact.phone_number)
  let fams: { id: string }[] = []
  if (p) {
    const { data } = await db.from('families').select('id').or(`phone.eq.${p},phone2.eq.${p}`)
    fams = data ?? []
  }
  if (fams.length === 1) {
    const url = await linkAndLoginUrl(from, fams[0].id)
    await api('sendMessage', { chat_id: chat, text: 'Номер найден. Нажмите кнопку, чтобы открыть приложение.', reply_markup: { remove_keyboard: true } })
    await api('sendMessage', { chat_id: chat, text: 'Добро пожаловать в iSwim!', reply_markup: openKb(url) })
    return
  }
  await db.from('parent_requests').delete().eq('tg_id', from.id).eq('status', 'draft')
  await db.from('parent_requests').insert({
    tg_id: from.id, tg_username: from.username ?? null, tg_name: [from.first_name, from.last_name].filter(Boolean).join(' ') || null,
    tg_phone: p ?? contact.phone_number ?? null, status: 'draft',
  })
  await api('sendMessage', { chat_id: chat, text: 'Мы не нашли этот номер в базе школы. Скорее всего, в школе записан другой номер. Нажмите кнопку, администратор проверит и откроет вам доступ.', reply_markup: { remove_keyboard: true } })
  await api('sendMessage', { chat_id: chat, text: 'Что делать дальше:', reply_markup: reqKb })
}

async function handleReqButton(chat: number, from: any) {
  const { data: draft } = await db.from('parent_requests').select('id').eq('tg_id', from.id).eq('status', 'draft').order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (draft) await db.from('parent_requests').update({ comment: '' }).eq('id', draft.id)
  else await db.from('parent_requests').insert({ tg_id: from.id, tg_username: from.username ?? null, tg_name: [from.first_name, from.last_name].filter(Boolean).join(' ') || null, status: 'draft', comment: '' })
  await api('sendMessage', { chat_id: chat, text: 'Напишите одним сообщением: имя и фамилию ребёнка, группу (филиал, день и время) и номер телефона, который записан в школе (из договора или чата группы).' })
}

async function handleText(chat: number, from: any, text: string) {
  const { data: draft } = await db.from('parent_requests').select('id').eq('tg_id', from.id).eq('status', 'draft').eq('comment', '').order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (draft) {
    await db.from('parent_requests').update({ comment: text.slice(0, 1000), status: 'new' }).eq('id', draft.id)
    await api('sendMessage', { chat_id: chat, text: 'Заявка отправлена администратору. Как только доступ откроют, мы напишем вам в этот чат.' })
    return
  }
  await api('sendMessage', { chat_id: chat, text: 'Чтобы войти в приложение, нажмите /start.' })
}

async function setup() {
  const me = await api('getMe', {})
  const hook = await api('setWebhook', { url: `${URL_}/functions/v1/parent-bot`, secret_token: await hookSecret(), allowed_updates: ['message', 'callback_query'] })
  return { bot: me?.result?.username ?? null, hook }
}

/** Проверка, что вызывает администратор или директор: функция списка заявок доступна только им */
async function staffClient(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  const c = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const { error } = await c.rpc('parent_requests_list')
  if (error) return null
  const { data: who } = await c.rpc('whoami')
  return { c, staffId: (who?.[0]?.id ?? null) as string | null, role: (who?.[0]?.role ?? null) as string | null }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type', 'access-control-allow-methods': 'POST, OPTIONS' } })
  if (!TOKEN) return json({ error: 'PARENT_BOT_TOKEN не задан' }, 500)
  const url = new URL(req.url)
  const action = url.searchParams.get('action')

  if (action === 'setup') {
    const s = await staffClient(req)
    if (!s || s.role !== 'director') return json({ error: 'forbidden' }, 403)
    return json(await setup())
  }

  if (action === 'approve') {
    const s = await staffClient(req)
    if (!s) return json({ error: 'forbidden' }, 403)
    const { request, family } = await req.json().catch(() => ({}))
    if (!request || !family) return json({ error: 'Нужны заявка и семья' }, 400)
    const { data: q } = await db.from('parent_requests').select('*').eq('id', request).eq('status', 'new').maybeSingle()
    if (!q) return json({ error: 'Заявка не найдена или уже обработана' }, 404)
    const { data: fam } = await db.from('families').select('id,phone,phone2').eq('id', family).maybeSingle()
    if (!fam) return json({ error: 'Семья не найдена' }, 404)
    try {
      const tg = { id: Number(q.tg_id), username: q.tg_username ?? undefined, first_name: q.tg_name ?? undefined }
      const loginUrl = await linkAndLoginUrl(tg, fam.id)
      const p = phonePretty(q.tg_phone)
      if (p && p !== phonePretty(fam.phone) && !fam.phone2) await db.from('families').update({ phone2: p }).eq('id', fam.id)
      await db.from('parent_requests').update({ status: 'linked', family_id: fam.id, handled_by: s.staffId, handled_at: new Date().toISOString() }).eq('id', q.id)
      await api('sendMessage', { chat_id: Number(q.tg_id), text: 'Администратор открыл вам доступ. Нажмите кнопку, чтобы войти в приложение iSwim.', reply_markup: openKb(loginUrl) })
      return json({ ok: true })
    } catch (e) {
      return json({ error: String((e as Error).message ?? e) }, 500)
    }
  }

  if (action === 'notify_reject') {
    const s = await staffClient(req)
    if (!s) return json({ error: 'forbidden' }, 403)
    const { tg_id, text } = await req.json().catch(() => ({}))
    if (!tg_id) return json({ error: 'Нужен tg_id' }, 400)
    await api('sendMessage', { chat_id: Number(tg_id), text: String(text || 'Администратор не смог подтвердить вашу заявку. Позвоните в школу, и мы поможем войти.').slice(0, 500) })
    return json({ ok: true })
  }

  // вебхук Telegram
  if (req.headers.get('x-telegram-bot-api-secret-token') !== await hookSecret()) return json({ error: 'forbidden' }, 403)
  const upd = await req.json().catch(() => ({}))
  try {
    if (upd.callback_query) {
      const cq = upd.callback_query
      await api('answerCallbackQuery', { callback_query_id: cq.id })
      if (cq.data === 'req' && cq.message?.chat?.type === 'private') await handleReqButton(cq.message.chat.id, cq.from)
      return json({ ok: true })
    }
    const m = upd.message
    if (!m?.chat?.id || m.chat.type !== 'private' || !m.from) return json({ ok: true })
    if (m.contact) await handleContact(m.chat.id, m.from, m.contact)
    else if (typeof m.text === 'string' && m.text.startsWith('/start')) await handleStart(m.chat.id, m.from)
    else if (typeof m.text === 'string') await handleText(m.chat.id, m.from, m.text.trim())
  } catch (e) {
    console.error('parent-bot', e)
    const chat = upd?.message?.chat?.id ?? upd?.callback_query?.message?.chat?.id
    if (chat) await api('sendMessage', { chat_id: chat, text: 'Что-то пошло не так. Попробуйте ещё раз через минуту или позвоните в школу.' })
  }
  return json({ ok: true })
})
