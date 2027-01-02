export const createDefaultBusinessSettings = () => ({
  scope: 'default',
  general: {
    app_name: 'Rentol',
    contact_phone_1: '0000000000',
    contact_phone_2: '0000000000',
    contact_booking_number: '9999999999',
    footer_1: '2026 © Rentol.',
    footer_2: 'Design & Develop by Rentol',
    default_lat: '22.7196',
    default_lng: '75.8577',
    logo: '/uploads/branding/logo.png',
    favicon: '/uploads/branding/logo.png',
  },
  customization: {
    admin_theme_color: '#405189',
    landing_theme_color: '#0ab39c',
    sidebar_text_color: '#ffffff',
    default_currency_code_for_mobile_app: 'INR',
    currency_symbol: '₹',
    disp_sidebar_bg: '#000000',
    disp_side_text: '#000000',
    enable_waze_navigation: '1',
    show_instant_ride_feature_on_mobile_app: '1',
    enable_outstation_round_trip: '1',
    // --- Round Trip rules (admin-configurable; apps read via bootstrap) ---
    rt_fare_mode: 'split', // 'split' = 2x distance total split across legs; 'full_each' = full one-way per leg
    rt_return_modes: 'scheduled,on_demand', // which return options the rider sees (wait-mode removed)
    rt_same_driver_first: '1', // offer the return to the onward driver before the open pool
    rt_reminder_lead_min: '15', // minutes before a scheduled leg to remind the assigned driver
    rt_free_cancel_window_min: '0', // 0 = full refund only before a driver accepts
    rt_return_cancel_fee_early: '0', // fee when cancelling the return before a driver is dispatched
    rt_return_cancel_fee_late: '20', // fee when cancelling after the return driver is assigned/en route
    rt_cancel_fee_type: 'percentage', // 'percentage' | 'flat'
    rt_cancel_fee_goes_to: 'driver', // 'driver' | 'admin'
    rt_pickup_timeout_hours: '12', // on-demand: auto-cancel the return if "Pick me up" is not tapped in time
    rt_auto_cancel_refund_pct: '100', // refund % of the return fare on auto-cancel
    rt_driver_cancel_fee: '30', // charged to the driver if they cancel the return
    show_incentive_feature_for_driver: '1',
    enable_driver_loyalty: '1',
    enable_country_restrict_on_map: '1',
    enable_owner_module: '1',
    show_ride_otp: '1',
    enable_delivery_otp_load: '1',
    enable_delivery_otp_unload: '1',
    show_ride_without_destination: '1',
    enable_web_booking_feature: '1',
    enable_sub_vehicle_feature: '1',
    enable_landing_site: '1',
    enable_additional_charge_feature: '1',
    enable_driver_disapprove_on_update: '1',
    enable_support_ticket_feature: '1',
    enable_map_appearance_change_on_mobile_app: '1',
    enable_driver_leaderboard_feature: '1',
    enable_multiple_ride_feature: '1',
    enable_max_dist_feature: '1',
    enable_fixed_fare: '1',
    
    // Sign-in Toggles
    user_email_login: '1',
    user_email_otp: '1',
    user_email_password: '1',
    user_mobile_login: '1',
    user_mobile_otp: '1',
    user_mobile_password: '1',
    driver_email_login: '1',
    driver_email_otp: '1',
    driver_email_password: '1',
    driver_mobile_login: '1',
    driver_mobile_otp: '1',
    driver_mobile_password: '1',
    owner_email_login: '1',
    owner_email_otp: '1',
    owner_email_password: '1',
    owner_mobile_login: '1',
    owner_mobile_otp: '1',
    owner_mobile_password: '1',
  },
  transport_ride: {
    enable_bus_service: '0',
    require_admin_approval_to_end_rental: '0',
    // Accepted rides a driver may cancel per IST day before being blocked until the next day (0 = no limit).
    driver_daily_cancel_limit: '3',
    // Goods (parcel) bookings need this % paid online before dispatch (0 = no advance).
    goods_advance_percent: '20',
    // Goods vehicle type ids (comma-separated) the advance applies to. Empty = no advance on any vehicle.
    goods_advance_vehicle_type_ids: '',
    // Where a refunded advance goes: refund_wallet | wallet (spendable balance) | source (original Razorpay payment).
    goods_advance_refund_to: 'refund_wallet',
    // Rider cancels after paying the advance: this % of the FARE is kept (never more than the advance) and the
    // rest of the advance is refunded. 0 = refund everything.
    goods_advance_cancel_keep_percent: '15',
    // Where a rider's compensation goes when a driver cancels with a fine: wallet (spendable) | refund_wallet.
    driver_cancel_compensation_to: 'wallet',
    // An ONLINE booking the rider has not paid this many hours after completion: the platform credits the driver
    // the fare (the rider still owes it and can pay later). 0 = never (the driver waits for the rider).
    unpaid_online_cover_hours: '24',
    // Riders may choose to pay the full fare up front instead of the default advance share.
    goods_advance_allow_full: 'true',
    // 1 = the driver must also take a face selfie at goods pickup and delivery (turn on once the driver app ships it).
    goods_selfie_required: '0',
    // 1 = the driver ride-request push is data-only on Android (app shows its own full-screen alert); 0 = normal notification.
    ride_request_push_data_only: '1',
    // The driver must be this close (meters) to the pickup to mark "arrived at pickup", and to the drop to mark
    // "arrived at drop" / complete. 0 turns the check off.
    arrival_radius_meters: '200',
    drop_radius_meters: '300',
    // 1 = refuse an arrival step when the driver's position is unknown (no GPS for 2 min); 0 = let it through.
    status_location_required: '1',
    // 1 = "start trip" needs the OTP the rider reads out; 0 = off (only for an app rollout problem).
    start_trip_otp_required: '1',
    trip_dispatch_type: '1',
    maximum_time_for_accept_reject_bidding_ride: '60',
    maximum_time_for_find_drivers_for_bitting_ride: '300',
    maximum_time_for_find_drivers_for_regular_ride: '300',
    trip_accept_reject_duration_for_driver: '15',
    driver_search_radius: '5',
    // Hybrid radius: range a driver may pick from (km) and the switch. OFF = every driver uses driver_search_radius.
    driver_min_search_radius: '2',
    driver_max_search_radius: '15',
    allow_driver_custom_search_radius: '0',
    bidding_ride_maximum_distance: '50',
    user_can_make_a_ride_after_x_miniutes: '15',
    minimum_time_for_search_drivers_for_schedule_ride: '1',
    minimum_time_for_starting_trip_drivers_for_schedule_ride: '15',
    can_round_the_bill_values: '1',
    enable_shipment_load_feature: '1',
    enable_shipment_unload_feature: '1',
    enable_digital_signature: '1',
    enable_eta_price_on_complete: '1',
    enable_secondary_ride: '0',
    max_dist_secondary_ride: '2',
    enable_my_route_booking_feature: '0',
    how_many_times_a_driver_can_enable_the_my_route_booking_per_day: '1',
    // Open ride pool: '1' = a request no driver accepts goes into an open pool that any
    // eligible driver can accept from their app (instead of being cancelled). '0' = current flow.
    open_pool_enabled: '0',
    // Global duration (minutes) an open-pool ride stays available before it auto-cancels.
    open_pool_duration_minutes: '30',
  },
  bid_ride: {
    bidding_low_percentage: '10',
    bidding_high_percentage: '20',
    bidding_amount_increase_or_decrease: '10',
    user_bidding_low_percentage: '10',
    user_bidding_high_percentage: '20',
    user_bidding_amount_increase_or_decrease: '10',
    user_fare_increase_wait_minutes: '2',
  },
  // First N completed rides (rides + goods) are free for a new user. Off by
  // default. max_fare: a free ride above this fare is charged normally (0 = no cap).
  // Empty until the admin fills them in; the apps show their own fallback while a value is empty.
  support: {
    support_phone: '',
    support_email: '',
    support_whatsapp: '',
  },
  free_rides: {
    enabled: '0',
    limit: '3',
    max_fare: '500',
  },
});
