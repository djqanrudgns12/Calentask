export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      activities: {
        Row: {
          content_origin_id: string | null
          content_updated_at: string | null
          created_at: string
          deleted_at: string | null
          end_time: string
          google_calendar_id: string | null
          google_content_hash: string | null
          google_event_id: string | null
          google_ical_uid: string | null
          google_synced_at: string | null
          hex_color: string | null
          id: string
          is_all_day: boolean | null
          memo: string | null
          original_start_time: string | null
          parent_activity_id: string | null
          recurrence_rule: string | null
          reminders: Json | null
          start_time: string
          template_id: string | null
          title: string
          type: Database["public"]["Enums"]["activity_type"] | null
          updated_at: string
          upload_history_id: string | null
          user_id: string
        }
        Insert: {
          content_origin_id?: string | null
          content_updated_at?: string | null
          created_at?: string
          deleted_at?: string | null
          end_time: string
          google_calendar_id?: string | null
          google_content_hash?: string | null
          google_event_id?: string | null
          google_ical_uid?: string | null
          google_synced_at?: string | null
          hex_color?: string | null
          id?: string
          is_all_day?: boolean | null
          memo?: string | null
          original_start_time?: string | null
          parent_activity_id?: string | null
          recurrence_rule?: string | null
          reminders?: Json | null
          start_time: string
          template_id?: string | null
          title: string
          type?: Database["public"]["Enums"]["activity_type"] | null
          updated_at?: string
          upload_history_id?: string | null
          user_id: string
        }
        Update: {
          content_origin_id?: string | null
          content_updated_at?: string | null
          created_at?: string
          deleted_at?: string | null
          end_time?: string
          google_calendar_id?: string | null
          google_content_hash?: string | null
          google_event_id?: string | null
          google_ical_uid?: string | null
          google_synced_at?: string | null
          hex_color?: string | null
          id?: string
          is_all_day?: boolean | null
          memo?: string | null
          original_start_time?: string | null
          parent_activity_id?: string | null
          recurrence_rule?: string | null
          reminders?: Json | null
          start_time?: string
          template_id?: string | null
          title?: string
          type?: Database["public"]["Enums"]["activity_type"] | null
          updated_at?: string
          upload_history_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activities_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "activity_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_upload_history_id_fkey"
            columns: ["upload_history_id"]
            isOneToOne: false
            referencedRelation: "upload_history"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activities_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_exdates: {
        Row: {
          activity_id: string
          created_at: string
          id: string
          original_start_time: string
          source: string
          user_id: string
        }
        Insert: {
          activity_id: string
          created_at?: string
          id?: string
          original_start_time: string
          source?: string
          user_id: string
        }
        Update: {
          activity_id?: string
          created_at?: string
          id?: string
          original_start_time?: string
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      calendar_calendars: {
        Row: {
          color: string | null
          connection_id: string
          created_at: string
          ctag: string | null
          display_name: string | null
          full_resync_required: boolean
          id: string
          is_default_write: boolean
          is_primary: boolean
          is_writable: boolean
          last_synced_at: string | null
          mirror_suspect: boolean
          remote_key: string
          removed_at: string | null
          supports_vevent: boolean
          sync_role: string
          sync_token: string | null
          updated_at: string
          user_id: string
          watch_channel_id: string | null
          watch_expires_at: string | null
          watch_resource_id: string | null
          watch_token_hash: string | null
        }
        Insert: {
          color?: string | null
          connection_id: string
          created_at?: string
          ctag?: string | null
          display_name?: string | null
          full_resync_required?: boolean
          id?: string
          is_default_write?: boolean
          is_primary?: boolean
          is_writable?: boolean
          last_synced_at?: string | null
          mirror_suspect?: boolean
          remote_key: string
          removed_at?: string | null
          supports_vevent?: boolean
          sync_role?: string
          sync_token?: string | null
          updated_at?: string
          user_id: string
          watch_channel_id?: string | null
          watch_expires_at?: string | null
          watch_resource_id?: string | null
          watch_token_hash?: string | null
        }
        Update: {
          color?: string | null
          connection_id?: string
          created_at?: string
          ctag?: string | null
          display_name?: string | null
          full_resync_required?: boolean
          id?: string
          is_default_write?: boolean
          is_primary?: boolean
          is_writable?: boolean
          last_synced_at?: string | null
          mirror_suspect?: boolean
          remote_key?: string
          removed_at?: string | null
          supports_vevent?: boolean
          sync_role?: string
          sync_token?: string | null
          updated_at?: string
          user_id?: string
          watch_channel_id?: string | null
          watch_expires_at?: string | null
          watch_resource_id?: string | null
          watch_token_hash?: string | null
        }
        Relationships: []
      }
      calendar_connection_secrets: {
        Row: {
          ciphertext_b64: string
          connection_id: string
          iv_b64: string
          key_version: number
          tag_b64: string
          updated_at: string
        }
        Insert: {
          ciphertext_b64: string
          connection_id: string
          iv_b64: string
          key_version: number
          tag_b64: string
          updated_at?: string
        }
        Update: {
          ciphertext_b64?: string
          connection_id?: string
          iv_b64?: string
          key_version?: number
          tag_b64?: string
          updated_at?: string
        }
        Relationships: []
      }
      calendar_connections: {
        Row: {
          account_display: string | null
          account_ref_hash: string | null
          capabilities: Json
          consecutive_failures: number
          created_at: string
          engine_version: number
          generation: number
          id: string
          last_error: string | null
          last_pull_at: string | null
          last_push_at: string | null
          lock_expires_at: string | null
          lock_owner: string | null
          next_poll_at: string
          provider: string
          rerun_requested: boolean
          settings: Json
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_display?: string | null
          account_ref_hash?: string | null
          capabilities?: Json
          consecutive_failures?: number
          created_at?: string
          engine_version?: number
          generation?: number
          id?: string
          last_error?: string | null
          last_pull_at?: string | null
          last_push_at?: string | null
          lock_expires_at?: string | null
          lock_owner?: string | null
          next_poll_at?: string
          provider: string
          rerun_requested?: boolean
          settings?: Json
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_display?: string | null
          account_ref_hash?: string | null
          capabilities?: Json
          consecutive_failures?: number
          created_at?: string
          engine_version?: number
          generation?: number
          id?: string
          last_error?: string | null
          last_pull_at?: string | null
          last_push_at?: string | null
          lock_expires_at?: string | null
          lock_owner?: string | null
          next_poll_at?: string
          provider?: string
          rerun_requested?: boolean
          settings?: Json
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      calendar_event_links: {
        Row: {
          activity_id: string
          base_hash: string | null
          base_snapshot: Json | null
          component_hashes: Json
          connection_id: string
          created_at: string
          etag: string | null
          ical_uid: string | null
          id: string
          is_origin: boolean
          last_error: string | null
          last_error_at: string | null
          legacy_synced_at: string | null
          preserved_recurrence: string[]
          raw_payload: string | null
          read_only: boolean
          remote_apply_count: number
          remote_apply_window_at: string | null
          remote_calendar_key: string | null
          remote_event_id: string
          remote_updated_at: string | null
          sync_state: string
          updated_at: string
          user_id: string
        }
        Insert: {
          activity_id: string
          base_hash?: string | null
          base_snapshot?: Json | null
          component_hashes?: Json
          connection_id: string
          created_at?: string
          etag?: string | null
          ical_uid?: string | null
          id?: string
          is_origin?: boolean
          last_error?: string | null
          last_error_at?: string | null
          legacy_synced_at?: string | null
          preserved_recurrence?: string[]
          raw_payload?: string | null
          read_only?: boolean
          remote_apply_count?: number
          remote_apply_window_at?: string | null
          remote_calendar_key?: string | null
          remote_event_id: string
          remote_updated_at?: string | null
          sync_state?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_id?: string
          base_hash?: string | null
          base_snapshot?: Json | null
          component_hashes?: Json
          connection_id?: string
          created_at?: string
          etag?: string | null
          ical_uid?: string | null
          id?: string
          is_origin?: boolean
          last_error?: string | null
          last_error_at?: string | null
          legacy_synced_at?: string | null
          preserved_recurrence?: string[]
          raw_payload?: string | null
          read_only?: boolean
          remote_apply_count?: number
          remote_apply_window_at?: string | null
          remote_calendar_key?: string | null
          remote_event_id?: string
          remote_updated_at?: string | null
          sync_state?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      calendar_sync_jobs: {
        Row: {
          connection_id: string
          created_at: string
          error_message: string | null
          failed: number
          failed_items: Json
          finished_at: string | null
          heartbeat_at: string
          id: string
          kind: string
          not_bumped: number
          processed: number
          recent_log: Json
          skipped: number
          status: string
          synced: number
          total: number
          updated_at: string
          user_id: string
        }
        Insert: {
          connection_id: string
          created_at?: string
          error_message?: string | null
          failed?: number
          failed_items?: Json
          finished_at?: string | null
          heartbeat_at?: string
          id?: string
          kind: string
          not_bumped?: number
          processed?: number
          recent_log?: Json
          skipped?: number
          status?: string
          synced?: number
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          connection_id?: string
          created_at?: string
          error_message?: string | null
          failed?: number
          failed_items?: Json
          finished_at?: string | null
          heartbeat_at?: string
          id?: string
          kind?: string
          not_bumped?: number
          processed?: number
          recent_log?: Json
          skipped?: number
          status?: string
          synced?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      calendar_sync_outbox: {
        Row: {
          activity_id: string
          attempts: number
          available_at: string
          connection_id: string
          created_at: string
          force: boolean
          id: number
          job_id: string | null
          last_error: string | null
          locked_at: string | null
          locked_by: string | null
          op: string
          origin_connection_id: string | null
          remote_snapshot: Json | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          activity_id: string
          attempts?: number
          available_at?: string
          connection_id: string
          created_at?: string
          force?: boolean
          job_id?: string | null
          last_error?: string | null
          locked_at?: string | null
          locked_by?: string | null
          op: string
          origin_connection_id?: string | null
          remote_snapshot?: Json | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_id?: string
          attempts?: number
          available_at?: string
          connection_id?: string
          created_at?: string
          force?: boolean
          job_id?: string | null
          last_error?: string | null
          locked_at?: string | null
          locked_by?: string | null
          op?: string
          origin_connection_id?: string | null
          remote_snapshot?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      sync_history: {
        Row: {
          action: string
          activity_id: string | null
          activity_start_time: string | null
          activity_title: string | null
          calendar_id: string
          calendar_name: string | null
          category_id: string | null
          category_name: string | null
          connection_id: string | null
          created_at: string | null
          error_message: string | null
          google_event_id: string | null
          id: string
          metadata: Json | null
          provider: string | null
          status: string
          synced_at: string | null
          user_id: string
        }
        Insert: {
          action: string
          activity_id?: string | null
          activity_start_time?: string | null
          activity_title?: string | null
          calendar_id: string
          calendar_name?: string | null
          category_id?: string | null
          category_name?: string | null
          connection_id?: string | null
          created_at?: string | null
          error_message?: string | null
          google_event_id?: string | null
          id?: string
          metadata?: Json | null
          provider?: string | null
          status?: string
          synced_at?: string | null
          user_id: string
        }
        Update: {
          action?: string
          activity_id?: string | null
          activity_start_time?: string | null
          activity_title?: string | null
          calendar_id?: string
          calendar_name?: string | null
          category_id?: string | null
          category_name?: string | null
          connection_id?: string | null
          created_at?: string | null
          error_message?: string | null
          google_event_id?: string | null
          id?: string
          metadata?: Json | null
          provider?: string | null
          status?: string
          synced_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      sync_rate_limits: {
        Row: {
          bucket_key: string
          hit_count: number
          window_start: string
        }
        Insert: {
          bucket_key: string
          hit_count?: number
          window_start?: string
        }
        Update: {
          bucket_key?: string
          hit_count?: number
          window_start?: string
        }
        Relationships: []
      }
      activity_category_map: {
        Row: {
          activity_id: string
          category_id: string
        }
        Insert: {
          activity_id: string
          category_id: string
        }
        Update: {
          activity_id?: string
          category_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_category_map_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_category_map_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      activity_templates: {
        Row: {
          category_id: string
          created_at: string
          duration_minutes: number
          hex_color: string | null
          id: string
          memo: string | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          category_id: string
          created_at?: string
          duration_minutes?: number
          hex_color?: string | null
          id?: string
          memo?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          category_id?: string
          created_at?: string
          duration_minutes?: number
          hex_color?: string | null
          id?: string
          memo?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "activity_templates_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "activity_templates_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      agenda_tasks: {
        Row: {
          completed_at: string | null
          created_at: string | null
          deleted_at: string | null
          description: string | null
          expected_duration_minutes: number | null
          id: string
          linked_event_id: string | null
          priority: string | null
          source_note_id: string | null
          status: string
          title: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string | null
          deleted_at?: string | null
          description?: string | null
          expected_duration_minutes?: number | null
          id?: string
          linked_event_id?: string | null
          priority?: string | null
          source_note_id?: string | null
          status?: string
          title: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string | null
          deleted_at?: string | null
          description?: string | null
          expected_duration_minutes?: number | null
          id?: string
          linked_event_id?: string | null
          priority?: string | null
          source_note_id?: string | null
          status?: string
          title?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agenda_tasks_source_note_id_fkey"
            columns: ["source_note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
        ]
      }
      anniversaries: {
        Row: {
          base_date: string
          calculation_rule: Json
          created_at: string
          deleted_at: string | null
          id: string
          is_lunar: boolean
          preset_type: Database["public"]["Enums"]["anniversary_preset_type"]
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          base_date: string
          calculation_rule: Json
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_lunar?: boolean
          preset_type: Database["public"]["Enums"]["anniversary_preset_type"]
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          base_date?: string
          calculation_rule?: Json
          created_at?: string
          deleted_at?: string | null
          id?: string
          is_lunar?: boolean
          preset_type?: Database["public"]["Enums"]["anniversary_preset_type"]
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      archive_tabs: {
        Row: {
          board_type: string
          created_at: string | null
          deleted_at: string | null
          icon: string | null
          id: string
          is_secure: boolean | null
          name: string
          position: number
          user_id: string
        }
        Insert: {
          board_type: string
          created_at?: string | null
          deleted_at?: string | null
          icon?: string | null
          id?: string
          is_secure?: boolean | null
          name: string
          position?: number
          user_id: string
        }
        Update: {
          board_type?: string
          created_at?: string | null
          deleted_at?: string | null
          icon?: string | null
          id?: string
          is_secure?: boolean | null
          name?: string
          position?: number
          user_id?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          hex_color: string
          id: string
          is_default: boolean | null
          name: string
          user_id: string
        }
        Insert: {
          created_at?: string
          hex_color: string
          id?: string
          is_default?: boolean | null
          name: string
          user_id: string
        }
        Update: {
          created_at?: string
          hex_color?: string
          id?: string
          is_default?: boolean | null
          name?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "categories_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      category_presets: {
        Row: {
          category_ids: Json
          created_at: string
          id: string
          name: string
          user_id: string
        }
        Insert: {
          category_ids?: Json
          created_at?: string
          id?: string
          name: string
          user_id: string
        }
        Update: {
          category_ids?: Json
          created_at?: string
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      google_sync_jobs: {
        Row: {
          activity_ids: Json
          created_at: string
          cursor: number
          error_message: string | null
          failed: number
          failed_items: Json
          heartbeat_at: string
          id: string
          mode: string
          processed: number
          recent_log: Json
          skipped: number
          status: string
          synced: number
          task_skipped: number
          total: number
          updated_at: string
          user_id: string
        }
        Insert: {
          activity_ids?: Json
          created_at?: string
          cursor?: number
          error_message?: string | null
          failed?: number
          failed_items?: Json
          heartbeat_at?: string
          id?: string
          mode?: string
          processed?: number
          recent_log?: Json
          skipped?: number
          status?: string
          synced?: number
          task_skipped?: number
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_ids?: Json
          created_at?: string
          cursor?: number
          error_message?: string | null
          failed?: number
          failed_items?: Json
          heartbeat_at?: string
          id?: string
          mode?: string
          processed?: number
          recent_log?: Json
          skipped?: number
          status?: string
          synced?: number
          task_skipped?: number
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notes: {
        Row: {
          content_data: Json | null
          created_at: string | null
          deleted_at: string | null
          id: string
          is_pinned: boolean | null
          tab_id: string
          tags: string[] | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          content_data?: Json | null
          created_at?: string | null
          deleted_at?: string | null
          id?: string
          is_pinned?: boolean | null
          tab_id: string
          tags?: string[] | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          content_data?: Json | null
          created_at?: string | null
          deleted_at?: string | null
          id?: string
          is_pinned?: boolean | null
          tab_id?: string
          tags?: string[] | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_tab_id_fkey"
            columns: ["tab_id"]
            isOneToOne: false
            referencedRelation: "archive_tabs"
            referencedColumns: ["id"]
          },
        ]
      }
      upload_history: {
        Row: {
          added_count: number
          added_items: Json | null
          created_at: string | null
          duplicate_count: number
          file_name: string
          id: string
          record_type: string
          user_id: string | null
        }
        Insert: {
          added_count: number
          added_items?: Json | null
          created_at?: string | null
          duplicate_count: number
          file_name: string
          id?: string
          record_type: string
          user_id?: string | null
        }
        Update: {
          added_count?: number
          added_items?: Json | null
          created_at?: string | null
          duplicate_count?: number
          file_name?: string
          id?: string
          record_type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      user_security_pin: {
        Row: {
          created_at: string | null
          enabled: boolean | null
          hashed_pin: string
          id: string
          security_answer: string | null
          security_question: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          enabled?: boolean | null
          hashed_pin: string
          id?: string
          security_answer?: string | null
          security_question?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          enabled?: boolean | null
          hashed_pin?: string
          id?: string
          security_answer?: string | null
          security_question?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          created_at: string
          show_korean_holidays: boolean | null
          theme: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          show_korean_holidays?: boolean | null
          theme?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          show_korean_holidays?: boolean | null
          theme?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          recovery_email: string | null
          username: string | null
          is_google_linked: boolean | null
          google_email: string | null
          google_name: string | null
          google_avatar_url: string | null
          google_refresh_token: string | null
          google_channel_id: string | null
          google_resource_id: string | null
          google_channel_expiration: string | null
          google_channels: Json | null
          google_sync_token: string | null
          google_sync_calendar_id: string | null
          google_sync_calendar_name: string | null
          google_sync_settings: Json | null
          sync_lock_at: string | null
          sync_rerun_requested: boolean | null
          neis_office_code: string | null
          neis_school_code: string | null
          neis_school_name: string | null
          neis_sync_category_id: string | null
          neis_sync_enabled: boolean | null
          neis_schools_config: Json | null
        }
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          recovery_email?: string | null
          username?: string | null
          is_google_linked?: boolean | null
          google_email?: string | null
          google_name?: string | null
          google_avatar_url?: string | null
          google_refresh_token?: string | null
          google_channel_id?: string | null
          google_resource_id?: string | null
          google_channel_expiration?: string | null
          google_channels?: Json | null
          google_sync_token?: string | null
          google_sync_calendar_id?: string | null
          google_sync_calendar_name?: string | null
          google_sync_settings?: Json | null
          sync_lock_at?: string | null
          sync_rerun_requested?: boolean | null
          neis_office_code?: string | null
          neis_school_code?: string | null
          neis_school_name?: string | null
          neis_sync_category_id?: string | null
          neis_sync_enabled?: boolean | null
          neis_schools_config?: Json | null
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          recovery_email?: string | null
          username?: string | null
          is_google_linked?: boolean | null
          google_email?: string | null
          google_name?: string | null
          google_avatar_url?: string | null
          google_refresh_token?: string | null
          google_channel_id?: string | null
          google_resource_id?: string | null
          google_channel_expiration?: string | null
          google_channels?: Json | null
          google_sync_token?: string | null
          google_sync_calendar_id?: string | null
          google_sync_calendar_name?: string | null
          google_sync_settings?: Json | null
          sync_lock_at?: string | null
          sync_rerun_requested?: boolean | null
          neis_office_code?: string | null
          neis_school_code?: string | null
          neis_school_name?: string | null
          neis_sync_category_id?: string | null
          neis_sync_enabled?: boolean | null
          neis_schools_config?: Json | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      get_activity_insights: {
        Args: { p_end_date: string; p_start_date: string; p_user_id: string }
        Returns: {
          activity_count: number
          category_id: string
          template_id: string
          total_minutes: number
        }[]
      }
      recurrence_edit_occurrence: {
        Args: {
          p_master_or_item: string
          p_occ: string
          p_patch: Json
          p_category_ids?: string[] | null
        }
        Returns: string
      }
      recurrence_delete_occurrence: {
        Args: { p_master_or_item: string; p_occ: string }
        Returns: undefined
      }
      recurrence_split_series: {
        Args: {
          p_master_or_item: string
          p_occ: string
          p_old_rrule: string
          p_new_master: Json
          p_category_ids?: string[] | null
          p_shape_changed?: boolean
        }
        Returns: string
      }
      recurrence_delete_following: {
        Args: { p_master_or_item: string; p_occ: string; p_old_rrule: string }
        Returns: undefined
      }
      reset_all_activities: {
        Args: { p_mode?: string }
        Returns: undefined
      }
      sync_acquire_lease: {
        Args: { p_conn: string; p_owner: string; p_ttl_s?: number }
        Returns: number | null
      }
      sync_renew_lease: {
        Args: { p_conn: string; p_owner: string; p_ttl_s?: number }
        Returns: boolean
      }
      sync_release_lease: {
        Args: { p_conn: string; p_owner: string }
        Returns: boolean
      }
      sync_apply_remote: {
        Args: { p_conn: string; p_owner: string; p_gen: number; p_ops: Json }
        Returns: Json
      }
      sync_record_push: {
        Args: { p_conn: string; p_owner: string; p_gen: number; p_results: Json }
        Returns: Json
      }
      sync_commit_cursors: {
        Args: { p_conn: string; p_owner: string; p_gen: number; p_cursors: Json }
        Returns: undefined
      }
      sync_claim_outbox: {
        Args: {
          p_conn: string
          p_owner: string
          p_gen: number
          p_limit?: number
          p_ignore_coalesce?: boolean
        }
        Returns: Database["public"]["Tables"]["calendar_sync_outbox"]["Row"][]
      }
      sync_enqueue_job: {
        Args: {
          p_conn: string
          p_kind: string
          p_force?: boolean
          p_activity_ids?: string[] | null
          p_since?: string | null
        }
        Returns: string
      }
      sync_reset_connection: {
        Args: { p_conn: string }
        Returns: number
      }
      sync_check_rate_limit: {
        Args: { p_bucket_key: string; p_window_s?: number; p_max_hits?: number }
        Returns: Json
      }
      sync_enqueue_outbox_items: {
        Args: { p_conn: string; p_activity_ids: string[]; p_op?: string; p_force?: boolean }
        Returns: number
      }
    }
    Enums: {
      activity_type: "EVENT" | "TASK"
      anniversary_preset_type:
        | "COUPLE"
        | "BIRTHDAY"
        | "LUNAR_BIRTHDAY"
        | "EXAM"
        | "PAYDAY"
        | "CUSTOM"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      activity_type: ["EVENT", "TASK"],
      anniversary_preset_type: [
        "COUPLE",
        "BIRTHDAY",
        "LUNAR_BIRTHDAY",
        "EXAM",
        "PAYDAY",
        "CUSTOM",
      ],
    },
  },
} as const

