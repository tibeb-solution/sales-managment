import { supabase } from '../lib/supabase'

export interface PortalSettings {
  isOpen: boolean
  opensAt: string
  closesAt: string
}

export async function readPortalAvailability(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_application_portal_open')
  if (error || typeof data !== 'boolean') {
    throw new Error('Application availability could not be checked. Try again in a moment.')
  }
  return data
}

export async function readPortalSettings(): Promise<PortalSettings> {
  const { data, error } = await supabase
    .from('portal_settings')
    .select('is_open, opens_at, closes_at')
    .eq('id', 'main')
    .single()
  if (error) throw new Error(`Could not load portal schedule: ${error.message}`)
  return {
    isOpen: data.is_open,
    opensAt: data.opens_at ?? '',
    closesAt: data.closes_at ?? '',
  }
}

export async function savePortalAvailability(enabled: boolean): Promise<boolean> {
  const { error } = await supabase
    .from('portal_settings')
    .update({ is_open: enabled })
    .eq('id', 'main')
  if (error) throw new Error(`Could not update application availability: ${error.message}`)
  return enabled
}

export async function savePortalSchedule(opensAt: string, closesAt: string): Promise<void> {
  const { error } = await supabase
    .from('portal_settings')
    .update({
      opens_at: opensAt ? new Date(opensAt).toISOString() : null,
      closes_at: closesAt ? new Date(closesAt).toISOString() : null,
    })
    .eq('id', 'main')
  if (error) throw new Error(`Could not save portal schedule: ${error.message}`)
}
