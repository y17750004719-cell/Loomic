export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  langgraph: {
    Tables: {
      checkpoint_blobs: {
        Row: {
          blob: string | null
          channel: string
          checkpoint_ns: string
          thread_id: string
          type: string
          version: string
        }
        Insert: {
          blob?: string | null
          channel: string
          checkpoint_ns?: string
          thread_id: string
          type: string
          version: string
        }
        Update: {
          blob?: string | null
          channel?: string
          checkpoint_ns?: string
          thread_id?: string
          type?: string
          version?: string
        }
        Relationships: []
      }
      checkpoint_migrations: {
        Row: {
          v: number
        }
        Insert: {
          v: number
        }
        Update: {
          v?: number
        }
        Relationships: []
      }
      checkpoint_writes: {
        Row: {
          blob: string
          channel: string
          checkpoint_id: string
          checkpoint_ns: string
          idx: number
          task_id: string
          thread_id: string
          type: string | null
        }
        Insert: {
          blob: string
          channel: string
          checkpoint_id: string
          checkpoint_ns?: string
          idx: number
          task_id: string
          thread_id: string
          type?: string | null
        }
        Update: {
          blob?: string
          channel?: string
          checkpoint_id?: string
          checkpoint_ns?: string
          idx?: number
          task_id?: string
          thread_id?: string
          type?: string | null
        }
        Relationships: []
      }
      checkpoints: {
        Row: {
          checkpoint: Json
          checkpoint_id: string
          checkpoint_ns: string
          metadata: Json
          parent_checkpoint_id: string | null
          thread_id: string
          type: string | null
        }
        Insert: {
          checkpoint: Json
          checkpoint_id: string
          checkpoint_ns?: string
          metadata?: Json
          parent_checkpoint_id?: string | null
          thread_id: string
          type?: string | null
        }
        Update: {
          checkpoint?: Json
          checkpoint_id?: string
          checkpoint_ns?: string
          metadata?: Json
          parent_checkpoint_id?: string | null
          thread_id?: string
          type?: string | null
        }
        Relationships: []
      }
      store: {
        Row: {
          created_at: string | null
          expires_at: string | null
          key: string
          namespace_path: string
          updated_at: string | null
          value: Json
        }
        Insert: {
          created_at?: string | null
          expires_at?: string | null
          key: string
          namespace_path: string
          updated_at?: string | null
          value: Json
        }
        Update: {
          created_at?: string | null
          expires_at?: string | null
          key?: string
          namespace_path?: string
          updated_at?: string | null
          value?: Json
        }
        Relationships: []
      }
      store_migrations: {
        Row: {
          v: number
        }
        Insert: {
          v: number
        }
        Update: {
          v?: number
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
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
      agent_runs: {
        Row: {
          completed_at: string | null
          created_at: string
          error_code: string | null
          error_message: string | null
          id: string
          model: string | null
          performance: Json | null
          session_id: string
          status: string
          thread_id: string
          usage: Json | null
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          model?: string | null
          performance?: Json | null
          session_id: string
          status: string
          thread_id: string
          usage?: Json | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          error_code?: string | null
          error_message?: string | null
          id?: string
          model?: string | null
          performance?: Json | null
          session_id?: string
          status?: string
          thread_id?: string
          usage?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "agent_runs_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "chat_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_objects: {
        Row: {
          bucket: string
          byte_size: number | null
          created_at: string
          created_by: string | null
          id: string
          mime_type: string | null
          object_path: string
          orphaned_at: string | null
          project_id: string | null
          workspace_id: string
        }
        Insert: {
          bucket: string
          byte_size?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          mime_type?: string | null
          object_path: string
          orphaned_at?: string | null
          project_id?: string | null
          workspace_id: string
        }
        Update: {
          bucket?: string
          byte_size?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          mime_type?: string | null
          object_path?: string
          orphaned_at?: string | null
          project_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_objects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_objects_project_workspace_fkey"
            columns: ["project_id", "workspace_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "workspace_id"]
          },
          {
            foreignKeyName: "asset_objects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          canvas_element_id: string | null
          created_at: string
          created_by: string | null
          height: number | null
          id: string
          mime_type: string | null
          model: string | null
          parent_asset_id: string | null
          project_id: string | null
          prompt: string | null
          title: string | null
          updated_at: string
          url: string
          version: number
          width: number | null
          workspace_id: string
        }
        Insert: {
          canvas_element_id?: string | null
          created_at?: string
          created_by?: string | null
          height?: number | null
          id?: string
          mime_type?: string | null
          model?: string | null
          parent_asset_id?: string | null
          project_id?: string | null
          prompt?: string | null
          title?: string | null
          updated_at?: string
          url: string
          version?: number
          width?: number | null
          workspace_id: string
        }
        Update: {
          canvas_element_id?: string | null
          created_at?: string
          created_by?: string | null
          height?: number | null
          id?: string
          mime_type?: string | null
          model?: string | null
          parent_asset_id?: string | null
          project_id?: string | null
          prompt?: string | null
          title?: string | null
          updated_at?: string
          url?: string
          version?: number
          width?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assets_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_parent_asset_id_fkey"
            columns: ["parent_asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      background_jobs: {
        Row: {
          attempt_count: number
          canceled_at: string | null
          canvas_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          download_completed_at: string | null
          error_code: string | null
          error_message: string | null
          failed_at: string | null
          generation_completed_at: string | null
          generation_started_at: string | null
          id: string
          job_type: Database["public"]["Enums"]["background_job_type"]
          max_attempts: number
          payload: Json
          project_id: string | null
          queue_name: string
          result: Json | null
          session_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["background_job_status"]
          thread_id: string | null
          updated_at: string
          vendor_name: string | null
          vendor_output: Json | null
          vendor_prediction_created_at: string | null
          vendor_prediction_id: string | null
          workspace_id: string
        }
        Insert: {
          attempt_count?: number
          canceled_at?: string | null
          canvas_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by: string
          download_completed_at?: string | null
          error_code?: string | null
          error_message?: string | null
          failed_at?: string | null
          generation_completed_at?: string | null
          generation_started_at?: string | null
          id?: string
          job_type: Database["public"]["Enums"]["background_job_type"]
          max_attempts?: number
          payload?: Json
          project_id?: string | null
          queue_name: string
          result?: Json | null
          session_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["background_job_status"]
          thread_id?: string | null
          updated_at?: string
          vendor_name?: string | null
          vendor_output?: Json | null
          vendor_prediction_created_at?: string | null
          vendor_prediction_id?: string | null
          workspace_id: string
        }
        Update: {
          attempt_count?: number
          canceled_at?: string | null
          canvas_id?: string | null
          completed_at?: string | null
          created_at?: string
          created_by?: string
          download_completed_at?: string | null
          error_code?: string | null
          error_message?: string | null
          failed_at?: string | null
          generation_completed_at?: string | null
          generation_started_at?: string | null
          id?: string
          job_type?: Database["public"]["Enums"]["background_job_type"]
          max_attempts?: number
          payload?: Json
          project_id?: string | null
          queue_name?: string
          result?: Json | null
          session_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["background_job_status"]
          thread_id?: string | null
          updated_at?: string
          vendor_name?: string | null
          vendor_output?: Json | null
          vendor_prediction_created_at?: string | null
          vendor_prediction_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "background_jobs_canvas_id_fkey"
            columns: ["canvas_id"]
            isOneToOne: false
            referencedRelation: "canvases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "background_jobs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "background_jobs_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "background_jobs_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "chat_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "background_jobs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      canvases: {
        Row: {
          canvas_type: string
          content: Json
          created_at: string
          created_by: string | null
          files_recovered: boolean
          id: string
          is_primary: boolean
          name: string
          project_id: string
          recovered_files: Json
          updated_at: string
          version: number
        }
        Insert: {
          canvas_type?: string
          content?: Json
          created_at?: string
          created_by?: string | null
          files_recovered?: boolean
          id?: string
          is_primary?: boolean
          name: string
          project_id: string
          recovered_files?: Json
          updated_at?: string
          version?: number
        }
        Update: {
          canvas_type?: string
          content?: Json
          created_at?: string
          created_by?: string | null
          files_recovered?: boolean
          id?: string
          is_primary?: boolean
          name?: string
          project_id?: string
          recovered_files?: Json
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "canvases_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "canvases_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_messages: {
        Row: {
          content: string
          content_blocks: Json | null
          created_at: string
          id: string
          role: string
          session_id: string
          tool_activities: Json | null
        }
        Insert: {
          content?: string
          content_blocks?: Json | null
          created_at?: string
          id?: string
          role: string
          session_id: string
          tool_activities?: Json | null
        }
        Update: {
          content?: string
          content_blocks?: Json | null
          created_at?: string
          id?: string
          role?: string
          session_id?: string
          tool_activities?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "chat_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_sessions: {
        Row: {
          canvas_id: string
          created_at: string
          created_by: string | null
          id: string
          thread_id: string | null
          title: string
          updated_at: string
        }
        Insert: {
          canvas_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          thread_id?: string | null
          title?: string
          updated_at?: string
        }
        Update: {
          canvas_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          thread_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_sessions_canvas_id_fkey"
            columns: ["canvas_id"]
            isOneToOne: false
            referencedRelation: "canvases"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          archived_at: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          slug: string
          thumbnail_path: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          slug: string
          thumbnail_path?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          slug?: string
          thumbnail_path?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      skill_files: {
        Row: {
          content: string
          created_at: string
          file_path: string
          id: string
          mime_type: string
          skill_id: string
          updated_at: string
        }
        Insert: {
          content: string
          created_at?: string
          file_path: string
          id?: string
          mime_type?: string
          skill_id: string
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          file_path?: string
          id?: string
          mime_type?: string
          skill_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "skill_files_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
        ]
      }
      skills: {
        Row: {
          author: string
          category: string
          created_at: string
          created_by: string | null
          description: string
          icon_name: string | null
          id: string
          is_featured: boolean
          license: string | null
          metadata: Json | null
          name: string
          package_name: string | null
          skill_content: string
          slug: string
          source: string
          source_url: string | null
          updated_at: string
          version: string
        }
        Insert: {
          author?: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          icon_name?: string | null
          id?: string
          is_featured?: boolean
          license?: string | null
          metadata?: Json | null
          name: string
          package_name?: string | null
          skill_content: string
          slug: string
          source?: string
          source_url?: string | null
          updated_at?: string
          version?: string
        }
        Update: {
          author?: string
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string
          icon_name?: string | null
          id?: string
          is_featured?: boolean
          license?: string | null
          metadata?: Json | null
          name?: string
          package_name?: string | null
          skill_content?: string
          slug?: string
          source?: string
          source_url?: string | null
          updated_at?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "skills_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_settings: {
        Row: {
          created_at: string
          default_model: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          default_model?: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          default_model?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_settings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_skills: {
        Row: {
          config: Json | null
          enabled: boolean
          id: string
          installed_at: string
          installed_by: string | null
          skill_id: string
          workspace_id: string
        }
        Insert: {
          config?: Json | null
          enabled?: boolean
          id?: string
          installed_at?: string
          installed_by?: string | null
          skill_id: string
          workspace_id: string
        }
        Update: {
          config?: Json | null
          enabled?: boolean
          id?: string
          installed_at?: string
          installed_by?: string | null
          skill_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_skills_installed_by_fkey"
            columns: ["installed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_skills_skill_id_fkey"
            columns: ["skill_id"]
            isOneToOne: false
            referencedRelation: "skills"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_skills_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_user_id: string
          type: Database["public"]["Enums"]["workspace_type"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_user_id: string
          type: Database["public"]["Enums"]["workspace_type"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_user_id?: string
          type?: Database["public"]["Enums"]["workspace_type"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspaces_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      bootstrap_local_viewer: { Args: never; Returns: Json }
      canvas_asset_reference_documents: {
        Args: { p_exclude_project_id?: string }
        Returns: string[]
      }
      referenced_canvas_asset_keys: {
        Args: { p_keys: string[]; p_exclude_project_id?: string }
        Returns: string[]
      }
      get_project_asset_cleanup_candidates: {
        Args: { p_project_id: string }
        Returns: {
          asset_id: string | null
          bucket: string
          object_path: string
          referenced: boolean
        }[]
      }
      cleanup_orphaned_canvas_assets: {
        Args: { p_delete_after?: string; p_grace_period?: string }
        Returns: {
          asset_id: string
          bucket: string
          object_path: string
        }[]
      }
      create_job_and_enqueue: {
        Args: {
          p_idempotency_key?: string
          p_canvas_id: string | null
          p_created_by: string
          p_job_type: Database["public"]["Enums"]["background_job_type"]
          p_payload: Json
          p_project_id: string | null
          p_queue_name: string
          p_session_id: string | null
          p_thread_id: string | null
          p_workspace_id: string
        }
        Returns: {
          attempt_count: number
          canceled_at: string | null
          canvas_id: string | null
          completed_at: string | null
          created_at: string
          created_by: string
          error_code: string | null
          error_message: string | null
          failed_at: string | null
          id: string
          job_type: Database["public"]["Enums"]["background_job_type"]
          max_attempts: number
          payload: Json
          project_id: string | null
          queue_name: string
          result: Json | null
          session_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["background_job_status"]
          thread_id: string | null
          updated_at: string
          workspace_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "background_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_project_with_canvas_local: {
        Args: {
          p_canvas_type?: "excalidraw" | "workflow";
          p_canvas_content?: Json;
          p_canvas_name?: string
          p_description?: string
          p_name: string
          p_slug: string
          p_user_id: string
          p_workspace_id: string
        }
        Returns: Json
      }
      increment_job_attempt: {
        Args: { p_job_id: string }
        Returns: {
          attempt_count: number
          max_attempts: number
        }[]
      }
    }
    Enums: {
      background_job_status:
        | "queued"
        | "running"
        | "succeeded"
        | "failed"
        | "canceled"
        | "dead_letter"
      background_job_type:
        | "image_generation"
        | "video_generation"
        | "code_execution"
      workspace_member_role: "owner" | "admin" | "member"
      workspace_type: "personal" | "team"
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
  langgraph: {
    Enums: {},
  },
  public: {
    Enums: {
      background_job_status: [
        "queued",
        "running",
        "succeeded",
        "failed",
        "canceled",
        "dead_letter",
      ],
      background_job_type: [
        "image_generation",
        "video_generation",
        "code_execution",
      ],
      workspace_member_role: ["owner", "admin", "member"],
      workspace_type: ["personal", "team"],
    },
  },
} as const
