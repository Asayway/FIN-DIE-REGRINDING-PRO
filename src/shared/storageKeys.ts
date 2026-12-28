/**
 * Authoritative list of shared database keys stored on the Central Server JSON DB.
 * Device-local UI preferences (e.g., app_language, current_user, layout collapse/split)
 * are intentionally excluded so each PC keeps its own screen/language/operator session.
 */
export const SHARED_DB_KEYS = [
  'fin_press_users',
  'fin_press_part_masters',
  'fin_press_line_configs',
  'fin_press_life_standards',
  'fin_press_line_monitoring',
  'fin_press_spare_stocks',
  'fin_press_replacements',
  'fin_press_replacement_drafts',
  'fin_press_regrinds',
  'fin_press_regrind_standards',
  'fin_press_inspections',
  'fin_press_shot_logs',
  'fin_press_shot_drafts',
  'fin_press_audit_logs',
  'fin_press_settings',
  'fin_press_plc_config',
  'fin_press_plc_mappings',
  'fin_press_gateway_status',
  'fin_press_system_alerts',
  'fin_press_offline_buffer',
  'fin_press_position_locks',
  'fin_press_downtime_logs',
  'fin_press_active_e3_fin_die',
  'fin_press_custom_stage_groups',
  'fin_press_tv_display_configs',
  'fin_press_part_workpiece_photos_v1',
  'fin_press_part_repair_stocks_v1',
  'fin_press_part_repair_stock_issues_v1',
  'fin_press_seed_init_v12_stages_2025',
  'fin_die_regrind_queue_v3',
  'fin_die_regrind_matrices_v2',
  'fin_die_purchasing_requisitions_v2',
  'fin_die_regrind_masters_v2',
  'fin_die_master_log_records_v1',
  'fin_die_part_cost_masters_v1',
  'fin_die_cost_rate_masters_v1',
  'fin_die_true_cost_profiles_v1',
  'fin_die_active_true_cost_profile_id_v1',
  'fin_die_regrind_transactions_v1',
  'findie_tv_autocycle_config_v2'
] as const;

export const SHARED_DB_KEY_SET: ReadonlySet<string> = new Set(SHARED_DB_KEYS);

export function isSharedDbKey(key: string): boolean {
  return SHARED_DB_KEY_SET.has(key);
}
