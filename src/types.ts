export type AppMode = 'pos' | 'werkpay' | 'split' | 'setup';

export type BrandType = 'werkpay' | 'koekploeg';

export interface BrandConfig {
  id: BrandType;
  name: string;
  tagline: string;
  logoEmoji: string;
  themeColor: string;
  badgeText: string;
  kitchenTitle: string;
  primaryButtonClass: string;
  accentBadgeClass: string;
  headerGradient: string;
}

export type PosScreenType = 'kassa' | 'keuken' | 'bezorgers' | 'afhaal' | 'pickup_control' | 'volgscherm' | 'kassa_klanten_scherm' | 'voorraad' | 'manager' | 'bonnen' | 'loyalty_terminal' | 'sumup_terminal';

export type WerkPayScreenType = 'wallet' | 'overboeken' | 'accounts';

export interface ProductOption {
  id: string;
  name: string;
  choices: { name: string; priceAdjustment: number }[];
  multipleSelection: boolean;
}

export interface ProductRecipeItem {
  inventoryItemId?: number;
  ingredientName: string;
  amount: number;
  unit?: string;
}

export interface Product {
  id: number;
  name: string;
  price: number;
  salePrice: number;
  onSale: boolean;
  cat: string;
  emoji: string;
  inStock: boolean;
  options?: ProductOption[];
  brand?: 'werkpay' | 'koekploeg' | 'both';
  recipe?: ProductRecipeItem[];
  recipeDescription?: string;
  imageUrl?: string;
  isDonation?: boolean;
  minPrice?: number;
  customFormPrice?: boolean;
  allergens?: string[];
}

export interface CartItem {
  id: number | string;
  productId: number;
  name: string;
  price: number;
  qty: number;
  itemNote?: string;
  allergens?: string[];
  giftCardMeta?: {
    code: string;
    senderName?: string;
    recipientName?: string;
    recipientPhone?: string;
    message?: string;
  };
}

export type OrderStatus =
  | 'wachten'
  | 'bereiden'
  | 'oven_grill'
  | 'frituren'
  | 'inpakken'
  | 'klaar'
  | 'afgehaald'
  | 'geannuleerd'
  | 'new'
  | 'done'
  | 'archived'
  | 'cancelled';

export type OrderItemStage = 'wachten' | 'bereiden' | 'inpakken' | 'klaar';

export interface OrderItem {
  name: string;
  qty: number;
  price: number;
  cat?: string;
  itemNote?: string;
  done?: boolean;
  stage?: OrderItemStage;
  allergens?: string[];
}

export interface Order {
  id?: number | string;
  no: number;
  items: OrderItem[];
  total: number;
  discount: number;
  orderType: 'dine_in' | 'takeaway' | 'delivery';
  identifier: string; // Tafelnummer, Klantnaam of Bezorgadres
  notes?: string;
  paymentMethod: 'workpay' | 'cash' | 'giftcard';
  paymentMeta?: {
    mode?: 'login' | 'card' | 'quick' | 'terminal';
    reference?: string;
    account?: string;
    cardUid?: string;
    balance_after?: number;
    received?: number;
    change?: number;
    accepted_by?: string;
    brand?: string;
    brandName?: string;
    isSumUp?: boolean;
    sumupDescription?: string;
    tipAmount?: number;
    baseAmount?: number;
    refunded?: boolean;
    refundedAt?: number;
    refundedBy?: string;
    deliveryInfo?: {
      name: string;
      street: string;
      houseNumber?: string;
      postalCode?: string;
      city?: string;
      phone?: string;
      note?: string;
    };
    deliveryStatus?: 'wachten' | 'klaar' | 'onderweg' | 'bezorgd';
    driverName?: string;
    driverUsername?: string;
    claimedAt?: number;
    deliveryEtaMin?: number;
    etaTargetAt?: number;
    dispatchedAt?: number;
    deliveredAt?: number;
    kitchenOnHold?: boolean;
    kitchenHoldReason?: string;
    kitchenHoldAt?: number;
  };
  cashier: string;
  status: OrderStatus;
  isPrio?: boolean;
  time: string;
  timestamp: number;
  updatedAt?: number;
}

export interface LinkedNfcTag {
  uid: string;
  label?: string;
  linkedAt?: string;
}

export interface BankAccount {
  id: number | string;
  username: string;
  password?: string;
  password_hash?: string;
  password_salt?: string;
  account_holder: string;
  card_uid: string;
  linked_uids?: LinkedNfcTag[];
  card_uids?: string[];
  pin_code?: string;
  pin_hash?: string;
  pin_salt?: string;
  hash_algo?: 'pbkdf2-sha256';
  balance: number;
  is_admin: boolean;
  is_banned?: boolean;
  is_suspended?: boolean;
  is_shadowbanned?: boolean;
  is_2fa_enabled?: boolean;
  is_frozen?: boolean;
  totp_secret?: string;
  backup_codes?: string[];
  created_at?: string;
}

export interface BankTransaction {
  id: number | string;
  from_account: string;
  to_account: string;
  amount: number;
  label: string;
  note?: string;
  order_no?: number;
  when: string;
  timestamp: number;
}

export interface InventoryItem {
  id: number;
  item_name: string;
  stock_qty: number;
  min_qty: number;
  unit: string;
  cost_price: number;
  supplier_name: string;
}

export interface Coupon {
  id: number;
  code: string;
  discount_type: 'percent' | 'fixed' | 'product' | 'threshold' | 'free_item';
  discount_val: number;
  min_subtotal?: number;
  target_product_name?: string;
  target_category?: string;
  description?: string;
  is_active: boolean;
}

export interface GiftCard {
  id: number;
  code: string;
  initial_balance: number;
  current_balance: number;
  sender_name?: string;
  recipient_name?: string;
  recipient_phone?: string;
  message?: string;
  is_active: boolean;
  is_private?: boolean;
  notes?: string;
  created_at?: string;
}

export interface LoyaltyVoucher {
  id: string;
  code: string;
  title: string;
  emoji: string;
  discountType: 'fixed_discount' | 'percent_discount' | 'free_item';
  discountVal: number;
  freeItemName?: string;
  minOrderAmount?: number;
  applicableCategory?: string;
  customerPhone: string;
  createdAt: string;
  expiresAt: string;
  status: 'active' | 'used' | 'expired';
  usedAt?: string;
  usedInOrderNo?: number;
}

export interface PosUser {
  id: number;
  name: string;
  username: string;
  password?: string;
  password_hash?: string;
  password_salt?: string;
  pin_hash?: string;
  pin_salt?: string;
  hash_algo?: 'pbkdf2-sha256';
  perms: string[];
  is_admin?: boolean;
  is_banned?: boolean;
  is_suspended?: boolean;
  is_shadowbanned?: boolean;
  is_2fa_enabled?: boolean;
  totp_secret?: string;
  backup_codes?: string[];
  is_terminal_locked?: boolean;
  assigned_screen?: PosScreenType;
  session_token?: string;
  theme?: string;
}

export interface OrderStopConfig {
  showClock: boolean;
  showNews: boolean;
  theme: 'rose' | 'amber' | 'emerald' | 'blue' | 'slate';
  blockPickup: boolean;
  icon: string;
  title: string;
}

export interface CustomBrandingConfig {
  storeName: string;
  tagline: string;
  logoEmoji: string;
  primaryColor: string;
  headerGradient: string;
  useCustomBranding: boolean;
  tvAutoStart: boolean;
  tvStartTime: string;
  tvWidgets: {
    prep: boolean;
    ready: boolean;
    menu: boolean;
    ticker: boolean;
    deal: boolean;
    waitTime: boolean;
    stats: boolean;
  };
  tvLayout: 'split_50' | 'menu_focus' | 'pickup_focus';
  nosCategory: 'general' | 'sport' | 'tech' | 'binnenland';
  realRestaurantMode?: boolean;
  realRestaurantProducts?: Product[];
}

export interface CashPaymentRequest {
  id: string;
  orderNo: number;
  orderType: 'dine_in' | 'takeaway' | 'delivery';
  identifier: string;
  total: number;
  status: 'pending' | 'approved' | 'rejected' | 'consumed';
  requestedAt: number;
  approvedBy?: string;
  approvedByUsername?: string;
  approvedAt?: number;
  consumedAt?: number;
  received?: number;
  change?: number;
  rejectedReason?: string;
}

export type ReceiptSizeType = '44mm' | '58mm' | '76mm' | '80mm' | 'a4';
export type ReceiptPrintMode = 'ask' | 'auto_escpos' | 'browser';
export type ReceiptConnectionType = 'browser' | 'serial' | 'usb' | 'ble' | 'network';
export type ReceiptStyleType = 'ultra_compact' | 'compact' | 'normal';
export type ReceiptAccountFilterMode = 'all' | 'only_selected' | 'except_selected';
export type ReceiptHostMode = 'auto' | 'specific' | 'local_only';

export interface ReceiptPrinterConfig {
  receiptSize: ReceiptSizeType;
  receiptStyle: ReceiptStyleType;
  printMode: ReceiptPrintMode;
  connectionType: ReceiptConnectionType;
  networkHost?: string;
  networkPort?: number;
  networkBridgeUrl?: string;
  autoConnectNetwork?: boolean;
  baudRate: number;
  serialDataBits: 7 | 8;
  serialFlowControl: 'none' | 'hardware';
  characterSet: 'ascii' | 'pc858';
  autoReconnectSerial: boolean;
  feedLines: number;
  cutPaper: boolean;
  compactText: boolean;
  leftOffsetCols?: number;
  autoPrintOnOrder: boolean;
  openCashDrawer: boolean;
  showReceiptPopup: boolean;
  hidePopupForBlockedAccounts: boolean;
  copies: number;
  headerSubtitle: string;
  footerText: string;
  showHeader: boolean;
  showFooter: boolean;
  showOrderType: boolean;
  showItemNotes: boolean;
  showCustomerInfo: boolean;
  showPaymentDetails: boolean;
  showOrderQr?: boolean;
  orderQrText?: string;
  antiSpamEnabled?: boolean;
  antiSpamMaxPrintsPerWindow?: number;
  antiSpamWindowSec?: number;
  antiSpamMaxOrderItems?: number;
  antiSpamMaxCustomLines?: number;
  antiSpamMaxCustomChars?: number;
  printerHostMode: ReceiptHostMode;
  preferredPrinterDeviceId: string;
  accountFilterMode: ReceiptAccountFilterMode;
  selectedAccounts: string[];
  allowedPaymentMethods: Array<'workpay' | 'cash' | 'giftcard'>;
  updatedAt?: string;
}

export interface PrinterHostInfo {
  deviceId: string;
  deviceLabel: string;
  userName: string;
  posScreen: string;
  connected: boolean;
  hasPairedSerial: boolean;
  hasPairedUsb: boolean;
  supportsWebSerial: boolean;
  transport: 'serial' | 'usb' | 'ble' | 'network' | null;
  printerName: string;
  lastSeen: string;
}

export interface CustomReceiptLine {
  id: string;
  type: 'text' | 'two_col' | 'separator' | 'spacer' | 'barcode' | 'qr';
  text?: string;
  rightText?: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
  large?: boolean;
}

export interface CustomReceiptPayload {
  id: string;
  title: string;
  subtitle?: string;
  showTitle: boolean;
  showTimestamp: boolean;
  footerText?: string;
  showFooter: boolean;
  receiptSize?: ReceiptSizeType;
  cutPaper?: boolean;
  feedLines?: number;
  openCashDrawer?: boolean;
  lines: CustomReceiptLine[];
  createdAt?: number;
}

export interface SavedCustomReceiptTemplate {
  id: string;
  name: string;
  description?: string;
  payload: Omit<CustomReceiptPayload, 'id' | 'createdAt'>;
  updatedAt: number;
}

export interface RemotePrintJob {
  jobId: string;
  jobType?: 'order' | 'custom';
  orderNo: number;
  order?: Order;
  customReceipt?: CustomReceiptPayload;
  targetDeviceId: string;
  requestedBy: string;
  requestedByUsername: string;
  requestedByDeviceId?: string;
  isStaffRequest?: boolean;
  createdAt: number;
  status: 'pending' | 'awaiting_approval' | 'printed' | 'rejected' | 'error';
  approvalReason?: string;
  approvedBy?: string;
  approvedAt?: number;
  rejectedBy?: string;
  rejectedReason?: string;
  printedByDeviceId?: string;
  printedAt?: number;
  errorMessage?: string;
}

export type HardwareBoardType = 'v1_picow' | 'v2_esp32_cyd';

export interface OtaReleaseRecord {
  hwType: HardwareBoardType;
  version: string;
  changelog: string;
  fileName: string;
  sha256: string;
  sizeBytes: number;
  publishedAt: string;
}

export type SpecialScreenPreset = 'welcome' | 'break' | 'promo' | 'closed' | 'custom';
export type SpecialScreenAccent = 'amber' | 'emerald' | 'rose' | 'cyan' | 'purple';

export interface RemoteSpecialScreen {
  active: boolean;
  preset?: SpecialScreenPreset;
  title: string;
  subtitle?: string;
  body?: string;
  accent?: SpecialScreenAccent;
  show_clock?: boolean;
  show_orders?: boolean;
  updated_at: number;
  updated_by?: string;
}

export interface RemoteSessionCommand {
  command_id: string;
  target_app_mode?: AppMode;
  target_pos_screen?: PosScreenType;
  force_tv_mode?: boolean;
  reload?: boolean;
  issued_by?: string;
  issued_at: number;
}

export interface RemotePairingRequest {
  from_device_id: string;
  from_name: string;
  requested_at: number;
  accepted?: boolean;
  rejected?: boolean;
  accepted_at?: number;
}

export interface RemoteDeviceLock {
  active: boolean;
  unlock_code: string;
  reason?: string;
  locked_by?: string;
  locked_by_device_id?: string;
  locked_at: number;
  is_random_code?: boolean;
}

export interface PosSession {
  device_id: string;
  ip_address: string;
  user_name: string;
  app_mode: string;
  pos_screen: string;
  user_agent: string;
  last_seen: string;
  device_label?: string;
  viewport?: string;
  tv_mode?: boolean;
  pairing_code?: string;
  pairing_request?: RemotePairingRequest | null;
  remote_command?: RemoteSessionCommand | null;
  special_screen?: RemoteSpecialScreen | null;
  remote_lock?: RemoteDeviceLock | null;
  live_summary?: Record<string, any> | null;
}

export interface CustomerDisplayOptionChoice {
  label: string;
  priceText?: string;
  selected: boolean;
}

export interface CustomerDisplayOptionGroup {
  id: string;
  title: string;
  emoji?: string;
  multiple?: boolean;
  inline?: boolean;
  choices: CustomerDisplayOptionChoice[];
}

export interface CustomerDisplayProductPreview {
  productId: number;
  name: string;
  emoji: string;
  qty: number;
  unitPrice: number;
  options: string[];
  groups?: CustomerDisplayOptionGroup[];
  ts: number;
}

export interface CustomerDisplayPaymentState {
  active: boolean;
  orderNo: number;
  subtotal: number;
  discount: number;
  total: number;
  orderType: 'dine_in' | 'takeaway' | 'delivery';
  identifier: string;
  paymentMethod: 'workpay' | 'cash' | 'giftcard';
  werkpayMode?: 'quick' | 'card' | 'login' | 'terminal';
  wpUsername?: string;
  giftCardCode?: string;
  isProcessing?: boolean;
  loyalty?: {
    name: string;
    tier: string;
    coins: number;
    availableRewards: Array<{ id: string; title: string; emoji: string; coinsCost: number }>;
    nextReward?: { title: string; emoji: string; coinsCost: number; missing: number } | null;
  } | null;
  ts: number;
}

export interface CustomerDisplayPaymentInput {
  id: string;
  orderType?: 'dine_in' | 'takeaway' | 'delivery';
  identifier?: string;
  paymentMethod?: 'workpay' | 'cash' | 'giftcard';
  werkpayMode?: 'quick' | 'card' | 'login' | 'terminal';
  wpUsername?: string;
  wpPassword?: string;
  wpCardUid?: string;
  wpPin?: string;
  giftCardCode?: string;
  ts: number;
}

export interface QrPaymentReceipt {
  id: string;
  orderNo?: number;
  amount: number;
  fromUsername: string;
  fromHolder: string;
  toMerchant: string;
  txId: string | number;
  ts: number;
}

export interface PortoChannel {
  id: string;
  label: string;
  short: string;
  emoji: string;
  password?: string;
  locked?: boolean;
  isDefault?: boolean;
}

export interface PortoEmergencyAlert {
  id: string;
  text: string;
  senderName: string;
  senderRole: string;
  ts: number;
}

export type AccountRequestStatus = 'pending' | 'approved' | 'rejected';

export interface WerkPayAccountRequest {
  id: string;
  desired_username: string;
  account_holder: string;
  question_note: string;
  password_hash?: string;
  password_salt?: string;
  pin_hash?: string;
  pin_salt?: string;
  hash_algo?: 'pbkdf2-sha256';
  status: AccountRequestStatus;
  rejection_reason?: string;
  manager_note?: string;
  initial_balance?: number;
  reviewed_by?: string;
  reviewed_at?: string;
  created_at: string;
  updated_at?: string;
  device_id?: string;
}

export interface OrderArchiveDay {
  dateKey: string; // YYYY-MM-DD
  ordersCount: number;
  totalRevenue: number;
  orders: Order[];
  archivedAt: number;
  archivedBy?: string;
}

export interface RecurringTransfer {
  id: string;
  fromUsername: string;
  toTarget: string;
  amount: number;
  note: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  nextRunAt: number;
  lastRunAt?: number;
  paused: boolean;
  createdAt: number;
}


