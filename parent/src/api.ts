import { createClient } from '@supabase/supabase-js'

// Отдельное хранилище сессии: приложение родителей живёт на одном адресе с CRM, сессии не должны пересекаться
export const sb = createClient(
  'https://rpvzjqlhihphspaxocqx.supabase.co',
  'sb_publishable_e8DIJER-PQXio6ps13dzIQ_xIk889dx',
  { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'iswim-parent-auth', detectSessionInUrl: false } }
)

export const BOT = (import.meta.env.VITE_PARENT_BOT as string | undefined) || 'iswim_parents_bot'

export type Group = {
  id: string; title: string; branch: string; address: string; pool: string
  weekdays: number[]; start: string; duration: number; coach: string; reserve: boolean; next: string[]
}
export type Child = {
  id: string; name: string; status: string; plan_kind: string; lessons_left: number
  sub_end: string | null; frozen_until: string | null; makeup_credits: number
  cert_until: string | null; annual_until: string | null; gift_left: number; gift_until: string | null
  groups: Group[]
}
export type ParentMe = {
  parent: { name: string | null; phone: string | null }
  consent: { ok: boolean; version: string; title: string; text: string; accepted_at: string | null }
  children?: Child[]
}

export async function call<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}
