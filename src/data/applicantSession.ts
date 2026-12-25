import { supabase } from '../lib/supabase'

const deletionAcknowledgementKey = (userId: string) => `tibeb-applicant-deletion-seen:${userId}`

export async function signOutIfApplicationWasDeleted(
  userId: string,
  onDeleted?: () => void,
): Promise<boolean> {
  const { data: deletedAt, error: stateError } = await supabase.rpc('get_my_applicant_deletion_at')
  if (stateError) throw new Error(`Could not check whether your application was deleted: ${stateError.message}`)
  if (!deletedAt) return false

  const acknowledgementKey = deletionAcknowledgementKey(userId)
  let lastSeenDeletion: string | null
  try {
    lastSeenDeletion = localStorage.getItem(acknowledgementKey)
  } catch {
    throw new Error('Browser storage is unavailable. Enable site storage to continue securely.')
  }
  if (lastSeenDeletion === deletedAt) return false

  try {
    localStorage.setItem(acknowledgementKey, deletedAt)
  } catch {
    throw new Error('Browser storage is unavailable. Enable site storage to continue securely.')
  }

  onDeleted?.()
  const { error: signOutError } = await supabase.auth.signOut()
  if (signOutError) {
    try {
      localStorage.removeItem(acknowledgementKey)
    } catch (storageError) {
      console.warn('Could not clear the deletion acknowledgement after sign-out failed.', storageError)
    }
    throw new Error(`Could not sign out after application removal: ${signOutError.message}`)
  }

  return true
}
