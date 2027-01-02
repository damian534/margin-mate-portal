export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      broker_activity: {
        Row: {
          activity_date: string
          broker_id: string
          created_at: string
          id: string
          meetings_booked: number
          meetings_held: number
          outbound_calls: number
          referral_meetings_booked: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activity_date?: string
          broker_id: string
          created_at?: string
          id?: string
          meetings_booked?: number
          meetings_held?: number
          outbound_calls?: number
          referral_meetings_booked?: number
          updated_at?: string
        }
        Update: {
          activity_date?: string
          broker_id?: string
          created_at?: string
          id?: string
          meetings_booked?: number
          meetings_held?: number
          outbound_calls?: number
          referral_meetings_booked?: number
          updated_at?: string
        }
        Relationships: []
      }
      broker_activity_targets: {
        Row: {
          broker_id: string
          created_at: string
          id: string
          meetings_target_week: number
          outbound_calls_target_week: number
          referral_meetings_target_week: number
          updated_at: string
          week_number: number
          year: number
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          id?: string
          meetings_target_week?: number
          outbound_calls_target_week?: number
          referral_meetings_target_week?: number
          updated_at?: string
          week_number: number
          year: number
        }
        Update: {
          broker_id?: string
          created_at?: string
          id?: string
          meetings_target_week?: number
          outbound_calls_target_week?: number
          referral_meetings_target_week?: number
          updated_at?: string
          week_number?: number
          year?: number
        }
        Relationships: []
      }
      broker_email_settings: {
        Row: {
          auto_suppress_bounces: boolean
          broker_id: string
          claude_default_prompt: string | null
          claude_webhook_enabled: boolean
          claude_webhook_secret: string | null
          claude_webhook_url: string | null
          client_email_send_as: string
          created_at: string
          inbound_webhook_key: string | null
          milestone_bcc_email: string | null
          reminders_auto: boolean
          reminders_auto_history: NonNullable<Json>
          reminders_auto_since: string | null
          sms_alert_phone: string | null
          sms_alerts_enabled: boolean
          sms_sender_phone: string | null
          updated_at: string
          zapier_new_lead_webhook_url: string | null
          zapier_webhook_url: string | null
        }
        ComputedFields: never
        Insert: {
          auto_suppress_bounces?: boolean
          broker_id: string
          claude_default_prompt?: string | null
          claude_webhook_enabled?: boolean
          claude_webhook_secret?: string | null
          claude_webhook_url?: string | null
          client_email_send_as?: string
          created_at?: string
          inbound_webhook_key?: string | null
          milestone_bcc_email?: string | null
          reminders_auto?: boolean
          reminders_auto_history?: NonNullable<Json>
          reminders_auto_since?: string | null
          sms_alert_phone?: string | null
          sms_alerts_enabled?: boolean
          sms_sender_phone?: string | null
          updated_at?: string
          zapier_new_lead_webhook_url?: string | null
          zapier_webhook_url?: string | null
        }
        Update: {
          auto_suppress_bounces?: boolean
          broker_id?: string
          claude_default_prompt?: string | null
          claude_webhook_enabled?: boolean
          claude_webhook_secret?: string | null
          claude_webhook_url?: string | null
          client_email_send_as?: string
          created_at?: string
          inbound_webhook_key?: string | null
          milestone_bcc_email?: string | null
          reminders_auto?: boolean
          reminders_auto_history?: NonNullable<Json>
          reminders_auto_since?: string | null
          sms_alert_phone?: string | null
          sms_alerts_enabled?: boolean
          sms_sender_phone?: string | null
          updated_at?: string
          zapier_new_lead_webhook_url?: string | null
          zapier_webhook_url?: string | null
        }
        Relationships: []
      }
      client_portal_tokens: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          is_active: boolean
          last_send_error: string | null
          last_send_mode: string | null
          last_sent_at: string | null
          lead_id: string
          portal_mode: string
          send_count: number
          token: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          last_send_error?: string | null
          last_send_mode?: string | null
          last_sent_at?: string | null
          lead_id: string
          portal_mode?: string
          send_count?: number
          token?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          last_send_error?: string | null
          last_send_mode?: string | null
          last_sent_at?: string | null
          lead_id?: string
          portal_mode?: string
          send_count?: number
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_portal_tokens_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      client_workflow_dispatch: {
        Row: {
          run_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          run_id: string
          token?: string
        }
        Update: {
          run_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_workflow_dispatch_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: true
            referencedRelation: "client_workflow_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      client_workflow_optouts: {
        Row: {
          broker_id: string
          channel: string
          created_at: string
          id: string
          recipient: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          channel: string
          created_at?: string
          id?: string
          recipient: string
        }
        Update: {
          broker_id?: string
          channel?: string
          created_at?: string
          id?: string
          recipient?: string
        }
        Relationships: []
      }
      client_workflow_runs: {
        Row: {
          broker_id: string
          created_at: string
          finished_at: string | null
          id: string
          lead_id: string
          results: NonNullable<Json>
          status: string
          steps: NonNullable<Json>
          workflow_id: string
          workflow_name: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          finished_at?: string | null
          id?: string
          lead_id: string
          results?: NonNullable<Json>
          status?: string
          steps: NonNullable<Json>
          workflow_id: string
          workflow_name: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          finished_at?: string | null
          id?: string
          lead_id?: string
          results?: NonNullable<Json>
          status?: string
          steps?: NonNullable<Json>
          workflow_id?: string
          workflow_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_workflow_runs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_workflow_runs_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "client_workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      client_workflow_unsubscribe: {
        Row: {
          broker_id: string
          channel: string
          lead_id: string
          recipient: string
          token: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          channel: string
          lead_id: string
          recipient: string
          token?: string
        }
        Update: {
          broker_id?: string
          channel?: string
          lead_id?: string
          recipient?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_workflow_unsubscribe_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      client_workflows: {
        Row: {
          active: boolean
          broker_id: string
          created_at: string
          id: string
          name: string
          steps: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          broker_id: string
          created_at?: string
          id?: string
          name: string
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          active?: boolean
          broker_id?: string
          created_at?: string
          id?: string
          name?: string
          steps?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      commission_access_grants: {
        Row: {
          book: string
          granted_at: string
          granted_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          book: string
          granted_at?: string
          granted_by?: string | null
          user_id: string
        }
        Update: {
          book?: string
          granted_at?: string
          granted_by?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_access_grants_book_fkey"
            columns: ["book"]
            isOneToOne: false
            referencedRelation: "commission_books"
            referencedColumns: ["book"]
          },
        ]
      }
      commission_audit: {
        Row: {
          action: string
          actor: string | null
          at: string
          book: string | null
          detail: NonNullable<Json>
          id: number
          target_user: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          at?: string
          book?: string | null
          detail?: NonNullable<Json>
          id?: never
          target_user?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          at?: string
          book?: string | null
          detail?: NonNullable<Json>
          id?: never
          target_user?: string | null
        }
        Relationships: []
      }
      commission_books: {
        Row: {
          book: string
          created_at: string
          introducer: string
          source: string
        }
        ComputedFields: never
        Insert: {
          book: string
          created_at?: string
          introducer?: string
          source: string
        }
        Update: {
          book?: string
          created_at?: string
          introducer?: string
          source?: string
        }
        Relationships: []
      }
      commission_loan_months: {
        Row: {
          active: boolean
          balance: number | null
          book: string
          clawback: number
          clawback_count: number
          customer: string | null
          discharged: boolean
          has_balance: boolean
          insurance: boolean
          introducer: string | null
          lender: string | null
          loan_key: string
          manual: boolean
          month: string
          net: number
          other: number
          reference: string | null
          referrer: number
          row_count: number
          settlement_date: string | null
          source: string
          trail: number
          trail_all: number
          upfront: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          balance?: number | null
          book: string
          clawback?: number
          clawback_count?: number
          customer?: string | null
          discharged?: boolean
          has_balance?: boolean
          insurance?: boolean
          introducer?: string | null
          lender?: string | null
          loan_key: string
          manual?: boolean
          month: string
          net?: number
          other?: number
          reference?: string | null
          referrer?: number
          row_count?: number
          settlement_date?: string | null
          source: string
          trail?: number
          trail_all?: number
          upfront?: number
        }
        Update: {
          active?: boolean
          balance?: number | null
          book?: string
          clawback?: number
          clawback_count?: number
          customer?: string | null
          discharged?: boolean
          has_balance?: boolean
          insurance?: boolean
          introducer?: string | null
          lender?: string | null
          loan_key?: string
          manual?: boolean
          month?: string
          net?: number
          other?: number
          reference?: string | null
          referrer?: number
          row_count?: number
          settlement_date?: string | null
          source?: string
          trail?: number
          trail_all?: number
          upfront?: number
        }
        Relationships: [
          {
            foreignKeyName: "commission_loan_months_book_fkey"
            columns: ["book"]
            isOneToOne: false
            referencedRelation: "commission_books"
            referencedColumns: ["book"]
          },
        ]
      }
      commission_periods: {
        Row: {
          is_partial: boolean
          month: string
          note: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          is_partial?: boolean
          month: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          is_partial?: boolean
          month?: string
          note?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      commission_rows: {
        Row: {
          agreement: string | null
          amt_ex_gst: number
          amt_inc_gst: number | null
          arrears_amount: number | null
          book: string
          comments: string | null
          customer: string | null
          discharge_date: string | null
          fee_split: number | null
          filename: string
          gst: number | null
          imported_at: string
          income: number | null
          introducer: string | null
          invoiced_date: string
          is_insurance: boolean
          lender: string | null
          loan_amount: number | null
          loan_balance: number | null
          loan_key: string
          message_id: string | null
          month: string
          net: number | null
          original_loan_amount: number | null
          payment_type: string
          payment_type_raw: string | null
          reference: string | null
          referrer: string | null
          row_hash: string
          run_label: string | null
          salesperson: string | null
          seq: number
          settlement_date: string | null
          source: string
          source_account: string | null
          statement_id: string
        }
        ComputedFields: never
        Insert: {
          agreement?: string | null
          amt_ex_gst?: number
          amt_inc_gst?: number | null
          arrears_amount?: number | null
          book: string
          comments?: string | null
          customer?: string | null
          discharge_date?: string | null
          fee_split?: number | null
          filename: string
          gst?: number | null
          imported_at?: string
          income?: number | null
          introducer?: string | null
          invoiced_date: string
          is_insurance?: boolean
          lender?: string | null
          loan_amount?: number | null
          loan_balance?: number | null
          loan_key: string
          message_id?: string | null
          month: string
          net?: number | null
          original_loan_amount?: number | null
          payment_type: string
          payment_type_raw?: string | null
          reference?: string | null
          referrer?: string | null
          row_hash: string
          run_label?: string | null
          salesperson?: string | null
          seq?: never
          settlement_date?: string | null
          source: string
          source_account?: string | null
          statement_id: string
        }
        Update: {
          agreement?: string | null
          amt_ex_gst?: number
          amt_inc_gst?: number | null
          arrears_amount?: number | null
          book?: string
          comments?: string | null
          customer?: string | null
          discharge_date?: string | null
          fee_split?: number | null
          filename?: string
          gst?: number | null
          imported_at?: string
          income?: number | null
          introducer?: string | null
          invoiced_date?: string
          is_insurance?: boolean
          lender?: string | null
          loan_amount?: number | null
          loan_balance?: number | null
          loan_key?: string
          message_id?: string | null
          month?: string
          net?: number | null
          original_loan_amount?: number | null
          payment_type?: string
          payment_type_raw?: string | null
          reference?: string | null
          referrer?: string | null
          row_hash?: string
          run_label?: string | null
          salesperson?: string | null
          seq?: never
          settlement_date?: string | null
          source?: string
          source_account?: string | null
          statement_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_rows_book_fkey"
            columns: ["book"]
            isOneToOne: false
            referencedRelation: "commission_books"
            referencedColumns: ["book"]
          },
          {
            foreignKeyName: "commission_rows_statement_id_fkey"
            columns: ["statement_id"]
            isOneToOne: false
            referencedRelation: "commission_statements"
            referencedColumns: ["statement_id"]
          },
        ]
      }
      commission_statements: {
        Row: {
          agreement: string | null
          filename: string
          imported_at: string
          imported_by: string | null
          invoiced_date: string | null
          period: string
          row_count: number
          run_label: string | null
          source: string
          statement_id: string
        }
        ComputedFields: never
        Insert: {
          agreement?: string | null
          filename: string
          imported_at?: string
          imported_by?: string | null
          invoiced_date?: string | null
          period: string
          row_count?: number
          run_label?: string | null
          source: string
          statement_id: string
        }
        Update: {
          agreement?: string | null
          filename?: string
          imported_at?: string
          imported_by?: string | null
          invoiced_date?: string | null
          period?: string
          row_count?: number
          run_label?: string | null
          source?: string
          statement_id?: string
        }
        Relationships: []
      }
      companies: {
        Row: {
          address: string | null
          created_at: string
          email: string | null
          id: string
          name: string
          notes: string | null
          phone: string | null
          updated_at: string
          website: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          notes?: string | null
          phone?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: []
      }
      company_notes: {
        Row: {
          author_id: string | null
          broker_id: string
          company_id: string
          content: string
          created_at: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          broker_id: string
          company_id: string
          content: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          broker_id?: string
          company_id?: string
          content?: string
          created_at?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      company_reminders: {
        Row: {
          broker_id: string
          company_id: string
          completed: boolean
          completed_at: string | null
          created_at: string
          created_by: string | null
          due_date: string
          id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          company_id: string
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_date: string
          id?: string
          title: string
          updated_at?: string
        }
        Update: {
          broker_id?: string
          company_id?: string
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          due_date?: string
          id?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      competitions: {
        Row: {
          broker_id: string
          company_id: string
          created_at: string
          created_by: string | null
          description: string | null
          end_date: string
          id: string
          is_active: boolean
          metric: string
          name: string
          prize: string
          prize_amount: number | null
          start_date: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          company_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_date: string
          id?: string
          is_active?: boolean
          metric?: string
          name: string
          prize: string
          prize_amount?: number | null
          start_date: string
          updated_at?: string
        }
        Update: {
          broker_id?: string
          company_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          end_date?: string
          id?: string
          is_active?: boolean
          metric?: string
          name?: string
          prize?: string
          prize_amount?: number | null
          start_date?: string
          updated_at?: string
        }
        Relationships: []
      }
      contact_financials: {
        Row: {
          contact_id: string
          created_at: string
          data: NonNullable<Json>
          id: string
          section: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          section: string
          updated_at?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          section?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_financials_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          audience_tags: string[]
          co_applicant_contact_id: string | null
          company: string | null
          created_at: string
          created_by: string | null
          email: string | null
          email_opt_out: boolean
          first_name: string
          id: string
          last_name: string
          notes: string | null
          phone: string | null
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience_tags?: string[]
          co_applicant_contact_id?: string | null
          company?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          email_opt_out?: boolean
          first_name: string
          id?: string
          last_name: string
          notes?: string | null
          phone?: string | null
          type?: string
          updated_at?: string
        }
        Update: {
          audience_tags?: string[]
          co_applicant_contact_id?: string | null
          company?: string | null
          created_at?: string
          created_by?: string | null
          email?: string | null
          email_opt_out?: boolean
          first_name?: string
          id?: string
          last_name?: string
          notes?: string | null
          phone?: string | null
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_co_applicant_contact_id_fkey"
            columns: ["co_applicant_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_members: {
        Row: {
          conversation_id: string
          id: string
          is_external: boolean
          is_favourite: boolean
          is_hidden: boolean
          is_muted: boolean
          joined_at: string
          last_read_at: string
          notifications_enabled: boolean
          role: Database["public"]["Enums"]["conversation_member_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          id?: string
          is_external?: boolean
          is_favourite?: boolean
          is_hidden?: boolean
          is_muted?: boolean
          joined_at?: string
          last_read_at?: string
          notifications_enabled?: boolean
          role?: Database["public"]["Enums"]["conversation_member_role"]
          user_id: string
        }
        Update: {
          conversation_id?: string
          id?: string
          is_external?: boolean
          is_favourite?: boolean
          is_hidden?: boolean
          is_muted?: boolean
          joined_at?: string
          last_read_at?: string
          notifications_enabled?: boolean
          role?: Database["public"]["Enums"]["conversation_member_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          avatar_url: string | null
          created_at: string
          created_by: string
          deal_id: string | null
          description: string | null
          id: string
          is_archived: boolean
          is_private: boolean
          last_message_at: string | null
          name: string | null
          organisation_id: string
          type: Database["public"]["Enums"]["conversation_type"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          created_by: string
          deal_id?: string | null
          description?: string | null
          id?: string
          is_archived?: boolean
          is_private?: boolean
          last_message_at?: string | null
          name?: string | null
          organisation_id: string
          type?: Database["public"]["Enums"]["conversation_type"]
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          created_by?: string
          deal_id?: string | null
          description?: string | null
          id?: string
          is_archived?: boolean
          is_private?: boolean
          last_message_at?: string | null
          name?: string | null
          organisation_id?: string
          type?: Database["public"]["Enums"]["conversation_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      document_reminder_sends: {
        Row: {
          day_offset: number
          error: string | null
          id: string
          lead_id: string
          mir_due_date: string | null
          mir_request_id: string | null
          recipient_email: string
          recipient_name: string | null
          resend_id: string | null
          sent_at: string
        }
        ComputedFields: never
        Insert: {
          day_offset: number
          error?: string | null
          id?: string
          lead_id: string
          mir_due_date?: string | null
          mir_request_id?: string | null
          recipient_email: string
          recipient_name?: string | null
          resend_id?: string | null
          sent_at?: string
        }
        Update: {
          day_offset?: number
          error?: string | null
          id?: string
          lead_id?: string
          mir_due_date?: string | null
          mir_request_id?: string | null
          recipient_email?: string
          recipient_name?: string | null
          resend_id?: string | null
          sent_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_reminder_sends_mir_request_id_fkey"
            columns: ["mir_request_id"]
            isOneToOne: false
            referencedRelation: "mir_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      document_request_files: {
        Row: {
          checks: Json | null
          content_type: string | null
          document_request_id: string
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          lead_id: string
          uploaded_at: string
          uploaded_by_client: boolean
        }
        ComputedFields: never
        Insert: {
          checks?: Json | null
          content_type?: string | null
          document_request_id: string
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          lead_id: string
          uploaded_at?: string
          uploaded_by_client?: boolean
        }
        Update: {
          checks?: Json | null
          content_type?: string | null
          document_request_id?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          lead_id?: string
          uploaded_at?: string
          uploaded_by_client?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "document_request_files_document_request_id_fkey"
            columns: ["document_request_id"]
            isOneToOne: false
            referencedRelation: "document_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_request_files_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      document_requests: {
        Row: {
          applicant_id: string | null
          created_at: string
          description: string | null
          fact_find_applicant_id: string | null
          fact_find_item: string | null
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: string
          is_mir: boolean
          lead_id: string
          mir_batch_id: string | null
          mir_requested_at: string | null
          name: string
          rejected_copies_before: string | null
          rejection_reason: string | null
          removed_at: string | null
          removed_by: string | null
          requested_at: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          section: string | null
          status: string
          superseded_at: string | null
          updated_at: string
          uploaded_at: string | null
          waiver: Json | null
        }
        ComputedFields: never
        Insert: {
          applicant_id?: string | null
          created_at?: string
          description?: string | null
          fact_find_applicant_id?: string | null
          fact_find_item?: string | null
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          is_mir?: boolean
          lead_id: string
          mir_batch_id?: string | null
          mir_requested_at?: string | null
          name: string
          rejected_copies_before?: string | null
          rejection_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          requested_at?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          section?: string | null
          status?: string
          superseded_at?: string | null
          updated_at?: string
          uploaded_at?: string | null
          waiver?: Json | null
        }
        Update: {
          applicant_id?: string | null
          created_at?: string
          description?: string | null
          fact_find_applicant_id?: string | null
          fact_find_item?: string | null
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          is_mir?: boolean
          lead_id?: string
          mir_batch_id?: string | null
          mir_requested_at?: string | null
          name?: string
          rejected_copies_before?: string | null
          rejection_reason?: string | null
          removed_at?: string | null
          removed_by?: string | null
          requested_at?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          section?: string | null
          status?: string
          superseded_at?: string | null
          updated_at?: string
          uploaded_at?: string | null
          waiver?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "document_requests_fact_find_applicant_id_fkey"
            columns: ["fact_find_applicant_id"]
            isOneToOne: false
            referencedRelation: "fact_find_applicants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "document_requests_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      document_templates: {
        Row: {
          broker_id: string
          created_at: string
          display_order: number
          id: string
          is_default: boolean
          items: NonNullable<Json>
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          display_order?: number
          id?: string
          is_default?: boolean
          items?: NonNullable<Json>
          name: string
          updated_at?: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          display_order?: number
          id?: string
          is_default?: boolean
          items?: NonNullable<Json>
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      email_campaign_sends: {
        Row: {
          broker_id: string
          campaign_id: string
          created_at: string
          error: string | null
          id: string
          recipient_email: string
          recipient_id: string | null
          recipient_name: string | null
          recipient_type: string
          resend_id: string | null
          sent_at: string | null
          status: string
          unsubscribe_token: string | null
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          campaign_id: string
          created_at?: string
          error?: string | null
          id?: string
          recipient_email: string
          recipient_id?: string | null
          recipient_name?: string | null
          recipient_type: string
          resend_id?: string | null
          sent_at?: string | null
          status?: string
          unsubscribe_token?: string | null
        }
        Update: {
          broker_id?: string
          campaign_id?: string
          created_at?: string
          error?: string | null
          id?: string
          recipient_email?: string
          recipient_id?: string | null
          recipient_name?: string | null
          recipient_type?: string
          resend_id?: string | null
          sent_at?: string | null
          status?: string
          unsubscribe_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_campaign_sends_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "email_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      email_campaigns: {
        Row: {
          audience_sources: string[]
          audience_tags: string[]
          body_html: string
          broker_id: string
          created_at: string
          created_by: string
          failed_count: number
          from_email: string | null
          from_name: string | null
          id: string
          name: string
          sent_at: string | null
          sent_count: number
          status: string
          subject: string
          total_recipients: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          audience_sources?: string[]
          audience_tags?: string[]
          body_html?: string
          broker_id: string
          created_at?: string
          created_by: string
          failed_count?: number
          from_email?: string | null
          from_name?: string | null
          id?: string
          name: string
          sent_at?: string | null
          sent_count?: number
          status?: string
          subject: string
          total_recipients?: number
          updated_at?: string
        }
        Update: {
          audience_sources?: string[]
          audience_tags?: string[]
          body_html?: string
          broker_id?: string
          created_at?: string
          created_by?: string
          failed_count?: number
          from_email?: string | null
          from_name?: string | null
          id?: string
          name?: string
          sent_at?: string | null
          sent_count?: number
          status?: string
          subject?: string
          total_recipients?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_events: {
        Row: {
          broker_id: string
          campaign_id: string | null
          created_at: string
          event_type: string
          id: string
          ip_address: string | null
          link_url: string | null
          metadata: Json | null
          occurred_at: string
          recipient_email: string
          send_id: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          campaign_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          ip_address?: string | null
          link_url?: string | null
          metadata?: Json | null
          occurred_at?: string
          recipient_email: string
          send_id?: string | null
          user_agent?: string | null
        }
        Update: {
          broker_id?: string
          campaign_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          ip_address?: string | null
          link_url?: string | null
          metadata?: Json | null
          occurred_at?: string
          recipient_email?: string
          send_id?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_events_send_id_fkey"
            columns: ["send_id"]
            isOneToOne: false
            referencedRelation: "email_campaign_sends"
            referencedColumns: ["id"]
          },
        ]
      }
      email_suppressions: {
        Row: {
          broker_id: string
          created_at: string
          email: string
          id: string
          notes: string | null
          reason: string
          source_campaign_id: string | null
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          email: string
          id?: string
          notes?: string | null
          reason: string
          source_campaign_id?: string | null
        }
        Update: {
          broker_id?: string
          created_at?: string
          email?: string
          id?: string
          notes?: string | null
          reason?: string
          source_campaign_id?: string | null
        }
        Relationships: []
      }
      esign_documents: {
        Row: {
          broker_id: string
          completed_at: string | null
          contact_id: string | null
          content_type: string | null
          created_at: string
          created_by: string
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          lead_id: string | null
          message: string | null
          sent_at: string | null
          signed_file_path: string | null
          status: string
          title: string
          updated_at: string
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          completed_at?: string | null
          contact_id?: string | null
          content_type?: string | null
          created_at?: string
          created_by: string
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          lead_id?: string | null
          message?: string | null
          sent_at?: string | null
          signed_file_path?: string | null
          status?: string
          title: string
          updated_at?: string
          voided_at?: string | null
        }
        Update: {
          broker_id?: string
          completed_at?: string | null
          contact_id?: string | null
          content_type?: string | null
          created_at?: string
          created_by?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          lead_id?: string | null
          message?: string | null
          sent_at?: string | null
          signed_file_path?: string | null
          status?: string
          title?: string
          updated_at?: string
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_documents_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_documents_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_events: {
        Row: {
          created_at: string
          detail: string | null
          document_id: string
          event_type: string
          id: string
          ip_address: string | null
          signer_id: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          detail?: string | null
          document_id: string
          event_type: string
          id?: string
          ip_address?: string | null
          signer_id?: string | null
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          detail?: string | null
          document_id?: string
          event_type?: string
          id?: string
          ip_address?: string | null
          signer_id?: string | null
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_events_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_events_signer_id_fkey"
            columns: ["signer_id"]
            isOneToOne: false
            referencedRelation: "esign_signers"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_fields: {
        Row: {
          created_at: string
          document_id: string
          field_type: string
          filled_at: string | null
          height_pct: number
          id: string
          label: string | null
          page_number: number
          required: boolean
          signer_id: string | null
          updated_at: string
          value: string | null
          width_pct: number
          x_pct: number
          y_pct: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_id: string
          field_type?: string
          filled_at?: string | null
          height_pct?: number
          id?: string
          label?: string | null
          page_number?: number
          required?: boolean
          signer_id?: string | null
          updated_at?: string
          value?: string | null
          width_pct?: number
          x_pct: number
          y_pct: number
        }
        Update: {
          created_at?: string
          document_id?: string
          field_type?: string
          filled_at?: string | null
          height_pct?: number
          id?: string
          label?: string | null
          page_number?: number
          required?: boolean
          signer_id?: string | null
          updated_at?: string
          value?: string | null
          width_pct?: number
          x_pct?: number
          y_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "esign_fields_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esign_fields_signer_id_fkey"
            columns: ["signer_id"]
            isOneToOne: false
            referencedRelation: "esign_signers"
            referencedColumns: ["id"]
          },
        ]
      }
      esign_signers: {
        Row: {
          created_at: string
          decline_reason: string | null
          declined_at: string | null
          document_id: string
          email: string
          id: string
          ip_address: string | null
          name: string
          role_label: string | null
          sent_at: string | null
          signature_path: string | null
          signature_type: string | null
          signed_at: string | null
          signing_order: number
          status: string
          token: string
          typed_name: string | null
          updated_at: string
          user_agent: string | null
          viewed_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decline_reason?: string | null
          declined_at?: string | null
          document_id: string
          email: string
          id?: string
          ip_address?: string | null
          name: string
          role_label?: string | null
          sent_at?: string | null
          signature_path?: string | null
          signature_type?: string | null
          signed_at?: string | null
          signing_order?: number
          status?: string
          token: string
          typed_name?: string | null
          updated_at?: string
          user_agent?: string | null
          viewed_at?: string | null
        }
        Update: {
          created_at?: string
          decline_reason?: string | null
          declined_at?: string | null
          document_id?: string
          email?: string
          id?: string
          ip_address?: string | null
          name?: string
          role_label?: string | null
          sent_at?: string | null
          signature_path?: string | null
          signature_type?: string | null
          signed_at?: string | null
          signing_order?: number
          status?: string
          token?: string
          typed_name?: string | null
          updated_at?: string
          user_agent?: string | null
          viewed_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esign_signers_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "esign_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_applicants: {
        Row: {
          added_by_applicant_id: string | null
          answers: NonNullable<Json>
          current_step: number
          declaration_text: string | null
          display_order: number
          doc_id_type: string | null
          doc_mode: string | null
          doc_request: Json | null
          doc_updates: NonNullable<Json>
          doc_waived: NonNullable<Json>
          email: string
          entered_by_applicant_id: string | null
          fact_find_id: string
          id: string
          invited_at: string | null
          invited_to: string | null
          name: string
          pack_generated_at: string | null
          pack_path: string | null
          partner_entered_at: string | null
          phone: string
          revision: number
          signature_ip: string | null
          signature_name: string | null
          signature_user_agent: string | null
          signed_at: string | null
          source_applicant_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_by_applicant_id?: string | null
          answers?: NonNullable<Json>
          current_step?: number
          declaration_text?: string | null
          display_order?: number
          doc_id_type?: string | null
          doc_mode?: string | null
          doc_request?: Json | null
          doc_updates?: NonNullable<Json>
          doc_waived?: NonNullable<Json>
          email?: string
          entered_by_applicant_id?: string | null
          fact_find_id: string
          id?: string
          invited_at?: string | null
          invited_to?: string | null
          name?: string
          pack_generated_at?: string | null
          pack_path?: string | null
          partner_entered_at?: string | null
          phone?: string
          revision?: number
          signature_ip?: string | null
          signature_name?: string | null
          signature_user_agent?: string | null
          signed_at?: string | null
          source_applicant_id?: string | null
          updated_at?: string
        }
        Update: {
          added_by_applicant_id?: string | null
          answers?: NonNullable<Json>
          current_step?: number
          declaration_text?: string | null
          display_order?: number
          doc_id_type?: string | null
          doc_mode?: string | null
          doc_request?: Json | null
          doc_updates?: NonNullable<Json>
          doc_waived?: NonNullable<Json>
          email?: string
          entered_by_applicant_id?: string | null
          fact_find_id?: string
          id?: string
          invited_at?: string | null
          invited_to?: string | null
          name?: string
          pack_generated_at?: string | null
          pack_path?: string | null
          partner_entered_at?: string | null
          phone?: string
          revision?: number
          signature_ip?: string | null
          signature_name?: string | null
          signature_user_agent?: string | null
          signed_at?: string | null
          source_applicant_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fact_find_applicants_added_by_applicant_id_fkey"
            columns: ["added_by_applicant_id"]
            isOneToOne: false
            referencedRelation: "fact_find_applicants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fact_find_applicants_entered_by_applicant_id_fkey"
            columns: ["entered_by_applicant_id"]
            isOneToOne: false
            referencedRelation: "fact_find_applicants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fact_find_applicants_fact_find_id_fkey"
            columns: ["fact_find_id"]
            isOneToOne: false
            referencedRelation: "fact_finds"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_assistant_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          fact_find_id: string
          id: string
          proposal: Json | null
          proposal_status: string | null
          reason: string | null
          requested_by: string
          status: string
          step: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          fact_find_id: string
          id?: string
          proposal?: Json | null
          proposal_status?: string | null
          reason?: string | null
          requested_by: string
          status?: string
          step: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          fact_find_id?: string
          id?: string
          proposal?: Json | null
          proposal_status?: string | null
          reason?: string | null
          requested_by?: string
          status?: string
          step?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fact_find_assistant_requests_fact_find_id_fkey"
            columns: ["fact_find_id"]
            isOneToOne: false
            referencedRelation: "fact_finds"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_consents: {
        Row: {
          accepted_at: string
          applicant_id: string
          credit_accepted: boolean
          credit_guide_url: string
          id: string
          ip: string | null
          privacy_accepted: boolean
          privacy_text: string
          privacy_url: string
          privacy_version: string
          typed_name: string
          user_agent: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          applicant_id: string
          credit_accepted: boolean
          credit_guide_url: string
          id?: string
          ip?: string | null
          privacy_accepted: boolean
          privacy_text: string
          privacy_url: string
          privacy_version: string
          typed_name: string
          user_agent?: string
        }
        Update: {
          accepted_at?: string
          applicant_id?: string
          credit_accepted?: boolean
          credit_guide_url?: string
          id?: string
          ip?: string | null
          privacy_accepted?: boolean
          privacy_text?: string
          privacy_url?: string
          privacy_version?: string
          typed_name?: string
          user_agent?: string
        }
        Relationships: [
          {
            foreignKeyName: "fact_find_consents_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: true
            referencedRelation: "fact_find_applicants"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_links: {
        Row: {
          applicant_id: string
          created_at: string
          expires_at: string
          id: string
          revoked_at: string | null
          sent_to: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          applicant_id: string
          created_at?: string
          expires_at?: string
          id?: string
          revoked_at?: string | null
          sent_to?: string | null
          token_hash: string
        }
        Update: {
          applicant_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          revoked_at?: string | null
          sent_to?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "fact_find_links_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "fact_find_applicants"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_reminder_log: {
        Row: {
          applicant_id: string | null
          broker_id: string
          close_at: string | null
          created_at: string
          cycle_at: string
          due_at: string | null
          fact_find_id: string
          id: string
          lead_id: string
          link_id: string | null
          reason: string | null
          reminder_key: string
          resend_id: string | null
          sent_to: string | null
          status: string
          subject: string | null
          test: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applicant_id?: string | null
          broker_id: string
          close_at?: string | null
          created_at?: string
          cycle_at: string
          due_at?: string | null
          fact_find_id: string
          id?: string
          lead_id: string
          link_id?: string | null
          reason?: string | null
          reminder_key: string
          resend_id?: string | null
          sent_to?: string | null
          status?: string
          subject?: string | null
          test?: boolean
          updated_at?: string
        }
        Update: {
          applicant_id?: string | null
          broker_id?: string
          close_at?: string | null
          created_at?: string
          cycle_at?: string
          due_at?: string | null
          fact_find_id?: string
          id?: string
          lead_id?: string
          link_id?: string | null
          reason?: string | null
          reminder_key?: string
          resend_id?: string | null
          sent_to?: string | null
          status?: string
          subject?: string | null
          test?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fact_find_reminder_log_fact_find_id_fkey"
            columns: ["fact_find_id"]
            isOneToOne: false
            referencedRelation: "fact_finds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fact_find_reminder_log_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_reminders: {
        Row: {
          body: string
          broker_id: string
          channel: string
          created_at: string
          delay_days: number
          display_order: number
          enabled: boolean
          grace_days: number | null
          id: string
          name: string
          reminder_key: string
          subject: string
          trigger_type: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          broker_id: string
          channel?: string
          created_at?: string
          delay_days: number
          display_order?: number
          enabled?: boolean
          grace_days?: number | null
          id?: string
          name: string
          reminder_key: string
          subject: string
          trigger_type: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          body?: string
          broker_id?: string
          channel?: string
          created_at?: string
          delay_days?: number
          display_order?: number
          enabled?: boolean
          grace_days?: number | null
          id?: string
          name?: string
          reminder_key?: string
          subject?: string
          trigger_type?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      fact_find_responses: {
        Row: {
          completed: boolean
          created_at: string
          data: NonNullable<Json>
          id: string
          lead_id: string
          section: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          lead_id: string
          section: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          completed?: boolean
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          lead_id?: string
          section?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fact_find_responses_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      fact_find_settings: {
        Row: {
          approved: boolean
          broker_id: string
          business_name: string
          credit_guide_url: string
          privacy_summary: string
          privacy_url: string
          privacy_version: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          broker_id: string
          business_name?: string
          credit_guide_url?: string
          privacy_summary?: string
          privacy_url?: string
          privacy_version?: string
          updated_at?: string
        }
        Update: {
          approved?: boolean
          broker_id?: string
          business_name?: string
          credit_guide_url?: string
          privacy_summary?: string
          privacy_url?: string
          privacy_version?: string
          updated_at?: string
        }
        Relationships: []
      }
      fact_finds: {
        Row: {
          broker_id: string
          close_off_extended_until: string | null
          close_off_history: NonNullable<Json>
          close_off_paused: boolean
          created_at: string
          deal_id: string
          doc_purpose: string | null
          email_history: NonNullable<Json>
          id: string
          next_steps: NonNullable<Json>
          next_steps_history: NonNullable<Json>
          progress_pct: number
          request_history: NonNullable<Json>
          stage: string | null
          stage_basis: string | null
          stage_history: NonNullable<Json>
          stage_set_at: string | null
          stage_set_by: string | null
          status: string
          submitted_at: string | null
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          close_off_extended_until?: string | null
          close_off_history?: NonNullable<Json>
          close_off_paused?: boolean
          created_at?: string
          deal_id: string
          doc_purpose?: string | null
          email_history?: NonNullable<Json>
          id?: string
          next_steps?: NonNullable<Json>
          next_steps_history?: NonNullable<Json>
          progress_pct?: number
          request_history?: NonNullable<Json>
          stage?: string | null
          stage_basis?: string | null
          stage_history?: NonNullable<Json>
          stage_set_at?: string | null
          stage_set_by?: string | null
          status?: string
          submitted_at?: string | null
        }
        Update: {
          broker_id?: string
          close_off_extended_until?: string | null
          close_off_history?: NonNullable<Json>
          close_off_paused?: boolean
          created_at?: string
          deal_id?: string
          doc_purpose?: string | null
          email_history?: NonNullable<Json>
          id?: string
          next_steps?: NonNullable<Json>
          next_steps_history?: NonNullable<Json>
          progress_pct?: number
          request_history?: NonNullable<Json>
          stage?: string | null
          stage_basis?: string | null
          stage_history?: NonNullable<Json>
          stage_set_at?: string | null
          stage_set_by?: string | null
          status?: string
          submitted_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fact_finds_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      invite_codes: {
        Row: {
          broker_id: string
          code: string
          company_id: string | null
          created_at: string
          expires_at: string | null
          id: string
          is_active: boolean
          label: string | null
          max_uses: number | null
          profile_id: string | null
          target_role: string | null
          used_count: number
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          code: string
          company_id?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          label?: string | null
          max_uses?: number | null
          profile_id?: string | null
          target_role?: string | null
          used_count?: number
        }
        Update: {
          broker_id?: string
          code?: string
          company_id?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          label?: string | null
          max_uses?: number | null
          profile_id?: string | null
          target_role?: string | null
          used_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "invite_codes_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_addresses: {
        Row: {
          address: string
          address_type: string
          applicant_id: string | null
          created_at: string
          display_order: number
          id: string
          lead_id: string
          ownership_status: string | null
          updated_at: string
          years_at_address: number | null
        }
        ComputedFields: never
        Insert: {
          address: string
          address_type?: string
          applicant_id?: string | null
          created_at?: string
          display_order?: number
          id?: string
          lead_id: string
          ownership_status?: string | null
          updated_at?: string
          years_at_address?: number | null
        }
        Update: {
          address?: string
          address_type?: string
          applicant_id?: string | null
          created_at?: string
          display_order?: number
          id?: string
          lead_id?: string
          ownership_status?: string | null
          updated_at?: string
          years_at_address?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "lead_addresses_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_applicants: {
        Row: {
          contact_id: string | null
          created_at: string
          display_order: number
          email: string | null
          employment_type: string | null
          id: string
          lead_id: string
          name: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_id?: string | null
          created_at?: string
          display_order?: number
          email?: string | null
          employment_type?: string | null
          id?: string
          lead_id: string
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          contact_id?: string | null
          created_at?: string
          display_order?: number
          email?: string | null
          employment_type?: string | null
          id?: string
          lead_id?: string
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_applicants_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_communications: {
        Row: {
          body: string | null
          channel: string
          created_at: string
          created_by: string | null
          direction: string
          id: string
          lead_id: string
          occurred_at: string
          participant_contact: string | null
          participant_name: string | null
          resend_id: string | null
          subject: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          channel?: string
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          lead_id: string
          occurred_at?: string
          participant_contact?: string | null
          participant_name?: string | null
          resend_id?: string | null
          subject?: string | null
          updated_at?: string
        }
        Update: {
          body?: string | null
          channel?: string
          created_at?: string
          created_by?: string | null
          direction?: string
          id?: string
          lead_id?: string
          occurred_at?: string
          participant_contact?: string | null
          participant_name?: string | null
          resend_id?: string | null
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_communications_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_consents: {
        Row: {
          applicant_id: string | null
          captured_via: string | null
          consent_type: string
          created_at: string
          evidence: string | null
          granted: boolean
          granted_at: string | null
          id: string
          lead_id: string
          notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          applicant_id?: string | null
          captured_via?: string | null
          consent_type: string
          created_at?: string
          evidence?: string | null
          granted?: boolean
          granted_at?: string | null
          id?: string
          lead_id: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          applicant_id?: string | null
          captured_via?: string | null
          consent_type?: string
          created_at?: string
          evidence?: string | null
          granted?: boolean
          granted_at?: string | null
          id?: string
          lead_id?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_consents_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_entities: {
        Row: {
          abn: string | null
          acn: string | null
          created_at: string
          entity_type: string
          fy_end: string | null
          id: string
          is_applicant: boolean
          lead_id: string
          name: string
          notes: string | null
          position_x: number
          position_y: number
          sort_order: number
          trustee_entity_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          abn?: string | null
          acn?: string | null
          created_at?: string
          entity_type?: string
          fy_end?: string | null
          id?: string
          is_applicant?: boolean
          lead_id: string
          name: string
          notes?: string | null
          position_x?: number
          position_y?: number
          sort_order?: number
          trustee_entity_id?: string | null
          updated_at?: string
        }
        Update: {
          abn?: string | null
          acn?: string | null
          created_at?: string
          entity_type?: string
          fy_end?: string | null
          id?: string
          is_applicant?: boolean
          lead_id?: string
          name?: string
          notes?: string | null
          position_x?: number
          position_y?: number
          sort_order?: number
          trustee_entity_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_entities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_entities_trustee_entity_id_fkey"
            columns: ["trustee_entity_id"]
            isOneToOne: false
            referencedRelation: "lead_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_entity_flows: {
        Row: {
          amount: number
          created_at: string
          financial_year: number
          flow_type: string
          from_entity_id: string
          id: string
          lead_id: string
          notes: string | null
          to_entity_id: string
          updated_at: string
          use_for_servicing: boolean
        }
        ComputedFields: never
        Insert: {
          amount?: number
          created_at?: string
          financial_year: number
          flow_type?: string
          from_entity_id: string
          id?: string
          lead_id: string
          notes?: string | null
          to_entity_id: string
          updated_at?: string
          use_for_servicing?: boolean
        }
        Update: {
          amount?: number
          created_at?: string
          financial_year?: number
          flow_type?: string
          from_entity_id?: string
          id?: string
          lead_id?: string
          notes?: string | null
          to_entity_id?: string
          updated_at?: string
          use_for_servicing?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "lead_entity_flows_from_entity_id_fkey"
            columns: ["from_entity_id"]
            isOneToOne: false
            referencedRelation: "lead_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_entity_flows_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_entity_flows_to_entity_id_fkey"
            columns: ["to_entity_id"]
            isOneToOne: false
            referencedRelation: "lead_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_entity_roles: {
        Row: {
          created_at: string
          entity_id: string
          id: string
          lead_id: string
          percentage: number | null
          person_entity_id: string | null
          person_name: string | null
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entity_id: string
          id?: string
          lead_id: string
          percentage?: number | null
          person_entity_id?: string | null
          person_name?: string | null
          role?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          entity_id?: string
          id?: string
          lead_id?: string
          percentage?: number | null
          person_entity_id?: string | null
          person_name?: string | null
          role?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_entity_roles_entity_id_fkey"
            columns: ["entity_id"]
            isOneToOne: false
            referencedRelation: "lead_entities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_entity_roles_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_entity_roles_person_entity_id_fkey"
            columns: ["person_entity_id"]
            isOneToOne: false
            referencedRelation: "lead_entities"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_finance_extensions: {
        Row: {
          created_at: string
          id: string
          lead_id: string
          message: string | null
          previous_due_date: string | null
          proposed_new_date: string | null
          recipient_contact_id: string | null
          recipient_email: string
          recipient_name: string | null
          recipient_role: string | null
          requested_by: string | null
          requested_days: number
          resend_id: string | null
          sent_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          lead_id: string
          message?: string | null
          previous_due_date?: string | null
          proposed_new_date?: string | null
          recipient_contact_id?: string | null
          recipient_email: string
          recipient_name?: string | null
          recipient_role?: string | null
          requested_by?: string | null
          requested_days: number
          resend_id?: string | null
          sent_at?: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          lead_id?: string
          message?: string | null
          previous_due_date?: string | null
          proposed_new_date?: string | null
          recipient_contact_id?: string | null
          recipient_email?: string
          recipient_name?: string | null
          recipient_role?: string | null
          requested_by?: string | null
          requested_days?: number
          resend_id?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: []
      }
      lead_pre_approval_conditions: {
        Row: {
          completed: boolean
          created_at: string
          display_order: number
          id: string
          label: string
          lead_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed?: boolean
          created_at?: string
          display_order?: number
          id?: string
          label: string
          lead_id: string
          updated_at?: string
        }
        Update: {
          completed?: boolean
          created_at?: string
          display_order?: number
          id?: string
          label?: string
          lead_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      lead_pre_approval_documents: {
        Row: {
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          lead_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          lead_id: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          lead_id?: string
          uploaded_by?: string | null
        }
        Relationships: []
      }
      lead_professional_contacts: {
        Row: {
          contact_id: string
          created_at: string
          id: string
          lead_id: string
          notes: string | null
          role: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          id?: string
          lead_id: string
          notes?: string | null
          role: string
          updated_at?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          id?: string
          lead_id?: string
          notes?: string | null
          role?: string
          updated_at?: string
        }
        Relationships: []
      }
      lead_referrals: {
        Row: {
          created_at: string
          from_broker_id: string
          id: string
          lead_id: string
          message: string | null
          responded_at: string | null
          status: string
          to_broker_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_broker_id: string
          id?: string
          lead_id: string
          message?: string | null
          responded_at?: string | null
          status?: string
          to_broker_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          from_broker_id?: string
          id?: string
          lead_id?: string
          message?: string | null
          responded_at?: string | null
          status?: string
          to_broker_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      lead_sms_jobs: {
        Row: {
          broker_id: string
          created_at: string
          dispatch_token: string
          error_details: string | null
          id: string
          lead_id: string
          processed_at: string | null
          provider_message_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          dispatch_token?: string
          error_details?: string | null
          id?: string
          lead_id: string
          processed_at?: string | null
          provider_message_id?: string | null
          status?: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          dispatch_token?: string
          error_details?: string | null
          id?: string
          lead_id?: string
          processed_at?: string | null
          provider_message_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_sms_jobs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: true
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      lead_sources: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_default: boolean
          label: string
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_default?: boolean
          label: string
          name: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_default?: boolean
          label?: string
          name?: string
        }
        Relationships: []
      }
      lead_statuses: {
        Row: {
          amber_after_days: number
          color: string
          created_at: string
          dashboard: string
          display_order: number
          id: string
          label: string
          name: string
          red_after_days: number
        }
        ComputedFields: never
        Insert: {
          amber_after_days?: number
          color?: string
          created_at?: string
          dashboard?: string
          display_order?: number
          id?: string
          label: string
          name: string
          red_after_days?: number
        }
        Update: {
          amber_after_days?: number
          color?: string
          created_at?: string
          dashboard?: string
          display_order?: number
          id?: string
          label?: string
          name?: string
          red_after_days?: number
        }
        Relationships: []
      }
      leads: {
        Row: {
          application_reference: string | null
          approved_date: string | null
          assigned_to: string | null
          broker_id: string | null
          close_history: NonNullable<Json>
          co_applicant_contact_id: string | null
          co_applicant_contact_id_2: string | null
          co_applicant_contact_id_3: string | null
          company_commission: number | null
          company_commission_paid: boolean | null
          company_commission_type: string | null
          created_at: string
          custom_fields: Json | null
          doc_reminders_paused: boolean
          email: string | null
          estimated_settlement_date: string | null
          excluded_from_competition: boolean
          facebook_lead_id: string | null
          finance_due_date: string | null
          first_name: string
          id: string
          last_name: string
          lead_sort_order: number | null
          loan_amount: number | null
          loan_purpose: string | null
          lodged_date: string | null
          mandate_fee: number
          metadata: Json | null
          opportunity_name: string | null
          original_broker_id: string | null
          phone: string | null
          portal_mode: string
          pre_approval_expiry_date: string | null
          pre_approval_ftc: number | null
          pre_approval_loan_amount: number | null
          pre_approval_purchase_price: number | null
          proposal_sent_date: string | null
          referral_partner_id: string | null
          referred_by_contact_id: string | null
          referrer_commission: number | null
          referrer_commission_paid: boolean | null
          referrer_commission_type: string | null
          settled_date: string | null
          source: string | null
          source_contact_id: string | null
          stage_entered_at: string
          status: string
          subject_to_finance: boolean
          updated_at: string
          webflow_submission_id: string | null
          wip_sort_order: number | null
          wip_status: string | null
        }
        ComputedFields: never
        Insert: {
          application_reference?: string | null
          approved_date?: string | null
          assigned_to?: string | null
          broker_id?: string | null
          close_history?: NonNullable<Json>
          co_applicant_contact_id?: string | null
          co_applicant_contact_id_2?: string | null
          co_applicant_contact_id_3?: string | null
          company_commission?: number | null
          company_commission_paid?: boolean | null
          company_commission_type?: string | null
          created_at?: string
          custom_fields?: Json | null
          doc_reminders_paused?: boolean
          email?: string | null
          estimated_settlement_date?: string | null
          excluded_from_competition?: boolean
          facebook_lead_id?: string | null
          finance_due_date?: string | null
          first_name: string
          id?: string
          last_name: string
          lead_sort_order?: number | null
          loan_amount?: number | null
          loan_purpose?: string | null
          lodged_date?: string | null
          mandate_fee?: number
          metadata?: Json | null
          opportunity_name?: string | null
          original_broker_id?: string | null
          phone?: string | null
          portal_mode?: string
          pre_approval_expiry_date?: string | null
          pre_approval_ftc?: number | null
          pre_approval_loan_amount?: number | null
          pre_approval_purchase_price?: number | null
          proposal_sent_date?: string | null
          referral_partner_id?: string | null
          referred_by_contact_id?: string | null
          referrer_commission?: number | null
          referrer_commission_paid?: boolean | null
          referrer_commission_type?: string | null
          settled_date?: string | null
          source?: string | null
          source_contact_id?: string | null
          stage_entered_at?: string
          status?: string
          subject_to_finance?: boolean
          updated_at?: string
          webflow_submission_id?: string | null
          wip_sort_order?: number | null
          wip_status?: string | null
        }
        Update: {
          application_reference?: string | null
          approved_date?: string | null
          assigned_to?: string | null
          broker_id?: string | null
          close_history?: NonNullable<Json>
          co_applicant_contact_id?: string | null
          co_applicant_contact_id_2?: string | null
          co_applicant_contact_id_3?: string | null
          company_commission?: number | null
          company_commission_paid?: boolean | null
          company_commission_type?: string | null
          created_at?: string
          custom_fields?: Json | null
          doc_reminders_paused?: boolean
          email?: string | null
          estimated_settlement_date?: string | null
          excluded_from_competition?: boolean
          facebook_lead_id?: string | null
          finance_due_date?: string | null
          first_name?: string
          id?: string
          last_name?: string
          lead_sort_order?: number | null
          loan_amount?: number | null
          loan_purpose?: string | null
          lodged_date?: string | null
          mandate_fee?: number
          metadata?: Json | null
          opportunity_name?: string | null
          original_broker_id?: string | null
          phone?: string | null
          portal_mode?: string
          pre_approval_expiry_date?: string | null
          pre_approval_ftc?: number | null
          pre_approval_loan_amount?: number | null
          pre_approval_purchase_price?: number | null
          proposal_sent_date?: string | null
          referral_partner_id?: string | null
          referred_by_contact_id?: string | null
          referrer_commission?: number | null
          referrer_commission_paid?: boolean | null
          referrer_commission_type?: string | null
          settled_date?: string | null
          source?: string | null
          source_contact_id?: string | null
          stage_entered_at?: string
          status?: string
          subject_to_finance?: boolean
          updated_at?: string
          webflow_submission_id?: string | null
          wip_sort_order?: number | null
          wip_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_co_applicant_contact_id_fkey"
            columns: ["co_applicant_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      lenders: {
        Row: {
          app_pack_esign: string | null
          bdm_email: string | null
          bdm_name: string | null
          bdm_phone: string | null
          broker_code: string | null
          broker_id: string
          created_at: string
          deals_in_progress: string | null
          discharge_email: string | null
          display_order: number
          fastrefi_eligibility: string | null
          id: string
          is_accredited: boolean
          is_active: boolean
          lmi_fee_label: string | null
          lmi_max_capitalised_lvr: number
          lmi_max_lvr: number
          lmi_multiplier: number
          lmi_notes: string | null
          lmi_provider: string
          lmi_rate_table: Json | null
          lmi_waiver_max_lvr: number | null
          lmi_waiver_notes: string | null
          login_id: string | null
          login_password: string | null
          mortgage_docs_esign: string | null
          name: string
          notes: string | null
          progress_payments: string | null
          settlement_conditions: string | null
          supporting_docs_email: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          app_pack_esign?: string | null
          bdm_email?: string | null
          bdm_name?: string | null
          bdm_phone?: string | null
          broker_code?: string | null
          broker_id: string
          created_at?: string
          deals_in_progress?: string | null
          discharge_email?: string | null
          display_order?: number
          fastrefi_eligibility?: string | null
          id?: string
          is_accredited?: boolean
          is_active?: boolean
          lmi_fee_label?: string | null
          lmi_max_capitalised_lvr?: number
          lmi_max_lvr?: number
          lmi_multiplier?: number
          lmi_notes?: string | null
          lmi_provider?: string
          lmi_rate_table?: Json | null
          lmi_waiver_max_lvr?: number | null
          lmi_waiver_notes?: string | null
          login_id?: string | null
          login_password?: string | null
          mortgage_docs_esign?: string | null
          name: string
          notes?: string | null
          progress_payments?: string | null
          settlement_conditions?: string | null
          supporting_docs_email?: string | null
          updated_at?: string
        }
        Update: {
          app_pack_esign?: string | null
          bdm_email?: string | null
          bdm_name?: string | null
          bdm_phone?: string | null
          broker_code?: string | null
          broker_id?: string
          created_at?: string
          deals_in_progress?: string | null
          discharge_email?: string | null
          display_order?: number
          fastrefi_eligibility?: string | null
          id?: string
          is_accredited?: boolean
          is_active?: boolean
          lmi_fee_label?: string | null
          lmi_max_capitalised_lvr?: number
          lmi_max_lvr?: number
          lmi_multiplier?: number
          lmi_notes?: string | null
          lmi_provider?: string
          lmi_rate_table?: Json | null
          lmi_waiver_max_lvr?: number | null
          lmi_waiver_notes?: string | null
          login_id?: string | null
          login_password?: string | null
          mortgage_docs_esign?: string | null
          name?: string
          notes?: string | null
          progress_payments?: string | null
          settlement_conditions?: string | null
          supporting_docs_email?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      loan_splits: {
        Row: {
          amount: number | null
          application_id: string | null
          created_at: string
          display_order: number
          id: string
          lead_id: string
          lender: string | null
          loan_purpose: string | null
          security_address: string | null
          settled: boolean
          settled_date: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          application_id?: string | null
          created_at?: string
          display_order?: number
          id?: string
          lead_id: string
          lender?: string | null
          loan_purpose?: string | null
          security_address?: string | null
          settled?: boolean
          settled_date?: string | null
          updated_at?: string
        }
        Update: {
          amount?: number | null
          application_id?: string | null
          created_at?: string
          display_order?: number
          id?: string
          lead_id?: string
          lender?: string | null
          loan_purpose?: string | null
          security_address?: string | null
          settled?: boolean
          settled_date?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      meeting_notes: {
        Row: {
          broker_id: string
          client_email_markdown: string | null
          client_email_sent_at: string | null
          created_at: string
          created_by: string | null
          id: string
          lead_id: string
          meeting_date: string
          summary_markdown: string | null
          summary_status: string
          title: string
          transcript: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          client_email_markdown?: string | null
          client_email_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lead_id: string
          meeting_date?: string
          summary_markdown?: string | null
          summary_status?: string
          title?: string
          transcript?: string | null
          updated_at?: string
        }
        Update: {
          broker_id?: string
          client_email_markdown?: string | null
          client_email_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lead_id?: string
          meeting_date?: string
          summary_markdown?: string | null
          summary_status?: string
          title?: string
          transcript?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      meetings: {
        Row: {
          conversation_id: string | null
          created_at: string
          created_by: string | null
          deal_id: string | null
          ended_at: string | null
          id: string
          organisation_id: string
          provider: string | null
          provider_room_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["meeting_status"]
          title: string | null
        }
        ComputedFields: never
        Insert: {
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          ended_at?: string | null
          id?: string
          organisation_id: string
          provider?: string | null
          provider_room_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["meeting_status"]
          title?: string | null
        }
        Update: {
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          deal_id?: string | null
          ended_at?: string | null
          id?: string
          organisation_id?: string
          provider?: string | null
          provider_room_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["meeting_status"]
          title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "meetings_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_deal_id_fkey"
            columns: ["deal_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meetings_organisation_id_fkey"
            columns: ["organisation_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      message_attachments: {
        Row: {
          conversation_id: string
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          file_type: string | null
          id: string
          message_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          file_type?: string | null
          id?: string
          message_id: string
          uploaded_by?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          file_type?: string | null
          id?: string
          message_id?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_attachments_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          id?: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "message_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string | null
          conversation_id: string
          created_at: string
          deleted_at: string | null
          edited_at: string | null
          id: string
          message_type: Database["public"]["Enums"]["chat_message_type"]
          metadata: NonNullable<Json>
          parent_message_id: string | null
          sender_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          conversation_id: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          message_type?: Database["public"]["Enums"]["chat_message_type"]
          metadata?: NonNullable<Json>
          parent_message_id?: string | null
          sender_id?: string | null
          updated_at?: string
        }
        Update: {
          body?: string | null
          conversation_id?: string
          created_at?: string
          deleted_at?: string | null
          edited_at?: string | null
          id?: string
          message_type?: Database["public"]["Enums"]["chat_message_type"]
          metadata?: NonNullable<Json>
          parent_message_id?: string | null
          sender_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_parent_message_id_fkey"
            columns: ["parent_message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_capi_stage_jobs: {
        Row: {
          created_at: string | null
          dispatch_token: string
          error_details: string | null
          event_id: string
          id: string
          lead_id: string
          meta_event: string
          processed_at: string | null
          stage: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          dispatch_token?: string
          error_details?: string | null
          event_id: string
          id?: string
          lead_id: string
          meta_event: string
          processed_at?: string | null
          stage: string
          status?: string
        }
        Update: {
          created_at?: string | null
          dispatch_token?: string
          error_details?: string | null
          event_id?: string
          id?: string
          lead_id?: string
          meta_event?: string
          processed_at?: string | null
          stage?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "meta_capi_stage_jobs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      meta_lead_deliveries: {
        Row: {
          broker_id: string
          error: string | null
          lead_id: string | null
          leadgen_id: string
          page_id: string
          received_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          error?: string | null
          lead_id?: string | null
          leadgen_id: string
          page_id: string
          received_at?: string
          status?: string
        }
        Update: {
          broker_id?: string
          error?: string | null
          lead_id?: string | null
          leadgen_id?: string
          page_id?: string
          received_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "meta_lead_deliveries_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meta_lead_deliveries_page_id_fkey"
            columns: ["page_id"]
            isOneToOne: false
            referencedRelation: "meta_lead_pages"
            referencedColumns: ["page_id"]
          },
        ]
      }
      meta_lead_pages: {
        Row: {
          broker_id: string
          created_at: string
          enabled: boolean
          page_id: string
          page_name: string | null
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          enabled?: boolean
          page_id: string
          page_name?: string | null
          verified_at?: string | null
        }
        Update: {
          broker_id?: string
          created_at?: string
          enabled?: boolean
          page_id?: string
          page_name?: string | null
          verified_at?: string | null
        }
        Relationships: []
      }
      milestone_email_templates: {
        Row: {
          attachment_name: string | null
          attachment_path: string | null
          attachment_size: number | null
          body: string
          broker_id: string
          created_at: string
          enabled: boolean
          id: string
          is_custom: boolean
          label: string | null
          milestone: string
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attachment_name?: string | null
          attachment_path?: string | null
          attachment_size?: number | null
          body?: string
          broker_id: string
          created_at?: string
          enabled?: boolean
          id?: string
          is_custom?: boolean
          label?: string | null
          milestone: string
          subject?: string
          updated_at?: string
        }
        Update: {
          attachment_name?: string | null
          attachment_path?: string | null
          attachment_size?: number | null
          body?: string
          broker_id?: string
          created_at?: string
          enabled?: boolean
          id?: string
          is_custom?: boolean
          label?: string | null
          milestone?: string
          subject?: string
          updated_at?: string
        }
        Relationships: []
      }
      mir_requests: {
        Row: {
          created_at: string
          document_count: number
          due_date: string | null
          from_email: string
          from_name: string | null
          id: string
          lead_id: string
          lender: string | null
          message: string | null
          recipient_emails: string[]
          requested_at: string
          requested_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_count?: number
          due_date?: string | null
          from_email: string
          from_name?: string | null
          id?: string
          lead_id: string
          lender?: string | null
          message?: string | null
          recipient_emails?: string[]
          requested_at?: string
          requested_by?: string | null
        }
        Update: {
          created_at?: string
          document_count?: number
          due_date?: string | null
          from_email?: string
          from_name?: string | null
          id?: string
          lead_id?: string
          lender?: string | null
          message?: string | null
          recipient_emails?: string[]
          requested_at?: string
          requested_by?: string | null
        }
        Relationships: []
      }
      note_attachments: {
        Row: {
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          lead_id: string
          mime_type: string | null
          note_id: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          lead_id: string
          mime_type?: string | null
          note_id: string
          uploaded_by?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          lead_id?: string
          mime_type?: string | null
          note_id?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "note_attachments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "note_attachments_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          author_id: string | null
          content: string
          created_at: string
          id: string
          lead_id: string
          notify_partner: boolean | null
          pinned: boolean
          task_id: string | null
        }
        ComputedFields: never
        Insert: {
          author_id?: string | null
          content: string
          created_at?: string
          id?: string
          lead_id: string
          notify_partner?: boolean | null
          pinned?: boolean
          task_id?: string | null
        }
        Update: {
          author_id?: string | null
          content?: string
          created_at?: string
          id?: string
          lead_id?: string
          notify_partner?: boolean | null
          pinned?: boolean
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notes_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      phone_verification_attempts: {
        Row: {
          created_at: string
          id: string
          ip_hash: string
          kind: string
          phone_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          ip_hash: string
          kind: string
          phone_hash: string
        }
        Update: {
          created_at?: string
          id?: string
          ip_hash?: string
          kind?: string
          phone_hash?: string
        }
        Relationships: []
      }
      pinned_messages: {
        Row: {
          conversation_id: string
          created_at: string
          id: string
          message_id: string
          pinned_by: string | null
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          created_at?: string
          id?: string
          message_id: string
          pinned_by?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          id?: string
          message_id?: string
          pinned_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pinned_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pinned_messages_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          address: string | null
          audience_tags: string[]
          bankstatements_url: string | null
          broker_id: string | null
          broker_notes: string | null
          company_id: string | null
          company_name: string | null
          created_at: string
          custom_fields: Json | null
          date_of_birth: string | null
          email: string | null
          email_opt_out: boolean
          email_signature: string | null
          email_signature_image_url: string | null
          full_name: string | null
          id: string
          interests: string | null
          is_director: boolean
          license_number: string | null
          phone: string | null
          spouse_name: string | null
          tenant_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          audience_tags?: string[]
          bankstatements_url?: string | null
          broker_id?: string | null
          broker_notes?: string | null
          company_id?: string | null
          company_name?: string | null
          created_at?: string
          custom_fields?: Json | null
          date_of_birth?: string | null
          email?: string | null
          email_opt_out?: boolean
          email_signature?: string | null
          email_signature_image_url?: string | null
          full_name?: string | null
          id?: string
          interests?: string | null
          is_director?: boolean
          license_number?: string | null
          phone?: string | null
          spouse_name?: string | null
          tenant_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          address?: string | null
          audience_tags?: string[]
          bankstatements_url?: string | null
          broker_id?: string | null
          broker_notes?: string | null
          company_id?: string | null
          company_name?: string | null
          created_at?: string
          custom_fields?: Json | null
          date_of_birth?: string | null
          email?: string | null
          email_opt_out?: boolean
          email_signature?: string | null
          email_signature_image_url?: string | null
          full_name?: string | null
          id?: string
          interests?: string | null
          is_director?: boolean
          license_number?: string | null
          phone?: string | null
          spouse_name?: string | null
          tenant_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      report_targets: {
        Row: {
          broker_id: string
          created_at: string
          id: string
          metric: string
          target_amount: number
          target_month: number
          target_year: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          id?: string
          metric: string
          target_amount: number
          target_month: number
          target_year: number
          updated_at?: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          id?: string
          metric?: string
          target_amount?: number
          target_month?: number
          target_year?: number
          updated_at?: string
        }
        Relationships: []
      }
      settlement_duplicate_archive: {
        Row: {
          archived_at: string
          original_id: string
          original_record: NonNullable<Json>
          reason: string
          retained_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          original_id: string
          original_record: NonNullable<Json>
          reason: string
          retained_id: string
        }
        Update: {
          archived_at?: string
          original_id?: string
          original_record?: NonNullable<Json>
          reason?: string
          retained_id?: string
        }
        Relationships: []
      }
      settlement_targets: {
        Row: {
          broker_id: string
          created_at: string
          id: string
          target_amount: number
          target_month: number | null
          target_period: string
          target_year: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          id?: string
          target_amount?: number
          target_month?: number | null
          target_period?: string
          target_year: number
          updated_at?: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          id?: string
          target_amount?: number
          target_month?: number | null
          target_period?: string
          target_year?: number
          updated_at?: string
        }
        Relationships: []
      }
      settlements: {
        Row: {
          aggregator_split: number | null
          application_type: string | null
          broker_id: string
          client_name: string
          commission_earned: number | null
          commission_paid: boolean
          contact_name: string | null
          created_at: string
          discharge_completed: boolean | null
          discharge_submitted_date: string | null
          id: string
          lead_id: string | null
          lead_source: string | null
          lender: string | null
          lending_assistant_id: string | null
          loan_amount: number
          net_to_broker: number | null
          notes: string | null
          photo_gift: boolean
          pre_settlement_check_completed: boolean | null
          referrer_paid: boolean
          security_address: string | null
          settlement_date: string
          status: string
          trail_value: number | null
          updated_at: string
          upfront_commission: number | null
        }
        ComputedFields: never
        Insert: {
          aggregator_split?: number | null
          application_type?: string | null
          broker_id: string
          client_name: string
          commission_earned?: number | null
          commission_paid?: boolean
          contact_name?: string | null
          created_at?: string
          discharge_completed?: boolean | null
          discharge_submitted_date?: string | null
          id?: string
          lead_id?: string | null
          lead_source?: string | null
          lender?: string | null
          lending_assistant_id?: string | null
          loan_amount?: number
          net_to_broker?: number | null
          notes?: string | null
          photo_gift?: boolean
          pre_settlement_check_completed?: boolean | null
          referrer_paid?: boolean
          security_address?: string | null
          settlement_date: string
          status?: string
          trail_value?: number | null
          updated_at?: string
          upfront_commission?: number | null
        }
        Update: {
          aggregator_split?: number | null
          application_type?: string | null
          broker_id?: string
          client_name?: string
          commission_earned?: number | null
          commission_paid?: boolean
          contact_name?: string | null
          created_at?: string
          discharge_completed?: boolean | null
          discharge_submitted_date?: string | null
          id?: string
          lead_id?: string | null
          lead_source?: string | null
          lender?: string | null
          lending_assistant_id?: string | null
          loan_amount?: number
          net_to_broker?: number | null
          notes?: string | null
          photo_gift?: boolean
          pre_settlement_check_completed?: boolean | null
          referrer_paid?: boolean
          security_address?: string | null
          settlement_date?: string
          status?: string
          trail_value?: number | null
          updated_at?: string
          upfront_commission?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "settlements_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      task_templates: {
        Row: {
          broker_id: string
          checklist_items: NonNullable<Json>
          created_at: string
          display_order: number
          due_in_days: number | null
          id: string
          name: string
          task_title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          checklist_items?: NonNullable<Json>
          created_at?: string
          display_order?: number
          due_in_days?: number | null
          id?: string
          name: string
          task_title: string
          updated_at?: string
        }
        Update: {
          broker_id?: string
          checklist_items?: NonNullable<Json>
          created_at?: string
          display_order?: number
          due_in_days?: number | null
          id?: string
          name?: string
          task_title?: string
          updated_at?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          assigned_to: string | null
          checklist_items: NonNullable<Json>
          completed: boolean
          completed_at: string | null
          created_at: string
          created_by: string
          description: string | null
          due_date: string | null
          id: string
          lead_id: string | null
          priority: number | null
          sort_order: number | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          checklist_items?: NonNullable<Json>
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          due_date?: string | null
          id?: string
          lead_id?: string | null
          priority?: number | null
          sort_order?: number | null
          title: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          checklist_items?: NonNullable<Json>
          completed?: boolean
          completed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          due_date?: string | null
          id?: string
          lead_id?: string | null
          priority?: number | null
          sort_order?: number | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          accent_color: string
          broker_seats: number
          created_at: string
          custom_domain: string | null
          icon_url: string | null
          id: string
          legal_name: string | null
          logo_url: string | null
          name: string
          owner_user_id: string | null
          primary_color: string
          sender_domain_verified: boolean
          sender_email: string | null
          sender_name: string | null
          slug: string
          staff_seats: number
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          support_email: string | null
          trial_ends_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent_color?: string
          broker_seats?: number
          created_at?: string
          custom_domain?: string | null
          icon_url?: string | null
          id?: string
          legal_name?: string | null
          logo_url?: string | null
          name: string
          owner_user_id?: string | null
          primary_color?: string
          sender_domain_verified?: boolean
          sender_email?: string | null
          sender_name?: string | null
          slug: string
          staff_seats?: number
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          support_email?: string | null
          trial_ends_at?: string | null
          updated_at?: string
        }
        Update: {
          accent_color?: string
          broker_seats?: number
          created_at?: string
          custom_domain?: string | null
          icon_url?: string | null
          id?: string
          legal_name?: string | null
          logo_url?: string | null
          name?: string
          owner_user_id?: string | null
          primary_color?: string
          sender_domain_verified?: boolean
          sender_email?: string | null
          sender_name?: string | null
          slug?: string
          staff_seats?: number
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          support_email?: string | null
          trial_ends_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      tool_scenarios: {
        Row: {
          created_at: string
          id: string
          inputs: NonNullable<Json>
          outputs: NonNullable<Json>
          tool_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          inputs?: NonNullable<Json>
          outputs?: NonNullable<Json>
          tool_name: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          inputs?: NonNullable<Json>
          outputs?: NonNullable<Json>
          tool_name?: string
          user_id?: string
        }
        Relationships: []
      }
      tool_visibility: {
        Row: {
          is_enabled: boolean
          tool_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          is_enabled?: boolean
          tool_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          is_enabled?: boolean
          tool_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wip_statuses: {
        Row: {
          amber_after_days: number
          color: string
          created_at: string
          dashboard: string
          display_order: number
          id: string
          label: string
          name: string
          red_after_days: number
        }
        ComputedFields: never
        Insert: {
          amber_after_days?: number
          color?: string
          created_at?: string
          dashboard?: string
          display_order?: number
          id?: string
          label: string
          name: string
          red_after_days?: number
        }
        Update: {
          amber_after_days?: number
          color?: string
          created_at?: string
          dashboard?: string
          display_order?: number
          id?: string
          label?: string
          name?: string
          red_after_days?: number
        }
        Relationships: []
      }
      workflow_enrollments: {
        Row: {
          broker_id: string
          context: NonNullable<Json>
          current_position: number
          enrolled_at: string
          exit_reason: string | null
          finished_at: string | null
          id: string
          lead_id: string
          locked_until: string | null
          next_run_at: string
          recheck: boolean
          status: string
          workflow_id: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          context?: NonNullable<Json>
          current_position?: number
          enrolled_at?: string
          exit_reason?: string | null
          finished_at?: string | null
          id?: string
          lead_id: string
          locked_until?: string | null
          next_run_at?: string
          recheck?: boolean
          status?: string
          workflow_id: string
        }
        Update: {
          broker_id?: string
          context?: NonNullable<Json>
          current_position?: number
          enrolled_at?: string
          exit_reason?: string | null
          finished_at?: string | null
          id?: string
          lead_id?: string
          locked_until?: string | null
          next_run_at?: string
          recheck?: boolean
          status?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_enrollments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_enrollments_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_logs: {
        Row: {
          broker_id: string
          created_at: string
          detail: string | null
          enrollment_id: string
          id: string
          lead_id: string
          provider_id: string | null
          status: string
          step_id: string | null
          step_position: number | null
          step_type: string
          workflow_id: string
        }
        ComputedFields: never
        Insert: {
          broker_id: string
          created_at?: string
          detail?: string | null
          enrollment_id: string
          id?: string
          lead_id: string
          provider_id?: string | null
          status: string
          step_id?: string | null
          step_position?: number | null
          step_type: string
          workflow_id: string
        }
        Update: {
          broker_id?: string
          created_at?: string
          detail?: string | null
          enrollment_id?: string
          id?: string
          lead_id?: string
          provider_id?: string | null
          status?: string
          step_id?: string | null
          step_position?: number | null
          step_type?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_logs_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "workflow_enrollments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_logs_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_logs_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflow_steps: {
        Row: {
          config: NonNullable<Json>
          id: string
          position: number
          type: string
          workflow_id: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          id?: string
          position: number
          type: string
          workflow_id: string
        }
        Update: {
          config?: NonNullable<Json>
          id?: string
          position?: number
          type?: string
          workflow_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_steps_workflow_id_fkey"
            columns: ["workflow_id"]
            isOneToOne: false
            referencedRelation: "workflows"
            referencedColumns: ["id"]
          },
        ]
      }
      workflows: {
        Row: {
          active: boolean
          allow_reentry: boolean
          broker_id: string
          created_at: string
          description: string
          entry_filter: NonNullable<Json>
          exit_conditions: NonNullable<Json>
          id: string
          name: string
          trigger_config: NonNullable<Json>
          trigger_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          allow_reentry?: boolean
          broker_id: string
          created_at?: string
          description?: string
          entry_filter?: NonNullable<Json>
          exit_conditions?: NonNullable<Json>
          id?: string
          name: string
          trigger_config?: NonNullable<Json>
          trigger_type: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          allow_reentry?: boolean
          broker_id?: string
          created_at?: string
          description?: string
          entry_filter?: NonNullable<Json>
          exit_conditions?: NonNullable<Json>
          id?: string
          name?: string
          trigger_config?: NonNullable<Json>
          trigger_type?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _assistant_proposal: {
        Args: { _find_id: string; _raw: Json; _step: string }
        Returns: Json
      }
      _audit_actor: { Args: Record<PropertyKey, never>; Returns: string }
      _commission_rebuild: { Args: { _from?: string }; Returns: number }
      _commission_scope: { Args: { _books: string[] }; Returns: string[] }
      _commission_shift_month: {
        Args: { _by: number; _month: string }
        Returns: string
      }
      _deal_close_to_lost:
        | {
            Args: {
              _check_only: boolean
              _email: Json
              _lead_id: string
              _reason: string
            }
            Returns: Json
          }
        | {
            Args: {
              _check_only: boolean
              _email: Json
              _lead_id: string
              _reason: string
              _system: boolean
            }
            Returns: Json
          }
      _deal_is_closed: { Args: { _deal_id: string }; Returns: boolean }
      _next_step_done: {
        Args: { _step: string; _steps: Json }
        Returns: boolean
      }
      _person_key: { Args: { _value: string }; Returns: string }
      _phone_key: { Args: { _value: string }; Returns: string }
      accept_lead_referral: {
        Args: { _referral_id: string }
        Returns: undefined
      }
      can_access_contact: { Args: { _contact_id: string }; Returns: boolean }
      can_access_esign_document: {
        Args: { _document_id: string }
        Returns: boolean
      }
      can_manage_lead: { Args: { _lead_id: string }; Returns: boolean }
      can_view_conversation: {
        Args: { _conversation_id: string; _user_id: string }
        Returns: boolean
      }
      can_view_lead_partner: { Args: { _lead_id: string }; Returns: boolean }
      can_view_referrer_profile_for_referred_lead: {
        Args: {
          _profile_id: string
          _profile_user_id: string
          _viewer_id: string
        }
        Returns: boolean
      }
      chat_directory: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          full_name: string
          user_id: string
        }[]
      }
      claim_due_workflow_enrollments: {
        Args: { _limit?: number }
        Returns: {
          broker_id: string
          context: NonNullable<Json>
          current_position: number
          enrolled_at: string
          exit_reason: string | null
          finished_at: string | null
          id: string
          lead_id: string
          locked_until: string | null
          next_run_at: string
          recheck: boolean
          status: string
          workflow_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "workflow_enrollments"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      commission_admin_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      commission_allowed_books: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      commission_book_breakdown: { Args: { _month: string }; Returns: Json }
      commission_dashboard: { Args: { _books?: string[] }; Returns: Json }
      commission_drilldown: {
        Args: {
          _books?: string[]
          _fy?: number
          _kind: string
          _limit?: number
          _month: string
          _offset?: number
        }
        Returns: Json
      }
      commission_export: {
        Args: { _books?: string[]; _month: string }
        Returns: Json
      }
      commission_import: {
        Args: { _rebuild?: boolean; _rows: Json }
        Returns: Json
      }
      commission_import_sync: {
        Args: { _rows: Json; _run_id?: string }
        Returns: Json
      }
      commission_is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      commission_loan_rows: {
        Args: { _loan_key: string; _month: string }
        Returns: Json
      }
      commission_loans: {
        Args: {
          _books?: string[]
          _limit?: number
          _month: string
          _offset?: number
          _search?: string
        }
        Returns: Json
      }
      commission_my_access: { Args: Record<PropertyKey, never>; Returns: Json }
      commission_rebuild: { Args: Record<PropertyKey, never>; Returns: number }
      commission_set_grant: {
        Args: { _book: string; _on: boolean; _user_id: string }
        Returns: Json
      }
      commission_set_period: {
        Args: { _month: string; _note?: string; _partial: boolean }
        Returns: Json
      }
      connect_email_record: {
        Args: {
          _actor: string
          _fact_find_id: string
          _kind: string
          _lead_id: string
          _link_id: string
          _off_file: boolean
          _resend_id: string
          _subject: string
          _to: string
        }
        Returns: Json
      }
      create_chat_conversation: {
        Args: {
          _deal_id?: string
          _description?: string
          _is_private?: boolean
          _member_ids?: string[]
          _name?: string
          _type: Database["public"]["Enums"]["conversation_type"]
        }
        Returns: string
      }
      deal_close_off_after_email: {
        Args: { _lead_id: string; _sent_to: string; _subject: string }
        Returns: Json
      }
      deal_close_off_check: { Args: { _lead_id: string }; Returns: Json }
      deal_close_to_lost: {
        Args: { _lead_id: string; _reason: string }
        Returns: Json
      }
      deal_reopen_to_onboarding: { Args: { _lead_id: string }; Returns: Json }
      decline_lead_referral: {
        Args: { _referral_id: string }
        Returns: undefined
      }
      document_set_needed: {
        Args: {
          _applicant_id?: string
          _key?: string
          _needed: boolean
          _reason?: string
          _request_id?: string
        }
        Returns: Json
      }
      enroll_inactive_leads: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      enroll_lead_in_workflow: {
        Args: { _lead_id: string; _workflow_id: string }
        Returns: Json
      }
      fact_find_ask_reupload: {
        Args: { _applicant_id: string; _item: string; _on: boolean }
        Returns: undefined
      }
      fact_find_assistant_create: {
        Args: {
          _check_only: boolean
          _fact_find_id: string
          _requested_by: string
          _step: string
        }
        Returns: Json
      }
      fact_find_assistant_decide: {
        Args: { _decision: string; _request_id: string }
        Returns: Json
      }
      fact_find_assistant_update: {
        Args: {
          _proposal?: Json
          _reason?: string
          _request_id: string
          _status: string
        }
        Returns: Json
      }
      fact_find_close_off_hold: {
        Args: {
          _action: string
          _fact_find_id: string
          _reason: string
          _until: string
        }
        Returns: Json
      }
      fact_find_deal_to_pending_documents: {
        Args: { _deal_id: string }
        Returns: string
      }
      fact_find_delete: { Args: { _fact_find_id: string }; Returns: Json }
      fact_find_next_step: {
        Args: { _done: boolean; _fact_find_id: string; _step: string }
        Returns: Json
      }
      fact_find_remove_document: {
        Args: { _applicant_id: string; _key: string }
        Returns: Json
      }
      fact_find_request_documents: {
        Args: {
          _basis: string
          _fact_find_id: string
          _from: string
          _requests: Json
        }
        Returns: Json
      }
      fact_find_save_draft: {
        Args: {
          _answers: Json
          _applicant_id: string
          _revision: number
          _step: number
        }
        Returns: boolean
      }
      fact_find_scheduled_close: {
        Args: {
          _check_only: boolean
          _lead_id: string
          _log_id: string
          _reason: string
          _sent_to: string
          _subject: string
        }
        Returns: Json
      }
      fact_find_set_stage: {
        Args: {
          _basis: string
          _fact_find_id: string
          _from: string
          _stage: string
        }
        Returns: Json
      }
      fact_find_sign: {
        Args: {
          _answers: Json
          _applicant_id: string
          _declaration: string
          _ip: string
          _name: string
          _revision: number
          _user_agent: string
        }
        Returns: boolean
      }
      fact_find_submit: {
        Args: {
          _answers: Json
          _applicant_id: string
          _ip: string
          _revision: number
          _user_agent: string
        }
        Returns: boolean
      }
      fact_find_updates_sent: {
        Args: { _applicant_id: string; _entries: Json }
        Returns: undefined
      }
      get_director_company_id: { Args: { _user_id: string }; Returns: string }
      get_invite_preview: {
        Args: { _code: string }
        Returns: {
          company_id: string
          company_name: string
          email: string
          full_name: string
          is_valid: boolean
          target_role: string
        }[]
      }
      get_my_broker_id: { Args: { _user_id: string }; Returns: string }
      get_my_tenant_id: { Args: { _user_id: string }; Returns: string }
      get_or_create_company_invite_code: {
        Args: { _company_id: string }
        Returns: {
          code: string
          id: string
          used_count: number
        }[]
      }
      get_or_create_deal_conversation: {
        Args: { _lead_id: string }
        Returns: string
      }
      get_tenant_branding: {
        Args: { _host?: string; _slug?: string }
        Returns: {
          accent_color: string
          icon_url: string
          id: string
          logo_url: string
          name: string
          primary_color: string
          slug: string
          status: string
          support_email: string
        }[]
      }
      get_user_tenant_broker_id: { Args: { _user_id: string }; Returns: string }
      has_any_role: { Args: { _user_id: string }; Returns: boolean }
      has_any_super_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      ingest_meta_lead: {
        Args: {
          _custom_fields: Json
          _email: string
          _first_name: string
          _last_name: string
          _leadgen_id: string
          _notes: string
          _page_id: string
          _phone: string
        }
        Returns: Json
      }
      is_assistant_approver: { Args: { _user_id: string }; Returns: boolean }
      is_broker_or_staff: { Args: { _user_id: string }; Returns: boolean }
      is_connect_staff: { Args: { _user_id: string }; Returns: boolean }
      is_conversation_admin: {
        Args: { _conversation_id: string; _user_id: string }
        Returns: boolean
      }
      is_conversation_member: {
        Args: { _conversation_id: string; _user_id: string }
        Returns: boolean
      }
      is_onboarding_assistant: { Args: { _user_id: string }; Returns: boolean }
      is_platform_owner: { Args: { _user_id: string }; Returns: boolean }
      is_super_admin: { Args: { _user_id: string }; Returns: boolean }
      is_tenant_owner: { Args: { _user_id: string }; Returns: boolean }
      post_deal_system_message: {
        Args: { _body: string; _lead_id: string; _metadata: Json }
        Returns: undefined
      }
      reminders_set_automation: {
        Args: { _broker_id: string; _on: boolean }
        Returns: Json
      }
      rename_lead_status: {
        Args: { _kind: string; _new: string; _old: string }
        Returns: undefined
      }
      scenario_lead_id: { Args: { _inputs: Json }; Returns: string }
      settlement_reopen_deal: {
        Args: { _lead_id: string; _stage: string }
        Returns: Json
      }
      settlement_set_projected_date: {
        Args: { _lead_id: string; _new_date: string; _settlement_id: string }
        Returns: Json
      }
      sync_deal_applicants: { Args: { _deal_id: string }; Returns: Json }
      sync_my_deal_applicants: { Args: { _deal_ids: string[] }; Returns: Json }
      tenant_seat_usage: {
        Args: { _tenant_id: string }
        Returns: {
          broker_seats: number
          monthly_total: number
          staff_seats: number
        }[]
      }
      user_has_referral_access: {
        Args: { _lead_id: string; _user_id: string }
        Returns: boolean
      }
      validate_invite_code: {
        Args: { _code: string }
        Returns: {
          is_valid: boolean
          target_role: string
        }[]
      }
    }
    Enums: {
      app_role:
        | "broker"
        | "referral_partner"
        | "super_admin"
        | "broker_staff"
        | "tenant_owner"
        | "platform_owner"
      chat_message_type: "text" | "file" | "image" | "system" | "meeting"
      conversation_member_role: "owner" | "admin" | "member"
      conversation_type: "direct" | "group" | "channel" | "deal"
      meeting_status: "scheduled" | "live" | "ended" | "cancelled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "broker",
        "referral_partner",
        "super_admin",
        "broker_staff",
        "tenant_owner",
        "platform_owner",
      ],
      chat_message_type: ["text", "file", "image", "system", "meeting"],
      conversation_member_role: ["owner", "admin", "member"],
      conversation_type: ["direct", "group", "channel", "deal"],
      meeting_status: ["scheduled", "live", "ended", "cancelled"],
    },
  },
} as const
