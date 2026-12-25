export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Table<Row, Insert, Update> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

type ApplicantRow = {
  id: string
  first_name: string
  last_name: string
  email: string | null
  username: string | null
  sales_login_email: string | null
  sales_login_username: string | null
  primary_phone: string
  alternate_phone: string | null
  address: string
  occupation: string
  previous_experience: string
  sales_experience: string
  skills: string
  statement: string
  documents: Json
  status: 'Pending' | 'Approved' | 'Rejected'
  internal_notes: string
  created_at: string
  account_user_id: string | null
  password_set_at: string | null
  portal_access_hash: string | null
  edit_until: string | null
}

type ApplicantInsert = Omit<
  ApplicantRow,
  'email' | 'username' | 'sales_login_email' | 'sales_login_username' | 'status' | 'internal_notes' | 'created_at' | 'account_user_id' | 'password_set_at' | 'portal_access_hash' | 'edit_until'
> & {
  status?: ApplicantRow['status']
  internal_notes?: string
  created_at?: string
  account_user_id?: string | null
  password_set_at?: string | null
  portal_access_hash?: string | null
  edit_until?: string | null
  alternate_phone?: string | null
  sales_experience?: string
  skills?: string
}

type ApplicantUpdate = Partial<Pick<ApplicantRow, 'status' | 'internal_notes'>>

export interface Database {
  public: {
    Tables: {
      applicants: Table<ApplicantRow, ApplicantInsert, ApplicantUpdate>
      applicant_sales_credentials: Table<
        { applicant_id: string; password_iv: string; password_ciphertext: string; updated_at: string },
        never,
        never
      >
      recruitment_admins: Table<
        { user_id: string; created_at: string },
        { user_id: string; created_at?: string },
        never
      >
      portal_settings: Table<
        { id: string; is_open: boolean; opens_at: string | null; closes_at: string | null; updated_at: string },
        { id?: string; is_open?: boolean; opens_at?: string | null; closes_at?: string | null; updated_at?: string },
        Partial<Pick<{ is_open: boolean; opens_at: string | null; closes_at: string | null; updated_at: string }, 'is_open' | 'opens_at' | 'closes_at' | 'updated_at'>>
      >
    }
    Views: Record<string, never>
    Functions: {
      is_application_portal_open: { Args: Record<string, never>; Returns: boolean }
      is_recruitment_admin: { Args: Record<string, never>; Returns: boolean }
      get_my_applicant_status: {
        Args: Record<string, never>
        Returns: Array<{
          reference: string
          status: 'Pending' | 'Approved' | 'Rejected'
          submitted_at: string
          sales_account_ready: boolean
        }>
      }
      get_my_applicant_deletion_at: {
        Args: Record<string, never>
        Returns: string | null
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
