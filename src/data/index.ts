import type { DataAdapter } from './adapter'
import { LocalAdapter } from './local'
import { SupabaseAdapter } from './supabase'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Supabase 키가 있으면 Supabase, 없으면 브라우저 저장 */
export const db: DataAdapter = url && key ? new SupabaseAdapter(url, key) : new LocalAdapter()
