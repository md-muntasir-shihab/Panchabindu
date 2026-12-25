import { canAccessAdminWorkspace, hasModulePermission, type ActorSecurityContext, type PermissionAction, type PermissionModuleKey } from '../../types/permissions';

// Every HTTP workspace mutation must opt in. Unknown/new operations fail closed.
export const WORKSPACE_ACTIONS = {
  lookup_phone: ['orders', 'read'], create_smart_order: ['orders', 'create'],
  order_grid_action: ['orders', 'update'], update_full_order: ['orders', 'update'],
  record_dispatched_message: ['messaging', 'create'],
  create_user: ['users_security', 'create'], update_user_profile: ['users_security', 'update'], reset_user_security: ['users_security', 'update'], upsert_role_matrix: ['users_security', 'update'],
  generate_print_slips: ['print_engine', 'create'], update_print_config: ['settings_control_center', 'update'],
  update_print_design: ['settings_control_center', 'update'], upsert_courier_config: ['settings_control_center', 'update'],
  update_order_packaging: ['orders', 'update'],
  upsert_district_rate: ['settings_control_center', 'update'], bulk_upsert_district_rates: ['settings_control_center', 'update'], create_pickup_batch: ['couriers', 'create'], confirm_batch_handover: ['couriers', 'update'],
  settle_courier_remittance: ['finance', 'update'], process_four_way_return: ['finance', 'update'],
  request_vendor_payout: ['payouts', 'create'], resolve_vendor_payout: ['payouts', 'update'],
  audit_vendor_closure: ['vendors', 'update'],
  receive_qc_stock: ['inventory', 'update'], add_expense_or_ad: ['expenses', 'create'],
  upsert_promo_code: ['promos', 'update'], upsert_blacklist: ['orders', 'update'],
  update_message_template: ['messaging', 'update'], preview_order_message: ['messaging', 'read'],
  toggle_automation_rule: ['automation', 'update'], simulate_automation_rule: ['automation', 'update'],
  trigger_sheets_sync: ['google_sync', 'update'], save_or_revoke_credential: ['settings_control_center', 'update'],
  update_notification_email_settings: ['settings_control_center', 'update'], send_test_notification_email: ['settings_control_center', 'update'],
  update_storefront_content: ['settings_control_center', 'update'], update_branding_thresholds: ['settings_control_center', 'update'], run_scheduled_job_now: ['settings_control_center', 'update'],
  sync_courier_tracking: ['couriers', 'update'], run_phase5_audit: ['settings_control_center', 'read'],
  inspect_role_sanitization: ['users_security', 'read'], run_consignment_lifecycle_dry_run: ['settings_control_center', 'read'],
  recover_abandoned_cart: ['orders', 'create'], record_cart_reminder: ['messaging', 'create'],
  simulate_courier_webhook: ['settings_control_center', 'update'], reconcile_courier_csv: ['finance', 'update'],
  moderate_product_review: ['catalog', 'update'], create_system_backup_snapshot: ['settings_control_center', 'create'],
  submit_consignment_lot: ['inventory', 'create'], review_consignment_lot: ['inventory', 'update'],
  record_admin_consignment_intake: ['inventory', 'update'], set_product_status: ['catalog', 'update'],
  submit_price_proposal: ['vendors', 'update'], resolve_price_proposal: ['vendors', 'update'],
  create_flash_campaign: ['promos', 'create'], promote_matured_escrow: ['finance', 'update'], release_order_escrow_early: ['finance', 'update'],
  upsert_supplier_offer: ['vendors', 'update'], split_order_fulfillment_groups: ['orders', 'update'],
  create_ledger_reversal: ['finance', 'create'], resolve_ledger_reversal: ['finance', 'update'],
  execute_customer_refund: ['finance', 'update'], resolve_customer_refund: ['finance', 'update'],
  upsert_product: ['catalog', 'update'], delete_product: ['catalog', 'delete'], upsert_category: ['catalog', 'update'],
  update_inquiry_status: ['messaging', 'update'], update_about_contact_settings: ['settings_control_center', 'update'],
  update_about_page_cms: ['settings_control_center', 'update'],
  review_manual_bkash: ['finance', 'update'], input_manual_mfs: ['finance', 'create'],
  // এক ধাপে দাবি তৈরি + যাচাই: টাকা যোগ হয়, তাই finance:update দরকার।
  verify_advance: ['finance', 'update'],
  upsert_manual_courier_parcel: ['couriers', 'create'],
  record_manual_courier_remittance: ['finance', 'update'],
  upsert_courier_claim: ['finance', 'update'],
  record_manual_vendor_ledger: ['finance', 'update'],
  direct_vendor_payout: ['payouts', 'update'],
  update_order_courier_meta: ['orders', 'update'],
  auto_sync_orders_geo: ['orders', 'update'],
  preview_courier_bulk_csv: ['couriers', 'read'],
  // Customer Identity Governance, 24h Return Override, Refund Settlement & Review Moderation
  admin_request_customer_phone_otp: ['orders', 'update'],
  admin_update_customer_identity: ['orders', 'update'],
  admin_upsert_customer_address: ['orders', 'update'],
  admin_delete_customer_address: ['orders', 'update'],
  admin_upsert_guest_customer_profile: ['orders', 'update'],
  admin_register_guest_customer: ['orders', 'update'],
  admin_reset_customer_password: ['orders', 'update'],
  admin_set_customer_status: ['users_security', 'update'],
  admin_disable_customer_2fa: ['users_security', 'update'],
  admin_update_return_window_hours: ['settings_control_center', 'update'],
  admin_set_return_window_override: ['orders', 'update'],
  admin_settle_return_refund: ['finance', 'update'],
  admin_moderate_customer_review: ['catalog', 'update'],
} as const satisfies Record<string, readonly [PermissionModuleKey, PermissionAction]>;

const CUSTOMER_GOVERNANCE_ROLE_GUARDS: Partial<Record<keyof typeof WORKSPACE_ACTIONS, readonly string[]>> = {
  admin_request_customer_phone_otp: ['super_admin', 'admin', 'customer_support'],
  admin_update_customer_identity: ['super_admin', 'admin', 'customer_support'],
  admin_upsert_customer_address: ['super_admin', 'admin', 'customer_support'],
  admin_delete_customer_address: ['super_admin', 'admin', 'customer_support'],
  admin_upsert_guest_customer_profile: ['super_admin', 'admin', 'customer_support'],
  admin_register_guest_customer: ['super_admin', 'admin', 'customer_support'],
  admin_reset_customer_password: ['super_admin', 'admin', 'customer_support'],
  admin_set_customer_status: ['super_admin', 'admin'],
  admin_disable_customer_2fa: ['super_admin', 'admin'],
  admin_update_return_window_hours: ['super_admin', 'admin'],
  admin_set_return_window_override: ['super_admin', 'admin', 'customer_support', 'order_manager'],
  admin_settle_return_refund: ['super_admin', 'admin', 'finance_manager'],
  admin_moderate_customer_review: ['super_admin', 'admin', 'customer_support', 'marketing_manager'],
};

export function canExecuteWorkspaceAction(ctx: ActorSecurityContext | null, operation: string): boolean {
  if (!canAccessAdminWorkspace(ctx) || !ctx || !Object.hasOwn(WORKSPACE_ACTIONS, operation)) return false;
  if (['create_flash_campaign', 'run_scheduled_job_now', 'sync_courier_tracking', 'simulate_courier_webhook'].includes(operation)) return false;
  if ((operation === 'release_order_escrow_early' || operation === 'promote_matured_escrow') && ctx.roleSlug !== 'super_admin') return false;
  const roleGuard = CUSTOMER_GOVERNANCE_ROLE_GUARDS[operation as keyof typeof WORKSPACE_ACTIONS];
  if (roleGuard && !roleGuard.includes(ctx.roleSlug)) return false;
  const [module, action] = WORKSPACE_ACTIONS[operation as keyof typeof WORKSPACE_ACTIONS];
  // Catalog editing is cost-bearing; a separate field-safe staff editor remains gated.
  // generate_print_slips enforces server-side Part 3 redaction for non-super_admin roles with print_engine:create.
  if (['upsert_product', 'upsert_category', 'set_product_status', 'delete_product', 'upsert_blacklist', 'record_manual_courier_remittance', 'upsert_courier_claim', 'bulk_upsert_district_rates', 'record_manual_vendor_ledger', 'direct_vendor_payout', 'trigger_sheets_sync', 'create_system_backup_snapshot', 'update_notification_email_settings', 'send_test_notification_email'].includes(operation) && ctx.roleSlug !== 'super_admin') return false;
  return hasModulePermission(ctx, module, action);
}