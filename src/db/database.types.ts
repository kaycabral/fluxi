
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "accounts": {
                  Row: {
                    "archived_at": string | null,"bank_id": string,"created_at": string,"id": string,"name": string,"opening_balance_cents": number,"space_id": string,"type": Database["public"]['Enums']["account_type"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"bank_id": string,"created_at"?: string,"id"?: string,"name": string,"opening_balance_cents"?: number,"space_id": string,"type": Database["public"]['Enums']["account_type"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"bank_id"?: string,"created_at"?: string,"id"?: string,"name"?: string,"opening_balance_cents"?: number,"space_id"?: string,"type"?: Database["public"]['Enums']["account_type"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounts_bank_fk"
      columns: ["bank_id","space_id"]
isOneToOne: false
      referencedRelation: "banks"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "accounts_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "accounts_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_entry_links": {
                  Row: {
                    "bank_transaction_id": string | null,"created_at": string,"entry_id": string | null,"id": string,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_transaction_id"?: string | null,"created_at"?: string,"entry_id"?: string | null,"id"?: string,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "bank_transaction_id"?: string | null,"created_at"?: string,"entry_id"?: string | null,"id"?: string,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_entry_links_entry_fk"
      columns: ["entry_id","space_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "bank_entry_links_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "bank_entry_links_transaction_fk"
      columns: ["bank_transaction_id","space_id"]
isOneToOne: false
      referencedRelation: "bank_transactions"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "bank_entry_links_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_feed_accounts": {
                  Row: {
                    "account_id": string | null,"balance_cents": number,"card_status": string | null,"created_at": string,"external_id": string,"holder_key": string | null,"holder_type": string | null,"id": string,"institution": string,"item_id": string,"mapping_source": string | null,"name": string,"number_hint": string | null,"source": string,"space_id": string,"subtype": string,"synced_at": string,"type": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"balance_cents": number,"card_status"?: string | null,"created_at"?: string,"external_id": string,"holder_key"?: string | null,"holder_type"?: string | null,"id"?: string,"institution": string,"item_id": string,"mapping_source"?: string | null,"name": string,"number_hint"?: string | null,"source": string,"space_id": string,"subtype": string,"synced_at": string,"type": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "account_id"?: string | null,"balance_cents"?: number,"card_status"?: string | null,"created_at"?: string,"external_id"?: string,"holder_key"?: string | null,"holder_type"?: string | null,"id"?: string,"institution"?: string,"item_id"?: string,"mapping_source"?: string | null,"name"?: string,"number_hint"?: string | null,"source"?: string,"space_id"?: string,"subtype"?: string,"synced_at"?: string,"type"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_feed_accounts_account_fk"
      columns: ["account_id","space_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "bank_feed_accounts_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "bank_feed_accounts_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_feed_items": {
                  Row: {
                    "checked_at": string | null,"consent_expires_at": string | null,"created_at": string,"error_code": string | null,"execution_status": string | null,"institution_health": string | null,"item_id": string,"item_status": string | null,"label": string | null,"last_updated_at": string | null,"next_sync_at": string | null,"refresh_requested_at": string | null,"space_id": string | null,"space_source": string | null,"suggested_space_name": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checked_at"?: string | null,"consent_expires_at"?: string | null,"created_at"?: string,"error_code"?: string | null,"execution_status"?: string | null,"institution_health"?: string | null,"item_id": string,"item_status"?: string | null,"label"?: string | null,"last_updated_at"?: string | null,"next_sync_at"?: string | null,"refresh_requested_at"?: string | null,"space_id"?: string | null,"space_source"?: string | null,"suggested_space_name"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "checked_at"?: string | null,"consent_expires_at"?: string | null,"created_at"?: string,"error_code"?: string | null,"execution_status"?: string | null,"institution_health"?: string | null,"item_id"?: string,"item_status"?: string | null,"label"?: string | null,"last_updated_at"?: string | null,"next_sync_at"?: string | null,"refresh_requested_at"?: string | null,"space_id"?: string | null,"space_source"?: string | null,"suggested_space_name"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_feed_items_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "bank_feed_items_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_transactions": {
                  Row: {
                    "amount_cents": number,"bill_month": string | null,"category": string | null,"counterparty_name": string | null,"created_at": string,"date": string,"description": string,"external_id": string,"feed_account_id": string,"id": string,"installment_number": number | null,"merchant_category": string | null,"merchant_name": string | null,"operation_type": string | null,"party_key": string | null,"sign_flipped": boolean,"space_id": string,"status": string,"synced_at": string,"total_installments": number | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents": number,"bill_month"?: string | null,"category"?: string | null,"counterparty_name"?: string | null,"created_at"?: string,"date": string,"description": string,"external_id": string,"feed_account_id": string,"id"?: string,"installment_number"?: number | null,"merchant_category"?: string | null,"merchant_name"?: string | null,"operation_type"?: string | null,"party_key"?: string | null,"sign_flipped"?: boolean,"space_id": string,"status": string,"synced_at": string,"total_installments"?: number | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount_cents"?: number,"bill_month"?: string | null,"category"?: string | null,"counterparty_name"?: string | null,"created_at"?: string,"date"?: string,"description"?: string,"external_id"?: string,"feed_account_id"?: string,"id"?: string,"installment_number"?: number | null,"merchant_category"?: string | null,"merchant_name"?: string | null,"operation_type"?: string | null,"party_key"?: string | null,"sign_flipped"?: boolean,"space_id"?: string,"status"?: string,"synced_at"?: string,"total_installments"?: number | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_transactions_feed_account_fk"
      columns: ["feed_account_id","space_id"]
isOneToOne: false
      referencedRelation: "bank_feed_accounts"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "bank_transactions_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "bank_transactions_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"banks": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"name": string,"sort": number,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name": string,"sort"?: number,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"sort"?: number,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "banks_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "banks_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"budget_group_targets": {
                  Row: {
                    "budget_group": string,"space_id": string,"target_bps": number,"user_id": string,"version_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "budget_group": string,"space_id": string,"target_bps": number,"user_id": string,"version_id": string
                  }
                  Update: {
                    "budget_group"?: string,"space_id"?: string,"target_bps"?: number,"user_id"?: string,"version_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_group_targets_budget_group_fk"
      columns: ["budget_group","space_id"]
isOneToOne: false
      referencedRelation: "budget_groups"
      referencedColumns: ["key","space_id"]
    },{
      foreignKeyName: "budget_group_targets_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "budget_group_targets_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "budget_group_targets_version_fk"
      columns: ["version_id","space_id"]
isOneToOne: false
      referencedRelation: "budget_versions"
      referencedColumns: ["id","space_id"]
    }
                  ]
                },"budget_groups": {
                  Row: {
                    "archived_at": string | null,"color": string,"created_at": string,"goal": string,"key": string,"name": string,"sort": number,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"color": string,"created_at"?: string,"goal"?: string,"key": string,"name": string,"sort"?: number,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"color"?: string,"created_at"?: string,"goal"?: string,"key"?: string,"name"?: string,"sort"?: number,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_groups_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "budget_groups_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"budget_versions": {
                  Row: {
                    "created_at": string,"id": string,"space_id": string,"starts_month": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"space_id": string,"starts_month": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"space_id"?: string,"starts_month"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budget_versions_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "budget_versions_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"default_budget_group": string | null,"emoji": string | null,"group_name": string,"id": string,"name": string,"sort": number,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"default_budget_group"?: string | null,"emoji"?: string | null,"group_name": string,"id"?: string,"name": string,"sort"?: number,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"default_budget_group"?: string | null,"emoji"?: string | null,"group_name"?: string,"id"?: string,"name"?: string,"sort"?: number,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_default_budget_group_fk"
      columns: ["default_budget_group","space_id"]
isOneToOne: false
      referencedRelation: "budget_groups"
      referencedColumns: ["key","space_id"]
    },{
      foreignKeyName: "categories_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "categories_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"categorization_rules": {
                  Row: {
                    "budget_group": string | null,"category_id": string | null,"created_at": string,"id": string,"max_cents": number,"merchant_key": string | null,"min_cents": number,"pattern": string | null,"space_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "budget_group"?: string | null,"category_id"?: string | null,"created_at"?: string,"id"?: string,"max_cents": number,"merchant_key"?: string | null,"min_cents": number,"pattern"?: string | null,"space_id": string,"user_id": string
                  }
                  Update: {
                    "budget_group"?: string | null,"category_id"?: string | null,"created_at"?: string,"id"?: string,"max_cents"?: number,"merchant_key"?: string | null,"min_cents"?: number,"pattern"?: string | null,"space_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "categorization_rules_budget_group_fk"
      columns: ["budget_group","space_id"]
isOneToOne: false
      referencedRelation: "budget_groups"
      referencedColumns: ["key","space_id"]
    },{
      foreignKeyName: "categorization_rules_category_fk"
      columns: ["category_id","space_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "categorization_rules_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "categorization_rules_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"entries": {
                  Row: {
                    "account_id": string,"amount_cents": number,"budget_group": string | null,"category_id": string | null,"created_at": string,"day": number,"description": string,"end_month": string | null,"id": string,"installments": number | null,"kind": Database["public"]['Enums']["entry_kind"],"month_by": Database["public"]['Enums']["month_by"],"recurrence": Database["public"]['Enums']["recurrence"],"repeat_every": number,"space_id": string,"start_month": string,"tags": (string)[],"to_account_id": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount_cents": number,"budget_group"?: string | null,"category_id"?: string | null,"created_at"?: string,"day": number,"description": string,"end_month"?: string | null,"id"?: string,"installments"?: number | null,"kind": Database["public"]['Enums']["entry_kind"],"month_by"?: Database["public"]['Enums']["month_by"],"recurrence": Database["public"]['Enums']["recurrence"],"repeat_every"?: number,"space_id": string,"start_month": string,"tags"?: (string)[],"to_account_id"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "account_id"?: string,"amount_cents"?: number,"budget_group"?: string | null,"category_id"?: string | null,"created_at"?: string,"day"?: number,"description"?: string,"end_month"?: string | null,"id"?: string,"installments"?: number | null,"kind"?: Database["public"]['Enums']["entry_kind"],"month_by"?: Database["public"]['Enums']["month_by"],"recurrence"?: Database["public"]['Enums']["recurrence"],"repeat_every"?: number,"space_id"?: string,"start_month"?: string,"tags"?: (string)[],"to_account_id"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entries_account_fk"
      columns: ["account_id","space_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "entries_budget_group_fk"
      columns: ["budget_group","space_id"]
isOneToOne: false
      referencedRelation: "budget_groups"
      referencedColumns: ["key","space_id"]
    },{
      foreignKeyName: "entries_category_fk"
      columns: ["category_id","space_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "entries_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "entries_to_account_fk"
      columns: ["to_account_id","space_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "entries_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"entry_overrides": {
                  Row: {
                    "amount_cents": number | null,"created_at": string,"day": number | null,"deleted": boolean,"entry_id": string,"month": string,"skipped": boolean,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_cents"?: number | null,"created_at"?: string,"day"?: number | null,"deleted"?: boolean,"entry_id": string,"month": string,"skipped"?: boolean,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount_cents"?: number | null,"created_at"?: string,"day"?: number | null,"deleted"?: boolean,"entry_id"?: string,"month"?: string,"skipped"?: boolean,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entry_overrides_entry_fk"
      columns: ["entry_id","space_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "entry_overrides_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "entry_overrides_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"entry_parts": {
                  Row: {
                    "bps": number,"created_at": string,"day": number,"entry_id": string,"id": string,"label": string,"next_month": boolean,"sort": number,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bps": number,"created_at"?: string,"day": number,"entry_id": string,"id"?: string,"label": string,"next_month"?: boolean,"sort"?: number,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "bps"?: number,"created_at"?: string,"day"?: number,"entry_id"?: string,"id"?: string,"label"?: string,"next_month"?: boolean,"sort"?: number,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entry_parts_entry_fk"
      columns: ["entry_id","space_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "entry_parts_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "entry_parts_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"goals": {
                  Row: {
                    "account_id": string | null,"budget_group": string,"created_at": string,"id": string,"initial_cents": number,"kind": string,"monthly_cents": number | null,"name": string,"sort": number,"space_id": string,"start_month": string,"target_cents": number | null,"target_month": string | null,"updated_at": string,"user_id": string,"withdrawal_bps": number
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id"?: string | null,"budget_group": string,"created_at"?: string,"id"?: string,"initial_cents"?: number,"kind": string,"monthly_cents"?: number | null,"name": string,"sort"?: number,"space_id": string,"start_month": string,"target_cents"?: number | null,"target_month"?: string | null,"updated_at"?: string,"user_id": string,"withdrawal_bps"?: number
                  }
                  Update: {
                    "account_id"?: string | null,"budget_group"?: string,"created_at"?: string,"id"?: string,"initial_cents"?: number,"kind"?: string,"monthly_cents"?: number | null,"name"?: string,"sort"?: number,"space_id"?: string,"start_month"?: string,"target_cents"?: number | null,"target_month"?: string | null,"updated_at"?: string,"user_id"?: string,"withdrawal_bps"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "goals_account_fk"
      columns: ["account_id","space_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "goals_budget_group_fk"
      columns: ["budget_group","space_id"]
isOneToOne: false
      referencedRelation: "budget_groups"
      referencedColumns: ["key","space_id"]
    },{
      foreignKeyName: "goals_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "goals_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"occurrence_payments": {
                  Row: {
                    "created_at": string,"entry_id": string,"id": string,"month": string,"paid_on": string,"part_id": string | null,"space_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"entry_id": string,"id"?: string,"month": string,"paid_on": string,"part_id"?: string | null,"space_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"entry_id"?: string,"id"?: string,"month"?: string,"paid_on"?: string,"part_id"?: string | null,"space_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "occurrence_payments_entry_fk"
      columns: ["entry_id","space_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "occurrence_payments_part_fk"
      columns: ["part_id","entry_id"]
isOneToOne: false
      referencedRelation: "entry_parts"
      referencedColumns: ["id","entry_id"]
    },{
      foreignKeyName: "occurrence_payments_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "occurrence_payments_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"party_categories": {
                  Row: {
                    "budget_group": string | null,"category_id": string | null,"created_at": string,"description_key": string,"id": string,"kind": string,"party_key": string,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "budget_group"?: string | null,"category_id"?: string | null,"created_at"?: string,"description_key"?: string,"id"?: string,"kind": string,"party_key": string,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "budget_group"?: string | null,"category_id"?: string | null,"created_at"?: string,"description_key"?: string,"id"?: string,"kind"?: string,"party_key"?: string,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "party_categories_budget_group_fk"
      columns: ["budget_group","space_id"]
isOneToOne: false
      referencedRelation: "budget_groups"
      referencedColumns: ["key","space_id"]
    },{
      foreignKeyName: "party_categories_category_fk"
      columns: ["category_id","space_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id","space_id"]
    },{
      foreignKeyName: "party_categories_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "party_categories_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"party_names": {
                  Row: {
                    "created_at": string,"description_key": string,"id": string,"name": string,"party_key": string,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description_key"?: string,"id"?: string,"name": string,"party_key": string,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"description_key"?: string,"id"?: string,"name"?: string,"party_key"?: string,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "party_names_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "party_names_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"display_name": string | null,"id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name"?: string | null,"id": string,"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"display_name"?: string | null,"id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"spaces": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"icon": string,"id": string,"kind": Database["public"]['Enums']["space_kind"],"name": string,"sort": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"icon"?: string,"id"?: string,"kind": Database["public"]['Enums']["space_kind"],"name": string,"sort"?: number,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"icon"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["space_kind"],"name"?: string,"sort"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "spaces_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"undo_snapshots": {
                  Row: {
                    "bank_entry_links": NonNullable<Json>,"created_at": string,"entries": NonNullable<Json>,"entry_ids": (string)[],"entry_overrides": NonNullable<Json>,"entry_parts": NonNullable<Json>,"occurrence_payments": NonNullable<Json>,"space_id": string,"token": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_entry_links"?: NonNullable<Json>,"created_at"?: string,"entries": NonNullable<Json>,"entry_ids": (string)[],"entry_overrides": NonNullable<Json>,"entry_parts": NonNullable<Json>,"occurrence_payments": NonNullable<Json>,"space_id": string,"token": string,"user_id": string
                  }
                  Update: {
                    "bank_entry_links"?: NonNullable<Json>,"created_at"?: string,"entries"?: NonNullable<Json>,"entry_ids"?: (string)[],"entry_overrides"?: NonNullable<Json>,"entry_parts"?: NonNullable<Json>,"occurrence_payments"?: NonNullable<Json>,"space_id"?: string,"token"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "undo_snapshots_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "undo_snapshots_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"user_settings": {
                  Row: {
                    "created_at": string,"space_id": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"space_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"space_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_settings_space_fk"
      columns: ["space_id","user_id"]
isOneToOne: false
      referencedRelation: "spaces"
      referencedColumns: ["id","user_id"]
    },{
      foreignKeyName: "user_settings_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "entry_bank_info": {
                  Row: {
                    "bank_description": string | null,"counterparty_name": string | null,"entry_id": string | null,"merchant_name": string | null,"party_key": string | null,"space_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "bank_entry_links_entry_fk"
      columns: ["entry_id","space_id"]
isOneToOne: false
      referencedRelation: "entries"
      referencedColumns: ["id","space_id"]
    }
                  ]
                },"feed_account_stats": {
                  Row: {
                    "entry_count": number | null,"feed_account_id": string,"last_movement": string | null,"transaction_count": number | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                           "entry_count"?: never,"feed_account_id"?: string | null,"last_movement"?: never,"transaction_count"?: never,"user_id"?: string | null
                         }
                        Update: {
                           "entry_count"?: never,"feed_account_id"?: string | null,"last_movement"?: never,"transaction_count"?: never,"user_id"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "bank_feed_accounts_user_id_profiles_id_fk"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "apply_entry_changes":
{ Args: { "p_changes": Json,"p_space_id": string }; Returns: string
                           },
"assign_feed_item":
{ Args: { "p_item_id": string,"p_space_id"?: string,"p_today": string }; Returns: boolean
                           },
"bank_refresh_available_at":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"bank_refresh_result":
{ Args: { "p_run": string }; Returns: {
              "created": number,"done": boolean,"ok": boolean
            }[]
                           },
"bank_sync_feed_account":
{ Args: { "p_account": Json,"p_covered_from": string,"p_source": string,"p_space": string,"p_transactions": Json,"p_user": string }; Returns: Json
                           },
"bank_sync_finish_run":
{ Args: { "p_created": number,"p_ok": boolean,"p_run": string,"p_user": string }; Returns: undefined
                           },
"bank_sync_materialize":
{ Args: { "p_space": string,"p_today": string,"p_user": string }; Returns: Json
                           },
"bank_sync_record_item":
{ Args: { "p_item": string,"p_label": string,"p_status": Json,"p_user": string }; Returns: {
              "space_id": string,"space_source": string
            }[]
                           },
"bank_sync_route_item":
{ Args: { "p_holder_keys": (string)[],"p_holder_types": (string)[],"p_item": string,"p_suggested": string,"p_user": string }; Returns: string
                           },
"categorize_entries":
{ Args: { "p_budget_group"?: string,"p_category_id"?: string,"p_entry_ids": (string)[],"p_rule"?: Json,"p_set_budget_group": boolean,"p_set_category": boolean,"p_space_id": string }; Returns: undefined
                           },
"create_space":
{ Args: { "p_icon": string,"p_id": string,"p_name": string }; Returns: boolean
                           },
"default_category_emoji":
{ Args: { "p_group_name": string }; Returns: string
                           },
"delete_budget_version":
{ Args: { "p_space_id": string,"p_version_id": string }; Returns: string
                           },
"delete_own_account":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"ensure_own_personal_space":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"ensure_personal_space":
{ Args: { "uid": string }; Returns: string
                           },
"flip_bank_entry_sign":
{ Args: { "p_entry_id": string,"p_today": string }; Returns: string
                           },
"health_check":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"map_feed_account":
{ Args: { "p_feed_account_id": string,"p_target": Json,"p_today": string }; Returns: string
                           },
"remember_party_category":
{ Args: { "p_budget_group"?: string,"p_category_id"?: string,"p_description_key": string,"p_kind": string,"p_party_key": string,"p_space_id": string }; Returns: undefined
                           },
"remove_budget_group":
{ Args: { "p_key": string,"p_space_id": string }; Returns: string
                           },
"rename_entries":
{ Args: { "p_description_key"?: string,"p_entry_ids": (string)[],"p_name": string,"p_party_key"?: string,"p_space_id": string }; Returns: undefined
                           },
"request_bank_refresh":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"save_budget_version":
{ Args: { "p_space_id": string,"p_starts_month": string,"p_targets": Json,"p_version_id"?: string }; Returns: string
                           },
"seed_space_defaults":
{ Args: { "sid": string }; Returns: undefined
                           },
"start_bank_refresh":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"undo_last_action":
{ Args: { "p_space_id": string,"p_token": string }; Returns: boolean
                           }
          }
          Enums: {
            "account_type": "checking"|"credit"|"benefit"|"investment"|"loan","entry_kind": "income"|"expense"|"transfer","month_by": "day"|"weekday"|"last_weekday","recurrence": "none"|"monthly"|"yearly"|"installments","space_kind": "personal"|"business"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "account_type": ["checking", "credit", "benefit", "investment", "loan"],"entry_kind": ["income", "expense", "transfer"],"month_by": ["day", "weekday", "last_weekday"],"recurrence": ["none", "monthly", "yearly", "installments"],"space_kind": ["personal", "business"]
          }
        }
} as const
