import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''
const legacyAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

if (publishableKey && legacyAnonKey && publishableKey !== legacyAnonKey) {
  throw new Error('Set only one Supabase publishable key: VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY.')
}

const key = publishableKey || legacyAnonKey

if (!url || !key) {
  throw new Error('Configure both VITE_SUPABASE_URL and a Supabase publishable/anon key.')
}

export const supabase = createClient<Database>(url, key)
