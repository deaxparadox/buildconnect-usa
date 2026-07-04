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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      contractor_profiles: {
        Row: {
          about: string | null
          bonded: boolean | null
          city: string | null
          company_name: string
          cover_url: string | null
          created_at: string
          email: string | null
          facebook: string | null
          featured: boolean
          id: string
          instagram: string | null
          insurance_verified: boolean | null
          license_number: string | null
          license_state: string | null
          linkedin: string | null
          logo_url: string | null
          membership_tier: Database["public"]["Enums"]["membership_tier"]
          phone: string | null
          service_areas: string[] | null
          slug: string
          state: string | null
          tagline: string | null
          team_size: string | null
          updated_at: string
          user_id: string
          verification_status: Database["public"]["Enums"]["verification_status"]
          website: string | null
          year_founded: number | null
        }
        Insert: {
          about?: string | null
          bonded?: boolean | null
          city?: string | null
          company_name: string
          cover_url?: string | null
          created_at?: string
          email?: string | null
          facebook?: string | null
          featured?: boolean
          id?: string
          instagram?: string | null
          insurance_verified?: boolean | null
          license_number?: string | null
          license_state?: string | null
          linkedin?: string | null
          logo_url?: string | null
          membership_tier?: Database["public"]["Enums"]["membership_tier"]
          phone?: string | null
          service_areas?: string[] | null
          slug: string
          state?: string | null
          tagline?: string | null
          team_size?: string | null
          updated_at?: string
          user_id: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          website?: string | null
          year_founded?: number | null
        }
        Update: {
          about?: string | null
          bonded?: boolean | null
          city?: string | null
          company_name?: string
          cover_url?: string | null
          created_at?: string
          email?: string | null
          facebook?: string | null
          featured?: boolean
          id?: string
          instagram?: string | null
          insurance_verified?: boolean | null
          license_number?: string | null
          license_state?: string | null
          linkedin?: string | null
          logo_url?: string | null
          membership_tier?: Database["public"]["Enums"]["membership_tier"]
          phone?: string | null
          service_areas?: string[] | null
          slug?: string
          state?: string | null
          tagline?: string | null
          team_size?: string | null
          updated_at?: string
          user_id?: string
          verification_status?: Database["public"]["Enums"]["verification_status"]
          website?: string | null
          year_founded?: number | null
        }
        Relationships: []
      }
      contractor_trades: {
        Row: {
          contractor_id: string
          trade_id: string
        }
        Insert: {
          contractor_id: string
          trade_id: string
        }
        Update: {
          contractor_id?: string
          trade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contractor_trades_contractor_id_fkey"
            columns: ["contractor_id"]
            isOneToOne: false
            referencedRelation: "contractor_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contractor_trades_contractor_id_fkey"
            columns: ["contractor_id"]
            isOneToOne: false
            referencedRelation: "contractor_profiles_public"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contractor_trades_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          city: string | null
          created_at: string
          full_name: string | null
          headline: string | null
          id: string
          state: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          city?: string | null
          created_at?: string
          full_name?: string | null
          headline?: string | null
          id: string
          state?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          city?: string | null
          created_at?: string
          full_name?: string | null
          headline?: string | null
          id?: string
          state?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      trades: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          slug: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          slug: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          slug?: string
          sort_order?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      contractor_profiles_public: {
        Row: {
          about: string | null
          bonded: boolean | null
          city: string | null
          company_name: string | null
          cover_url: string | null
          created_at: string | null
          facebook: string | null
          featured: boolean | null
          id: string | null
          instagram: string | null
          insurance_verified: boolean | null
          linkedin: string | null
          logo_url: string | null
          membership_tier: Database["public"]["Enums"]["membership_tier"] | null
          service_areas: string[] | null
          slug: string | null
          state: string | null
          tagline: string | null
          team_size: string | null
          updated_at: string | null
          user_id: string | null
          verification_status:
            | Database["public"]["Enums"]["verification_status"]
            | null
          website: string | null
          year_founded: number | null
        }
        Insert: {
          about?: string | null
          bonded?: boolean | null
          city?: string | null
          company_name?: string | null
          cover_url?: string | null
          created_at?: string | null
          facebook?: string | null
          featured?: boolean | null
          id?: string | null
          instagram?: string | null
          insurance_verified?: boolean | null
          linkedin?: string | null
          logo_url?: string | null
          membership_tier?:
            | Database["public"]["Enums"]["membership_tier"]
            | null
          service_areas?: string[] | null
          slug?: string | null
          state?: string | null
          tagline?: string | null
          team_size?: string | null
          updated_at?: string | null
          user_id?: string | null
          verification_status?:
            | Database["public"]["Enums"]["verification_status"]
            | null
          website?: string | null
          year_founded?: number | null
        }
        Update: {
          about?: string | null
          bonded?: boolean | null
          city?: string | null
          company_name?: string | null
          cover_url?: string | null
          created_at?: string | null
          facebook?: string | null
          featured?: boolean | null
          id?: string | null
          instagram?: string | null
          insurance_verified?: boolean | null
          linkedin?: string | null
          logo_url?: string | null
          membership_tier?:
            | Database["public"]["Enums"]["membership_tier"]
            | null
          service_areas?: string[] | null
          slug?: string | null
          state?: string | null
          tagline?: string | null
          team_size?: string | null
          updated_at?: string | null
          user_id?: string | null
          verification_status?:
            | Database["public"]["Enums"]["verification_status"]
            | null
          website?: string | null
          year_founded?: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role:
        | "admin"
        | "contractor"
        | "general_contractor"
        | "architect_engineer"
        | "supplier"
        | "developer"
        | "designer"
        | "homeowner"
      membership_tier: "free" | "pro" | "elite"
      verification_status: "unverified" | "pending" | "verified" | "rejected"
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
  public: {
    Enums: {
      app_role: [
        "admin",
        "contractor",
        "general_contractor",
        "architect_engineer",
        "supplier",
        "developer",
        "designer",
        "homeowner",
      ],
      membership_tier: ["free", "pro", "elite"],
      verification_status: ["unverified", "pending", "verified", "rejected"],
    },
  },
} as const
