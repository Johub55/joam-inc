import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo, ReactNode } from 'react';
import type {
  AppMode,
  PosScreenType,
  WerkPayScreenType,
  Product,
  CartItem,
  Order,
  OrderArchiveDay,
  OrderItem,
  OrderStatus,
  OrderItemStage,
  InventoryItem,
  Coupon,
  GiftCard,
  PosUser,
  BankAccount,
  BankTransaction,
  CashPaymentRequest,
  BrandType,
  BrandConfig,
  OrderStopConfig,
  CustomBrandingConfig,
  LinkedNfcTag,
  ReceiptPrinterConfig,
  PrinterHostInfo,
  RemotePrintJob,
  CustomReceiptPayload,
  PosSession,
  RemoteSessionCommand,
  RemoteSpecialScreen,
  RemoteDeviceLock,
  RemotePairingRequest,
  PortoChannel,
  PortoEmergencyAlert,
  WerkPayAccountRequest,
  CustomerDisplayProductPreview,
  CustomerDisplayPaymentState
} from '../types';
import { showToast } from '../services/appToast';
import {
  guardedPlaySpeech,
  guardedSpeakOrder,
  stampOutgoingAudioPayload
} from '../services/announcementGuard';
import {
  INITIAL_BANK_ACCOUNTS,
  INITIAL_INVENTORY,
  INITIAL_COUPONS,
  INITIAL_GIFT_CARDS,
  INITIAL_POS_USERS,
  ORDER_KIOSK_USER,
  RPI_KIOSK_USER,
  BRAND_CONFIGS,
  normalizeCardUid,
  parseLinkedUids,
  accountMatchesUid,
  generateVirtualCardUid,
  isVirtualCardNumber
} from '../services/store';
import { ALL_DEFAULT_PRODUCTS } from '../services/defaultProducts';
import { AudioFX } from '../services/audio';
import {
  formatDbOrder,
  mergeOrders,
  broadcastSync,
  recordLocalOrderMutation,
  recordDeletedOrder,
  pendingOrderMutations,
  mergeBankAccountsList,
  mergePosUsersList,
  mergeByIdWithCloud,
  PendingBankWrite
} from '../services/syncHelpers';
import { calculateDiscount } from '../services/discountService';
import {
  redeemVoucherAnyCustomer,
  addCoinsToCustomer,
  isVipSubscriberPhone,
  issueVoucherForCustomer,
  findLoyaltyCustomerByPhoneOrName,
  findLoyaltyCustomerByNfcUid,
  findLoyaltyCustomerByNfcUidAsync,
  parseLoyaltyRow,
  applyCloudLoyaltyRewards,
  markLoyaltyCustomersSynced
} from '../services/loyalty';
import { verifyTotpCode } from '../services/totp';
import {
  DEFAULT_RECEIPT_PRINTER_CONFIG,
  normalizeReceiptPrinterConfig,
  setSavedReceiptSize,
  receiptPrinter,
  canAccountPrintWithConfig,
  buildGiftCardReceiptPayload,
  ThermalPrinterConnectionInfo,
  LocalHardwareScanResult
} from '../services/receiptPrinter';
import {
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueue,
  OFFLINE_QUEUE_EVENT,
  OfflineMutationItem
} from '../services/offlineQueue';
import {
  fsGetDoc,
  fsGetCollection,
  fsSubscribeCollection,
  fsSubscribeDoc,
  getActiveHardwareTerminalId,
  getConfiguredHardwareTerminals,
  HARDWARE_TERMINAL_EVENT,
  setHardwareTerminalCheckResult,
  subscribeHardwareTerminal,
  testFirestoreConnection,
  signInWithGoogle,
  signOutFirebase,
  subscribeFirebaseAuthState,
  setServerSessionToken,
  ensureAdminServerSession,
  isFirestoreQuotaError,
  isStaticDeploymentHost,
  markStaticBackendUnavailable
} from '../services/firebase';
import { limit, orderBy } from 'firebase/firestore';
import {
  constantTimeEqual,
  generateSecureToken,
  hashSecretPbkdf2,
  verifySecretValue
} from '../services/security';
import {
  fromFirestoreProduct,
  saveProductToFirestore,
  deleteProductFromFirestore,
  saveProductsBatchToFirestore,
  saveOrderToFirestore,
  deleteOrderFromFirestore,
  fromFirestoreBankAccount,
  saveBankAccountToFirestore,
  deleteBankAccountFromFirestore,
  saveBankTransactionToFirestore,
  adjustBankBalanceTransaction,
  savePosUserToFirestore,
  deletePosUserFromFirestore,
  fromFirestoreInventoryItem,
  saveInventoryItemToFirestore,
  deleteInventoryItemFromFirestore,
  saveInventoryBatchToFirestore,
  saveCouponToFirestore,
  deleteCouponFromFirestore,
  saveGiftCardToFirestore,
  deleteGiftCardFromFirestore,
  saveCashRequestToFirestore,
  savePosSettingsToFirestore,
  emitAudioBroadcastEvent,
  saveAuditLogToFirestore,
  savePosSessionToFirestore,
  sendRemoteSessionUpdateToFirestore,
  updateCustomerDisplayInSession,
  fromFirestoreAccountRequest,
  saveAccountRequestToFirestore,
  deleteAccountRequestFromFirestore,
  getAllBankAccountsFromFirestore,
  getPosSettingsFromFirestore,
  updatePrinterHostInHub,
  enqueueRemotePrintJobInHub,
  updateRemotePrintJobStatusInHub,
  saveOrderArchiveToFirestore,
  getOrderArchiveFromFirestore,
  listOrderArchivesFromFirestore
} from '../services/firestoreSync';
import {
  generateRecoveryCodes,
  isJoasUser,
  userHasManagerPerm
} from '../services/securityPrefs';

const getMajorityStatus = (items: any[]): OrderStatus => {
  if (!items || items.length === 0) return 'wachten';
  const counts = { wachten: 0, bereiden: 0, inpakken: 0, klaar: 0 };
  items.forEach(it => {
    const stage = it.stage || (it.done ? 'klaar' : 'wachten');
    if (stage in counts) {
      counts[stage as keyof typeof counts] += (it.qty || 1);
    }
  });

  const totalQty = items.reduce((sum, it) => sum + (it.qty || 1), 0);
  if (counts.klaar === totalQty) {
    return 'klaar';
  }

  let bestStage: OrderStatus = 'wachten';
  let maxVal = -1;
  const stagesOrdered: OrderStatus[] = ['klaar', 'wachten', 'inpakken', 'bereiden'];
  for (const st of stagesOrdered) {
    const val = counts[st as keyof typeof counts] || 0;
    if (val > maxVal) {
      maxVal = val;
      bestStage = st;
    }
  }
  return bestStage;
};

export type { PosSession };

export const DEFAULT_PORTO_CHANNELS: PortoChannel[] = [
  { id: 'porto:algemeen', label: 'Algemeen Team', short: 'Algemeen', emoji: '📻', isDefault: true },
  { id: 'porto:kassa', label: 'Balie & Kassa', short: 'Kassa', emoji: '💳', isDefault: true },
  { id: 'porto:keuken', label: 'Keuken', short: 'Keuken', emoji: '🍔', isDefault: true },
  { id: 'porto:manager', label: 'Managers', short: 'Manager', emoji: '🛡️', isDefault: true }
];

const normalizePortoChannelsList = (raw: any): PortoChannel[] => {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_PORTO_CHANNELS;
  const cleaned: PortoChannel[] = raw
    .filter((c: any) => c && typeof c === 'object' && typeof c.id === 'string' && c.id.trim())
    .slice(0, 30)
    .map((c: any) => ({
      id: String(c.id).trim().slice(0, 64),
      label: String(c.label || c.short || 'Kanaal').trim().slice(0, 60),
      short: String(c.short || c.label || 'Kanaal').trim().slice(0, 24),
      emoji: String(c.emoji || '📻').trim().slice(0, 8),
      ...(c.password ? { password: String(c.password).slice(0, 64) } : {}),
      locked: Boolean(c.locked && c.password),
      isDefault: Boolean(c.isDefault || DEFAULT_PORTO_CHANNELS.some(d => d.id === c.id))
    }));
  if (cleaned.length === 0) return DEFAULT_PORTO_CHANNELS;
  return cleaned;
};

const parsePosSessionRow = (s: any): PosSession => ({
  device_id: String(s.device_id || ''),
  ip_address: String(s.ip_address || 'Onbekend'),
  user_name: String(s.user_name || 'Gast'),
  app_mode: String(s.app_mode || 'pos'),
  pos_screen: String(s.pos_screen || 'kassa'),
  user_agent: String(s.user_agent || 'Browser'),
  last_seen: String(s.last_seen || ''),
  device_label: s.device_label ? String(s.device_label) : undefined,
  viewport: s.viewport ? String(s.viewport) : undefined,
  tv_mode: typeof s.tv_mode === 'boolean' ? s.tv_mode : undefined,
  pairing_code: s.pairing_code ? String(s.pairing_code) : undefined,
  pairing_request: s.pairing_request && typeof s.pairing_request === 'object' ? (s.pairing_request as RemotePairingRequest) : null,
  remote_command: s.remote_command && typeof s.remote_command === 'object' ? (s.remote_command as RemoteSessionCommand) : null,
  special_screen: s.special_screen && typeof s.special_screen === 'object' ? (s.special_screen as RemoteSpecialScreen) : null,
  remote_lock: s.remote_lock && typeof s.remote_lock === 'object' ? (s.remote_lock as RemoteDeviceLock) : null,
  live_summary: s.live_summary && typeof s.live_summary === 'object' ? (s.live_summary as Record<string, any>) : null
});

interface AppContextType {
  // Navigation & Brand
  isEmbedMode: boolean;
  appMode: AppMode;
  setAppMode: (mode: AppMode) => void;
  posScreen: PosScreenType;
  setPosScreen: (screen: PosScreenType) => void;
  werkpayScreen: WerkPayScreenType;
  setWerkpayScreen: (screen: WerkPayScreenType) => void;
  activeBrand: BrandType;
  setActiveBrand: (brand: BrandType) => void;
  brandConfig: BrandConfig;
  brandProducts: Product[];

  // Connection & Firebase Cloud Sync
  isOnline: boolean;
  connectionText: string;
  syncStatus: 'synced' | 'syncing' | 'error' | 'offline';
  isRealtimeActive: boolean;
  lastSyncTime: Date | null;
  forceSyncNow: () => Promise<void>;
  testConnection: () => Promise<{ success: boolean; message: string }>;
  offlineQueueCount: number;
  offlineQueueItems: OfflineMutationItem[];
  isFlushingOfflineQueue: boolean;
  flushOfflineQueueNow: () => Promise<{ flushed: number; remaining: number; lastError?: string }>;

  // POS State
  products: Product[];
  cart: CartItem[];
  orders: Order[];
  orderNo: number;
  inventory: InventoryItem[];
  coupons: Coupon[];
  giftCards: GiftCard[];
  totalExpenses: number;
  orderStopActive: boolean;
  orderStopText: string;
  orderStopConfig: OrderStopConfig;
  customBranding: CustomBrandingConfig;
  updateCustomBranding: (config: Partial<CustomBrandingConfig>) => Promise<void>;
  setRealRestaurantMode: (enabled: boolean, restaurantInfo?: Partial<Pick<CustomBrandingConfig, 'storeName' | 'tagline' | 'logoEmoji' | 'primaryColor' | 'headerGradient'>>) => Promise<void>;
  clearRealRestaurantProducts: () => Promise<void>;
  managerOverride: boolean;
  activateManagerOverride: (pin: string) => { success: boolean; message: string };
  deactivateManagerOverride: () => void;
  pickupClosed: boolean;
  isSystemLocked: boolean;
  setIsSystemLocked: (locked: boolean) => void;
  autoLockMinutes: number;
  setAutoLockMinutes: (mins: number) => void;
  unlockSystemWithCard: (
    cardUid: string,
    pin?: string,
    requirePin?: boolean,
    twoFactorCode?: string
  ) => Promise<{ success: boolean; message: string; requires2FA?: boolean }>;
  setOrderStopActiveWithText: (active: boolean, text: string, config?: Partial<OrderStopConfig>) => Promise<void>;
  currentPosUser: PosUser | null;
  setCurrentPosUser: (user: PosUser | null) => void;
  appliedDiscount: { type: string; val: number; code?: string; label: string };

  // Cart & POS Actions
  addToCart: (item: Omit<CartItem, 'id'>) => void;
  updateCartQty: (index: number, delta: number) => void;
  setCartItemQty: (index: number, qty: number) => void;
  removeFromCart: (index: number) => void;
  emptyCart: () => void;
  applyCouponCode: (code: string) => { success: boolean; message: string };
  removeCoupon: () => void;
  toggleOrderStop: () => void;
  togglePickupClosed: () => void;
  updateOrderStatus: (orderNo: number, newStatus: OrderStatus) => Promise<void>;
  updateOrderDeliveryMeta: (
    orderNo: number,
    patch: {
      deliveryStatus?: 'wachten' | 'klaar' | 'onderweg' | 'bezorgd';
      driverName?: string;
      driverUsername?: string;
      claimedAt?: number;
      deliveryEtaMin?: number;
      etaTargetAt?: number;
      dispatchedAt?: number;
      deliveredAt?: number;
    }
  ) => Promise<void>;
  claimDeliveryOrder: (orderNo: number) => Promise<{ success: boolean; message: string }>;
  releaseDeliveryOrder: (orderNo: number) => Promise<{ success: boolean; message: string }>;
  toggleOrderItemDone: (orderNo: number, itemIndex: number) => void;
  updateOrderItemStage: (orderNo: number, itemIndex: number, stage: OrderItemStage) => void;
  toggleOrderPrio: (orderNo: number) => void;
  toggleOrderKitchenHold: (orderNo: number, reason?: string) => Promise<void>;
  archivePreviousDayOrders: () => Promise<{ success: boolean; message: string; archivedCount: number; daysCount: number }>;
  loadOrderArchiveDay: (dateKey: string) => Promise<OrderArchiveDay | null>;
  loadAllOrderArchives: () => Promise<OrderArchiveDay[]>;
  setAllOrderItemsDone: (orderNo: number, done: boolean) => void;
  cancelOrder: (orderNo: number) => Promise<void>;
  deleteOrder: (orderNo: number) => Promise<void>;
  trackedOrderNo: number | null;
  setTrackedOrderNo: (orderNo: number | null) => void;
  processCheckout: (
    method: 'workpay' | 'cash' | 'giftcard',
    orderType: 'dine_in' | 'takeaway' | 'delivery',
    identifier: string,
    paymentMeta: any
  ) => Promise<{ success: boolean; message: string; order?: Order }>;
  processSumUpPayment: (params: {
    amount: number;
    tipAmount?: number;
    description?: string;
    method: 'workpay' | 'cash';
    paymentMeta?: any;
    sendToKitchen?: boolean;
    orderType?: 'dine_in' | 'takeaway' | 'delivery';
    identifier?: string;
    items?: OrderItem[];
    notes?: string;
  }) => Promise<{ success: boolean; message: string; order?: Order }>;
  refundSumUpTransaction: (orderNo: number) => Promise<{ success: boolean; message: string }>;
  refundToWerkPayAccount: (params: {
    amount: number;
    accountUsername?: string;
    cardUid?: string;
    description?: string;
  }) => Promise<{
    success: boolean;
    message: string;
    account?: BankAccount;
    transaction?: BankTransaction;
    newBalance?: number;
  }>;

  // Cash Payment Requests (Cross-terminal / Staff authorization)
  cashRequests: CashPaymentRequest[];
  createCashRequest: (orderNo: number, total: number, orderType: 'dine_in' | 'takeaway' | 'delivery', identifier: string) => CashPaymentRequest;
  approveCashRequest: (requestId: string, approvedBy: string, received: number, change: number) => { success: boolean; message: string };
  rejectCashRequest: (requestId: string, reason?: string) => void;
  authorizeCashStaffUser: (user: PosUser | null) => boolean;
  verifyCashApprovalPin: (pin: string) => { valid: boolean; user?: PosUser; approverName?: string };
  verifyCashApprovalPinAsync: (pin: string) => Promise<{ valid: boolean; user?: PosUser; approverName?: string }>;
  isCashStaffAvailable: boolean;
  isBellStaffAvailable: boolean;

  // Product & Inventory Actions
  createProduct: (product: Omit<Product, 'id'>) => Promise<void>;
  updateProduct: (product: Product) => Promise<void>;
  deleteProduct: (id: number) => Promise<void>;
  toggleProductSale: (id: number) => Promise<void>;
  resetProductsToDefault: () => Promise<void> | void;
  syncProducts: () => Promise<void>;
  buyInventory: (id: number, amount: number) => void;
  addInventoryItem: (item: Omit<InventoryItem, 'id'>) => void;
  updateInventoryItem: (item: InventoryItem) => void;
  deleteInventoryItem: (id: number) => void;
  resetTotalExpenses: () => Promise<void>;
  syncInventory: () => Promise<void>;

  // Coupons & Gift Cards
  createGiftCard: (
    code: string,
    amount: number,
    sender_name?: string,
    recipient_name?: string,
    recipient_phone?: string,
    notes?: string
  ) => void;
  purchaseGiftCard: (params: {
    code?: string;
    amount: number;
    paymentMethod: 'workpay' | 'cash_counter';
    senderName?: string;
    recipientName?: string;
    recipientPhone?: string;
    message?: string;
    counterPaymentConfirmed?: boolean;
  }) => Promise<{ success: boolean; message: string; code?: string; card?: GiftCard }>;
  topUpGiftCard: (id: number, amount: number) => void;
  deleteGiftCard: (id: number) => void;
  createCoupon: (coupon: Omit<Coupon, 'id'>) => void;
  toggleCouponActive: (id: number) => void;

  // POS Auth
  canAccess: (perm: string) => boolean;
  loginPos: (username: string, pass: string) => Promise<{ success: boolean; message: string }>;
  loginPosWithCard: (cardUid: string, pin?: string, requirePin?: boolean) => Promise<{ success: boolean; message: string }>;
  logoutPos: () => void;
  updatePosUser: (user: PosUser) => Promise<{ success: boolean; message: string }>;
  createPosUser: (user: Omit<PosUser, 'id'>) => Promise<{ success: boolean; message: string }>;
  deletePosUser: (userId: number) => Promise<{ success: boolean; message: string }>;
  posUsers: PosUser[];

  // WerkPay State
  currentBankAccount: BankAccount | null;
  bankAccounts: BankAccount[];
  setBankAccounts: React.Dispatch<React.SetStateAction<BankAccount[]>>;
  bankTransactions: BankTransaction[];
  setBankTransactions: React.Dispatch<React.SetStateAction<BankTransaction[]>>;
  loginWerkPay: (username: string, secret: string, mode: 'password' | 'pin') => Promise<{ success: boolean; message: string }>;
  loginWerkPayWithCard: (cardUid: string, pin?: string, requirePin?: boolean) => Promise<{ success: boolean; message: string }>;
  logoutWerkPay: () => void;
  topUpWerkPay: (amount: number) => Promise<{ success: boolean; message: string }>;
  transferWerkPay: (to: string, amount: number, note?: string) => Promise<{ success: boolean; message: string; txId?: string | number; recipientLabel?: string }>;
  changeWerkPayPin: (newPin: string) => Promise<{ success: boolean; message: string }>;
  toggleFreezeBankAccount: (username?: string) => Promise<{ success: boolean; message: string; isFrozen?: boolean }>;
  regenerateBackupCodesForUser: (username: string) => Promise<{ success: boolean; message: string; codes: string[] }>;
  saveBankAccount: (acc: Partial<BankAccount> & { id?: number | string }) => Promise<{ success: boolean; message?: string }>;
  deleteBankAccount: (id: number | string) => Promise<void>;
  quickMoneyAccount: (id: number | string, delta: number) => Promise<void>;

  // Receipt Modal & Global Receipt Printer Config
  activeReceiptOrder: Order | null;
  setActiveReceiptOrder: (order: Order | null) => void;
  activeCustomReceipt: CustomReceiptPayload | null;
  setActiveCustomReceipt: (payload: CustomReceiptPayload | null) => void;
  receiptPrinterConfig: ReceiptPrinterConfig;
  updateReceiptPrinterConfig: (next: ReceiptPrinterConfig) => Promise<{ success: boolean; message: string }>;
  printerConnectionInfo: ThermalPrinterConnectionInfo;
  localPrinterHardware: LocalHardwareScanResult | null;
  printerHosts: PrinterHostInfo[];
  activePrinterHost: PrinterHostInfo | null;
  canAccountPrint: (user: PosUser | null, paymentMethod?: string) => boolean;
  canCurrentAccountPrint: boolean;
  scanAndSyncPrinterHost: (tryAutoConnect?: boolean) => Promise<void>;
  printOrderSmart: (order: Order) => Promise<{ success: boolean; mode: 'local' | 'remote' | 'browser' | 'blocked' | 'awaiting_approval' | 'none'; message: string; targetLabel?: string }>;
  printCustomReceiptSmart: (payload: CustomReceiptPayload) => Promise<{ success: boolean; mode: 'local' | 'remote' | 'browser' | 'blocked' | 'awaiting_approval' | 'none'; message: string; targetLabel?: string }>;
  pendingPrintApprovals: RemotePrintJob[];
  approvePrintJob: (jobId: string) => Promise<{ success: boolean; message: string }>;
  rejectPrintJob: (jobId: string, reason?: string) => Promise<void>;
  printGiftCardReceipt: (
    card: Pick<GiftCard, 'code' | 'current_balance'> & {
      initial_balance?: number;
      recipient_name?: string;
      sender_name?: string;
      message?: string;
      notes?: string;
    },
    options?: { openPreviewOnFallback?: boolean }
  ) => Promise<{ success: boolean; mode: 'local' | 'remote' | 'browser' | 'blocked' | 'awaiting_approval' | 'none'; message: string; targetLabel?: string }>;

  // Order Tracking & User Orders
  myOrderNumbers: number[];
  addMyOrderNumber: (orderNo: number) => void;
  isUserOrder: (order: Order) => boolean;
  getUserOrders: () => Order[];
  activeUserOrders: Order[];

  // GTA Arcade Reward
  claimGtaReward: (score: number) => Promise<{ success: boolean; message: string; reward: number }>;

  // Device & IP Blocking (Security & Blacklist & Active Sessions)
  blockedDevices: Array<{ id: string; type: 'ip' | 'device'; value: string; reason?: string; addedAt: string }>;
  blockDeviceOrIp: (type: 'ip' | 'device', value: string, reason?: string) => Promise<{ success: boolean; message: string }>;
  unblockDeviceOrIp: (value: string) => Promise<{ success: boolean; message: string }>;
  blockAllOtherDevices: () => Promise<{ success: boolean; message: string }>;
  activeSessions: PosSession[];
  myLiveSession: PosSession | null;
  myPairingCode: string;
  activeCustomerPreview: CustomerDisplayProductPreview | null;
  setActiveCustomerPreview: (preview: CustomerDisplayProductPreview | null) => void;
  activeCustomerPayment: CustomerDisplayPaymentState | null;
  setActiveCustomerPayment: (payment: CustomerDisplayPaymentState | null) => void;
  currentSessionSpecialScreen: RemoteSpecialScreen | null;
  currentSessionRemoteLock: RemoteDeviceLock | null;
  sendRemoteSessionCommand: (targetDeviceId: string, cmd: Omit<RemoteSessionCommand, 'command_id' | 'issued_at' | 'issued_by'>) => Promise<{ success: boolean; message: string }>;
  setSessionSpecialScreen: (targetDeviceId: string, screen: RemoteSpecialScreen | null) => Promise<{ success: boolean; message: string }>;
  setSessionRemoteLock: (targetDeviceId: string, lock: RemoteDeviceLock | null) => Promise<{ success: boolean; message: string }>;
  renameSessionDevice: (targetDeviceId: string, label: string) => Promise<{ success: boolean; message: string }>;
  requestSessionPairingCode: (targetDeviceId: string) => Promise<{ success: boolean; message: string }>;
  dismissMyPairingRequest: () => Promise<void>;
  acceptMyPairingRequest: () => Promise<void>;
  rejectMyPairingRequest: () => Promise<void>;
  firestoreQuotaBlocked: boolean;
  retryCloudConnection: () => Promise<void>;
  portoChannels: PortoChannel[];
  savePortoChannels: (channels: PortoChannel[]) => Promise<{ success: boolean; message: string }>;
  portoEmergencyAlert: PortoEmergencyAlert | null;
  sendPortoEmergencyAlert: (text: string) => Promise<{ success: boolean; message: string }>;
  clearPortoEmergencyAlert: () => Promise<void>;
  accountRequests: WerkPayAccountRequest[];
  submitAccountRequest: (params: {
    desiredUsername: string;
    accountHolder: string;
    questionNote: string;
    password: string;
    pinCode: string;
  }) => Promise<{ success: boolean; message: string; request?: WerkPayAccountRequest }>;
  approveAccountRequest: (requestId: string, initialBalance?: number, managerNote?: string) => Promise<{ success: boolean; message: string }>;
  rejectAccountRequest: (requestId: string, rejectionReason: string) => Promise<{ success: boolean; message: string }>;
  deleteAccountRequest: (requestId: string) => Promise<void>;
  isBlocked: boolean;
  blockedReason: string;
  clientIp: string;
  deviceId: string;

  // Master Security Shield & Tamper-Proof Safeguards
  masterPin: string;
  verifyMasterPin: (pin: string) => boolean;
  updateMasterPin: (newPin: string) => void;
  banAndSuspendUser: (username: string, reason?: string) => Promise<{ success: boolean; message: string }>;
  unbanUser: (username: string) => Promise<{ success: boolean; message: string }>;
  toggleShadowbanUser: (username: string) => Promise<{ success: boolean; message: string }>;
  enable2FAForUser: (username: string, secret: string, code: string, backupCodes: string[]) => Promise<{ success: boolean; message: string }>;
  disable2FAForUser: (username: string) => Promise<{ success: boolean; message: string }>;
  verify2FACodeForUser: (username: string, code: string) => Promise<boolean>;
  verify2FACardForUser: (username: string, cardUid: string, pin: string) => Promise<{ success: boolean; message: string }>;
  pending2FALogin: { user: PosUser | BankAccount; loginType: 'pos' | 'werkpay' } | null;
  setPending2FALogin: (val: { user: PosUser | BankAccount; loginType: 'pos' | 'werkpay' } | null) => void;
  confirm2FALogin: (code: string) => Promise<{ success: boolean; message: string }>;
  confirm2FALoginWithCard: (cardUid: string, pin: string) => Promise<{ success: boolean; message: string }>;
  tablesFrozen: boolean;
  toggleTablesFrozen: (freeze?: boolean) => Promise<{ success: boolean; message: string }>;
  saveDisasterRecoverySnapshot: () => void;
  restoreDisasterRecoverySnapshot: () => Promise<{ success: boolean; message: string }>;
  auditLogs: Array<{ id: string | number; action: string; user_name: string; details: string; timestamp: string }>;
  logAuditAction: (action: string, details: string) => void;

  // Cloud Auth, Hashing Migration & First-Run Setup
  googleCloudUser: { uid: string; email: string | null; displayName: string | null } | null;
  connectGoogleCloudAuth: () => Promise<{ success: boolean; message: string }>;
  disconnectGoogleCloudAuth: () => Promise<void>;
  firstRunNeedsAdminSetup: boolean;
  completeFirstRunAdminSetup: (params: {
    username: string;
    name: string;
    password: string;
    pinCode: string;
    masterPin?: string;
  }) => Promise<{ success: boolean; message: string }>;
  migrateLegacyCredentialHashes: () => Promise<{ migratedUsers: number; migratedBanks: number }>;
  verifyPosUserSecretAsync: (user: PosUser, entered: string) => Promise<boolean>;
  verifyBankAccountSecretAsync: (acc: BankAccount, entered: string, mode?: 'password' | 'pin' | 'both') => Promise<boolean>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const parseLaunchParams = (): { appMode: AppMode; posScreen: PosScreenType; isEmbedMode: boolean; trackedOrderNo: number | null } => {
  if (typeof window === 'undefined') {
    return { appMode: 'pos', posScreen: 'kassa', isEmbedMode: false, trackedOrderNo: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawHash = (window.location.hash || '').replace(/^#/, '').toLowerCase();
    const screenParam = (params.get('screen') || params.get('view') || '').toLowerCase().trim();
    const embedParam = (params.get('embed') || params.get('widget') || '').toLowerCase().trim();
    const tvParam = (params.get('tv') || params.get('mode') || '').toLowerCase().trim();
    const rawTrackParam = (params.get('track') || params.get('volg') || params.get('bon') || '').trim().replace(/^#/, '');
    const hashTrackMatch = rawHash.match(/(?:^|[?&])(?:track|volg|bon)=#?(\d+)/i);
    const parsedTrackNo = rawTrackParam && /^\d+$/.test(rawTrackParam)
      ? Number(rawTrackParam)
      : hashTrackMatch
      ? Number(hashTrackMatch[1])
      : null;
    const trackedOrderNo = parsedTrackNo && Number.isFinite(parsedTrackNo) && parsedTrackNo > 0 ? parsedTrackNo : null;

    const isEmbedMode =
      embedParam === '1' ||
      embedParam === 'true' ||
      embedParam === 'yes' ||
      embedParam === 'afhaal' ||
      embedParam === 'tv' ||
      params.get('kiosk') === '1';

    let posScreen: PosScreenType = 'kassa';
    if (trackedOrderNo !== null || screenParam === 'volgscherm' || screenParam === 'tracking') {
      posScreen = 'volgscherm';
    } else if (
      screenParam === 'afhaal' ||
      screenParam === 'pickup' ||
      screenParam === 'tv' ||
      embedParam === 'afhaal' ||
      embedParam === 'tv' ||
      tvParam === '1' ||
      tvParam === 'true' ||
      tvParam === 'tv' ||
      rawHash === 'afhaal' ||
      rawHash === 'tv'
    ) {
      posScreen = 'afhaal';
    } else if (screenParam === 'keuken' || screenParam === 'kds') {
      posScreen = 'keuken';
    } else if (screenParam === 'bezorgers' || screenParam === 'delivery') {
      posScreen = 'bezorgers';
    } else if (
      screenParam === 'customer_display' ||
      screenParam === 'kassa_klanten_scherm' ||
      screenParam === 'klantenscherm'
    ) {
      posScreen = 'kassa_klanten_scherm';
      const kassaParam = (params.get('kassa') || params.get('terminal') || '').trim();
      if (kassaParam) {
        try {
          localStorage.setItem('wd_customer_display_terminal', kassaParam);
        } catch {}
      }
    }

    const payAmountParam = Number(params.get('pay_amount') || 0);
    const appMode: AppMode =
      tvParam === 'werkpay' || tvParam === 'bank' || (Number.isFinite(payAmountParam) && payAmountParam > 0)
        ? 'werkpay'
        : 'pos';

    return { appMode, posScreen, isEmbedMode, trackedOrderNo };
  } catch {
    return { appMode: 'pos', posScreen: 'kassa', isEmbedMode: false, trackedOrderNo: null };
  }
};

export const AppProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const hadLocalCacheRef = useRef<boolean>(
    typeof window !== 'undefined' &&
      Boolean(
        localStorage.getItem('wd_pos_users') ||
          localStorage.getItem('wd_bank_accounts') ||
          localStorage.getItem('wd_products') ||
          localStorage.getItem('wd_orders')
      )
  );
  const [firestoreQuotaError, setFirestoreQuotaError] = useState<boolean>(false);
  const [firestoreQuotaBlocked, setFirestoreQuotaBlocked] = useState<boolean>(false);

  const initialLaunch = React.useMemo(() => parseLaunchParams(), []);
  const isEmbedMode = initialLaunch.isEmbedMode;

  // Navigation State
  const [appMode, setAppMode] = useState<AppMode>(initialLaunch.appMode);
  const [posScreen, setPosScreen] = useState<PosScreenType>(initialLaunch.posScreen);
  const [werkpayScreen, setWerkpayScreen] = useState<WerkPayScreenType>('wallet');

  // Master Security Shield & Tamper-Proof Safeguards State
  const MASTER_PIN_TARGET_REV = '8008_v2';
  const masterPinMigratedRef = useRef<boolean>(false);
  const [masterPin, setMasterPinState] = useState<string>(() => {
    try {
      const rev = localStorage.getItem('wd_master_pin_rev');
      if (rev === '8008_v2') {
        const saved = localStorage.getItem('wd_master_pin');
        if (saved) return saved;
      }
      localStorage.setItem('wd_master_pin', '8008');
      localStorage.setItem('wd_master_pin_rev', '8008_v2');
    } catch {}
    return '8008';
  });

  const [googleCloudUser, setGoogleCloudUser] = useState<{ uid: string; email: string | null; displayName: string | null } | null>(null);
  const [initialCloudChecked, setInitialCloudChecked] = useState<boolean>(false);
  const [serverBootstrapRequired, setServerBootstrapRequired] = useState<boolean | null>(null);

  useEffect(() => {
    const unsub = subscribeFirebaseAuthState((fbUser) => {
      if (fbUser) {
        setGoogleCloudUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
        });
        const posU = currentPosUserRef.current;
        if (posU && (posU.is_admin || posU.username?.toLowerCase() === 'joas' || posU.perms?.includes('manager'))) {
          ensureAdminServerSession({ username: posU.username, isAdmin: true }).catch(() => {});
        }
      } else {
        setGoogleCloudUser(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (isStaticDeploymentHost()) {
      setServerBootstrapRequired(false);
      return;
    }
    let active = true;
    fetch('/api/auth/bootstrap-status')
      .then(async (r) => {
        if (r.status === 404 || r.status === 405) {
          markStaticBackendUnavailable();
          return null;
        }
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) return null;
        return r.json();
      })
      .then((data) => {
        if (!active) return;
        setServerBootstrapRequired(Boolean(data?.needsSetup));
      })
      .catch(() => {
        if (active) setServerBootstrapRequired(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const connectGoogleCloudAuth = async (): Promise<{ success: boolean; message: string }> => {
    try {
      const fbUser = await signInWithGoogle();
      logAuditAction('GOOGLE_CLOUD_LOGIN', `Google Cloud ingelogd als ${fbUser.email || fbUser.uid}`);
      await ensureAdminServerSession({
        username: currentPosUserRef.current?.username || fbUser.email || 'joas',
        isAdmin: true,
        forceRefresh: true,
      }).catch(() => {});
      return { success: true, message: `Ingelogd met Google (${fbUser.email || fbUser.displayName || 'Account'})` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Google-inloggen geannuleerd of mislukt.' };
    }
  };

  const disconnectGoogleCloudAuth = async (): Promise<void> => {
    try {
      await signOutFirebase();
    } catch {}
  };

  const [tablesFrozen, setTablesFrozenState] = useState<boolean>(() => {
    return localStorage.getItem('wd_tables_frozen') === 'true';
  });

  const [myPairingCode] = useState<string>(() => {
    try {
      const existing = sessionStorage.getItem('wd_monitor_pair_code');
      if (existing && /^\d{6}$/.test(existing)) return existing;
      const generated = String(Math.floor(100000 + Math.random() * 900000));
      sessionStorage.setItem('wd_monitor_pair_code', generated);
      return generated;
    } catch {
      return String(Math.floor(100000 + Math.random() * 900000));
    }
  });

  const [portoChannels, setPortoChannels] = useState<PortoChannel[]>(() => {
    try {
      const raw = localStorage.getItem('wd_porto_channels');
      return raw ? normalizePortoChannelsList(JSON.parse(raw)) : DEFAULT_PORTO_CHANNELS;
    } catch {
      return DEFAULT_PORTO_CHANNELS;
    }
  });

  const [portoEmergencyAlert, setPortoEmergencyAlert] = useState<PortoEmergencyAlert | null>(() => {
    try {
      const raw = localStorage.getItem('wd_porto_emergency_alert');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.text === 'string' && Date.now() - Number(parsed.ts || 0) < 180000) {
        return parsed as PortoEmergencyAlert;
      }
      return null;
    } catch {
      return null;
    }
  });

  const [pending2FALogin, setPending2FALogin] = useState<{ user: PosUser | BankAccount; loginType: 'pos' | 'werkpay' } | null>(null);

  const [auditLogs, setAuditLogs] = useState<Array<{ id: string | number; action: string; user_name: string; details: string; timestamp: string }>>(() => {
    try {
      const saved = localStorage.getItem('wd_audit_logs');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const verifyMasterPin = (pin: string): boolean => {
    const clean = pin.trim();
    if (!clean || !masterPin) return false;
    return constantTimeEqual(clean, masterPin);
  };

  const updateMasterPin = async (newPin: string) => {
    const clean = newPin.trim();
    masterPinMigratedRef.current = true;
    setMasterPinState(clean);
    try {
      localStorage.setItem('wd_master_pin', clean);
      localStorage.setItem('wd_master_pin_rev', MASTER_PIN_TARGET_REV);
    } catch {}
    try {
      await savePosSettingsToFirestore({
        master_security_pin: clean,
        master_pin: clean,
        master_pin_rev: MASTER_PIN_TARGET_REV
      });
    } catch (e) {
      console.warn('Fout bij opslaan master_security_pin in pos_settings:', e);
    }
  };

  const logAuditAction = (action: string, details: string) => {
    const newLog = {
      id: `audit_${Date.now()}_${Math.floor(Math.random()*1000)}`,
      action,
      user_name: 'Systeem/Manager',
      details,
      timestamp: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    };
    setAuditLogs(prev => {
      const updated = [newLog, ...prev].slice(0, 100);
      localStorage.setItem('wd_audit_logs', JSON.stringify(updated));
      return updated;
    });
    saveAuditLogToFirestore({
      action,
      user_name: newLog.user_name,
      details,
      timestamp: new Date().toISOString()
    }).catch(() => {});
  };

  // Helper: Encode security & theme flags inside perms array for Firebase Firestore pos_users sync.
  const buildDbPermsForUser = (u: PosUser, overrideFreeze?: boolean): string[] => {
    const cleanPerms = (u.perms || ['pos', 'pickup']).filter(p => !p.startsWith('__'));
    const out = [...cleanPerms];
    if (u.is_shadowbanned) out.push('__shadowban__');
    if (u.is_banned || u.is_suspended) out.push('__banned__');
    if (u.theme && u.theme.trim()) {
      out.push(`__theme:${u.theme.trim()}__`);
    }
    if (u.is_2fa_enabled && u.totp_secret) {
      out.push(`__2fa_enabled:${u.totp_secret}__`);
      if (u.backup_codes && u.backup_codes.length > 0) {
        out.push(`__backup_codes:${u.backup_codes.join(',')}__`);
      }
    }
    const isFreezeActive = overrideFreeze !== undefined ? overrideFreeze : tablesFrozen;
    if (isFreezeActive && (u.username.toLowerCase() === 'joas' || u.username.toLowerCase() === 'admin')) {
      out.push('__tables_frozen__');
    }
    return Array.from(new Set(out));
  };

  const parsePosUserFromDb = (u: any): PosUser => {
    const rawPerms: string[] = Array.isArray(u.perms)
      ? u.perms
      : typeof u.perms === 'string'
      ? (() => { try { return JSON.parse(u.perms); } catch { return ['pos', 'pickup']; } })()
      : ['pos', 'pickup'];

    const hasShadowMarker = rawPerms.includes('__shadowban__') || u.session_token === 'SHADOWBANNED';
    const hasBanMarker = rawPerms.includes('__banned__') || u.session_token === 'BANNED';

    const themeMarker = rawPerms.find(p => p.startsWith('__theme:'));
    const themeFromMarker = themeMarker ? themeMarker.replace('__theme:', '').replace(/__/g, '') : undefined;

    const has2faMarker = rawPerms.find(p => p.startsWith('__2fa_enabled:'));
    const secretFromMarker = has2faMarker ? has2faMarker.replace('__2fa_enabled:', '').replace(/__/g, '') : '';
    const backupMarker = rawPerms.find(p => p.startsWith('__backup_codes:'));
    const backupsFromMarker = backupMarker ? backupMarker.replace('__backup_codes:', '').replace(/__/g, '').split(',') : [];

    const is2faActive = Boolean(u.is_2fa_enabled) || Boolean(secretFromMarker);
    const totpSecret = u.totp_secret || secretFromMarker;
    const backupCodes = (Array.isArray(u.backup_codes) && u.backup_codes.length > 0) ? u.backup_codes : backupsFromMarker;

    const cleanPerms = rawPerms.filter(p => !p.startsWith('__'));

    return {
      id: u.id,
      name: u.name,
      username: u.username,
      password: u.password,
      password_hash: u.password_hash ? String(u.password_hash) : undefined,
      password_salt: u.password_salt ? String(u.password_salt) : undefined,
      pin_hash: u.pin_hash ? String(u.pin_hash) : undefined,
      pin_salt: u.pin_salt ? String(u.pin_salt) : undefined,
      hash_algo: u.hash_algo === 'pbkdf2-sha256' ? 'pbkdf2-sha256' : undefined,
      perms: cleanPerms,
      is_admin: Boolean(u.is_admin),
      is_banned: Boolean(u.is_banned) || hasBanMarker,
      is_suspended: Boolean(u.is_suspended) || hasBanMarker,
      is_shadowbanned: Boolean(u.is_shadowbanned) || hasShadowMarker,
      is_2fa_enabled: is2faActive,
      totp_secret: totpSecret,
      backup_codes: backupCodes,
      is_terminal_locked: Boolean(u.is_terminal_locked),
      assigned_screen: u.assigned_screen ? (String(u.assigned_screen) as PosScreenType) : undefined,
      theme: u.theme || themeFromMarker
    };
  };

  const syncUserSecurityToFirestore = async (targetUser: PosUser, overrideFreeze?: boolean) => {
    const cleanU = targetUser.username.trim().toLowerCase();
    const dbPerms = buildDbPermsForUser(targetUser, overrideFreeze);
    try {
      await savePosUserToFirestore(
        { ...targetUser, perms: targetUser.perms || ['pos', 'pickup'] },
        dbPerms
      );

      // Sync security flags on matching bank_account if present
      const allAccs = await getAllBankAccountsFromFirestore().catch(() => []);
      const matchingBank =
        allAccs.find(a => a.username.toLowerCase() === cleanU) ||
        bankAccountsRef.current.find(a => a.username.toLowerCase() === cleanU);
      if (matchingBank) {
        await saveBankAccountToFirestore({
          ...matchingBank,
          is_shadowbanned: Boolean(targetUser.is_shadowbanned),
          is_banned: Boolean(targetUser.is_banned),
          is_suspended: Boolean(targetUser.is_suspended),
          is_2fa_enabled: Boolean(targetUser.is_2fa_enabled),
          totp_secret: targetUser.totp_secret || '',
          backup_codes: targetUser.backup_codes || []
        });
      }

      // Broadcast live via Firestore audio_events
      await emitAudioBroadcastEvent('wd_security_state_sync', {
        username: cleanU,
        is_shadowbanned: Boolean(targetUser.is_shadowbanned),
        is_banned: Boolean(targetUser.is_banned),
        is_suspended: Boolean(targetUser.is_suspended),
        tables_frozen: overrideFreeze !== undefined ? overrideFreeze : tablesFrozen
      });
    } catch (e) {
      console.warn('Security sync warning:', e);
    }
  };

  const shouldBlockTableWrite = (actionLabel: string): boolean => {
    if (currentPosUser?.is_shadowbanned) {
      logAuditAction('SHADOWBAN_TRAP', `👻 Nep-Rechten vangnet: @${currentPosUser.username} deed "${actionLabel}" (alleen nep op zijn scherm, 0 veranderingen in database!)`);
      return true;
    }
    if (tablesFrozen) {
      logAuditAction('TABLE_FREEZE_BLOCKED', `🔒 0-Veranderingen Tabel-Slot blokkeerde database-wijziging: "${actionLabel}"`);
      return true;
    }
    return false;
  };

  const toggleTablesFrozen = async (freeze?: boolean): Promise<{ success: boolean; message: string }> => {
    const isManagerCaller = Boolean(
      currentPosUser &&
      !currentPosUser.is_terminal_locked &&
      currentPosUser.username !== 'bestel_kassa' &&
      currentPosUser.username !== 'klant' &&
      currentPosUser.username !== 'rpi' &&
      (currentPosUser.is_admin || currentPosUser.perms?.includes('manager'))
    );
    if (!isManagerCaller) {
      return { success: false, message: 'Alleen managers mogen cloud-tabellen bevriezen of ontgrendelen.' };
    }
    const nextFreeze = freeze !== undefined ? freeze : !tablesFrozen;
    setTablesFrozenState(nextFreeze);
    localStorage.setItem('wd_tables_frozen', String(nextFreeze));

    try {
      const adminTarget = posUsers.find(u => u.username.toLowerCase() === 'joas') || posUsers[0];
      if (adminTarget) {
        await syncUserSecurityToFirestore(adminTarget, nextFreeze);
      }
      const currentNewsCfgRaw = localStorage.getItem('wd_pickup_news_config_v2');
      let newsCfg: any = {};
      try { if (currentNewsCfgRaw) newsCfg = JSON.parse(currentNewsCfgRaw); } catch {}
      newsCfg.tables_frozen = nextFreeze;
      newsCfg.lastUpdated = Date.now();
      localStorage.setItem('wd_pickup_news_config_v2', JSON.stringify(newsCfg));
      await savePosSettingsToFirestore({
        order_stop_active: orderStopActive,
        pickup_closed: pickupClosed,
        tables_frozen: nextFreeze,
        news_config: newsCfg
      });
    } catch {}

    logAuditAction(
      nextFreeze ? 'TABELLEN_BEVROREN' : 'TABELLEN_ONTGRENDELD',
      nextFreeze
        ? '🔒 0-Veranderingen Tabel-Slot AANGEZET: Er kunnen 0 wijzigingen aan de tabellen worden aangebracht!'
        : '🔓 0-Veranderingen Tabel-Slot OPGEHEVEN: Tabellen kunnen weer normaal worden bewerkt.'
    );

    return {
      success: true,
      message: nextFreeze
        ? '🔒 0-Veranderingen Tabel-Slot AAN! Er worden vanaf nu 0 wijzigingen of verwijderingen doorgelaten naar je tabellen.'
        : '🔓 Tabel-Slot UIT! Je kunt producten, accounts en medewerkers weer normaal aanpassen.'
    };
  };

  const saveDisasterRecoverySnapshot = () => {
    try {
      const snapshot = {
        timestamp: new Date().toISOString(),
        products,
        posUsers,
        orders: orders.slice(0, 50),
        bankAccounts,
        giftCards
      };
      localStorage.setItem('wd_disaster_recovery_snapshot', JSON.stringify(snapshot));
    } catch {}
  };

  const restoreDisasterRecoverySnapshot = async (): Promise<{ success: boolean; message: string }> => {
    try {
      const saved = localStorage.getItem('wd_disaster_recovery_snapshot');
      if (!saved) {
        return { success: false, message: 'Geen automatische back-up snapshot gevonden!' };
      }
      const data = JSON.parse(saved);
      if (data.products && Array.isArray(data.products)) setProducts(data.products);
      if (data.posUsers && Array.isArray(data.posUsers)) setPosUsers(data.posUsers);
      if (data.orders && Array.isArray(data.orders)) setOrders(data.orders);
      if (data.bankAccounts && Array.isArray(data.bankAccounts)) setBankAccounts(data.bankAccounts);
      if (data.giftCards && Array.isArray(data.giftCards)) setGiftCards(data.giftCards);

      logAuditAction('DISASTER_RECOVERY_RESTORE', 'Noodherstel uitgevoerd! Alle gegevens hersteld uit automatische snapshot.');
      return { success: true, message: '⚡ Alle gegevens succesvol hersteld uit de automatische back-up snapshot!' };
    } catch (err: any) {
      return { success: false, message: `Fout bij herstellen: ${err?.message || 'Onbekende fout'}` };
    }
  };

  const banAndSuspendUser = async (username: string, reason?: string): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().toLowerCase();
    if (cleanU === 'joas') {
      return { success: false, message: 'De hoofdbeheerder Joas kan niet worden geschorst!' };
    }

    let targetObj: PosUser | null = null;
    setPosUsers(prev => {
      const updated = prev.map(u => {
        if (u.username.toLowerCase() === cleanU) {
          targetObj = { ...u, is_banned: true, is_suspended: true };
          return targetObj;
        }
        return u;
      });
      localStorage.setItem('wd_pos_users', JSON.stringify(updated));
      return updated;
    });
    setBankAccounts(prev => prev.map(a => a.username.toLowerCase() === cleanU ? { ...a, is_banned: true, is_suspended: true } : a));

    // Also add to device/IP blacklist for cross-terminal live ejection
    await blockDeviceOrIp('device', cleanU, reason || `Account @${cleanU} geschorst door beheerder (zichtbare rechten behouden, toegang geblokkeerd)`);

    if (currentPosUser && currentPosUser.username.toLowerCase() === cleanU) {
      logoutPos();
    }

    const fallbackUser: PosUser = targetObj || {
      id: Date.now(),
      name: cleanU,
      username: cleanU,
      perms: ['pos', 'pickup'],
      is_admin: false,
      is_banned: true,
      is_suspended: true
    };
    await syncUserSecurityToFirestore(fallbackUser);

    logAuditAction('ACCOUNT_GESCHORST', `Account @${cleanU} geschorst en geblokkeerd (zichtbare rechten behouden)! ${reason || ''}`);
    return { success: true, message: `Account @${cleanU} is direct online geblokkeerd via Firebase!` };
  };

  const unbanUser = async (username: string): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().toLowerCase();
    let targetObj: PosUser | null = null;
    setPosUsers(prev => {
      const updated = prev.map(u => {
        if (u.username.toLowerCase() === cleanU) {
          targetObj = { ...u, is_banned: false, is_suspended: false };
          return targetObj;
        }
        return u;
      });
      localStorage.setItem('wd_pos_users', JSON.stringify(updated));
      return updated;
    });
    setBankAccounts(prev => prev.map(a => a.username.toLowerCase() === cleanU ? { ...a, is_banned: false, is_suspended: false } : a));
    await unblockDeviceOrIp(cleanU);

    if (targetObj) {
      await syncUserSecurityToFirestore(targetObj);
    }

    logAuditAction('ACCOUNT_GEDEBLOKKEERD', `Blokkade voor @${cleanU} opgeheven.`);
    return { success: true, message: `Blokkade voor @${cleanU} is opgeheven!` };
  };

  const toggleShadowbanUser = async (username: string): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().toLowerCase();
    if (cleanU === 'joas') {
      return { success: false, message: 'De hoofdbeheerder Joas kan niet op shadowban / nep-rechten worden gezet!' };
    }
    let targetObj: PosUser | null = null;
    let nextState = false;

    setPosUsers(prev => {
      const updated = prev.map(u => {
        if (u.username.toLowerCase() === cleanU) {
          nextState = !u.is_shadowbanned;
          targetObj = { ...u, is_shadowbanned: nextState };
          return targetObj;
        }
        return u;
      });
      localStorage.setItem('wd_pos_users', JSON.stringify(updated));
      return updated;
    });

    setBankAccounts(prev => prev.map(a => a.username.toLowerCase() === cleanU ? { ...a, is_shadowbanned: nextState } : a));

    if (targetObj) {
      await syncUserSecurityToFirestore(targetObj);
    }

    logAuditAction(
      nextState ? 'SHADOWBAN_AANGEZET' : 'SHADOWBAN_UITGEZET',
      `Nep-rechten (Shadowban) ${nextState ? 'AANGEZET' : 'UITGEZET'} voor @${cleanU}`
    );

    return {
      success: true,
      message: nextState
        ? `👻 Nep-rechten (Shadowban) AANGEZET voor @${cleanU}! Hij ziet al zijn rechten, maar op de achtergrond worden 0 acties opgeslagen.`
        : `👻 Nep-rechten UITGEZET voor @${cleanU}. Account werkt weer normaal.`
    };
  };

  const enable2FAForUser = async (username: string, secret: string, code: string, backupCodes: string[]): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().toLowerCase();
    const isValid = await verifyTotpCode(secret, code, backupCodes);
    if (!isValid) {
      return { success: false, message: 'Ongeldige 2FA Authenticator code! Probeer opnieuw.' };
    }

    setPosUsers(prev => {
      const updated = prev.map(u => u.username.toLowerCase() === cleanU ? {
        ...u,
        is_2fa_enabled: true,
        totp_secret: secret,
        backup_codes: backupCodes
      } : u);
      localStorage.setItem('wd_pos_users', JSON.stringify(updated));
      return updated;
    });

    setBankAccounts(prev => prev.map(a => a.username.toLowerCase() === cleanU ? {
      ...a,
      is_2fa_enabled: true,
      totp_secret: secret,
      backup_codes: backupCodes
    } : a));

    if (currentPosUser && currentPosUser.username.toLowerCase() === cleanU) {
      setCurrentPosUser(prev => prev ? { ...prev, is_2fa_enabled: true, totp_secret: secret, backup_codes: backupCodes } : null);
    }

    const existingUser = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const userToSync: PosUser = {
      ...(existingUser || {
        id: Date.now(),
        name: cleanU,
        username: cleanU,
        perms: ['pos', 'manager'],
        is_admin: true
      }),
      is_2fa_enabled: true,
      totp_secret: secret,
      backup_codes: backupCodes
    };
    await syncUserSecurityToFirestore(userToSync);

    logAuditAction('2FA_INGESCHAKELD', `🔐 2FA Tweestapsverificatie succesvol geactiveerd voor @${cleanU}`);
    return { success: true, message: `2FA Tweestapsverificatie succesvol geactiveerd voor @${cleanU}!` };
  };

  const disable2FAForUser = async (username: string): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().toLowerCase();
    setPosUsers(prev => {
      const updated = prev.map(u => u.username.toLowerCase() === cleanU ? {
        ...u,
        is_2fa_enabled: false,
        totp_secret: '',
        backup_codes: []
      } : u);
      localStorage.setItem('wd_pos_users', JSON.stringify(updated));
      return updated;
    });

    setBankAccounts(prev => prev.map(a => a.username.toLowerCase() === cleanU ? {
      ...a,
      is_2fa_enabled: false,
      totp_secret: '',
      backup_codes: []
    } : a));

    if (currentPosUser && currentPosUser.username.toLowerCase() === cleanU) {
      setCurrentPosUser(prev => prev ? { ...prev, is_2fa_enabled: false, totp_secret: '', backup_codes: [] } : null);
    }

    try {
      sessionStorage.removeItem(`wd_manager_unlocked_${cleanU}`);
    } catch {}

    const existingUser = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const disabledUser: PosUser = {
      ...(existingUser || {
        id: Date.now(),
        name: cleanU,
        username: cleanU,
        perms: ['pos', 'manager'],
        is_admin: true
      }),
      is_2fa_enabled: false,
      totp_secret: '',
      backup_codes: []
    };
    await syncUserSecurityToFirestore(disabledUser);

    logAuditAction('2FA_UITGESCHAKELD', `2FA Tweestapsverificatie uitgeschakeld voor @${cleanU}`);
    return { success: true, message: `2FA uitgeschakeld voor @${cleanU}.` };
  };

  const resolveUser2FACredentials = async (username: string): Promise<{ is_2fa_enabled: boolean; totp_secret: string; backup_codes: string[] } | null> => {
    const cleanU = username.trim().toLowerCase();
    const pendingMatch = pending2FALogin?.user?.username?.toLowerCase() === cleanU ? pending2FALogin.user : null;
    const currentMatch = currentPosUser?.username?.toLowerCase() === cleanU ? currentPosUser : null;
    const posMatch = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const bankMatch = bankAccounts.find(a => a.username.toLowerCase() === cleanU);

    const candidates = [pendingMatch, currentMatch, posMatch, bankMatch].filter(Boolean) as Array<PosUser | BankAccount>;
    const enabledWithSecret = candidates.find(c => Boolean(c.totp_secret) && (c.is_2fa_enabled !== false));
    if (enabledWithSecret?.totp_secret) {
      return {
        is_2fa_enabled: true,
        totp_secret: enabledWithSecret.totp_secret,
        backup_codes: enabledWithSecret.backup_codes || []
      };
    }

    // Fallback: check live Firestore in case 2FA was just toggled on another device or before initial sync finished
    try {
      const dbUsers = await fsGetCollection('pos_users');
      const dbU = dbUsers.find((u: any) => String(u.username || '').toLowerCase() === cleanU);
      if (dbU) {
        const parsed = parsePosUserFromDb(dbU);
        if (parsed.is_2fa_enabled && parsed.totp_secret) {
          return {
            is_2fa_enabled: true,
            totp_secret: parsed.totp_secret,
            backup_codes: parsed.backup_codes || []
          };
        }
      }
    } catch {}

    try {
      const allAccs = await getAllBankAccountsFromFirestore();
      const dbA = allAccs.find(a => a.username.toLowerCase() === cleanU);
      if (dbA && dbA.is_2fa_enabled && dbA.totp_secret) {
        return {
          is_2fa_enabled: true,
          totp_secret: dbA.totp_secret,
          backup_codes: Array.isArray(dbA.backup_codes) ? dbA.backup_codes : []
        };
      }
    } catch {}

    return null;
  };

  const verify2FACodeForUser = async (username: string, code: string): Promise<boolean> => {
    const cleanU = username.trim().toLowerCase();
    const pendingMatch = pending2FALogin?.user?.username?.toLowerCase() === cleanU ? pending2FALogin.user : null;
    const currentMatch = currentPosUser?.username?.toLowerCase() === cleanU ? currentPosUser : null;
    const posMatch = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const bankMatch = bankAccounts.find(a => a.username.toLowerCase() === cleanU);

    const candidates = [pendingMatch, currentMatch, posMatch, bankMatch].filter(Boolean) as Array<PosUser | BankAccount>;
    let targetSecret = candidates.find(c => Boolean(c.totp_secret))?.totp_secret || '';
    let targetBackups = candidates.find(c => Array.isArray(c.backup_codes) && c.backup_codes.length > 0)?.backup_codes || [];

    if (!targetSecret) {
      const live2FA = await resolveUser2FACredentials(cleanU);
      if (live2FA) {
        targetSecret = live2FA.totp_secret;
        targetBackups = live2FA.backup_codes;
      }
    }

    if (!targetSecret) return false;
    return await verifyTotpCode(targetSecret, code, targetBackups);
  };

  const verify2FACardForUser = async (
    username: string,
    cardUid: string,
    pin: string
  ): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().replace(/^@+/, '').toLowerCase();
    const normUid = normalizeCardUid(cardUid);
    const cleanPin = (pin || '').trim();

    if (!normUid) {
      return { success: false, message: 'Ongeldige of lege pas-UID ontvangen.' };
    }
    if (!cleanPin) {
      return { success: false, message: 'Bij 2FA is je pincode verplicht!' };
    }

    let matchedAcc: BankAccount | undefined;
    try {
      const dbBanks = await getAllBankAccountsFromFirestore();
      matchedAcc = dbBanks.find(a => accountMatchesUid(a, normUid));
    } catch {}
    if (!matchedAcc) {
      matchedAcc = bankAccountsRef.current.find(a => accountMatchesUid(a, normUid));
    }
    if (!matchedAcc) {
      return { success: false, message: `Pas (${normUid}) is onbekend.` };
    }

    if (matchedAcc.username.trim().replace(/^@+/, '').toLowerCase() !== cleanU) {
      logAuditAction(
        '2FA_PAS_WEIGERING',
        `Pas van @${matchedAcc.username} gebruikt voor 2FA van @${cleanU}.`
      );
      return {
        success: false,
        message: `Deze pas hoort bij @${matchedAcc.username}, niet bij @${username}.`
      };
    }

    if (matchedAcc.is_banned || matchedAcc.is_suspended) {
      return { success: false, message: 'Dit account is geblokkeerd.' };
    }

    const pinOk = await verifyBankAccountSecretAsync(matchedAcc, cleanPin, 'both');
    if (!pinOk) {
      logAuditAction('2FA_PAS_FOUTE_PIN', `Foute pincode bij 2FA NFC pas voor @${cleanU}.`);
      return { success: false, message: 'Onjuiste pincode voor deze NFC pas!' };
    }

    logAuditAction('2FA_PAS_VERIFICATIE', `🔐 2FA geverifieerd via NFC pas + pincode voor @${cleanU} (${normUid}).`);
    return { success: true, message: `🔐 2FA geverifieerd met NFC pas voor @${username}!` };
  };

  const confirm2FALogin = async (code: string): Promise<{ success: boolean; message: string }> => {
    if (!pending2FALogin) return { success: false, message: 'Geen inlogverzoek in behandeling.' };

    const { user, loginType } = pending2FALogin;
    const cleanU = user.username.trim().toLowerCase();
    const isValid = await verify2FACodeForUser(cleanU, code);

    if (!isValid) {
      logAuditAction('2FA_LOGIN_MISLUKT', `Ongeldige 2FA poging voor @${user.username}`);
      return { success: false, message: 'Ongeldige 2FA Authenticator code of Noodcode.' };
    }

    try {
      sessionStorage.removeItem(`wd_manager_unlocked_${cleanU}`);
    } catch {}

    if (loginType === 'pos') {
      const posUser = user as PosUser;
      setCurrentPosUser(posUser);
      setPosUsers(prev => [posUser, ...prev.filter(u => u.username.toLowerCase() !== cleanU)]);
      setPosScreen(prev => (prev === 'pickup_control' ? 'pickup_control' : 'kassa'));
    } else {
      setCurrentBankAccount(user as BankAccount);
    }

    setPending2FALogin(null);
    logAuditAction('2FA_LOGIN_GESLAAGD', `🔐 Succesvol ingelogd met 2FA als @${user.username}`);
    return { success: true, message: `Welkom, ${'name' in user ? user.name : user.account_holder}!` };
  };

  const confirm2FALoginWithCard = async (
    cardUid: string,
    pin: string
  ): Promise<{ success: boolean; message: string }> => {
    if (!pending2FALogin) return { success: false, message: 'Geen inlogverzoek in behandeling.' };

    const { user, loginType } = pending2FALogin;
    const cleanU = user.username.trim().toLowerCase();
    const verifyRes = await verify2FACardForUser(cleanU, cardUid, pin);

    if (!verifyRes.success) {
      logAuditAction('2FA_LOGIN_MISLUKT', `Mislukte 2FA pas-poging voor @${user.username}: ${verifyRes.message}`);
      return { success: false, message: verifyRes.message };
    }

    try {
      sessionStorage.removeItem(`wd_manager_unlocked_${cleanU}`);
    } catch {}

    if (loginType === 'pos') {
      const posUser = user as PosUser;
      setCurrentPosUser(posUser);
      setPosUsers(prev => [posUser, ...prev.filter(u => u.username.toLowerCase() !== cleanU)]);
      setPosScreen(prev => (prev === 'pickup_control' ? 'pickup_control' : 'kassa'));
    } else {
      setCurrentBankAccount(user as BankAccount);
    }

    setPending2FALogin(null);
    logAuditAction('2FA_LOGIN_GESLAAGD', `🔐 Succesvol ingelogd met 2FA (NFC Pas + Pincode) als @${user.username}`);
    return { success: true, message: `Welkom, ${'name' in user ? user.name : user.account_holder}!` };
  };

  // Device & IP Blocking State
  const [blockedDevices, setBlockedDevices] = useState<Array<{ id: string; type: 'ip' | 'device'; value: string; reason?: string; addedAt: string }>>(() => {
    try {
      const saved = localStorage.getItem('wd_blocked_devices');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [activeSessions, setActiveSessions] = useState<PosSession[]>([]);
  const [accountRequests, setAccountRequests] = useState<WerkPayAccountRequest[]>(() => {
    try {
      const saved = localStorage.getItem('wd_werkpay_account_requests');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const handledRemoteCommandsRef = useRef<Set<string>>(new Set());

  const [clientIp, setClientIp] = useState<string>('');
  const [deviceId] = useState<string>(() => {
    if (typeof window === 'undefined') return 'dev_server';
    let baseId = localStorage.getItem('wd_device_id');
    if (!baseId) {
      baseId = 'dev_' + Math.random().toString(36).substring(2, 10);
      try { localStorage.setItem('wd_device_id', baseId); } catch {}
    }
    let tabSuffix = '';
    try {
      tabSuffix = sessionStorage.getItem('wd_tab_session_id') || '';
      if (!tabSuffix) {
        tabSuffix = Math.random().toString(36).substring(2, 6);
        sessionStorage.setItem('wd_tab_session_id', tabSuffix);
      }
    } catch {
      tabSuffix = Math.random().toString(36).substring(2, 6);
    }
    return `${baseId}_${tabSuffix}`;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    fetch('https://api.ipify.org?format=json')
      .then(res => res.json())
      .then(data => {
        if (data?.ip) setClientIp(data.ip);
      })
      .catch(() => {});
  }, []);

  const blockedMatch = blockedDevices.find(item => {
    if (item.type === 'ip' && clientIp && item.value.trim() === clientIp.trim()) return true;
    if (item.type === 'device' && deviceId) {
      const targetVal = item.value.trim().toLowerCase();
      const fullDev = deviceId.trim().toLowerCase();
      let baseDev = '';
      try { baseDev = (localStorage.getItem('wd_device_id') || '').trim().toLowerCase(); } catch {}
      if (targetVal === fullDev || (baseDev && targetVal === baseDev) || fullDev.startsWith(`${targetVal}_`)) {
        return true;
      }
    }
    return false;
  });
  const isBlocked = Boolean(blockedMatch);
  const blockedReason = blockedMatch?.reason || 'Toegang ontzegd door de beheerder.';

  // Active Brand ('werkpay' | 'koekploeg') - Defaults to 'koekploeg'
  const [activeBrand, setActiveBrandState] = useState<BrandType>(() => {
    const saved = localStorage.getItem('wd_active_brand');
    if (saved === 'werkpay' || saved === 'koekploeg') {
      return saved as BrandType;
    }
    return 'koekploeg';
  });

  const setActiveBrand = (b: BrandType) => {
    setActiveBrandState(b);
    localStorage.setItem('wd_active_brand', b);
  };

  const brandConfig = BRAND_CONFIGS[activeBrand] || BRAND_CONFIGS.koekploeg;

  // Firebase Cloud Firestore Connection State
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [connectionText, setConnectionText] = useState<string>('Verbinden met Firebase Cloud...');
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'error' | 'offline'>('synced');
  const [isRealtimeActive, setIsRealtimeActive] = useState<boolean>(true);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(new Date());

  const loadNumberSetInit = (storageKey: string): Set<number> => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.map((x: any) => Number(x)).filter((n) => Number.isFinite(n)));
        }
      }
    } catch {}
    return new Set();
  };
  const deletedProductIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_deleted_product_ids'));

  const mergeMissingVoordeelMenus = useCallback((existing: Product[]): Product[] => {
    const defaultById = new Map<number, Product>(
      ALL_DEFAULT_PRODUCTS.map((d) => [Number(d.id), d])
    );
    const deduped = existing.filter(
      (p) =>
        !(
          p.cat === 'Koude Dranken & WerkShakes' &&
          Number(p.id) !== 92 &&
          /^werkshake\b/i.test(String(p.name || '').trim())
        )
    );
    const existingIds = new Set(deduped.map((p) => Number(p.id)));
    const synced = deduped.map((p) => {
      const defP = defaultById.get(Number(p.id));
      if (!defP) return p;
      const isUnifiedWerkShake = Number(p.id) === 92;
      const hasWerkShakeSizeAndFlavor =
        isUnifiedWerkShake &&
        Array.isArray(p.options) &&
        p.options.some((o) => o.id === 'werkshake_size') &&
        p.options.some((o) => o.id === 'werkshake_flavor');
      const shouldPatchOptions =
        ((!Array.isArray(p.options) || p.options.length === 0) &&
          Array.isArray(defP.options) &&
          defP.options.length > 0) ||
        (isUnifiedWerkShake && !hasWerkShakeSizeAndFlavor);
      const isShortenedDefault = p.name !== defP.name && defP.name.length < p.name.length;
      if (!shouldPatchOptions && !isShortenedDefault) return p;
      return {
        ...p,
        ...(isShortenedDefault ? { name: defP.name } : {}),
        ...(shouldPatchOptions ? { options: defP.options } : {})
      };
    });
    const newDefaults = ALL_DEFAULT_PRODUCTS.filter(
      (defP) =>
        (defP.cat === "Voordeelmenu's" || Number(defP.id) === 92) &&
        !existingIds.has(Number(defP.id)) &&
        (Number(defP.id) === 92 || !deletedProductIdsRef.current.has(Number(defP.id)))
    );
    const combined = newDefaults.length > 0 ? [...synced, ...newDefaults] : synced;
    return combined.sort((a, b) => Number(a.id) - Number(b.id));
  }, []);

  // POS State
  const PRODUCTS_CATALOG_VERSION = 'v11_single_werkshake';
  const [products, setProducts] = useState<Product[]>(() => {
    const version = localStorage.getItem('wd_products_version');
    const saved = localStorage.getItem('wd_products');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 10) {
          const defaultById = new Map<number, Product>(
            ALL_DEFAULT_PRODUCTS.map((d) => [Number(d.id), d])
          );
          const deduped = parsed.filter(
            (p: Product) =>
              !(
                p.cat === 'Koude Dranken & WerkShakes' &&
                Number(p.id) !== 92 &&
                /^werkshake\b/i.test(String(p.name || '').trim())
              )
          );
          const existingIds = new Set(deduped.map((p: Product) => Number(p.id)));
          const upgraded = version !== PRODUCTS_CATALOG_VERSION
            ? deduped.map((p: Product) => {
                const defP = defaultById.get(Number(p.id));
                if (!defP) return p;
                return {
                  ...p,
                  name: defP.name,
                  options: defP.options && defP.options.length > 0 ? defP.options : p.options
                };
              })
            : deduped;
          const missing = ALL_DEFAULT_PRODUCTS.filter(
            (defP) =>
              (defP.cat === "Voordeelmenu's" || Number(defP.id) === 92) &&
              !existingIds.has(Number(defP.id))
          );
          const merged = missing.length > 0
            ? [...upgraded, ...missing].sort((a: Product, b: Product) => Number(a.id) - Number(b.id))
            : upgraded;
          if (missing.length > 0 || deduped.length !== parsed.length || version !== PRODUCTS_CATALOG_VERSION) {
            localStorage.setItem('wd_products', JSON.stringify(merged));
            localStorage.setItem('wd_products_version', PRODUCTS_CATALOG_VERSION);
          }
          return merged;
        }
      } catch {}
    }
    localStorage.setItem('wd_products', JSON.stringify(ALL_DEFAULT_PRODUCTS));
    localStorage.setItem('wd_products_version', PRODUCTS_CATALOG_VERSION);
    return ALL_DEFAULT_PRODUCTS;
  });


  const [cart, setCart] = useState<CartItem[]>([]);
  const [orders, setOrders] = useState<Order[]>(() => {
    const saved = localStorage.getItem('wd_orders');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return [];
  });

  const [orderNo, setOrderNo] = useState<number>(() => {
    const saved = localStorage.getItem('wd_order_no');
    return saved ? parseInt(saved, 10) : 1001;
  });

  const [inventory, setInventory] = useState<InventoryItem[]>(() => {
    const saved = localStorage.getItem('wd_inventory');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return INITIAL_INVENTORY;
  });

  const [coupons, setCoupons] = useState<Coupon[]>(() => {
    const saved = localStorage.getItem('wd_coupons');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return INITIAL_COUPONS;
  });

  const [giftCards, setGiftCards] = useState<GiftCard[]>(() => {
    const saved = localStorage.getItem('wd_gift_cards');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return INITIAL_GIFT_CARDS;
  });

  const [posUsers, setPosUsers] = useState<PosUser[]>(() => {
    const saved = localStorage.getItem('wd_pos_users');
    if (saved) {
      try { 
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some(u => u.username === 'joas')) {
          return parsed;
        }
      } catch {}
    }
    return INITIAL_POS_USERS;
  });

  // User requirement: "je begint bij allebei op het inlog scherm zonder bijvoorbeeld!"
  const [currentPosUser, setCurrentPosUser] = useState<PosUser | null>(null);

  const [totalExpenses, setTotalExpenses] = useState<number>(() => {
    const saved = localStorage.getItem('wd_expenses');
    return saved ? parseFloat(saved) : 0;
  });

  const [orderStopActive, setOrderStopActive] = useState<boolean>(() => {
    return localStorage.getItem('wd_order_stop') === 'true';
  });

  const [orderStopText, setOrderStopTextState] = useState<string>(() => {
    return localStorage.getItem('wd_order_stop_text') || 'Beste gast, wegens extreme drukte in onze keuken hebben we tijdelijk een bestelstop ingelast. We bereiden momenteel de lopende bestellingen voor. Excuses voor de vertraging!';
  });

  const [orderStopConfig, setOrderStopConfig] = useState<OrderStopConfig>(() => {
    const saved = localStorage.getItem('wd_order_stop_config');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return {
      showClock: true,
      showNews: true,
      theme: 'rose',
      blockPickup: true,
      icon: '🛑',
      title: 'Tijdelijk geen bestellingen'
    };
  });

  const [customBranding, setCustomBranding] = useState<CustomBrandingConfig>(() => {
    const saved = localStorage.getItem('wd_custom_branding');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {}
    }
    return {
      storeName: 'Werkdonalds',
      tagline: 'Vers Bereid • Snelle Kassa & Keuken',
      logoEmoji: '🍔',
      primaryColor: '#2563eb', // blue-600
      headerGradient: 'from-blue-600 via-blue-500 to-cyan-400',
      useCustomBranding: false,
      tvAutoStart: false,
      tvStartTime: '08:00',
      tvWidgets: {
        prep: true, ready: true, menu: true, ticker: true, deal: true, waitTime: true, stats: true
      },
      tvLayout: 'split_50',
      nosCategory: 'general',
      realRestaurantMode: false,
      realRestaurantProducts: []
    };
  });

  // Filtered products for active brand (or temporary Real Restaurant catalog when enabled)
  const brandProducts = useMemo(() => {
    if (customBranding.realRestaurantMode) {
      return Array.isArray(customBranding.realRestaurantProducts) ? customBranding.realRestaurantProducts : [];
    }
    return products.filter(p => {
      if (p.brand) {
        return p.brand === 'both' || p.brand === activeBrand;
      }
      if (activeBrand === 'koekploeg') {
        return p.id >= 200;
      }
      return p.id < 200;
    });
  }, [products, activeBrand, customBranding.realRestaurantMode, customBranding.realRestaurantProducts]);

  const [managerOverride, setManagerOverride] = useState<boolean>(false);

  const activateManagerOverride = (pin: string) => {
    if (verifyMasterPin(pin)) {
      setManagerOverride(true);
      return { success: true, message: 'Manager Override Geactiveerd!' };
    }
    return { success: false, message: 'Onjuiste Master PIN!' };
  };

  const deactivateManagerOverride = () => {
    setManagerOverride(false);
  };

  const authorizeCashStaffUser = useCallback((user: PosUser | null): boolean => {
    if (!user) return false;
    if (user.is_banned || user.is_suspended || user.is_terminal_locked) return false;
    const uname = String(user.username || '').toLowerCase();
    if (!uname || uname === 'bestel_kassa' || uname === 'klant' || uname === 'rpi') return false;
    if (user.is_admin || uname === 'joas') return true;
    return Array.isArray(user.perms) && user.perms.includes('cash_pay');
  }, []);

  // Periodically prune stale activeSessions (>180s old matching 90s heartbeat)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setActiveSessions((prev) => {
        const filtered = prev.filter((s) => {
          const t = new Date(s.last_seen).getTime();
          return Number.isFinite(t) && (now - t) < 180000;
        });
        return filtered.length === prev.length ? prev : filtered;
      });
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const isCashStaffAvailable = React.useMemo(() => {
    if (managerOverride) return true;
    if (
      authorizeCashStaffUser(currentPosUser) &&
      posScreen !== 'afhaal' &&
      posScreen !== 'volgscherm' &&
      posScreen !== 'loyalty_terminal'
    ) {
      return true;
    }
    const now = Date.now();
    return activeSessions.some((s) => {
      const t = new Date(s.last_seen).getTime();
      if (!Number.isFinite(t) || (now - t) >= 180000) return false;
      if (s.pos_screen === 'afhaal' || s.pos_screen === 'volgscherm' || s.pos_screen === 'loyalty_terminal') {
        return false;
      }
      const match = String(s.user_name || '').match(/\(@([^)]+)\)\s*$/);
      if (!match) return false;
      const uname = match[1].trim().toLowerCase();
      const matchedUser = posUsers.find((u) => u.username.toLowerCase() === uname) || null;
      return authorizeCashStaffUser(matchedUser);
    });
  }, [managerOverride, authorizeCashStaffUser, currentPosUser, posScreen, activeSessions, posUsers]);

  const isBellStaffAvailable = React.useMemo(() => {
    if (managerOverride) return true;
    if (
      authorizeCashStaffUser(currentPosUser) &&
      posScreen !== 'afhaal' &&
      posScreen !== 'keuken' &&
      posScreen !== 'volgscherm' &&
      posScreen !== 'loyalty_terminal'
    ) {
      return true;
    }
    const now = Date.now();
    return activeSessions.some((s) => {
      const t = new Date(s.last_seen).getTime();
      if (!Number.isFinite(t) || (now - t) >= 180000) return false;
      if (
        s.pos_screen === 'afhaal' ||
        s.pos_screen === 'keuken' ||
        s.pos_screen === 'volgscherm' ||
        s.pos_screen === 'loyalty_terminal'
      ) {
        return false;
      }
      const match = String(s.user_name || '').match(/\(@([^)]+)\)\s*$/);
      if (!match) return false;
      const uname = match[1].trim().toLowerCase();
      const matchedUser = posUsers.find((u) => u.username.toLowerCase() === uname) || null;
      return authorizeCashStaffUser(matchedUser);
    });
  }, [managerOverride, authorizeCashStaffUser, currentPosUser, posScreen, activeSessions, posUsers]);

  const verifyCashApprovalPin = (pin: string): { valid: boolean; user?: PosUser; approverName?: string } => {
    const cleanPin = String(pin || '').trim();
    if (!cleanPin) return { valid: false };

    const matchedUser = posUsers.find(u => {
      if (!authorizeCashStaffUser(u)) return false;
      const userPass = String(u.password || '').trim();
      const userPin = String((u as any).pin_code || '').trim();
      return (userPass.length > 0 && constantTimeEqual(userPass, cleanPin)) || (userPin.length > 0 && constantTimeEqual(userPin, cleanPin));
    });

    if (matchedUser) {
      return { valid: true, user: matchedUser, approverName: matchedUser.name };
    }

    if (verifyMasterPin(cleanPin)) {
      return { valid: true, approverName: currentPosUser?.name || 'Manager (Master PIN)' };
    }

    return { valid: false };
  };

  const verifyCashApprovalPinAsync = async (pin: string): Promise<{ valid: boolean; user?: PosUser; approverName?: string }> => {
    const cleanPin = String(pin || '').trim();
    if (!cleanPin) return { valid: false };

    for (const u of posUsers) {
      if (!authorizeCashStaffUser(u)) continue;
      if (await verifyPosUserSecretAsync(u, cleanPin)) {
        return { valid: true, user: u, approverName: u.name };
      }
    }

    if (verifyMasterPin(cleanPin)) {
      return { valid: true, approverName: currentPosUser?.name || 'Manager (Master PIN)' };
    }

    return { valid: false };
  };

  const [isSystemLocked, setIsSystemLockedState] = useState<boolean>(() => {
    return localStorage.getItem('wd_system_locked') === 'true';
  });

  const [autoLockMinutes, setAutoLockMinutesState] = useState<number>(() => {
    const raw = localStorage.getItem('wd_auto_lock_minutes');
    const parsed = raw !== null ? parseInt(raw, 10) : 5;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 5;
  });

  const setAutoLockMinutes = useCallback((mins: number) => {
    const u = currentPosUserRef.current;
    const isManagerCaller = Boolean(
      u &&
      !u.is_terminal_locked &&
      u.username !== 'bestel_kassa' &&
      u.username !== 'klant' &&
      u.username !== 'rpi' &&
      (u.is_admin || u.perms?.includes('manager'))
    );
    if (!isManagerCaller) {
      showToast('Alleen managers mogen de auto-vergrendeling aanpassen.', 'error');
      return;
    }
    const clean = Math.max(0, Math.min(120, Math.floor(mins)));
    setAutoLockMinutesState(clean);
    try {
      localStorage.setItem('wd_auto_lock_minutes', String(clean));
    } catch {}
  }, []);

  const setIsSystemLocked = (locked: boolean) => {
    setIsSystemLockedState(locked);
    localStorage.setItem('wd_system_locked', String(locked));
    if (locked) {
      logAuditAction('SYSTEEM_VERGRENDELD', 'Systeem vergrendeld.');
    } else {
      logAuditAction('SYSTEEM_ONTGRENDELD', 'Systeem succesvol ontgrendeld.');
    }
  };

  // Global Receipt Printer Settings (shared for all users/terminals via Firestore pos_settings/default)
  const [receiptPrinterConfig, setReceiptPrinterConfigState] = useState<ReceiptPrinterConfig>(() => {
    try {
      const raw = localStorage.getItem('wd_receipt_printer_config');
      if (raw) {
        return normalizeReceiptPrinterConfig(JSON.parse(raw));
      }
    } catch {}
    return DEFAULT_RECEIPT_PRINTER_CONFIG;
  });
  const receiptPrinterConfigRef = useRef<ReceiptPrinterConfig>(receiptPrinterConfig);
  useEffect(() => {
    receiptPrinterConfigRef.current = receiptPrinterConfig;
  }, [receiptPrinterConfig]);

  const [printerConnectionInfo, setPrinterConnectionInfo] = useState<ThermalPrinterConnectionInfo>(() =>
    receiptPrinter.getConnectionInfo()
  );
  const [localPrinterHardware, setLocalPrinterHardware] = useState<LocalHardwareScanResult | null>(null);
  const [printerHostsRaw, setPrinterHostsRaw] = useState<Record<string, PrinterHostInfo>>({});
  const [pendingPrintApprovals, setPendingPrintApprovals] = useState<RemotePrintJob[]>([]);
  const processedPrintJobsRef = useRef<Set<string>>(new Set());
  const localPrintTimestampsRef = useRef<number[]>([]);

  const printerHosts = useMemo(() => {
    const now = Date.now();
    return Object.values(printerHostsRaw)
      .filter((h): h is PrinterHostInfo => {
        const item = h as Partial<PrinterHostInfo> | null | undefined;
        if (!item || typeof item !== 'object' || !item.deviceId || !item.lastSeen) return false;
        const t = new Date(item.lastSeen).getTime();
        return Number.isFinite(t) && (now - t) < 180_000;
      })
      .sort((a, b) => {
        if (a.connected !== b.connected) return Number(b.connected) - Number(a.connected);
        if (a.hasPairedSerial !== b.hasPairedSerial) return Number(b.hasPairedSerial) - Number(a.hasPairedSerial);
        return new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime();
      });
  }, [printerHostsRaw]);

  const activePrinterHost = useMemo(() => {
    const mode = receiptPrinterConfig.printerHostMode || 'auto';
    if (mode === 'local_only') {
      return printerHosts.find((h) => h.deviceId === deviceId && h.connected) || null;
    }
    if (mode === 'specific' && receiptPrinterConfig.preferredPrinterDeviceId) {
      const specific = printerHosts.find(
        (h) => h.deviceId === receiptPrinterConfig.preferredPrinterDeviceId && h.connected
      );
      if (specific) return specific;
    }
    const localConnected = printerHosts.find((h) => h.deviceId === deviceId && h.connected);
    if (localConnected) return localConnected;
    return printerHosts.find((h) => h.connected) || null;
  }, [printerHosts, deviceId, receiptPrinterConfig.printerHostMode, receiptPrinterConfig.preferredPrinterDeviceId]);

  const canAccountPrint = useCallback((user: PosUser | null, paymentMethod?: string) => {
    return canAccountPrintWithConfig(user, paymentMethod, receiptPrinterConfigRef.current);
  }, []);

  const canCurrentAccountPrint = useMemo(() => {
    return canAccountPrintWithConfig(currentPosUser, undefined, receiptPrinterConfig);
  }, [currentPosUser, receiptPrinterConfig]);

  const publishLocalPrinterHost = useCallback(async () => {
    if (!deviceId) return;
    try {
      const scan = await receiptPrinter.scanHardware(receiptPrinterConfigRef.current.networkBridgeUrl);
      setLocalPrinterHardware(scan);
      setPrinterConnectionInfo(receiptPrinter.getConnectionInfo());

      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      let deviceType = 'Desktop';
      if (/mobile/i.test(ua)) deviceType = 'Mobiel';
      else if (/tablet|ipad/i.test(ua)) deviceType = 'Tablet';
      if (currentPosUserRef.current?.username === 'rpi') deviceType = 'Raspberry Pi';

      const userPart = currentPosUserRef.current
        ? `${currentPosUserRef.current.name} (@${currentPosUserRef.current.username})`
        : 'Gast / Kiosk';

      const hostEntry: PrinterHostInfo = {
        deviceId,
        deviceLabel: `${deviceType} · ${currentPosUserRef.current?.name || 'Apparaat'}`,
        userName: userPart,
        posScreen,
        connected: scan.connected,
        hasPairedSerial: scan.hasPairedSerial,
        hasPairedUsb: scan.hasPairedUsb,
        supportsWebSerial: scan.supportsWebSerial,
        transport: scan.transport,
        printerName: scan.connected
          ? scan.deviceName
          : scan.hasPairedSerial
          ? `${scan.pairedSerialLabel || 'USB-Serieel'} (klaar)`
          : receiptPrinterConfigRef.current.networkHost
          ? `LAN ${receiptPrinterConfigRef.current.networkHost}:${receiptPrinterConfigRef.current.networkPort || 9100} (offline)`
          : 'Geen printer',
        lastSeen: new Date().toISOString()
      };

      setPrinterHostsRaw((prev) => ({
        ...prev,
        [deviceId]: hostEntry
      }));

      await updatePrinterHostInHub(hostEntry);
    } catch {
      // silent
    }
  }, [deviceId, posScreen]);

  const scanAndSyncPrinterHost = useCallback(async (tryAutoConnect: boolean = true) => {
    const cfg = receiptPrinterConfigRef.current;
    receiptPrinter.initSerialWatchers(
      (tryAutoConnect && cfg.autoReconnectSerial !== false) || false,
      {
        baudRate: cfg.baudRate || 9600,
        dataBits: cfg.serialDataBits || 8,
        flowControl: cfg.serialFlowControl || 'none'
      }
    );

    const tryNetFirst = cfg.connectionType === 'network';
    if (tryAutoConnect && tryNetFirst && cfg.networkHost && cfg.autoConnectNetwork !== false) {
      await receiptPrinter.autoConnectNetwork({
        host: cfg.networkHost,
        port: cfg.networkPort || 9100,
        bridgeUrl: cfg.networkBridgeUrl,
      });
    }

    if (tryAutoConnect && cfg.autoReconnectSerial !== false && !receiptPrinter.getConnectionInfo().connected) {
      await receiptPrinter.autoConnectKnownSerial({
        baudRate: cfg.baudRate || 9600,
        dataBits: cfg.serialDataBits || 8,
        flowControl: cfg.serialFlowControl || 'none'
      });
    }

    if (tryAutoConnect && cfg.networkHost && cfg.autoConnectNetwork !== false && !receiptPrinter.getConnectionInfo().connected) {
      await receiptPrinter.autoConnectNetwork({
        host: cfg.networkHost,
        port: cfg.networkPort || 9100,
        bridgeUrl: cfg.networkBridgeUrl,
      });
    }

    await publishLocalPrinterHost();
  }, [publishLocalPrinterHost]);

  // Keep local printer watcher (Network IP & USB-Serial) & Hub heartbeat alive
  useEffect(() => {
    const unsubConn = receiptPrinter.onConnectionChange((info) => {
      setPrinterConnectionInfo(info);
      publishLocalPrinterHost();
    });

    scanAndSyncPrinterHost(
      receiptPrinterConfig.autoReconnectSerial !== false ||
        receiptPrinterConfig.autoConnectNetwork !== false
    );

    const t = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      publishLocalPrinterHost();
    }, 30000);

    return () => {
      unsubConn();
      clearInterval(t);
    };
  }, [
    publishLocalPrinterHost,
    scanAndSyncPrinterHost,
    receiptPrinterConfig.autoReconnectSerial,
    receiptPrinterConfig.autoConnectNetwork,
    receiptPrinterConfig.connectionType,
    receiptPrinterConfig.networkHost,
    receiptPrinterConfig.networkPort,
    receiptPrinterConfig.networkBridgeUrl,
    receiptPrinterConfig.baudRate,
    receiptPrinterConfig.serialDataBits,
    receiptPrinterConfig.serialFlowControl
  ]);

  const isStaffPrintDevice = useCallback((): boolean => {
    const u = currentPosUserRef.current;
    return Boolean(
      managerOverride ||
        (u && u.username !== 'bestel_kassa' && u.username !== 'gast')
    );
  }, [managerOverride]);

  const recordDevicePrintTimestamp = useCallback((ts: number = Date.now()) => {
    const key = `wd_print_history_${deviceId}`;
    let arr: number[] = [];
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) arr = parsed.filter((n) => typeof n === 'number' && Number.isFinite(n));
      }
    } catch {}
    const merged = Array.from(new Set([...localPrintTimestampsRef.current, ...arr, ts]))
      .filter((t) => ts - t < 600_000)
      .slice(-40);
    localPrintTimestampsRef.current = merged;
    try {
      localStorage.setItem(key, JSON.stringify(merged));
    } catch {}
  }, [deviceId]);

  const checkPrintAntiSpam = useCallback((opts: { order?: Order; customReceipt?: CustomReceiptPayload }): string | null => {
    const cfg = receiptPrinterConfigRef.current;
    if (cfg.antiSpamEnabled === false) return null;
    if (isStaffPrintDevice()) return null;

    const now = Date.now();
    const windowMs = (cfg.antiSpamWindowSec || 120) * 1000;
    const maxPrints = cfg.antiSpamMaxPrintsPerWindow || 3;

    // 1. Check frequency from this device
    let stored: number[] = [];
    try {
      const raw = localStorage.getItem(`wd_print_history_${deviceId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) stored = parsed.filter((n) => typeof n === 'number' && Number.isFinite(n));
      }
    } catch {}
    const recent = Array.from(new Set([...localPrintTimestampsRef.current, ...stored]))
      .filter((t) => now - t < windowMs);
    localPrintTimestampsRef.current = recent;

    if (recent.length >= maxPrints) {
      return `Vaak geprint vanaf dit apparaat (${recent.length + 1}× binnen ${Math.round(windowMs / 1000)}s)`;
    }

    // 2. Check receipt length
    if (opts.order) {
      const maxOrderItems = cfg.antiSpamMaxOrderItems || 10;
      const totalQty = (opts.order.items || []).reduce((s, it) => s + (Number(it.qty) || 1), 0);
      if (totalQty >= maxOrderItems) {
        return `Extra lange bestelbon (${totalQty} items, limiet ${maxOrderItems - 1})`;
      }
    }

    if (opts.customReceipt) {
      const maxLines = cfg.antiSpamMaxCustomLines || 15;
      const maxChars = cfg.antiSpamMaxCustomChars || 500;
      const lines = Array.isArray(opts.customReceipt.lines) ? opts.customReceipt.lines : [];
      const totalChars = lines.reduce(
        (s, l) => s + String(l?.text || '').length + String(l?.rightText || '').length,
        String(opts.customReceipt.title || '').length
      );
      if (lines.length >= maxLines) {
        return `Extra lange vrije bon (${lines.length} regels, limiet ${maxLines - 1})`;
      }
      if (totalChars >= maxChars) {
        return `Extra lange bon-tekst (${totalChars} tekens, limiet ${maxChars - 1})`;
      }
    }

    return null;
  }, [deviceId, isStaffPrintDevice]);

  const approvePrintJob = useCallback(async (jobId: string): Promise<{ success: boolean; message: string }> => {
    const job = pendingPrintApprovals.find((j) => j.jobId === jobId);
    if (!job) return { success: false, message: 'Printverzoek niet meer gevonden.' };
    const approverName = currentPosUserRef.current?.name || 'Medewerker';
    const localConn = receiptPrinter.getConnectionInfo();
    const cfg = receiptPrinterConfigRef.current;

    if (localConn.connected && cfg.receiptSize !== 'a4') {
      processedPrintJobsRef.current.add(jobId);
      try {
        if (job.jobType === 'custom' || job.customReceipt) {
          if (!job.customReceipt) throw new Error('Geen bon-inhoud gevonden.');
          await receiptPrinter.printCustomReceipt(job.customReceipt, job.customReceipt.receiptSize || cfg.receiptSize, cfg);
        } else if (job.order) {
          await receiptPrinter.printOrder(job.order, cfg.receiptSize, cfg);
        } else {
          throw new Error('Printopdracht bevat geen bongegevens.');
        }
        await updateRemotePrintJobStatusInHub(jobId, {
          status: 'printed',
          approvedBy: approverName,
          approvedAt: Date.now(),
          printedByDeviceId: deviceId,
          printedAt: Date.now()
        });
        setPendingPrintApprovals((prev) => prev.filter((j) => j.jobId !== jobId));
        return { success: true, message: `Printverzoek geaccepteerd en geprint op ${localConn.deviceName}!` };
      } catch (err: any) {
        return { success: false, message: err?.message || 'Printen mislukt na goedkeuring.' };
      }
    }

    // No local printer connected: release to connected printer host
    const targetHost =
      cfg.printerHostMode === 'specific' && cfg.preferredPrinterDeviceId
        ? printerHosts.find((h) => h.deviceId === cfg.preferredPrinterDeviceId && h.connected)
        : printerHosts.find((h) => h.connected);

    await updateRemotePrintJobStatusInHub(jobId, {
      status: 'pending',
      targetDeviceId: targetHost?.deviceId || 'auto',
      approvedBy: approverName,
      approvedAt: Date.now(),
      createdAt: Date.now()
    });
    setPendingPrintApprovals((prev) => prev.filter((j) => j.jobId !== jobId));
    return {
      success: true,
      message: targetHost
        ? `Goedgekeurd! Bon wordt geprint op ${targetHost.deviceLabel}.`
        : 'Goedgekeurd! Bon wacht op een verbonden bonprinter.'
    };
  }, [deviceId, pendingPrintApprovals, printerHosts]);

  const rejectPrintJob = useCallback(async (jobId: string, reason?: string): Promise<void> => {
    const rejectorName = currentPosUserRef.current?.name || 'Medewerker';
    await updateRemotePrintJobStatusInHub(jobId, {
      status: 'rejected',
      rejectedBy: rejectorName,
      rejectedReason: reason || `Geweigerd door ${rejectorName}`
    }).catch(() => {});
    setPendingPrintApprovals((prev) => prev.filter((j) => j.jobId !== jobId));
  }, []);

  const printOrderSmart = useCallback(async (order: Order): Promise<{
    success: boolean;
    mode: 'local' | 'remote' | 'browser' | 'blocked' | 'awaiting_approval' | 'none';
    message: string;
    targetLabel?: string;
  }> => {
    const cfg = receiptPrinterConfigRef.current;
    const allowed = canAccountPrintWithConfig(currentPosUserRef.current, order.paymentMethod, cfg);
    if (!allowed) {
      return { success: false, mode: 'blocked', message: 'Printen is uitgeschakeld voor dit account.' };
    }

    const spamReason = checkPrintAntiSpam({ order });
    if (spamReason) {
      const targetHost =
        cfg.printerHostMode === 'specific' && cfg.preferredPrinterDeviceId
          ? printerHosts.find((h) => h.deviceId === cfg.preferredPrinterDeviceId && h.connected)
          : printerHosts.find((h) => h.connected);
      const job: RemotePrintJob = {
        jobId: `appr_${order.no}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        orderNo: order.no,
        order,
        targetDeviceId: targetHost?.deviceId || 'auto',
        requestedBy: currentPosUserRef.current?.name || 'Klant',
        requestedByUsername: currentPosUserRef.current?.username || 'gast',
        requestedByDeviceId: deviceId,
        isStaffRequest: false,
        createdAt: Date.now(),
        status: 'awaiting_approval',
        approvalReason: spamReason
      };
      await enqueueRemotePrintJobInHub(job);
      return {
        success: false,
        mode: 'awaiting_approval',
        message: `Anti-spam: melding verstuurd naar medewerker ter goedkeuring (${spamReason}).`
      };
    }

    const localConn = receiptPrinter.getConnectionInfo();
    const useLocalDirect =
      localConn.connected &&
      (cfg.printerHostMode !== 'specific' ||
        !cfg.preferredPrinterDeviceId ||
        cfg.preferredPrinterDeviceId === deviceId);

    if (useLocalDirect && cfg.receiptSize !== 'a4') {
      await receiptPrinter.printOrder(order, cfg.receiptSize, cfg);
      recordDevicePrintTimestamp();
      return {
        success: true,
        mode: 'local',
        message: `Bon #${order.no} geprint op dit apparaat (${localConn.deviceName})`,
        targetLabel: localConn.deviceName
      };
    }

    if (cfg.printerHostMode !== 'local_only' && cfg.receiptSize !== 'a4') {
      const targetHost =
        cfg.printerHostMode === 'specific' && cfg.preferredPrinterDeviceId
          ? printerHosts.find((h) => h.deviceId === cfg.preferredPrinterDeviceId && h.connected)
          : printerHosts.find((h) => h.connected);

      if (targetHost && targetHost.deviceId !== deviceId) {
        const job: RemotePrintJob = {
          jobId: `job_${order.no}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          orderNo: order.no,
          order,
          targetDeviceId: targetHost.deviceId,
          requestedBy: currentPosUserRef.current?.name || 'Kassa',
          requestedByUsername: currentPosUserRef.current?.username || 'gast',
          requestedByDeviceId: deviceId,
          isStaffRequest: isStaffPrintDevice(),
          createdAt: Date.now(),
          status: 'pending'
        };
        await enqueueRemotePrintJobInHub(job);
        recordDevicePrintTimestamp();
        return {
          success: true,
          mode: 'remote',
          message: `Bon #${order.no} doorgestuurd naar ${targetHost.deviceLabel} (${targetHost.printerName})`,
          targetLabel: `${targetHost.deviceLabel}`
        };
      }
    }

    return {
      success: false,
      mode: 'none',
      message: 'Geen actieve bonprinter (Netwerk/USB-Serieel) gevonden op de verbonden apparaten.'
    };
  }, [deviceId, printerHosts, checkPrintAntiSpam, recordDevicePrintTimestamp, isStaffPrintDevice]);

  const printCustomReceiptSmart = useCallback(async (payload: CustomReceiptPayload): Promise<{
    success: boolean;
    mode: 'local' | 'remote' | 'browser' | 'blocked' | 'awaiting_approval' | 'none';
    message: string;
    targetLabel?: string;
  }> => {
    const cfg = receiptPrinterConfigRef.current;
    const effectiveSize = payload.receiptSize || cfg.receiptSize || '80mm';

    const spamReason = checkPrintAntiSpam({ customReceipt: payload });
    if (spamReason) {
      const targetHost =
        cfg.printerHostMode === 'specific' && cfg.preferredPrinterDeviceId
          ? printerHosts.find((h) => h.deviceId === cfg.preferredPrinterDeviceId && h.connected)
          : printerHosts.find((h) => h.connected);
      const job: RemotePrintJob = {
        jobId: `appr_custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        jobType: 'custom',
        orderNo: 0,
        customReceipt: payload,
        targetDeviceId: targetHost?.deviceId || 'auto',
        requestedBy: currentPosUserRef.current?.name || 'Klant',
        requestedByUsername: currentPosUserRef.current?.username || 'gast',
        requestedByDeviceId: deviceId,
        isStaffRequest: false,
        createdAt: Date.now(),
        status: 'awaiting_approval',
        approvalReason: spamReason
      };
      await enqueueRemotePrintJobInHub(job);
      return {
        success: false,
        mode: 'awaiting_approval',
        message: `Anti-spam: melding verstuurd naar medewerker ter goedkeuring (${spamReason}).`
      };
    }

    const localConn = receiptPrinter.getConnectionInfo();
    const useLocalDirect =
      localConn.connected &&
      (cfg.printerHostMode !== 'specific' ||
        !cfg.preferredPrinterDeviceId ||
        cfg.preferredPrinterDeviceId === deviceId);

    if (useLocalDirect && effectiveSize !== 'a4') {
      await receiptPrinter.printCustomReceipt(payload, effectiveSize, cfg);
      recordDevicePrintTimestamp();
      const label = payload.title?.trim() || 'Custom bon';
      return {
        success: true,
        mode: 'local',
        message: `"${label}" geprint op dit apparaat (${localConn.deviceName})`,
        targetLabel: localConn.deviceName
      };
    }

    if (cfg.printerHostMode !== 'local_only' && effectiveSize !== 'a4') {
      const targetHost =
        cfg.printerHostMode === 'specific' && cfg.preferredPrinterDeviceId
          ? printerHosts.find((h) => h.deviceId === cfg.preferredPrinterDeviceId && h.connected)
          : printerHosts.find((h) => h.connected);

      if (targetHost && targetHost.deviceId !== deviceId) {
        const job: RemotePrintJob = {
          jobId: `custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          jobType: 'custom',
          orderNo: 0,
          customReceipt: payload,
          targetDeviceId: targetHost.deviceId,
          requestedBy: currentPosUserRef.current?.name || 'Medewerker',
          requestedByUsername: currentPosUserRef.current?.username || 'gast',
          requestedByDeviceId: deviceId,
          isStaffRequest: isStaffPrintDevice(),
          createdAt: Date.now(),
          status: 'pending'
        };
        await enqueueRemotePrintJobInHub(job);
        recordDevicePrintTimestamp();
        const label = payload.title?.trim() || 'Custom bon';
        return {
          success: true,
          mode: 'remote',
          message: `"${label}" doorgestuurd naar ${targetHost.deviceLabel} (${targetHost.printerName})`,
          targetLabel: `${targetHost.deviceLabel}`
        };
      }
    }

    return {
      success: false,
      mode: 'none',
      message:
        effectiveSize === 'a4'
          ? 'A4 formaat wordt via Browser / PDF Print afgedrukt.'
          : 'Geen actieve bonprinter (Netwerk/USB-Serieel) gevonden op de verbonden apparaten.'
    };
  }, [deviceId, printerHosts, checkPrintAntiSpam, recordDevicePrintTimestamp, isStaffPrintDevice]);

  const printGiftCardReceipt = useCallback(async (
    card: Pick<GiftCard, 'code' | 'current_balance'> & {
      initial_balance?: number;
      recipient_name?: string;
      sender_name?: string;
      message?: string;
      notes?: string;
    },
    options?: { openPreviewOnFallback?: boolean }
  ): Promise<{
    success: boolean;
    mode: 'local' | 'remote' | 'browser' | 'blocked' | 'awaiting_approval' | 'none';
    message: string;
    targetLabel?: string;
  }> => {
    const openPreview = options?.openPreviewOnFallback !== false;
    const cfg = receiptPrinterConfigRef.current;
    const payload = buildGiftCardReceiptPayload(card, cfg.receiptSize || '80mm');
    try {
      const res = await printCustomReceiptSmart(payload);
      if (res.success) {
        showToast(`🎁 Cadeaubon ${card.code} geprint (${res.targetLabel || 'bonprinter'})`, 'success');
        return res;
      }
      if (!openPreview) {
        return res;
      }
    } catch (err: any) {
      if (openPreview) {
        showToast(err?.message || 'Direct printen mislukt — bonvoorbeeld geopend.', 'warning');
      } else {
        return {
          success: false,
          mode: 'none',
          message: err?.message || `Cadeaubon ${card.code} printen mislukt.`
        };
      }
    }
    setActiveReceiptOrder(null);
    setActiveCustomReceipt(payload);
    return {
      success: true,
      mode: 'browser',
      message: `Cadeaubon ${card.code} geopend voor bonprinter / browser print.`
    };
  }, [printCustomReceiptSmart]);

  const updateReceiptPrinterConfig = useCallback(async (next: ReceiptPrinterConfig): Promise<{ success: boolean; message: string }> => {
    const actorUsername = currentPosUserRef.current?.username?.trim().toLowerCase() || '';
    if (actorUsername !== 'joas') {
      return { success: false, message: 'Alleen Joas kan de bonprinter instellingen aanpassen.' };
    }

    const normalized: ReceiptPrinterConfig = {
      ...normalizeReceiptPrinterConfig(next),
      updatedAt: new Date().toISOString()
    };
    receiptPrinterConfigRef.current = normalized;
    cloudSnapshotsRef.current.receiptPrinter = JSON.stringify(normalized);
    setReceiptPrinterConfigState(normalized);
    setSavedReceiptSize(normalized.receiptSize);
    try {
      localStorage.setItem('wd_receipt_printer_config', JSON.stringify(normalized));
    } catch {}

    if (shouldBlockTableWrite('Globale bonprinter instellingen bijwerken')) {
      return { success: false, message: 'Tabellen zijn vergrendeld (freeze modus).' };
    }

    try {
      await savePosSettingsToFirestore({ receipt_printer_config: normalized });
      logAuditAction(
        'BONPRINTER_INSTELLINGEN_GEWIJZIGD',
        `Bonprinter instellingen opgeslagen (${normalized.receiptSize}, stijl: ${normalized.receiptStyle}, host: ${normalized.printerHostMode}).`
      );
      return { success: true, message: 'Bonprinter instellingen opgeslagen!' };
    } catch (err: any) {
      console.error('Firestore updateReceiptPrinterConfig error:', err);
      const errMsg = err?.message || 'Opslaan in Firebase mislukt.';
      return { success: false, message: `Lokaal opgeslagen, maar Firebase sync mislukte: ${errMsg}` };
    }
  }, []);

  // Offline Queue State & Handlers
  const [offlineQueueItems, setOfflineQueueItems] = useState<OfflineMutationItem[]>(() => getOfflineQueue());
  const [isFlushingOfflineQueue, setIsFlushingOfflineQueue] = useState<boolean>(false);
  const offlineQueueCount = offlineQueueItems.length;

  const flushOfflineQueueNow = useCallback(async () => {
    setIsFlushingOfflineQueue(true);
    try {
      const res = await flushOfflineQueue();
      setOfflineQueueItems(getOfflineQueue());
      if (res.flushed > 0) {
        showToast(
          `☁️ ${res.flushed} offline wachtrij-item(s) gesynchroniseerd met Firebase!`,
          'success'
        );
      }
      return res;
    } finally {
      setIsFlushingOfflineQueue(false);
    }
  }, []);

  useEffect(() => {
    const syncLocalQueue = () => setOfflineQueueItems(getOfflineQueue());
    const handleOnline = () => {
      setIsOnline(true);
      flushOfflineQueueNow().catch(() => {});
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('offline');
    };
    window.addEventListener(OFFLINE_QUEUE_EVENT, syncLocalQueue);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, syncLocalQueue);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushOfflineQueueNow]);

  const [pickupClosed, setPickupClosed] = useState<boolean>(() => {
    return localStorage.getItem('wd_pickup_closed') === 'true';
  });

  const [appliedDiscount, setAppliedDiscount] = useState<{ type: string; val: number; code?: string; label: string }>({
    type: 'none',
    val: 0,
    label: 'Geen'
  });

  const [activeCustomerPreview, setActiveCustomerPreview] = useState<CustomerDisplayProductPreview | null>(null);
  const [activeCustomerPayment, setActiveCustomerPayment] = useState<CustomerDisplayPaymentState | null>(null);
  const lastCustomerDisplaySnapshotRef = useRef<Record<string, any> | null>(null);
  const lastCustomerDisplayCloudSigRef = useRef<string>('');
  const customerDisplayCloudTimerRef = useRef<number | null>(null);

  // Broadcast live cart, option groups & payment state for paired Kassa Klanten Scherm (local 0ms + cross-device Firestore)
  const publishCustomerDisplaySnapshot = useCallback((lastPaidOrder?: { no: number; total: number; ts: number } | null) => {
    if (typeof window === 'undefined') return;
    if (posScreen === 'kassa_klanten_scherm') return;
    const activeTermId = deviceId;
    const pairCode = myPairingCode.slice(-4);
    const activePreview =
      activeCustomerPreview && Date.now() - activeCustomerPreview.ts < 120000
        ? activeCustomerPreview
        : null;
    const activePayment =
      activeCustomerPayment && activeCustomerPayment.active && Date.now() - activeCustomerPayment.ts < 300000
        ? activeCustomerPayment
        : null;
    const snapshot = {
      terminalId: activeTermId,
      deviceId,
      terminalName: currentPosUserRef.current?.name || currentPosUserRef.current?.username || 'Kassa',
      pairCode,
      cart,
      orderNo,
      appliedDiscount,
      activePreview,
      activePayment,
      ...(lastPaidOrder ? { lastPaidOrder } : {}),
      ts: Date.now()
    };
    lastCustomerDisplaySnapshotRef.current = snapshot;
    try {
      localStorage.setItem(`wd_cdisplay_state_${activeTermId}`, JSON.stringify(snapshot));
      localStorage.setItem('wd_cdisplay_latest', JSON.stringify(snapshot));
      if ('BroadcastChannel' in window) {
        const ch = new BroadcastChannel('wd_customer_display_sync');
        ch.postMessage(snapshot);
        ch.close();
      }
    } catch {}

    // Cross-device cloud sync (only when staff is active on POS, not customer browsing)
    const user = currentPosUserRef.current;
    const uname = String(user?.username || '').trim().toLowerCase();
    const isStaffActive = Boolean(
      user &&
      uname !== 'bestel_kassa' &&
      uname !== 'klant' &&
      uname !== 'rpi' &&
      !user.is_terminal_locked
    );
    if (!isStaffActive || (appMode !== 'pos' && appMode !== 'split') || firestoreQuotaBlocked) return;

    const cloudSig = JSON.stringify({
      cart,
      orderNo,
      appliedDiscount,
      activePreview: activePreview
        ? {
            productId: activePreview.productId,
            name: activePreview.name,
            qty: activePreview.qty,
            unitPrice: activePreview.unitPrice,
            options: activePreview.options,
            groups: activePreview.groups
          }
        : null,
      activePayment: activePayment
        ? {
            active: activePayment.active,
            orderNo: activePayment.orderNo,
            subtotal: activePayment.subtotal,
            discount: activePayment.discount,
            total: activePayment.total,
            orderType: activePayment.orderType,
            identifier: activePayment.identifier,
            paymentMethod: activePayment.paymentMethod,
            werkpayMode: activePayment.werkpayMode,
            wpUsername: activePayment.wpUsername,
            giftCardCode: activePayment.giftCardCode,
            isProcessing: activePayment.isProcessing,
            loyalty: activePayment.loyalty || null
          }
        : null,
      lastPaidOrder: lastPaidOrder || null
    });
    if (!lastPaidOrder && cloudSig === lastCustomerDisplayCloudSigRef.current) return;

    const pushToCloud = () => {
      lastCustomerDisplayCloudSigRef.current = cloudSig;
      updateCustomerDisplayInSession({
        deviceId: activeTermId,
        userName: user?.name || user?.username || 'Kassa',
        pairingCode: myPairingCode,
        posScreen,
        snapshot
      }).catch(() => {});
    };

    if (customerDisplayCloudTimerRef.current) {
      window.clearTimeout(customerDisplayCloudTimerRef.current);
      customerDisplayCloudTimerRef.current = null;
    }

    if (lastPaidOrder) {
      pushToCloud();
    } else {
      customerDisplayCloudTimerRef.current = window.setTimeout(pushToCloud, 650);
    }
  }, [cart, orderNo, appliedDiscount, activeCustomerPreview, activeCustomerPayment, deviceId, myPairingCode, posScreen, appMode, firestoreQuotaBlocked]);

  useEffect(() => {
    publishCustomerDisplaySnapshot();
  }, [publishCustomerDisplaySnapshot]);

  useEffect(() => {
    return () => {
      if (customerDisplayCloudTimerRef.current) {
        window.clearTimeout(customerDisplayCloudTimerRef.current);
      }
    };
  }, []);

  // Cash Payment Requests State (Cross-terminal sync)
  const [cashRequests, setCashRequests] = useState<CashPaymentRequest[]>(() => {
    const saved = localStorage.getItem('wd_cash_requests');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return [];
  });

  // WerkPay State (restores any missing seed accounts unless explicitly deleted)
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() => {
    let localParsed: BankAccount[] = [];
    const saved = localStorage.getItem('wd_bank_accounts');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) localParsed = parsed;
      } catch {}
    }
    let deletedSet = new Set<string>();
    try {
      const delRaw = localStorage.getItem('wd_deleted_bank_usernames');
      if (delRaw) {
        const arr = JSON.parse(delRaw);
        if (Array.isArray(arr)) deletedSet = new Set(arr.map((x: any) => String(x || '').trim().toLowerCase()));
      }
    } catch {}
    if (localParsed.length === 0) return INITIAL_BANK_ACCOUNTS;
    const { merged } = mergeBankAccountsList({
      local: localParsed,
      remote: [],
      initial: INITIAL_BANK_ACCOUNTS,
      knownCloudKeys: new Set(),
      deletedKeys: deletedSet
    });
    return merged;
  });

  // User requirement: "je begint bij allebei op het inlog scherm zonder bijvoorbeeld!"
  const [currentBankAccount, setCurrentBankAccount] = useState<BankAccount | null>(null);

  const [bankTransactions, setBankTransactions] = useState<BankTransaction[]>(() => {
    const saved = localStorage.getItem('wd_bank_txs');
    if (saved) {
      try { return JSON.parse(saved); } catch {}
    }
    return [
      { id: 1, from_account: 'klant01', to_account: 'Werkdonalds Kassa', amount: 14.50, label: 'Werkdonalds Bestelling #1000', when: 'Vandaag 12:30', timestamp: Date.now() - 3600000 },
      { id: 2, from_account: 'joas', to_account: 'emma', amount: 25.00, label: 'Overboeking naar emma', when: 'Gisteren', timestamp: Date.now() - 86400000 }
    ];
  });

  const [activeReceiptOrder, setActiveReceiptOrder] = useState<Order | null>(null);
  const [activeCustomReceipt, setActiveCustomReceipt] = useState<CustomReceiptPayload | null>(null);
  const [trackedOrderNo, setTrackedOrderNoInternal] = useState<number | null>(initialLaunch.trackedOrderNo);

  const setTrackedOrderNo = useCallback((orderNo: number | null) => {
    setTrackedOrderNoInternal(orderNo);
    if (orderNo !== null) {
      setAppMode('pos');
      setPosScreen('volgscherm');
    }
  }, []);

  // Track order numbers placed in this session or browser
  const [myOrderNumbers, setMyOrderNumbers] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem('wd_my_order_numbers');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const addMyOrderNumber = useCallback((num: number) => {
    setMyOrderNumbers(prev => {
      if (prev.includes(num)) return prev;
      const updated = [num, ...prev];
      try {
        localStorage.setItem('wd_my_order_numbers', JSON.stringify(updated));
      } catch {
        // ignore storage errors
      }
      return updated;
    });
  }, []);

  // Sync to local storage
  useEffect(() => {
    localStorage.setItem('wd_products', JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem('wd_orders', JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    localStorage.setItem('wd_order_no', String(orderNo));
  }, [orderNo]);

  useEffect(() => {
    localStorage.setItem('wd_inventory', JSON.stringify(inventory));
  }, [inventory]);

  useEffect(() => {
    localStorage.setItem('wd_coupons', JSON.stringify(coupons));
  }, [coupons]);

  useEffect(() => {
    localStorage.setItem('wd_gift_cards', JSON.stringify(giftCards));
  }, [giftCards]);

  useEffect(() => {
    localStorage.setItem('wd_pos_users', JSON.stringify(posUsers));
  }, [posUsers]);

  useEffect(() => {
    localStorage.setItem('wd_expenses', String(totalExpenses));
  }, [totalExpenses]);

  useEffect(() => {
    localStorage.setItem('wd_order_stop', String(orderStopActive));
  }, [orderStopActive]);

  useEffect(() => {
    localStorage.setItem('wd_order_stop_text', orderStopText);
  }, [orderStopText]);

  useEffect(() => {
    localStorage.setItem('wd_custom_branding', JSON.stringify(customBranding));
  }, [customBranding]);

  useEffect(() => {
    localStorage.setItem('wd_pickup_closed', String(pickupClosed));
  }, [pickupClosed]);

  useEffect(() => {
    localStorage.setItem('wd_bank_accounts', JSON.stringify(bankAccounts));
  }, [bankAccounts]);

  useEffect(() => {
    localStorage.setItem('wd_bank_txs', JSON.stringify(bankTransactions));
  }, [bankTransactions]);

  useEffect(() => {
    if (currentPosUser) {
      sessionStorage.setItem('wd_pos_user', JSON.stringify(currentPosUser));
    } else {
      sessionStorage.removeItem('wd_pos_user');
    }
  }, [currentPosUser]);

  useEffect(() => {
    if (currentBankAccount) {
      sessionStorage.setItem('wd_bank_current', JSON.stringify(currentBankAccount));
    } else {
      sessionStorage.removeItem('wd_bank_current');
    }
  }, [currentBankAccount]);

  // Initialize Firebase Cloud Firestore connection status
  useEffect(() => {
    let active = true;
    testFirestoreConnection()
      .then((res) => {
        if (!active) return;
        if (res.success) {
          setIsOnline(true);
          setIsRealtimeActive(true);
          setSyncStatus('synced');
          setConnectionText('🟢 Firebase Cloud Firestore Live');
        } else {
          setIsOnline(false);
          setSyncStatus('offline');
          setConnectionText('Offline / Lokale Cache');
        }
      })
      .catch(() => {
        if (!active) return;
        setIsOnline(false);
        setSyncStatus('offline');
        setConnectionText('Offline / Lokale Cache');
      });
    return () => {
      active = false;
    };
  }, []);

// Helper to convert DB cash_request row to CashPaymentRequest
const formatDbCashRequest = (row: any): CashPaymentRequest => {
  return {
    id: String(row.id || row.req_id || ''),
    orderNo: Number(row.orderNo ?? row.order_no ?? 0),
    orderType: (row.orderType || row.order_type || 'takeaway') as CashPaymentRequest['orderType'],
    identifier: String(row.identifier || row.cashier || ''),
    total: Number(row.total ?? row.amount ?? 0),
    status: (row.status || 'pending') as CashPaymentRequest['status'],
    requestedAt:
      typeof row.requestedAt === 'number'
        ? row.requestedAt
        : row.created_at
        ? new Date(row.created_at).getTime()
        : Date.now(),
    approvedBy: row.approvedBy || row.approved_by || undefined,
    approvedByUsername: row.approvedByUsername || undefined,
    approvedAt: typeof row.approvedAt === 'number' ? row.approvedAt : undefined,
    consumedAt: typeof row.consumedAt === 'number' ? row.consumedAt : undefined,
    received: row.received !== null && row.received !== undefined ? Number(row.received) : undefined,
    change: row.change !== null && row.change !== undefined ? Number(row.change) : undefined,
    rejectedReason: row.rejectedReason || row.rejected_reason || undefined
  };
};

  const currentPosUserRef = useRef(currentPosUser);
  currentPosUserRef.current = currentPosUser;
  const currentBankAccountRef = useRef(currentBankAccount);
  currentBankAccountRef.current = currentBankAccount;
  const customBrandingRef = useRef(customBranding);
  customBrandingRef.current = customBranding;
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const productsRef = useRef(products);
  productsRef.current = products;
  const inventoryRef = useRef(inventory);
  inventoryRef.current = inventory;
  const totalExpensesRef = useRef(totalExpenses);
  totalExpensesRef.current = totalExpenses;
  const totalExpensesUpdatedAtRef = useRef<number>((() => {
    try {
      const v = Number(localStorage.getItem('wd_expenses_updated_at') || 0);
      return Number.isFinite(v) ? v : 0;
    } catch {
      return 0;
    }
  })());
  const orderStopActiveRef = useRef(orderStopActive);
  orderStopActiveRef.current = orderStopActive;
  const orderStopTextRef = useRef(orderStopText);
  orderStopTextRef.current = orderStopText;
  const pickupClosedRef = useRef(pickupClosed);
  pickupClosedRef.current = pickupClosed;
  const bankAccountsRef = useRef(bankAccounts);
  bankAccountsRef.current = bankAccounts;
  const posUsersRef = useRef(posUsers);
  posUsersRef.current = posUsers;
  const couponsRef = useRef(coupons);
  couponsRef.current = coupons;
  const giftCardsRef = useRef(giftCards);
  giftCardsRef.current = giftCards;
  const tablesFrozenRef = useRef(tablesFrozen);
  tablesFrozenRef.current = tablesFrozen;
  const lastHandledAudioTsRef = useRef<number>(Date.now());

  const loadStringSet = (storageKey: string): Set<string> => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(parsed.map((x: any) => String(x || '').trim().toLowerCase()).filter(Boolean));
        }
      }
    } catch {}
    return new Set();
  };

  const cloudKnownBankKeysRef = useRef<Set<string>>(loadStringSet('wd_cloud_known_banks'));
  const deletedBankKeysRef = useRef<Set<string>>(loadStringSet('wd_deleted_bank_usernames'));
  const pendingBankWritesRef = useRef<Map<string, PendingBankWrite>>(new Map());
  const cloudKnownPosKeysRef = useRef<Set<string>>(loadStringSet('wd_cloud_known_pos_users'));
  const deletedPosKeysRef = useRef<Set<string>>(loadStringSet('wd_deleted_pos_usernames'));
  const cloudKnownCouponIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_cloud_known_coupons'));
  const deletedCouponIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_deleted_coupon_ids'));
  const cloudKnownGiftCardIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_cloud_known_gift_cards'));
  const deletedGiftCardIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_deleted_gift_card_ids'));
  const cloudKnownInventoryIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_cloud_known_inventory'));
  const deletedInventoryIdsRef = useRef<Set<number>>(loadNumberSetInit('wd_deleted_inventory_ids'));

  const cloudSnapshotsRef = useRef<{
    bank: string;
    users: string;
    products: string;
    inventory: string;
    coupons: string;
    giftCards: string;
    cashReqs: string;
    loyalty: string;
    sessions: string;
    blocked: string;
    news: string;
    receiptPrinter: string;
  }>({
    bank: '',
    users: '',
    products: '',
    inventory: '',
    coupons: '',
    giftCards: '',
    cashReqs: '',
    loyalty: '',
    sessions: '',
    blocked: '',
    news: '',
    receiptPrinter: '',
    portoChannels: '',
    portoEmergency: ''
  });

  // Apply parsed settings snapshot helper (reused by fetchCloudData and pos_settings subscription)
  const applyRemoteSettings = useCallback((dbSettings: Record<string, any> | null) => {
    if (!dbSettings) return;
    if (dbSettings.order_stop_active !== undefined) {
      const remoteOrderStop = Boolean(dbSettings.order_stop_active);
      orderStopActiveRef.current = remoteOrderStop;
      setOrderStopActive(remoteOrderStop);
      localStorage.setItem('wd_order_stop', String(remoteOrderStop));
    }
    if (dbSettings.pickup_closed !== undefined) {
      const remotePickupClosed = Boolean(dbSettings.pickup_closed);
      pickupClosedRef.current = remotePickupClosed;
      setPickupClosed(remotePickupClosed);
      localStorage.setItem('wd_pickup_closed', String(remotePickupClosed));
    }

    if (typeof dbSettings.total_expenses === 'number' && Number.isFinite(dbSettings.total_expenses)) {
      const remoteExpTs = Number(dbSettings.total_expenses_updated_at || 0);
      const localExpTs = totalExpensesUpdatedAtRef.current;
      if (remoteExpTs >= localExpTs || (remoteExpTs === 0 && totalExpensesRef.current === 0)) {
        const nextExp = Math.max(0, Math.round(dbSettings.total_expenses * 100) / 100);
        totalExpensesRef.current = nextExp;
        if (remoteExpTs > 0) {
          totalExpensesUpdatedAtRef.current = remoteExpTs;
          try {
            localStorage.setItem('wd_expenses_updated_at', String(remoteExpTs));
          } catch {}
        }
        setTotalExpenses(nextExp);
        try {
          localStorage.setItem('wd_expenses', String(nextExp));
        } catch {}
      }
    }

    if (dbSettings.order_stop_text) {
      setOrderStopTextState(dbSettings.order_stop_text);
      localStorage.setItem('wd_order_stop_text', dbSettings.order_stop_text);
    } else if (dbSettings.news_config && typeof dbSettings.news_config === 'object' && dbSettings.news_config.orderStopText) {
      setOrderStopTextState(dbSettings.news_config.orderStopText);
      localStorage.setItem('wd_order_stop_text', dbSettings.news_config.orderStopText);
    }

    if (dbSettings.order_stop_config && typeof dbSettings.order_stop_config === 'object') {
      setOrderStopConfig(dbSettings.order_stop_config);
      localStorage.setItem('wd_order_stop_config', JSON.stringify(dbSettings.order_stop_config));
    }

    const brandingObj = dbSettings.branding_config || dbSettings.custom_branding;
    if (brandingObj && typeof brandingObj === 'object') {
      setCustomBranding(brandingObj);
      localStorage.setItem('wd_custom_branding', JSON.stringify(brandingObj));
      if (Array.isArray((brandingObj as any).loyaltyRewards)) {
        applyCloudLoyaltyRewards((brandingObj as any).loyaltyRewards);
      }
    }

    if (dbSettings.master_pin_rev !== MASTER_PIN_TARGET_REV) {
      setMasterPinState('8008');
      try {
        localStorage.setItem('wd_master_pin', '8008');
        localStorage.setItem('wd_master_pin_rev', MASTER_PIN_TARGET_REV);
      } catch {}
      if (!masterPinMigratedRef.current) {
        masterPinMigratedRef.current = true;
        savePosSettingsToFirestore({
          master_security_pin: '8008',
          master_pin: '8008',
          master_pin_rev: MASTER_PIN_TARGET_REV
        }).catch(() => {
          masterPinMigratedRef.current = false;
        });
      }
    } else {
      const pinValRaw = dbSettings.master_security_pin || dbSettings.master_pin;
      if (pinValRaw) {
        const pinVal = String(pinValRaw).trim();
        if (pinVal) {
          setMasterPinState(pinVal);
          try {
            localStorage.setItem('wd_master_pin', pinVal);
            localStorage.setItem('wd_master_pin_rev', MASTER_PIN_TARGET_REV);
          } catch {}
        }
      }
    }

    if (dbSettings.tables_frozen !== undefined) {
      const isFrz = Boolean(dbSettings.tables_frozen);
      if (isFrz !== tablesFrozenRef.current) {
        setTablesFrozenState(isFrz);
        localStorage.setItem('wd_tables_frozen', String(isFrz));
      }
    } else if (dbSettings.news_config && typeof dbSettings.news_config === 'object' && dbSettings.news_config.tables_frozen !== undefined) {
      const isFrz = Boolean(dbSettings.news_config.tables_frozen);
      if (isFrz !== tablesFrozenRef.current) {
        setTablesFrozenState(isFrz);
        localStorage.setItem('wd_tables_frozen', String(isFrz));
      }
    }

    if (dbSettings.news_config && typeof dbSettings.news_config === 'object') {
      const remoteNewsCfg = dbSettings.news_config;
      const currentNewsCfgRaw = localStorage.getItem('wd_pickup_news_config_v2');
      let currentNewsCfg: any = null;
      try { if (currentNewsCfgRaw) currentNewsCfg = JSON.parse(currentNewsCfgRaw); } catch {}
      const remoteNewsStr = JSON.stringify(remoteNewsCfg);
      if (
        remoteNewsStr !== cloudSnapshotsRef.current.news &&
        (!currentNewsCfg || !currentNewsCfg.lastUpdated || (remoteNewsCfg.lastUpdated && remoteNewsCfg.lastUpdated >= currentNewsCfg.lastUpdated))
      ) {
        cloudSnapshotsRef.current.news = remoteNewsStr;
        localStorage.setItem('wd_pickup_news_config_v2', remoteNewsStr);
        window.dispatchEvent(new Event('wd_news_config_updated'));
      }
    }

    if (dbSettings.custom_news_items && Array.isArray(dbSettings.custom_news_items)) {
      const itemsStr = JSON.stringify(dbSettings.custom_news_items);
      if (localStorage.getItem('wd_pickup_custom_items_v2') !== itemsStr) {
        localStorage.setItem('wd_pickup_custom_items_v2', itemsStr);
        window.dispatchEvent(new Event('wd_news_config_updated'));
      }
    }

    if (dbSettings.blocked_devices && Array.isArray(dbSettings.blocked_devices)) {
      const blockedSnap = JSON.stringify(dbSettings.blocked_devices);
      if (blockedSnap !== cloudSnapshotsRef.current.blocked) {
        cloudSnapshotsRef.current.blocked = blockedSnap;
        setBlockedDevices(dbSettings.blocked_devices);
        localStorage.setItem('wd_blocked_devices', blockedSnap);
      }
    }

    if (dbSettings.receipt_printer_config && typeof dbSettings.receipt_printer_config === 'object') {
      const normalizedPrinterCfg = normalizeReceiptPrinterConfig(dbSettings.receipt_printer_config);
      const printerSnap = JSON.stringify(normalizedPrinterCfg);
      if (printerSnap !== cloudSnapshotsRef.current.receiptPrinter) {
        cloudSnapshotsRef.current.receiptPrinter = printerSnap;
        setReceiptPrinterConfigState(normalizedPrinterCfg);
        setSavedReceiptSize(normalizedPrinterCfg.receiptSize);
        try {
          localStorage.setItem('wd_receipt_printer_config', printerSnap);
        } catch {}
      }
    }

    if (dbSettings.porto_channels && Array.isArray(dbSettings.porto_channels)) {
      const normalizedChannels = normalizePortoChannelsList(dbSettings.porto_channels);
      const chanSnap = JSON.stringify(normalizedChannels);
      if (chanSnap !== cloudSnapshotsRef.current.portoChannels) {
        cloudSnapshotsRef.current.portoChannels = chanSnap;
        setPortoChannels(normalizedChannels);
        try {
          localStorage.setItem('wd_porto_channels', chanSnap);
        } catch {}
      }
    }

    if ('porto_emergency_alert' in dbSettings) {
      const remoteAlert = dbSettings.porto_emergency_alert;
      const isValidAlert = Boolean(
        remoteAlert &&
        typeof remoteAlert === 'object' &&
        typeof remoteAlert.text === 'string' &&
        remoteAlert.text.trim() &&
        Date.now() - Number(remoteAlert.ts || 0) < 180000
      );
      const normalizedAlert: PortoEmergencyAlert | null = isValidAlert
        ? {
            id: String(remoteAlert.id || `em_${remoteAlert.ts || Date.now()}`),
            text: String(remoteAlert.text).trim().slice(0, 500),
            senderName: String(remoteAlert.senderName || 'Team'),
            senderRole: String(remoteAlert.senderRole || 'Medewerker'),
            ts: Number(remoteAlert.ts || Date.now())
          }
        : null;
      const emSnap = JSON.stringify(normalizedAlert);
      if (emSnap !== cloudSnapshotsRef.current.portoEmergency) {
        cloudSnapshotsRef.current.portoEmergency = emSnap;
        setPortoEmergencyAlert(normalizedAlert);
        try {
          if (normalizedAlert) {
            localStorage.setItem('wd_porto_emergency_alert', emSnap);
          } else {
            localStorage.removeItem('wd_porto_emergency_alert');
          }
        } catch {}
      }
    }
  }, []);

  // Unified Firebase Cloud Firestore fetch
  const fetchCloudData = useCallback(async (isBackground = false) => {
    if (isBackground && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    if (!isBackground) {
      setSyncStatus('syncing');
    }

    const activePosUser = currentPosUserRef.current;
    const activeBankAcc = currentBankAccountRef.current;
    const isShadowbanned = Boolean(activePosUser?.is_shadowbanned);

    let quotaHit = false;
    const captureQuota = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
      p.catch((err) => {
        if (isFirestoreQuotaError(err)) {
          quotaHit = true;
        }
        return fallback;
      });

    try {
      const [
        dbOrders,
        dbAccounts,
        dbBankTxs,
        dbUsers,
        dbProducts,
        dbInventory,
        dbCoupons,
        dbGiftCards,
        dbSettings,
        dbCashReqs,
        dbLoyalty,
        dbSessions,
        dbAccountReqs
      ] = await Promise.all([
        captureQuota(fsGetCollection('orders', [orderBy('timestamp', 'desc'), limit(80)]), []),
        captureQuota(getAllBankAccountsFromFirestore(), []),
        captureQuota(fsGetCollection('bank_transactions', [orderBy('timestamp', 'desc'), limit(100)]), []),
        captureQuota(fsGetCollection('pos_users', [limit(100)]), []),
        captureQuota(fsGetCollection('products', [limit(200)]), []),
        captureQuota(fsGetCollection('inventory', [limit(150)]), []),
        captureQuota(fsGetCollection('coupons', [limit(100)]), []),
        captureQuota(fsGetCollection('gift_cards', [limit(100)]), []),
        captureQuota(getPosSettingsFromFirestore(), null),
        captureQuota(fsGetCollection('cash_requests', [orderBy('requestedAt', 'desc'), limit(40)]), []),
        captureQuota(fsGetCollection('loyalty_customers', [limit(150)]), []),
        captureQuota(fsGetCollection('pos_sessions', [orderBy('last_seen', 'desc'), limit(20)]), []),
        captureQuota(fsGetCollection('werkpay_account_requests', [orderBy('created_at', 'desc'), limit(40)]), [])
      ]);

      if (quotaHit) {
        setFirestoreQuotaError(true);
        setIsOnline(false);
        setSyncStatus('error');
        setConnectionText('⚠️ Firestore daglimiet bereikt');
        if (!hadLocalCacheRef.current) {
          setFirestoreQuotaBlocked(true);
        }
      }

      // 1. Orders
      if (Array.isArray(dbOrders) && dbOrders.length > 0 && !isShadowbanned) {
        const parsed: Order[] = dbOrders
          .map(formatDbOrder)
          .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
          .slice(0, 80);
        setOrders(prev => {
          const { merged, hasNewRemoteOrder } = mergeOrders(prev, parsed);
          if (hasNewRemoteOrder && isBackground) {
            AudioFX.bell();
          }
          return merged;
        });

        const highest = Math.max(0, ...parsed.map(x => x.no));
        if (highest >= 1000) {
          setOrderNo(prev => (prev >= highest + 1 ? prev : Math.max(prev, highest + 1)));
        }
      }

      // 2. Bank accounts (safe merge so partial Firestore collections never wipe local/seed accounts)
      let mergedDbAccounts: BankAccount[] | null = null;
      if (Array.isArray(dbAccounts) && dbAccounts.length > 0 && !isShadowbanned) {
        const { merged, nextKnownCloudKeys } = mergeBankAccountsList({
          local: bankAccountsRef.current,
          remote: dbAccounts,
          initial: INITIAL_BANK_ACCOUNTS,
          knownCloudKeys: cloudKnownBankKeysRef.current,
          deletedKeys: deletedBankKeysRef.current,
          pendingWrites: pendingBankWritesRef.current
        });
        cloudKnownBankKeysRef.current = nextKnownCloudKeys;
        try {
          localStorage.setItem('wd_cloud_known_banks', JSON.stringify(Array.from(nextKnownCloudKeys)));
        } catch {}

        mergedDbAccounts = merged;
        const bankSnap = JSON.stringify(mergedDbAccounts);
        if (bankSnap !== cloudSnapshotsRef.current.bank) {
          cloudSnapshotsRef.current.bank = bankSnap;
          setBankAccounts(mergedDbAccounts);
          localStorage.setItem('wd_bank_accounts', bankSnap);
        }
        if (activeBankAcc) {
          const activeUserLower = String(activeBankAcc.username || '').trim().toLowerCase();
          const found = mergedDbAccounts.find(
            a => a.id === activeBankAcc.id || String(a.username || '').trim().toLowerCase() === activeUserLower
          );
          if (
            found &&
            (found.balance !== activeBankAcc.balance ||
              found.is_2fa_enabled !== activeBankAcc.is_2fa_enabled ||
              found.card_uid !== activeBankAcc.card_uid ||
              found.pin_code !== activeBankAcc.pin_code ||
              JSON.stringify(found.linked_uids || []) !== JSON.stringify(activeBankAcc.linked_uids || []))
          ) {
            setCurrentBankAccount(found);
          }
        }
      }

      // 2b. Bank transactions
      if (Array.isArray(dbBankTxs) && dbBankTxs.length > 0 && !isShadowbanned) {
        const parsedTxs: BankTransaction[] = dbBankTxs
          .map((t: any) => ({
            id: t.id,
            from_account: String(t.from_account || ''),
            to_account: String(t.to_account || ''),
            amount: Number(t.amount || 0),
            label: String(t.label || 'Transactie'),
            note: t.note ? String(t.note) : undefined,
            order_no: typeof t.order_no === 'number' ? t.order_no : undefined,
            when: String(t.when || ''),
            timestamp: Number(t.timestamp || 0)
          }))
          .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
          .slice(0, 100);
        setBankTransactions(parsedTxs);
      }

      // 3. POS users (safe merge so partial Firestore collections never wipe local/seed POS users)
      if (Array.isArray(dbUsers) && dbUsers.length > 0) {
        const remoteFreezeFromPerms = dbUsers.some((u: any) => {
          const rawP = Array.isArray(u.perms) ? u.perms : [];
          return rawP.includes('__tables_frozen__');
        });
        const remoteParsedUsers: PosUser[] = dbUsers.map(u => parsePosUserFromDb(u));
        const { merged: parsedUsers, nextKnownCloudKeys: nextPosKnown } = mergePosUsersList({
          local: posUsersRef.current,
          remote: remoteParsedUsers,
          initial: INITIAL_POS_USERS,
          knownCloudKeys: cloudKnownPosKeysRef.current,
          deletedKeys: deletedPosKeysRef.current
        });
        cloudKnownPosKeysRef.current = nextPosKnown;
        try {
          localStorage.setItem('wd_cloud_known_pos_users', JSON.stringify(Array.from(nextPosKnown)));
        } catch {}

        const usersSnap = JSON.stringify(parsedUsers);
        if (usersSnap !== cloudSnapshotsRef.current.users) {
          cloudSnapshotsRef.current.users = usersSnap;
          setPosUsers(parsedUsers);
          localStorage.setItem('wd_pos_users', usersSnap);
        }

        if (activePosUser) {
          const syncedMe = parsedUsers.find(pu => pu.username.toLowerCase() === activePosUser.username.toLowerCase());
          if (syncedMe) {
            if (syncedMe.is_banned || syncedMe.is_suspended) {
              logoutPos();
            } else {
              const cleanMe = syncedMe.username.toLowerCase();
              const syncedBankMe = mergedDbAccounts
                ? mergedDbAccounts.find(a => a.username.toLowerCase() === cleanMe)
                : undefined;
              const merged2faEnabled = Boolean(
                (syncedMe.is_2fa_enabled && syncedMe.totp_secret) ||
                (syncedBankMe?.is_2fa_enabled && syncedBankMe?.totp_secret)
              );
              const mergedSecret = syncedMe.totp_secret || syncedBankMe?.totp_secret || '';
              const mergedBackups =
                (syncedMe.backup_codes && syncedMe.backup_codes.length > 0 ? syncedMe.backup_codes : undefined) ||
                syncedBankMe?.backup_codes ||
                [];
              const enrichedSyncedMe: PosUser = {
                ...syncedMe,
                is_2fa_enabled: merged2faEnabled,
                totp_secret: mergedSecret || undefined,
                backup_codes: mergedBackups
              };
              if (
                enrichedSyncedMe.is_shadowbanned !== activePosUser.is_shadowbanned ||
                enrichedSyncedMe.is_2fa_enabled !== activePosUser.is_2fa_enabled ||
                enrichedSyncedMe.totp_secret !== activePosUser.totp_secret ||
                JSON.stringify(enrichedSyncedMe.perms) !== JSON.stringify(activePosUser.perms)
              ) {
                if (enrichedSyncedMe.is_2fa_enabled && !activePosUser.is_2fa_enabled) {
                  try { sessionStorage.removeItem(`wd_manager_unlocked_${cleanMe}`); } catch {}
                }
                setCurrentPosUser(enrichedSyncedMe);
              }
            }
          }
        }

        if (remoteFreezeFromPerms !== tablesFrozenRef.current) {
          setTablesFrozenState(remoteFreezeFromPerms);
          localStorage.setItem('wd_tables_frozen', String(remoteFreezeFromPerms));
        }
      }

      // 4. Products (full sync incl. keuzemenu's / options, brand, recipe)
      if (Array.isArray(dbProducts) && dbProducts.length > 0 && !isShadowbanned) {
        const parsedProducts = mergeMissingVoordeelMenus(
          dbProducts
            .map(fromFirestoreProduct)
            .filter(p => !deletedProductIdsRef.current.has(Number(p.id)))
            .sort((a, b) => Number(a.id) - Number(b.id))
        );
        const prodSnap = JSON.stringify(parsedProducts);
        if (prodSnap !== cloudSnapshotsRef.current.products) {
          cloudSnapshotsRef.current.products = prodSnap;
          productsRef.current = parsedProducts;
          setProducts(parsedProducts);
          localStorage.setItem('wd_products', prodSnap);
        }
      }

      // 4b. Inventory (Voorraad)
      if (Array.isArray(dbInventory) && dbInventory.length > 0 && !isShadowbanned) {
        const remoteInv: InventoryItem[] = dbInventory.map(fromFirestoreInventoryItem);
        const { merged: parsedInv, nextKnownCloudIds } = mergeByIdWithCloud({
          local: inventoryRef.current,
          remote: remoteInv,
          knownCloudIds: cloudKnownInventoryIdsRef.current,
          deletedIds: deletedInventoryIdsRef.current
        });
        parsedInv.sort((a, b) => Number(a.id) - Number(b.id));
        cloudKnownInventoryIdsRef.current = nextKnownCloudIds;
        try {
          localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(nextKnownCloudIds)));
        } catch {}
        const invSnap = JSON.stringify(parsedInv);
        if (invSnap !== cloudSnapshotsRef.current.inventory) {
          cloudSnapshotsRef.current.inventory = invSnap;
          inventoryRef.current = parsedInv;
          setInventory(parsedInv);
          localStorage.setItem('wd_inventory', invSnap);
        }
      }

      // 5. Coupons
      if (Array.isArray(dbCoupons) && dbCoupons.length > 0 && !isShadowbanned) {
        const remoteCoupons: Coupon[] = dbCoupons.map((c: any) => ({
          id: Number(c.id),
          code: String(c.code || ''),
          discount_type: c.discount_type as any,
          discount_val: Number(c.discount_val || 0),
          min_subtotal: c.min_subtotal ? Number(c.min_subtotal) : undefined,
          target_product_name: c.target_product_name || undefined,
          target_category: c.target_category || undefined,
          description: c.description || undefined,
          is_active: Boolean(c.is_active)
        }));
        const { merged: parsedCoupons, nextKnownCloudIds } = mergeByIdWithCloud({
          local: couponsRef.current,
          remote: remoteCoupons,
          knownCloudIds: cloudKnownCouponIdsRef.current,
          deletedIds: deletedCouponIdsRef.current
        });
        cloudKnownCouponIdsRef.current = nextKnownCloudIds;
        try {
          localStorage.setItem('wd_cloud_known_coupons', JSON.stringify(Array.from(nextKnownCloudIds)));
        } catch {}
        const couponsSnap = JSON.stringify(parsedCoupons);
        if (couponsSnap !== cloudSnapshotsRef.current.coupons) {
          cloudSnapshotsRef.current.coupons = couponsSnap;
          setCoupons(parsedCoupons);
          localStorage.setItem('wd_coupons', couponsSnap);
        }
      }

      // 6. Gift cards
      if (Array.isArray(dbGiftCards) && dbGiftCards.length > 0 && !isShadowbanned) {
        const remoteGiftCards: GiftCard[] = dbGiftCards.map((g: any) => ({
          id: Number(g.id),
          code: String(g.code || ''),
          initial_balance: Number(g.initial_balance || 0),
          current_balance: Number(g.current_balance || 0),
          is_active: Boolean(g.is_active),
          sender_name: g.sender_name || undefined,
          recipient_name: g.recipient_name || undefined,
          recipient_phone: g.recipient_phone || undefined,
          message: g.message || undefined,
          is_private: Boolean(g.is_private),
          notes: g.notes || undefined,
          created_at: g.created_at || undefined
        }));
        const { merged: parsedGiftCards, nextKnownCloudIds } = mergeByIdWithCloud({
          local: giftCardsRef.current,
          remote: remoteGiftCards,
          knownCloudIds: cloudKnownGiftCardIdsRef.current,
          deletedIds: deletedGiftCardIdsRef.current
        });
        cloudKnownGiftCardIdsRef.current = nextKnownCloudIds;
        try {
          localStorage.setItem('wd_cloud_known_gift_cards', JSON.stringify(Array.from(nextKnownCloudIds)));
        } catch {}
        const gcSnap = JSON.stringify(parsedGiftCards);
        if (gcSnap !== cloudSnapshotsRef.current.giftCards) {
          cloudSnapshotsRef.current.giftCards = gcSnap;
          setGiftCards(parsedGiftCards);
          localStorage.setItem('wd_gift_cards', gcSnap);
        }
      }

      // 7. POS Settings
      if (dbSettings) {
        applyRemoteSettings(dbSettings);
      } else {
        masterPinMigratedRef.current = true;
        await savePosSettingsToFirestore({
          order_stop_active: orderStopActiveRef.current,
          pickup_closed: pickupClosedRef.current,
          master_security_pin: '8008',
          master_pin: '8008',
          master_pin_rev: MASTER_PIN_TARGET_REV,
          total_expenses: totalExpensesRef.current,
          total_expenses_updated_at: totalExpensesUpdatedAtRef.current || Date.now()
        }).catch(() => {});
      }

      // 8. Cash requests
      if (Array.isArray(dbCashReqs) && dbCashReqs.length > 0) {
        const parsedCashReqs = dbCashReqs
          .map(formatDbCashRequest)
          .sort((a, b) => Number(b.requestedAt || 0) - Number(a.requestedAt || 0))
          .slice(0, 50);
        const cashSnap = JSON.stringify(parsedCashReqs);
        if (cashSnap !== cloudSnapshotsRef.current.cashReqs) {
          cloudSnapshotsRef.current.cashReqs = cashSnap;
          setCashRequests(parsedCashReqs);
          localStorage.setItem('wd_cash_requests', cashSnap);
        }
      }

      // 9. Loyalty customers
      if (Array.isArray(dbLoyalty) && dbLoyalty.length > 0) {
        const parsedLoyalty = dbLoyalty.map(parseLoyaltyRow);
        const loyaltySnap = JSON.stringify(parsedLoyalty);
        if (loyaltySnap !== cloudSnapshotsRef.current.loyalty) {
          cloudSnapshotsRef.current.loyalty = loyaltySnap;
          localStorage.setItem('wd_loyalty_customers_db', loyaltySnap);
          localStorage.setItem('wd_loyalty_ts', Date.now().toString());
          window.dispatchEvent(new Event('wd_loyalty_updated'));
        }
      }

      // 10. Active sessions
      if (Array.isArray(dbSessions)) {
        const now = Date.now();
        const recent = dbSessions
          .filter((s: any) => {
            const t = new Date(s.last_seen).getTime();
            return Number.isFinite(t) && (now - t) < 180000;
          })
          .map(parsePosSessionRow);
        const sessSnap = JSON.stringify(
          recent.map(
            s =>
              `${s.device_id}:${s.user_name}:${s.pos_screen}:${s.app_mode}:${s.device_label || ''}:${s.special_screen?.updated_at || 0}:${s.remote_lock?.active ? s.remote_lock.locked_at : 0}:${s.pairing_request?.requested_at || 0}:${s.pairing_request?.accepted ? 1 : 0}:${s.pairing_request?.rejected ? 1 : 0}:${JSON.stringify(s.live_summary || null)}`
          )
        );
        if (sessSnap !== cloudSnapshotsRef.current.sessions) {
          cloudSnapshotsRef.current.sessions = sessSnap;
          setActiveSessions(recent);
        }
      }

      // 11. WerkPay Account Requests
      if (Array.isArray(dbAccountReqs)) {
        const parsedReqs = dbAccountReqs
          .map(fromFirestoreAccountRequest)
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        setAccountRequests(parsedReqs);
        try {
          localStorage.setItem('wd_werkpay_account_requests', JSON.stringify(parsedReqs));
        } catch {}
      }

      if (!quotaHit) {
        setFirestoreQuotaError(false);
        setFirestoreQuotaBlocked(false);
        setSyncStatus('synced');
        setLastSyncTime(new Date());
        setIsOnline(true);
        setIsRealtimeActive(true);
        setConnectionText('🟢 Firebase Cloud Firestore Live');
      }
    } catch (err: any) {
      console.error('Firebase sync failure details:', err);
      if (isFirestoreQuotaError(err)) {
        setFirestoreQuotaError(true);
        setConnectionText('⚠️ Firestore daglimiet bereikt');
        if (!hadLocalCacheRef.current) {
          setFirestoreQuotaBlocked(true);
        }
      }
      setIsOnline(false);
      if (!isBackground) {
        setSyncStatus('error');
      }
    } finally {
      setInitialCloudChecked(true);
    }
  }, [applyRemoteSettings]);

  const retryCloudConnection = useCallback(async () => {
    await fetchCloudData(false);
  }, [fetchCloudData]);

  const forceSyncNow = async () => {
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      await flushOfflineQueueNow().catch(() => {});
    }
    await fetchCloudData(false);
  };

  // Manager-only Auto-Lock Idle Timer (alleen actief wanneer je in het Manager scherm bent)
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      autoLockMinutes <= 0 ||
      isSystemLocked ||
      !currentPosUser ||
      posScreen !== 'manager' ||
      (appMode !== 'pos' && appMode !== 'split')
    ) {
      return;
    }
    const uname = String(currentPosUser.username || '').toLowerCase();
    const isStaffMember =
      uname !== 'bestel_kassa' &&
      uname !== 'klant' &&
      uname !== 'rpi' &&
      !currentPosUser.is_terminal_locked;
    if (!isStaffMember) return;

    const timeoutMs = autoLockMinutes * 60 * 1000;
    let timerId: number | null = null;
    let lastReset = 0;

    const armTimer = () => {
      const now = Date.now();
      if (now - lastReset < 1000 && timerId !== null) return;
      lastReset = now;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        try {
          sessionStorage.removeItem(`wd_manager_unlocked_${uname}`);
        } catch {}
        // Lock ONLY the manager screen so the user can choose "Terug naar kassa" or re-enter 2FA / Pas + PIN
        window.dispatchEvent(new CustomEvent('wd_manager_autolock', { detail: { username: uname, minutes: autoLockMinutes } }));
        logAuditAction('SYSTEEM_AUTOLOCK', `Manager scherm automatisch vergrendeld na ${autoLockMinutes} min inactiviteit (@${uname}).`);
        showToast(`🔒 Manager scherm vergrendeld na ${autoLockMinutes} min. Vul je 2FA/Pas+PIN opnieuw in of ga terug naar kassa.`, 'info');
      }, timeoutMs);
    };

    armTimer();
    const events: Array<keyof WindowEventMap> = ['mousemove', 'keydown', 'pointerdown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, armTimer, { passive: true }));

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, armTimer));
    };
  }, [autoLockMinutes, isSystemLocked, currentPosUser, appMode, posScreen]);

  // Multi-Terminal Live Responder for Pico W Quick Balance & Loyalty Check (KEY 'B')
  const handledCheckCardSigRef = useRef<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    let unsubs: Array<() => void> = [];

    const setupSubscriptions = () => {
      unsubs.forEach((u) => u());
      unsubs = [];

      const termIds = Array.from(
        new Set([
          getActiveHardwareTerminalId(),
          ...getConfiguredHardwareTerminals().map((t) => t.id)
        ])
      ).filter(Boolean);

      for (const tid of termIds) {
        const unsub = subscribeHardwareTerminal(
          async (st) => {
            if (!active || !st || st.status !== 'CHECK_CARD' || !st.scannedUid) return;
            const sig = `${tid}:${st.scannedUid}:${st.updatedAt}`;
            if (handledCheckCardSigRef.current[tid] === sig) return;
            handledCheckCardSigRef.current[tid] = sig;

            const normUid = normalizeCardUid(st.scannedUid);
            try {
              let matched = bankAccountsRef.current.find((a) => accountMatchesUid(a, normUid));
              if (!matched) {
                try {
                  const dbAccs = await getAllBankAccountsFromFirestore();
                  matched = dbAccs.find((a) => accountMatchesUid(a, normUid));
                } catch {}
              }

              if (!matched) {
                const loyaltyOnly = await findLoyaltyCustomerByNfcUidAsync(normUid).catch(() => null);
                if (loyaltyOnly) {
                  await setHardwareTerminalCheckResult(
                    {
                      found: true,
                      accountHolder: loyaltyOnly.name,
                      balance: 0,
                      coins: loyaltyOnly.coins ?? 0,
                      tier: loyaltyOnly.tier ?? 'Brons',
                      scannedUid: normUid
                    },
                    tid
                  ).catch(() => {});
                  return;
                }
                await setHardwareTerminalCheckResult(
                  { found: false, scannedUid: normUid, reason: 'Pas onbekend!' },
                  tid
                ).catch(() => {});
                return;
              }

              const loyalty =
                findLoyaltyCustomerByNfcUid(normUid) ||
                findLoyaltyCustomerByPhoneOrName(matched.account_holder) ||
                findLoyaltyCustomerByPhoneOrName(matched.username);
              await setHardwareTerminalCheckResult(
                {
                  found: true,
                  accountHolder: matched.account_holder,
                  balance: matched.is_admin ? 99999 : Number(matched.balance || 0),
                  coins: loyalty?.coins ?? 0,
                  tier: loyalty?.tier ?? (matched.is_admin ? 'VIP' : 'Brons'),
                  scannedUid: normUid
                },
                tid
              ).catch(() => {});
            } catch (checkErr) {
              console.warn('CHECK_CARD fout:', checkErr);
              await setHardwareTerminalCheckResult(
                { found: false, scannedUid: normUid, reason: 'Pas onbekend!' },
                tid
              ).catch(() => {});
            }
          },
          () => {},
          tid
        );
        unsubs.push(unsub);
      }
    };

    setupSubscriptions();
    const handleTermListChange = () => setupSubscriptions();
    window.addEventListener(HARDWARE_TERMINAL_EVENT, handleTermListChange);

    return () => {
      active = false;
      unsubs.forEach((u) => u());
      window.removeEventListener(HARDWARE_TERMINAL_EVENT, handleTermListChange);
    };
  }, []);

  // Initial lightweight seed check (uses limit(1) and persistent sentinel flag to avoid full collection reads on every load)
  useEffect(() => {
    const initSeedData = async () => {
      try {
        if (localStorage.getItem('wd_cloud_seeded_v1') === '1') {
          return;
        }
        const [prodHead, invHead] = await Promise.all([
          fsGetCollection('products', [limit(1)]).catch(() => null),
          fsGetCollection('inventory', [limit(1)]).catch(() => null)
        ]);
        const hasProds = Array.isArray(prodHead) && prodHead.length >= 1;
        const hasInv = Array.isArray(invHead) && invHead.length >= 1;
        if (!hasProds && prodHead !== null) {
          await saveProductsBatchToFirestore(ALL_DEFAULT_PRODUCTS);
          productsRef.current = ALL_DEFAULT_PRODUCTS;
          setProducts(ALL_DEFAULT_PRODUCTS);
        }
        if (!hasInv && invHead !== null) {
          const seedInv = inventoryRef.current.length > 0 ? inventoryRef.current : INITIAL_INVENTORY;
          await saveInventoryBatchToFirestore(seedInv).catch(() => {});
          seedInv.forEach(item => cloudKnownInventoryIdsRef.current.add(Number(item.id)));
          try {
            localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(cloudKnownInventoryIdsRef.current)));
          } catch {}
          inventoryRef.current = seedInv;
          setInventory(seedInv);
        }
        if (prodHead !== null && invHead !== null) {
          try {
            localStorage.setItem('wd_cloud_seeded_v1', '1');
          } catch {}
        }
      } catch (err) {
        console.error('Product/Inventory init error:', err);
      }
    };
    initSeedData();
  }, []);

  // Active Device Heartbeat to pos_sessions (deduplicated + 45s interval, skips unchanged tabs)
  const lastHeartbeatSigRef = useRef<string>('');
  const lastHeartbeatAtRef = useRef<number>(0);
  useEffect(() => {
    if (!deviceId || firestoreQuotaBlocked) return;

    const sendHeartbeat = async (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const userLabel = currentPosUser
          ? `${currentPosUser.name} (@${currentPosUser.username})`
          : (currentBankAccount ? `WerkPay: ${currentBankAccount.account_holder}` : 'Gast / Kiosk Paal');

        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
        let deviceType = 'Desktop';
        if (/mobile/i.test(ua)) deviceType = 'Mobiel';
        if (/tablet|ipad/i.test(ua)) deviceType = 'Tablet';
        if (currentPosUser?.username === 'rpi') deviceType = 'Raspberry Pi Kiosk';

        const viewport = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';
        const tvModeActive = typeof document !== 'undefined' ? document.body.classList.contains('tv-mode-active') : false;

        const liveCart = cartRef.current || [];
        const allOrders = ordersRef.current || [];
        const allInv = inventoryRef.current || [];
        const liveSummary: Record<string, any> = {
          brand: activeBrand,
          cartCount: liveCart.reduce((sum, item) => sum + Number(item.qty || 1), 0),
          cartTotal: Number(liveCart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.qty || 1), 0).toFixed(2)),
          cartItems: liveCart.slice(0, 5).map(item => ({
            name: String(item.name || '').slice(0, 36),
            qty: Number(item.qty || 1),
            price: Number(item.price || 0)
          })),
          openOrdersCount: allOrders.filter(o => o.status === 'new' || o.status === 'preparing' || o.status === 'bereiden').length,
          readyOrdersCount: allOrders.filter(o => o.status === 'done' || o.status === 'klaar').length,
          lowStockCount: allInv.filter(i => Number(i.stock || 0) <= Number(i.min_stock ?? 5)).length,
          inventoryCount: allInv.length,
          werkpayHolder: currentBankAccount?.account_holder || null,
          werkpayBalance: currentBankAccount ? (currentBankAccount.is_admin ? 999999 : Number(currentBankAccount.balance || 0)) : null,
          werkpayScreen,
          ...(lastCustomerDisplaySnapshotRef.current ? { customer_display: lastCustomerDisplaySnapshotRef.current } : {})
        };

        const sig = JSON.stringify({
          userLabel,
          appMode,
          posScreen,
          werkpayScreen,
          activeBrand,
          tvModeActive,
          myPairingCode,
          liveSummary
        });
        const now = Date.now();
        if (!force && sig === lastHeartbeatSigRef.current && now - lastHeartbeatAtRef.current < 170000) {
          return;
        }
        lastHeartbeatSigRef.current = sig;
        lastHeartbeatAtRef.current = now;

        await savePosSessionToFirestore({
          device_id: deviceId,
          ip_address: clientIp || 'Detecteren...',
          user_name: userLabel,
          app_mode: appMode,
          pos_screen: posScreen,
          user_agent: deviceType,
          last_seen: new Date().toISOString(),
          viewport,
          tv_mode: tvModeActive,
          pairing_code: myPairingCode,
          live_summary: liveSummary
        });
      } catch {
        // silent
      }
    };

    const debouncedTimer = window.setTimeout(() => {
      void sendHeartbeat(false);
    }, 6000);
    const interval = setInterval(() => {
      void sendHeartbeat(true);
    }, 180000);
    return () => {
      window.clearTimeout(debouncedTimer);
      clearInterval(interval);
    };
  }, [deviceId, clientIp, currentPosUser, currentBankAccount, appMode, posScreen, werkpayScreen, activeBrand, myPairingCode, firestoreQuotaBlocked]);

  // Role/screen-scoped listener flags so ordinary menu visitors keep only 2 public listeners open instead of 15.
  const listenerPosUsername = String(currentPosUser?.username || '').trim().toLowerCase();
  const listenerIsKioskOrGuest =
    !currentPosUser ||
    listenerPosUsername === 'bestel_kassa' ||
    listenerPosUsername === 'klant' ||
    listenerPosUsername === 'rpi' ||
    Boolean(currentPosUser.is_terminal_locked);
  const listenerHasStaff = !listenerIsKioskOrGuest;
  const listenerIsManager = Boolean(
    listenerHasStaff &&
      (currentPosUser?.is_admin ||
        listenerPosUsername === 'joas' ||
        currentPosUser?.perms?.includes('manager'))
  );
  const listenerHasBankUser = Boolean(currentBankAccount);
  const listenerIsWerkPay = appMode === 'werkpay' || appMode === 'split';
  const listenerIsPos = appMode === 'pos' || appMode === 'split' || appMode === 'setup';
  const listenerIsCustomerBoard =
    listenerIsPos && (posScreen === 'volgscherm' || posScreen === 'kassa_klanten_scherm');
  const listenerIsCustomerOrdering =
    Boolean(currentPosUser && (listenerPosUsername === 'bestel_kassa' || listenerPosUsername === 'klant'));

  const subOrders = listenerHasStaff || listenerHasBankUser || listenerIsCustomerBoard;
  const subBankAccounts = listenerHasStaff || listenerHasBankUser || listenerIsWerkPay;
  const subBankTxs = listenerHasBankUser || listenerIsWerkPay || (listenerHasStaff && posScreen === 'manager');
  const subInventory = listenerHasStaff || listenerIsCustomerOrdering;
  const subCouponsAndGifts = listenerHasStaff || listenerIsCustomerOrdering;
  const subCashRequests = listenerHasStaff || (listenerIsPos && posScreen === 'kassa_klanten_scherm');
  const subPosUsers = listenerHasStaff;
  const subPrinterHub = listenerHasStaff;
  const subLoyalty = listenerHasStaff || listenerIsCustomerOrdering || listenerHasBankUser;
  const subPosSessions = listenerHasStaff;
  const subAccountRequests = listenerIsManager || (listenerIsWerkPay && werkpayScreen === 'accounts');
  const subAudioEvents = listenerHasStaff || listenerIsCustomerBoard;

  // Core Public Realtime Subscriptions (always mounted: products + store settings = 2 listeners only)
  useEffect(() => {
    let isMounted = true;
    setInitialCloudChecked(true);

    AudioFX.setBroadcastSender((event: string, pld: any) => {
      const stamped = stampOutgoingAudioPayload(event, pld || {});
      if (!stamped.allowSend) return;
      emitAudioBroadcastEvent(event, stamped.payload).catch((e: any) => console.warn('Broadcast send error:', e));
    });

    const unsubs: Array<() => void> = [];

    // Products Realtime (FULL product & keuzemenu's / options / brand / recipe sync!)
    unsubs.push(
      fsSubscribeCollection('products', (rawProds) => {
        if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
        if (!rawProds || rawProds.length === 0) return;
        const parsed = mergeMissingVoordeelMenus(
          rawProds
            .map(fromFirestoreProduct)
            .filter(p => !deletedProductIdsRef.current.has(Number(p.id)))
            .sort((a, b) => Number(a.id) - Number(b.id))
        );
        const prodSnap = JSON.stringify(parsed);
        if (prodSnap !== cloudSnapshotsRef.current.products) {
          cloudSnapshotsRef.current.products = prodSnap;
          productsRef.current = parsed;
          setProducts(parsed);
          localStorage.setItem('wd_products', prodSnap);
        }
        setLastSyncTime(new Date());
        setSyncStatus('synced');
        setIsOnline(true);
        setIsRealtimeActive(true);
        setConnectionText('🟢 Firebase Cloud Firestore Live');
      }, (err) => {
        console.warn('Products listener error:', err);
        if (isFirestoreQuotaError(err)) {
          setFirestoreQuotaError(true);
          if (!hadLocalCacheRef.current) setFirestoreQuotaBlocked(true);
        }
      }, [limit(120)])
    );

    // POS Settings Realtime
    unsubs.push(
      fsSubscribeDoc('pos_settings', 'default', (settings) => {
        if (!isMounted || !settings) return;
        applyRemoteSettings(settings);
        setLastSyncTime(new Date());
      }, (err) => console.warn('POS settings listener error:', err))
    );

    let lastQueueFlushAt = 0;
    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (
          now - lastQueueFlushAt > 15000 &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          lastQueueFlushAt = now;
          flushOfflineQueueNow().catch(() => {});
        }
      }
    };
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      flushOfflineQueueNow().catch(() => {});
    }
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);

    return () => {
      isMounted = false;
      AudioFX.setBroadcastSender(() => {});
      unsubs.forEach(u => {
        try { u(); } catch {}
      });
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [applyRemoteSettings, flushOfflineQueueNow]);

  // 1. Orders Realtime (staff, logged-in bank customers, order tracking boards)
  useEffect(() => {
    if (!subOrders) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('orders', (rawOrders) => {
      if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
      if (!rawOrders || rawOrders.length === 0) return;

      const parsed: Order[] = rawOrders
        .map(formatDbOrder)
        .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
        .slice(0, 40);

      const prevOrders = ordersRef.current;
      const newlyDoneOrders: Order[] = [];
      for (const nextOrd of parsed) {
        const oldOrd = prevOrders.find(o => o.no === nextOrd.no);
        const wasDone = oldOrd && (oldOrd.status === 'done' || oldOrd.status === 'klaar');
        const isNowDone = nextOrd.status === 'done' || nextOrd.status === 'klaar';
        if (oldOrd && isNowDone && !wasDone) {
          newlyDoneOrders.push(nextOrd);
        }
      }

      setOrders(prev => {
        const { merged, hasNewRemoteOrder } = mergeOrders(prev, parsed);
        if (hasNewRemoteOrder) {
          AudioFX.bell();
        }
        return merged;
      });

      for (const doneOrd of newlyDoneOrders) {
        if (doneOrd.orderType !== 'delivery') {
          guardedSpeakOrder(doneOrd.no, doneOrd.identifier, doneOrd.orderType, { fromBroadcast: true });
        }
      }

      const highest = Math.max(0, ...parsed.map(x => x.no));
      if (highest >= 1000) {
        setOrderNo(prev => (prev >= highest + 1 ? prev : Math.max(prev, highest + 1)));
      }
      setLastSyncTime(new Date());
      setSyncStatus('synced');
      setIsOnline(true);
      setIsRealtimeActive(true);
      setConnectionText('🟢 Firebase Cloud Firestore Live');
    }, (err) => {
      console.warn('Orders listener error:', err);
      if (isFirestoreQuotaError(err)) {
        setFirestoreQuotaError(true);
        if (!hadLocalCacheRef.current) setFirestoreQuotaBlocked(true);
      }
    }, [orderBy('timestamp', 'desc'), limit(40)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subOrders]);

  // 2. Bank Accounts Realtime (staff, logged-in bank users, WerkPay app)
  useEffect(() => {
    if (!subBankAccounts) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('bank_accounts', (rawAccs) => {
      if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
      if (!rawAccs || rawAccs.length === 0) return;
      const remoteAccs = rawAccs.map(fromFirestoreBankAccount);
      const { merged: parsedAccs, nextKnownCloudKeys } = mergeBankAccountsList({
        local: bankAccountsRef.current,
        remote: remoteAccs,
        initial: INITIAL_BANK_ACCOUNTS,
        knownCloudKeys: cloudKnownBankKeysRef.current,
        deletedKeys: deletedBankKeysRef.current,
        pendingWrites: pendingBankWritesRef.current
      });
      cloudKnownBankKeysRef.current = nextKnownCloudKeys;
      try {
        localStorage.setItem('wd_cloud_known_banks', JSON.stringify(Array.from(nextKnownCloudKeys)));
      } catch {}

      const bankSnap = JSON.stringify(parsedAccs);
      if (bankSnap !== cloudSnapshotsRef.current.bank) {
        cloudSnapshotsRef.current.bank = bankSnap;
        setBankAccounts(parsedAccs);
        localStorage.setItem('wd_bank_accounts', bankSnap);
      }
      const curBank = currentBankAccountRef.current;
      if (curBank) {
        const curUserLower = String(curBank.username || '').trim().toLowerCase();
        const updatedMe = parsedAccs.find(
          a => a.id === curBank.id || String(a.username || '').trim().toLowerCase() === curUserLower
        );
        if (updatedMe) {
          setCurrentBankAccount(updatedMe);
        }
      }
      setLastSyncTime(new Date());
    }, (err) => console.warn('Bank accounts listener error:', err), [limit(60)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subBankAccounts]);

  // 2b. Bank Transactions Realtime (staff or logged-in bank users only)
  useEffect(() => {
    if (!subBankTxs) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('bank_transactions', (rawTxs) => {
      if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
      if (!rawTxs || rawTxs.length === 0) return;
      const parsedTxs: BankTransaction[] = rawTxs
        .map((t: any) => ({
          id: t.id,
          from_account: String(t.from_account || ''),
          to_account: String(t.to_account || ''),
          amount: Number(t.amount || 0),
          label: String(t.label || 'Transactie'),
          note: t.note ? String(t.note) : undefined,
          order_no: typeof t.order_no === 'number' ? t.order_no : undefined,
          when: String(t.when || ''),
          timestamp: Number(t.timestamp || 0)
        }))
        .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0))
        .slice(0, 40);
      setBankTransactions(parsedTxs);
    }, (err) => console.warn('Bank transactions listener error:', err), [orderBy('timestamp', 'desc'), limit(40)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subBankTxs]);

  // 3b. Inventory Realtime (staff or active ordering kiosk)
  useEffect(() => {
    if (!subInventory) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('inventory', (rawInv) => {
      if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
      if (!rawInv || rawInv.length === 0) return;
      const remoteInv: InventoryItem[] = rawInv.map(fromFirestoreInventoryItem);
      const { merged: parsedInv, nextKnownCloudIds } = mergeByIdWithCloud({
        local: inventoryRef.current,
        remote: remoteInv,
        knownCloudIds: cloudKnownInventoryIdsRef.current,
        deletedIds: deletedInventoryIdsRef.current
      });
      parsedInv.sort((a, b) => Number(a.id) - Number(b.id));
      cloudKnownInventoryIdsRef.current = nextKnownCloudIds;
      try {
        localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(nextKnownCloudIds)));
      } catch {}
      const invSnap = JSON.stringify(parsedInv);
      if (invSnap !== cloudSnapshotsRef.current.inventory) {
        cloudSnapshotsRef.current.inventory = invSnap;
        inventoryRef.current = parsedInv;
        setInventory(parsedInv);
        localStorage.setItem('wd_inventory', invSnap);
      }
      setLastSyncTime(new Date());
    }, (err) => console.warn('Inventory listener error:', err), [limit(80)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subInventory]);

  // 4 & 5. Coupons + Gift Cards Realtime (staff or active ordering kiosk)
  useEffect(() => {
    if (!subCouponsAndGifts) return;
    let isMounted = true;
    const unsubCoupons = fsSubscribeCollection('coupons', (rawCoupons) => {
      if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
      if (!rawCoupons || rawCoupons.length === 0) return;
      const remoteCoupons: Coupon[] = rawCoupons.map((c: any) => ({
        id: Number(c.id),
        code: String(c.code || ''),
        discount_type: c.discount_type as any,
        discount_val: Number(c.discount_val || 0),
        min_subtotal: c.min_subtotal ? Number(c.min_subtotal) : undefined,
        target_product_name: c.target_product_name || undefined,
        target_category: c.target_category || undefined,
        description: c.description || undefined,
        is_active: Boolean(c.is_active)
      }));
      const { merged: parsed, nextKnownCloudIds } = mergeByIdWithCloud({
        local: couponsRef.current,
        remote: remoteCoupons,
        knownCloudIds: cloudKnownCouponIdsRef.current,
        deletedIds: deletedCouponIdsRef.current
      });
      cloudKnownCouponIdsRef.current = nextKnownCloudIds;
      try {
        localStorage.setItem('wd_cloud_known_coupons', JSON.stringify(Array.from(nextKnownCloudIds)));
      } catch {}
      const snap = JSON.stringify(parsed);
      if (snap !== cloudSnapshotsRef.current.coupons) {
        cloudSnapshotsRef.current.coupons = snap;
        setCoupons(parsed);
        localStorage.setItem('wd_coupons', snap);
      }
    }, (err) => console.warn('Coupons listener error:', err), [limit(40)]);

    const unsubGift = fsSubscribeCollection('gift_cards', (rawGc) => {
      if (!isMounted || currentPosUserRef.current?.is_shadowbanned) return;
      if (!rawGc || rawGc.length === 0) return;
      const remoteGc: GiftCard[] = rawGc.map((g: any) => ({
        id: Number(g.id),
        code: String(g.code || ''),
        initial_balance: Number(g.initial_balance || 0),
        current_balance: Number(g.current_balance || 0),
        is_active: Boolean(g.is_active),
        sender_name: g.sender_name || undefined,
        recipient_name: g.recipient_name || undefined,
        recipient_phone: g.recipient_phone || undefined,
        message: g.message || undefined,
        is_private: Boolean(g.is_private),
        notes: g.notes || undefined,
        created_at: g.created_at || undefined
      }));
      const { merged: parsed, nextKnownCloudIds } = mergeByIdWithCloud({
        local: giftCardsRef.current,
        remote: remoteGc,
        knownCloudIds: cloudKnownGiftCardIdsRef.current,
        deletedIds: deletedGiftCardIdsRef.current
      });
      cloudKnownGiftCardIdsRef.current = nextKnownCloudIds;
      try {
        localStorage.setItem('wd_cloud_known_gift_cards', JSON.stringify(Array.from(nextKnownCloudIds)));
      } catch {}
      const snap = JSON.stringify(parsed);
      if (snap !== cloudSnapshotsRef.current.giftCards) {
        cloudSnapshotsRef.current.giftCards = snap;
        setGiftCards(parsed);
        localStorage.setItem('wd_gift_cards', snap);
      }
    }, (err) => console.warn('Gift cards listener error:', err), [limit(40)]);

    return () => {
      isMounted = false;
      try { unsubCoupons(); } catch {}
      try { unsubGift(); } catch {}
    };
  }, [subCouponsAndGifts]);

  // 6. Cash Requests Realtime (staff or counter customer display)
  useEffect(() => {
    if (!subCashRequests) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('cash_requests', (rawReqs) => {
      if (!isMounted) return;
      const parsed = rawReqs
        .map(formatDbCashRequest)
        .sort((a, b) => Number(b.requestedAt || 0) - Number(a.requestedAt || 0))
        .slice(0, 20);
      const snap = JSON.stringify(parsed);
      if (snap !== cloudSnapshotsRef.current.cashReqs) {
        const prevPendingIds = new Set(
          (() => {
            try {
              const prevArr: CashPaymentRequest[] = JSON.parse(cloudSnapshotsRef.current.cashReqs || '[]');
              return prevArr.map(r => r.id);
            } catch {
              return [];
            }
          })()
        );
        const hasNewPending = parsed.some(r => r.status === 'pending' && !prevPendingIds.has(r.id));
        cloudSnapshotsRef.current.cashReqs = snap;
        setCashRequests(parsed);
        localStorage.setItem('wd_cash_requests', snap);
        if (hasNewPending && prevPendingIds.size > 0) {
          try { AudioFX.bell(); } catch {}
        }
      }
    }, (err) => console.warn('Cash requests listener error:', err), [orderBy('requestedAt', 'desc'), limit(20)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subCashRequests]);

  // 7. POS Users Realtime (staff only; loginPos fetches directly on sign-in)
  useEffect(() => {
    if (!subPosUsers) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('pos_users', (rawUsers) => {
      if (!isMounted || !rawUsers || rawUsers.length === 0) return;
      const remoteParsedUsers: PosUser[] = rawUsers.map(u => parsePosUserFromDb(u));
      const { merged: parsedUsers, nextKnownCloudKeys: nextPosKnown } = mergePosUsersList({
        local: posUsersRef.current,
        remote: remoteParsedUsers,
        initial: INITIAL_POS_USERS,
        knownCloudKeys: cloudKnownPosKeysRef.current,
        deletedKeys: deletedPosKeysRef.current
      });
      cloudKnownPosKeysRef.current = nextPosKnown;
      try {
        localStorage.setItem('wd_cloud_known_pos_users', JSON.stringify(Array.from(nextPosKnown)));
      } catch {}

      const usersSnap = JSON.stringify(parsedUsers);
      if (usersSnap !== cloudSnapshotsRef.current.users) {
        cloudSnapshotsRef.current.users = usersSnap;
        setPosUsers(parsedUsers);
        localStorage.setItem('wd_pos_users', usersSnap);
      }
    }, (err) => console.warn('POS users listener error:', err), [limit(40)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subPosUsers]);

  // 8b. Printer Hub Realtime (staff only)
  useEffect(() => {
    if (!subPrinterHub) return;
    let isMounted = true;
    const unsub = fsSubscribeDoc('pos_settings', 'printer_hub', async (hubDoc) => {
      if (!isMounted || !hubDoc) return;
      const hub = (hubDoc as any).receipt_printer_config;
      if (!hub || typeof hub !== 'object') return;

      if (hub.hosts && typeof hub.hosts === 'object') {
        setPrinterHostsRaw(hub.hosts);
      }

      if (hub.printJobs && typeof hub.printJobs === 'object') {
        const nowTs = Date.now();
        const awaiting = (Object.values(hub.printJobs) as RemotePrintJob[])
          .filter((j) => j && typeof j === 'object' && j.status === 'awaiting_approval' && j.createdAt && nowTs - j.createdAt < 600_000)
          .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
        setPendingPrintApprovals(awaiting);
      } else {
        setPendingPrintApprovals([]);
      }

      const localConn = receiptPrinter.getConnectionInfo();
      const cfg = receiptPrinterConfigRef.current;
      if (
        localConn.connected &&
        cfg.receiptSize !== 'a4' &&
        hub.printJobs &&
        typeof hub.printJobs === 'object'
      ) {
        const now = Date.now();
        const jobs = Object.values(hub.printJobs) as RemotePrintJob[];
        for (const job of jobs) {
          if (!job || typeof job !== 'object') continue;
          if (job.status !== 'pending') continue;
          if (!job.createdAt || now - job.createdAt > 90_000) continue;
          if (job.targetDeviceId !== deviceId && job.targetDeviceId !== 'auto') continue;
          if (processedPrintJobsRef.current.has(job.jobId)) continue;

          processedPrintJobsRef.current.add(job.jobId);
          updateRemotePrintJobStatusInHub(job.jobId, {
            status: 'printed',
            printedByDeviceId: deviceId,
            printedAt: Date.now()
          }).catch(() => {});

          try {
            if (job.jobType === 'custom' || job.customReceipt) {
              if (!job.customReceipt) {
                throw new Error('Geen custom bon-inhoud meegegeven.');
              }
              const targetSize = job.customReceipt.receiptSize || cfg.receiptSize;
              await receiptPrinter.printCustomReceipt(job.customReceipt, targetSize, cfg);
              showToast(`🖨️ Custom bon "${job.customReceipt.title || 'Vrije bon'}" geprint (vanaf ${job.requestedBy})`, 'success');
            } else if (job.order) {
              await receiptPrinter.printOrder(job.order, cfg.receiptSize, cfg);
              showToast(`🖨️ Bon #${job.orderNo} geprint (vanaf ${job.requestedBy})`, 'success');
            } else {
              throw new Error('Printopdracht bevat geen bongegevens.');
            }
          } catch (err: any) {
            updateRemotePrintJobStatusInHub(job.jobId, {
              status: 'error',
              errorMessage: err?.message || 'Printen mislukt'
            }).catch(() => {});
          }
        }
      }
    }, (err) => console.warn('Printer hub listener error:', err));
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subPrinterHub, deviceId]);

  // 9. Loyalty Customers Realtime (staff, ordering kiosk, logged-in bank users)
  useEffect(() => {
    if (!subLoyalty) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('loyalty_customers', (rawLoyalty) => {
      if (!isMounted || !rawLoyalty || rawLoyalty.length === 0) return;
      const parsedLoyalty = rawLoyalty.map(parseLoyaltyRow);
      markLoyaltyCustomersSynced(parsedLoyalty);
      const loyaltySnap = JSON.stringify(parsedLoyalty);
      if (loyaltySnap !== cloudSnapshotsRef.current.loyalty) {
        cloudSnapshotsRef.current.loyalty = loyaltySnap;
        localStorage.setItem('wd_loyalty_customers_db', loyaltySnap);
        localStorage.setItem('wd_loyalty_ts', Date.now().toString());
        window.dispatchEvent(new Event('wd_loyalty_updated'));
      }
    }, (err) => console.warn('Loyalty listener error:', err), [limit(60)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subLoyalty]);

  // 10. POS Sessions Realtime (staff only)
  useEffect(() => {
    if (!subPosSessions) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('pos_sessions', (rawSessions) => {
      if (!isMounted || !rawSessions) return;
      const now = Date.now();
      const recent = rawSessions
        .filter((s: any) => {
          const t = new Date(s.last_seen).getTime();
          return Number.isFinite(t) && (now - t) < 360000;
        })
        .map(parsePosSessionRow);
      setActiveSessions(recent);
    }, (err) => {
      console.warn('Sessions listener error:', err);
      if (isFirestoreQuotaError(err)) {
        setFirestoreQuotaError(true);
        if (!hadLocalCacheRef.current) setFirestoreQuotaBlocked(true);
      }
    }, [orderBy('last_seen', 'desc'), limit(12)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subPosSessions]);

  // 10b. WerkPay Account Requests Realtime (managers/admins or accounts screen only)
  useEffect(() => {
    if (!subAccountRequests) return;
    let isMounted = true;
    const unsub = fsSubscribeCollection('werkpay_account_requests', (rawReqs) => {
      if (!isMounted || !rawReqs) return;
      const parsedReqs = rawReqs
        .map(fromFirestoreAccountRequest)
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setAccountRequests(parsedReqs);
      try {
        localStorage.setItem('wd_werkpay_account_requests', JSON.stringify(parsedReqs));
      } catch {}
    }, (err) => console.warn('Account requests listener error:', err), [orderBy('created_at', 'desc'), limit(20)]);
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subAccountRequests]);

  // 11. Global Audio & Security Broadcast Events (staff or public order board only)
  useEffect(() => {
    if (!subAudioEvents) return;
    let isMounted = true;
    const audioMountTs = Date.now();
    lastHandledAudioTsRef.current = audioMountTs;
    const unsub = fsSubscribeDoc<{ event: string; payload?: any; ts: number }>(
      'audio_events',
      'latest',
      (ev) => {
        if (!isMounted || !ev || typeof ev.ts !== 'number') return;
        if (ev.ts <= Math.max(audioMountTs - 2000, lastHandledAudioTsRef.current)) return;
        lastHandledAudioTsRef.current = ev.ts;

        const pld = ev.payload || {};
        if (ev.event === 'speak_order') {
          guardedSpeakOrder(pld.orderNo, pld.identifier, pld.orderType, {
            fromBroadcast: true,
            senderId: pld.senderId,
            deviceId: pld.deviceId,
            eventId: pld.eventId
          });
        } else if (ev.event === 'speak_text') {
          guardedPlaySpeech(pld.text, pld.orderNo, pld.target, {
            fromBroadcast: true,
            senderId: pld.senderId,
            deviceId: pld.deviceId,
            eventId: pld.eventId
          });
        } else if (ev.event === 'wd_device_blocked' && Array.isArray(pld.blocked_devices)) {
          setBlockedDevices(pld.blocked_devices);
          localStorage.setItem('wd_blocked_devices', JSON.stringify(pld.blocked_devices));
        } else if (ev.event === 'wd_security_state_sync') {
          const { username, is_shadowbanned, is_banned, is_suspended, tables_frozen } = pld;
          if (tables_frozen !== undefined) {
            setTablesFrozenState(Boolean(tables_frozen));
            localStorage.setItem('wd_tables_frozen', String(Boolean(tables_frozen)));
          }
          if (username) {
            const cleanU = String(username).toLowerCase();
            setPosUsers(prev => {
              const updated = prev.map(u => u.username.toLowerCase() === cleanU ? {
                ...u,
                is_shadowbanned: Boolean(is_shadowbanned),
                is_banned: Boolean(is_banned),
                is_suspended: Boolean(is_suspended)
              } : u);
              localStorage.setItem('wd_pos_users', JSON.stringify(updated));
              return updated;
            });
            setCurrentPosUser(prev => {
              if (!prev || prev.username.toLowerCase() !== cleanU) return prev;
              if (is_banned || is_suspended) {
                sessionStorage.removeItem('wd_pos_user');
                return null;
              }
              return { ...prev, is_shadowbanned: Boolean(is_shadowbanned) };
            });
          }
        }
      },
      (err) => console.warn('Audio events listener error:', err)
    );
    return () => { isMounted = false; try { unsub(); } catch {} };
  }, [subAudioEvents]);

  // Test Firebase Cloud Firestore Connection
  const testConnection = async (): Promise<{ success: boolean; message: string }> => {
    try {
      const res = await testFirestoreConnection();
      if (!res.success) {
        setIsOnline(false);
        setIsRealtimeActive(false);
        setSyncStatus('error');
        setConnectionText('Offline / Verbindingsfout');
        return { success: false, message: `Firebase verbinding mislukt: ${res.message}` };
      }

      setIsOnline(true);
      setIsRealtimeActive(true);
      setSyncStatus('synced');
      setLastSyncTime(new Date());
      setConnectionText('🟢 Firebase Cloud Firestore Live');
      return {
        success: true,
        message: `${res.message} — Alle collecties zijn direct live bereikbaar!`
      };
    } catch (e: any) {
      return {
        success: false,
        message: e?.message || 'Onbekende fout bij verbinden met Firebase Firestore.'
      };
    }
  };

  // Cart operations
  const addToCart = (item: Omit<CartItem, 'id'>) => {
    AudioFX.beep();
    setCart(prev => {
      // Cadeaukaarten hebben een unieke code en mogen nooit worden samengevoegd
      if (item.giftCardMeta) {
        return [...prev, { ...item, id: `${Date.now()}-${Math.random()}` }];
      }
      // Check if identical item (same name, price, notes) exists
      const existingIdx = prev.findIndex(
        x => !x.giftCardMeta && x.name === item.name && x.price === item.price && (x.itemNote || '') === (item.itemNote || '')
      );
      if (existingIdx !== -1) {
        const updated = [...prev];
        updated[existingIdx].qty += item.qty;
        return updated;
      }
      return [...prev, { ...item, id: `${Date.now()}-${Math.random()}` }];
    });
  };

  const updateCartQty = (index: number, delta: number) => {
    setCart(prev => {
      const updated = [...prev];
      updated[index].qty += delta;
      if (updated[index].qty <= 0) {
        updated.splice(index, 1);
      }
      return updated;
    });
  };

  const setCartItemQty = (index: number, qty: number) => {
    setCart(prev => {
      if (qty <= 0) {
        return prev.filter((_, i) => i !== index);
      }
      const updated = [...prev];
      updated[index].qty = qty;
      return updated;
    });
  };

  const removeFromCart = (index: number) => {
    setCart(prev => prev.filter((_, i) => i !== index));
  };

  const emptyCart = () => {
    setCart([]);
    setAppliedDiscount({ type: 'none', val: 0, label: 'Geen' });
  };

  const applyCouponCode = (code: string) => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      return { success: false, message: 'Voer een geldige kortingscode of vouchercode in.' };
    }

    const rawTotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    const orderItems: OrderItem[] = cart.map(x => ({
      name: x.name,
      qty: x.qty,
      price: x.price,
      cat: x.cat
    }));

    // Check with advanced discount service (supports promo codes, category rules, & customer vouchers)
    const calc = calculateDiscount(cleanCode, orderItems, rawTotal);

    if (calc.valid) {
      setAppliedDiscount({
        type: 'fixed',
        val: calc.discountAmount,
        code: calc.code,
        label: calc.description
      });
      return { success: true, message: `${calc.description} succesvol toegepast! (-€${calc.discountAmount.toFixed(2)})` };
    }

    // Fallback to legacy coupon state if present
    const c = coupons.find(x => x.code === cleanCode && x.is_active);
    if (!c) {
      return { success: false, message: calc.error || 'Onbekende, ongeldige of verlopen kortingscode/voucher!' };
    }

    if (c.discount_type === 'threshold' && rawTotal < (c.min_subtotal || 0)) {
      return {
        success: false,
        message: `Minimale besteding van € ${c.min_subtotal?.toFixed(2)} vereist voor deze coupon.`
      };
    }

    setAppliedDiscount({
      type: c.discount_type,
      val: c.discount_val,
      code: c.code,
      label: `${c.code} (${c.discount_type === 'percent' ? `${c.discount_val}%` : `€${c.discount_val.toFixed(2)}`})`
    });
    return { success: true, message: `Coupon ${c.code} succesvol toegepast!` };
  };

  const removeCoupon = () => {
    setAppliedDiscount({ type: 'none', val: 0, label: 'Geen' });
  };

  const setOrderStopActiveWithText = async (active: boolean, text: string, config?: Partial<OrderStopConfig>) => {
    orderStopActiveRef.current = active;
    orderStopTextRef.current = text;
    setOrderStopActive(active);
    setOrderStopTextState(text);
    localStorage.setItem('wd_order_stop', String(active));
    localStorage.setItem('wd_order_stop_text', text);

    const nextConfig = config ? { ...orderStopConfig, ...config } : orderStopConfig;
    if (config) {
      setOrderStopConfig(nextConfig);
      localStorage.setItem('wd_order_stop_config', JSON.stringify(nextConfig));
    }

    let newsCfg: any = {};
    try {
      const saved = localStorage.getItem('wd_pickup_news_config_v2');
      if (saved) newsCfg = JSON.parse(saved);
    } catch {}
    newsCfg.orderStopText = text;

    const settingsPatch = {
      order_stop_active: active,
      pickup_closed: pickupClosedRef.current,
      news_config: newsCfg,
      order_stop_text: text,
      order_stop_config: nextConfig
    };
    try {
      await savePosSettingsToFirestore(settingsPatch);
    } catch (e) {
      console.warn('Firestore order stop save queued offline:', e);
      enqueueOfflineMutation({ type: 'pos_settings', payload: settingsPatch });
    }
  };

  const updateCustomBranding = async (config: Partial<CustomBrandingConfig>) => {
    const nextBranding = { ...customBrandingRef.current, ...config };
    customBrandingRef.current = nextBranding;
    setCustomBranding(nextBranding);
    localStorage.setItem('wd_custom_branding', JSON.stringify(nextBranding));

    const settingsPatch = {
      branding_config: nextBranding,
      custom_branding: nextBranding
    };
    try {
      await savePosSettingsToFirestore(settingsPatch);
      showToast('Instellingen opgeslagen!', 'success');
    } catch (e) {
      console.error('Fout bij opslaan branding_config:', e);
      enqueueOfflineMutation({ type: 'pos_settings', payload: settingsPatch });
      showToast('Lokaal opgeslagen, wordt later gesynchroniseerd met cloud.', 'warning');
    }
  };

  const setRealRestaurantMode = async (
    enabled: boolean,
    restaurantInfo?: Partial<Pick<CustomBrandingConfig, 'storeName' | 'tagline' | 'logoEmoji' | 'primaryColor' | 'headerGradient'>>
  ) => {
    const cur = customBrandingRef.current;
    const nextBranding: CustomBrandingConfig = {
      ...cur,
      ...(restaurantInfo || {}),
      realRestaurantMode: enabled,
      useCustomBranding: enabled ? true : false,
      realRestaurantProducts: Array.isArray(cur.realRestaurantProducts) ? cur.realRestaurantProducts : []
    };
    customBrandingRef.current = nextBranding;
    setCustomBranding(nextBranding);
    localStorage.setItem('wd_custom_branding', JSON.stringify(nextBranding));

    const settingsPatch = {
      branding_config: nextBranding,
      custom_branding: nextBranding
    };
    try {
      await savePosSettingsToFirestore(settingsPatch);
      showToast(
        enabled
          ? `Echt Restaurant Modus actief: ${nextBranding.storeName}`
          : 'Terug naar Werkdonalds & De Koekploeg',
        'success'
      );
    } catch (e) {
      console.error('Fout bij opslaan realRestaurantMode:', e);
      enqueueOfflineMutation({ type: 'pos_settings', payload: settingsPatch });
      showToast('Lokaal bijgewerkt, cloud sync in wachtrij.', 'warning');
    }
  };

  const clearRealRestaurantProducts = async () => {
    const nextBranding: CustomBrandingConfig = {
      ...customBrandingRef.current,
      realRestaurantProducts: []
    };
    customBrandingRef.current = nextBranding;
    setCustomBranding(nextBranding);
    localStorage.setItem('wd_custom_branding', JSON.stringify(nextBranding));

    const settingsPatch = {
      branding_config: nextBranding,
      custom_branding: nextBranding
    };
    try {
      await savePosSettingsToFirestore(settingsPatch);
      showToast('Eigen restaurantproducten gewist.', 'success');
    } catch (e) {
      console.error('Fout bij wissen eigen producten:', e);
      enqueueOfflineMutation({ type: 'pos_settings', payload: settingsPatch });
    }
  };

  const toggleOrderStop = async () => {
    const nextVal = !orderStopActiveRef.current;
    orderStopActiveRef.current = nextVal;
    setOrderStopActive(nextVal);
    localStorage.setItem('wd_order_stop', String(nextVal));
    const settingsPatch = {
      order_stop_active: nextVal,
      order_stop_text: orderStopTextRef.current
    };
    try {
      await savePosSettingsToFirestore(settingsPatch);
    } catch (e) {
      console.warn('Firestore toggleOrderStop queued offline:', e);
      enqueueOfflineMutation({ type: 'pos_settings', payload: settingsPatch });
    }
  };

  const togglePickupClosed = async () => {
    const nextVal = !pickupClosedRef.current;
    pickupClosedRef.current = nextVal;
    setPickupClosed(nextVal);
    localStorage.setItem('wd_pickup_closed', String(nextVal));
    const settingsPatch = {
      pickup_closed: nextVal,
      order_stop_text: orderStopTextRef.current
    };
    try {
      await savePosSettingsToFirestore(settingsPatch);
    } catch (e) {
      console.warn('Firestore togglePickupClosed queued offline:', e);
      enqueueOfflineMutation({ type: 'pos_settings', payload: settingsPatch });
    }
  };

  // Inventory deductions (ref-safe, supports explicit product recipes + keyword fallback)
  const deductInventoryForItems = (orderItems: CartItem[]) => {
    const updated = inventoryRef.current.map(i => ({ ...i }));
    const touchedIds = new Set<number>();

    const deductByTarget = (predicate: (i: InventoryItem) => boolean, amount: number) => {
      if (amount <= 0) return;
      const target = updated.find(predicate);
      if (target && target.stock_qty > 0) {
        target.stock_qty = Math.max(0, Math.round((target.stock_qty - amount) * 100) / 100);
        touchedIds.add(target.id);
      }
    };

    orderItems.forEach(item => {
      if (item.giftCardMeta) return;
      const qty = Math.max(1, Number(item.qty || 1));
      const matchedProduct =
        productsRef.current.find(p => Number(p.id) === Number(item.productId)) ||
        productsRef.current.find(p => p.name.toLowerCase() === item.name.toLowerCase());

      if (matchedProduct && Array.isArray(matchedProduct.recipe) && matchedProduct.recipe.length > 0) {
        matchedProduct.recipe.forEach(r => {
          const useAmt = Math.max(0, Number(r.amount || 0)) * qty;
          if (useAmt <= 0) return;
          if (r.inventoryItemId !== undefined) {
            deductByTarget(i => Number(i.id) === Number(r.inventoryItemId), useAmt);
          } else if (r.ingredientName) {
            const ingLower = r.ingredientName.toLowerCase();
            deductByTarget(i => i.item_name.toLowerCase().includes(ingLower), useAmt);
          }
        });
        return;
      }

      const name = item.name.toLowerCase();
      if (name.includes('burger') || name.includes('mac') || name.includes('quarter') || name.includes('tasty')) {
        deductByTarget(i => i.item_name.includes('Broodjes'), qty);
        deductByTarget(i => i.item_name.includes('Rundvlees'), name.includes('double') ? qty * 2 : qty);
      }
      if (name.includes('chicken') || name.includes('kip') || name.includes('nugget')) {
        deductByTarget(i => i.item_name.includes('Kip'), qty);
      }
      if (name.includes('friet') || name.includes('menu')) {
        deductByTarget(i => i.item_name.includes('Friet'), Math.ceil(qty * 0.1));
      }
    });

    inventoryRef.current = updated;
    const invSnap = JSON.stringify(updated);
    cloudSnapshotsRef.current.inventory = invSnap;
    setInventory(updated);
    try {
      localStorage.setItem('wd_inventory', invSnap);
    } catch {}

    if (touchedIds.size > 0 && !currentPosUserRef.current?.is_shadowbanned && !tablesFrozenRef.current) {
      const changedItems = updated.filter(i => touchedIds.has(i.id));
      saveInventoryBatchToFirestore(changedItems).catch(() => {
        enqueueOfflineMutation({ type: 'inventory_batch', payload: changedItems });
      });
    }
  };

  // Process Checkout (POS + WerkPay)
  const processCheckout = async (
    method: 'workpay' | 'cash' | 'giftcard',
    orderType: 'dine_in' | 'takeaway' | 'delivery',
    identifier: string,
    paymentMeta: any
  ): Promise<{ success: boolean; message: string; order?: Order }> => {
    if (orderStopActive && (!currentPosUser || !currentPosUser.is_admin)) {
      return { success: false, message: 'Bestellingen zijn momenteel gepauzeerd door de bestelstop.' };
    }

    if (cart.length === 0) {
      return { success: false, message: 'Winkelwagen is leeg.' };
    }

    const rawTotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    let discountAmount = 0;
    if (appliedDiscount.type === 'percent') {
      discountAmount = rawTotal * (appliedDiscount.val / 100);
    } else if (appliedDiscount.type === 'fixed' || appliedDiscount.type === 'threshold') {
      discountAmount = Math.min(rawTotal, appliedDiscount.val);
    }
    const finalTotal = Math.max(0, rawTotal - discountAmount);

    let usedCardUidForCoins = normalizeCardUid(paymentMeta?.cardUid || '');

    // 1. If method is WerkPay: charge the bank account
    if (method === 'workpay') {
      const mode = paymentMeta?.mode || 'login';
      let chargedAccount: BankAccount | null = null;

      if (mode === 'quick') {
        if (!currentBankAccount) {
          return { success: false, message: 'Geen actief WerkPay account ingelogd!' };
        }
        // Strict Security: Require PIN verification even on quick pay!
        const pin = String(paymentMeta.pin || '').trim();
        if (!pin) {
          return { success: false, message: 'Voer uw 4-cijferige pincode in om de betaling te autoriseren.' };
        }
        const validPin = await verifyBankAccountSecretAsync(currentBankAccount, pin, 'both');
        if (!validPin) {
          return { success: false, message: 'Onjuiste pincode! Betaling op deze rekening is geweigerd.' };
        }
        chargedAccount = currentBankAccount;
      } else if (mode === 'login') {
        const username = paymentMeta.username?.trim().replace(/^@+/, '').toLowerCase();
        const password = paymentMeta.password?.trim();
        if (!username || !password) {
          return { success: false, message: 'Voer zowel gebruikersnaam als wachtwoord/pin in!' };
        }

        const localMatch = bankAccountsRef.current.find(
          (a) => String(a.username || '').trim().replace(/^@+/, '').toLowerCase() === username
        );
        if (localMatch && (await verifyBankAccountSecretAsync(localMatch, password, 'both'))) {
          chargedAccount = localMatch;
        }

        // Try live Firestore if not found locally
        if (!chargedAccount) {
          try {
            const allDbAccs = await getAllBankAccountsFromFirestore();
            const remoteMatch = allDbAccs.find(
              (a) => String(a.username || '').trim().replace(/^@+/, '').toLowerCase() === username
            );
            if (remoteMatch && (await verifyBankAccountSecretAsync(remoteMatch, password, 'both'))) {
              chargedAccount = remoteMatch;
            }
          } catch {}
        }
      } else if (mode === 'card' || mode === 'terminal') {
        const cleanUid = normalizeCardUid(paymentMeta.cardUid);
        const pin = String(paymentMeta.pin || '').trim();
        if (!cleanUid) {
          return { success: false, message: 'Geen pasnummer of RFID/NFC kaart gescand!' };
        }
        if (!pin) {
          return { success: false, message: 'Voer de 4-cijferige pincode van de bankpas in.' };
        }

        let cardAcc = bankAccountsRef.current.find((a) => accountMatchesUid(a, cleanUid)) || null;
        if (!cardAcc) {
          try {
            const allDbAccs = await getAllBankAccountsFromFirestore();
            cardAcc = allDbAccs.find((a) => accountMatchesUid(a, cleanUid)) || null;
          } catch {}
        }

        if (!cardAcc) {
          return {
            success: false,
            message: `Pas onbekend! NFC-pas (${cleanUid}) is nog niet gekoppeld aan een WerkPay account.`
          };
        }

        if (cardAcc.is_banned || cardAcc.is_suspended) {
          return { success: false, message: 'Deze WerkPay pas is geblokkeerd.' };
        }

        const pinMatches = await verifyBankAccountSecretAsync(cardAcc, pin, 'both');
        if (!pinMatches) {
          return { success: false, message: 'Onjuiste pincode voor deze NFC-pas!' };
        }

        chargedAccount = cardAcc;
      } else if (mode === 'qr_paid') {
        const qrTxId = paymentMeta?.qrTxId;
        const qrAccount = String(paymentMeta?.account || '').trim().toLowerCase();
        const qrAmount = Number(paymentMeta?.amount || 0);
        if (!qrTxId || !qrAccount || Math.abs(qrAmount - finalTotal) > 0.02) {
          return { success: false, message: 'WerkPay QR-betaling kon niet worden geverifieerd (bedrag of transactie komt niet overeen).' };
        }
        const currentBrandKey = activeBrand || 'koekploeg';
        const brandName = currentBrandKey === 'koekploeg' ? 'De Koekploeg' : 'Werkdonalds';
        paymentMeta.account = qrAccount;
        paymentMeta.qrTxId = qrTxId;
        paymentMeta.brand = currentBrandKey;
        paymentMeta.brandName = brandName;
      }

      if (mode !== 'qr_paid' && !chargedAccount) {
        logAuditAction('FOUTE_PIN_POGING', `Mislukte WerkPay betaalpoging bij afrekenen (${mode}).`);
        return { success: false, message: 'Ongeldige kaart, gebruikersnaam of pincode! Niemand mag zonder geldige autorisatie op een rekening betalen.' };
      }

      if (mode !== 'qr_paid' && chargedAccount) {

      if (chargedAccount.is_frozen) {
        return { success: false, message: `Deze WerkPay pas (@${chargedAccount.username}) staat tijdelijk op pauze (bevroren). Depauzeer eerst in WerkPay Bank.` };
      }

      if (!chargedAccount.is_admin && chargedAccount.balance < finalTotal) {
        return {
          success: false,
          message: `Onvoldoende WerkPay saldo! Huidig saldo is € ${chargedAccount.balance.toFixed(2)}, totaal is € ${finalTotal.toFixed(2)}.`
        };
      }

      // Atomic Firestore debit (for non-admin accounts)
      let newBal = chargedAccount.is_admin
        ? chargedAccount.balance
        : Math.max(0, Math.round((chargedAccount.balance - finalTotal) * 100) / 100);

      if (!chargedAccount.is_admin && finalTotal > 0) {
        try {
          const txRes = await adjustBankBalanceTransaction(chargedAccount.username, -finalTotal, chargedAccount);
          if (!txRes.success) {
            return { success: false, message: txRes.error || 'Betaling op WerkPay rekening geweigerd.' };
          }
          newBal = txRes.newBalance;
        } catch (err) {
          console.warn('Firestore checkout balance transaction fallback (queued offline):', err);
          enqueueOfflineMutation({
            type: 'bank_delta',
            payload: {
              username: chargedAccount.username,
              delta: -finalTotal,
              fallbackAccount: chargedAccount
            }
          });
        }
      }

      setBankAccounts(prev => prev.map(a => a.id === chargedAccount!.id ? { ...a, balance: newBal } : a));
      if (currentBankAccount && currentBankAccount.id === chargedAccount.id) {
        setCurrentBankAccount(prev => prev ? { ...prev, balance: newBal } : null);
      }

      // Determine brand for proper transaction logging
      const currentBrandKey = activeBrand || 'koekploeg';
      const isKoekploegBrand = currentBrandKey === 'koekploeg';
      const brandName = isKoekploegBrand ? 'De Koekploeg' : 'Werkdonalds';
      const toMerchant = `${brandName} Kassa`;
      const txLabel = `${brandName} Bestelling #${orderNo}`;

      // Add bank transaction
      const tx: BankTransaction = {
        id: Date.now(),
        from_account: chargedAccount.username,
        to_account: toMerchant,
        amount: finalTotal,
        label: txLabel,
        note: `Betaling via ${mode === 'terminal' ? 'DIY Pinapparaat' : mode === 'card' ? 'WerkPay Kaart' : 'WerkPay Login'} (${brandName})`,
        order_no: orderNo,
        when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
        timestamp: Date.now()
      };
      setBankTransactions(prev => [tx, ...prev]);

      saveBankTransactionToFirestore(tx).catch((err) => {
        console.warn('Firestore save bank transaction queued offline:', err);
        enqueueOfflineMutation({ type: 'bank_tx', payload: tx });
      });

      if (!usedCardUidForCoins && chargedAccount.card_uid) {
        usedCardUidForCoins = normalizeCardUid(chargedAccount.card_uid);
      }
      paymentMeta.account = chargedAccount.username;
      paymentMeta.balance_after = newBal;
      paymentMeta.brand = currentBrandKey;
      paymentMeta.brandName = brandName;
      }
    }

    // 1.5 Cash Payment Authorization & Amount Integrity
    let consumedCashRequestId: string | null = null;
    const sanitizedPaymentMeta: any = { ...(paymentMeta || {}) };
    delete sanitizedPaymentMeta.approvalPin;

    if (method === 'cash') {
      const hasActiveStaffAuth = managerOverride || canAccess('manager_override') || authorizeCashStaffUser(currentPosUser);
      const pinCheck = sanitizedPaymentMeta.rawApprovalPin || paymentMeta?.approvalPin
        ? await verifyCashApprovalPinAsync(paymentMeta?.approvalPin || sanitizedPaymentMeta.rawApprovalPin)
        : { valid: false };
      delete sanitizedPaymentMeta.rawApprovalPin;

      const reqId = typeof paymentMeta?.cashRequestId === 'string' ? paymentMeta.cashRequestId : '';
      const matchedReq = reqId
        ? cashRequests.find(r => r.id === reqId && r.status === 'approved')
        : undefined;
      const hasApprovedRequest = Boolean(
        matchedReq &&
        !matchedReq.consumedAt &&
        Math.abs(Number(matchedReq.total) - finalTotal) < 0.02
      );

      if (!hasActiveStaffAuth && !pinCheck.valid && !hasApprovedRequest) {
        logAuditAction(
          'CONTANT_BETALING_GEBLOKKEERD',
          `Onbevoegde contante betaling geblokkeerd voor #${orderNo} (€ ${finalTotal.toFixed(2)}) door ${currentPosUser?.username || 'niet-ingelogd'}.`
        );
        return {
          success: false,
          message: 'Contante betaling geweigerd: geldige kassamedewerker-bevoegdheid (cash_pay), goedkeurings-PIN of afstandsgoedkeuring vereist!'
        };
      }

      const receivedAmount = hasApprovedRequest && matchedReq?.received !== undefined
        ? Number(matchedReq.received)
        : Number(paymentMeta?.received);

      if (!Number.isFinite(receivedAmount) || receivedAmount < finalTotal - 0.01) {
        logAuditAction(
          'CONTANT_BEDRAG_ONGELDIG',
          `Ongeldig contant bedrag (€${Number.isFinite(receivedAmount) ? receivedAmount.toFixed(2) : 'NaN'}) voor order #${orderNo} (totaal €${finalTotal.toFixed(2)}).`
        );
        return {
          success: false,
          message: `Ontvangen contant bedrag is onvolledig (minimaal € ${finalTotal.toFixed(2)} vereist).`
        };
      }

      const verifiedChange = Math.max(0, Math.round((receivedAmount - finalTotal) * 100) / 100);
      const verifiedCashierName = hasApprovedRequest
        ? (matchedReq?.approvedBy || paymentMeta?.cashier || 'Kassamedewerker')
        : pinCheck.valid
        ? (pinCheck.approverName || 'Kassamedewerker')
        : (currentPosUser?.name || 'Kassamedewerker');

      sanitizedPaymentMeta.received = Math.round(receivedAmount * 100) / 100;
      sanitizedPaymentMeta.change = verifiedChange;
      sanitizedPaymentMeta.cashier = verifiedCashierName;
      sanitizedPaymentMeta.accepted_by = verifiedCashierName;
      if (hasApprovedRequest && matchedReq) {
        consumedCashRequestId = matchedReq.id;
      }

      logAuditAction(
        'CONTANT_BETALING_GOEDGEKEURD',
        `Contante betaling #${orderNo} (€ ${finalTotal.toFixed(2)}, ontvangen € ${receivedAmount.toFixed(2)}) geautoriseerd door ${verifiedCashierName}.`
      );
    }

    // 2. Gift card deduction
    if (method === 'giftcard') {
      const card = giftCards.find(g => g.code === paymentMeta.code && g.is_active);
      if (!card) return { success: false, message: 'Ongeldige cadeaubon!' };
      if (card.current_balance < finalTotal) {
        return { success: false, message: `Onvoldoende saldo op cadeaubon (${card.current_balance.toFixed(2)})` };
      }
      const nextBalance = Math.max(0, Math.round((card.current_balance - finalTotal) * 100) / 100);
      const updatedCard = { ...card, current_balance: nextBalance };
      setGiftCards(prev => prev.map(g => g.id === card.id ? updatedCard : g));
      try {
        await saveGiftCardToFirestore(updatedCard);
      } catch (err) {
        console.error('Gift card queued offline:', err);
        enqueueOfflineMutation({ type: 'gift_card', payload: updatedCard });
      }
    }

    // 2.5 Consume cash approval request immediately to prevent replay
    if (consumedCashRequestId) {
      const consumedAt = Date.now();
      let consumedReqObj: CashPaymentRequest | null = null;
      const nextReqs = cashRequests.map(r => {
        if (r.id === consumedCashRequestId) {
          consumedReqObj = { ...r, status: 'consumed' as const, consumedAt };
          return consumedReqObj;
        }
        return r;
      });
      syncCashRequests(nextReqs);
      if (consumedReqObj) {
        saveCashRequestToFirestore(consumedReqObj).catch((err) => {
          console.warn('Firestore consume cash request queued offline:', err);
          enqueueOfflineMutation({ type: 'cash_request', payload: consumedReqObj! });
        });
      }
    }

    // 3. Create the order
    const orderItems = cart.map(x => {
      const matchedProd = products.find(p => p.id === x.productId || p.name === x.name);
      const allergens = x.allergens && x.allergens.length > 0 ? x.allergens : matchedProd?.allergens;
      return {
        name: x.name,
        qty: x.qty,
        price: x.price,
        itemNote: x.itemNote,
        ...(allergens && allergens.length > 0 ? { allergens } : {})
      };
    });

    const newOrder: Order = {
      id: Date.now(),
      no: orderNo,
      items: orderItems,
      total: finalTotal,
      discount: discountAmount,
      orderType,
      identifier: identifier || (orderType === 'dine_in' ? 'Tafel -' : 'Afhaal'),
      notes: sanitizedPaymentMeta?.note || '',
      paymentMethod: method,
      paymentMeta: sanitizedPaymentMeta,
      cashier: sanitizedPaymentMeta?.accepted_by || currentPosUser?.name || 'Kassa',
      status: 'new',
      time: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };

    setOrders(prev => [newOrder, ...prev]);
    setOrderNo(prev => prev + 1);

    // 4. Deduct inventory & empty cart
    deductInventoryForItems(cart);

    // If a discount voucher was applied, mark it used in loyalty system
    if (appliedDiscount.code) {
      redeemVoucherAnyCustomer(appliedDiscount.code, newOrder.no);
    }

    // Award loyalty coins to customer if linked manually OR via linked NFC card UID
    if (paymentMeta?.loyaltyPhone) {
      addCoinsToCustomer(paymentMeta.loyaltyPhone, finalTotal);
    } else if (usedCardUidForCoins) {
      const loyaltyByCard = findLoyaltyCustomerByNfcUid(usedCardUidForCoins);
      if (loyaltyByCard) {
        addCoinsToCustomer(loyaltyByCard.phone, finalTotal);
      }
    }

    const giftCardCartItems = cart.filter(x => x.giftCardMeta);
    emptyCart();

    // Activate any gift cards purchased in this paid cart order
    const activatedGiftCards: Array<{
      code: string;
      current_balance: number;
      initial_balance: number;
      sender_name: string;
      recipient_name?: string;
      message?: string;
    }> = [];
    if (giftCardCartItems.length > 0) {
      const activatedCodes: string[] = [];
      for (const gcItem of giftCardCartItems) {
        const meta = gcItem.giftCardMeta!;
        const count = Math.max(1, Math.min(20, Number(gcItem.qty || 1)));
        const amount = Math.round(Number(gcItem.price) * 100) / 100;
        const sender = meta.senderName || currentBankAccount?.account_holder || currentPosUser?.name || 'Werkdonalds';
        const message = meta.message || `Gekocht bij bestelling #${newOrder.no}`;
        for (let i = 0; i < count; i++) {
          const baseCode = (meta.code || '').trim().toUpperCase();
          const finalCode = i === 0 && baseCode && !giftCardsRef.current.some(g => g.code.toUpperCase() === baseCode)
            ? baseCode
            : `GC-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
          try {
            await createGiftCard(
              finalCode,
              amount,
              sender,
              meta.recipientName || undefined,
              meta.recipientPhone || undefined,
              message
            );
            activatedCodes.push(finalCode);
            activatedGiftCards.push({
              code: finalCode,
              current_balance: amount,
              initial_balance: amount,
              sender_name: sender,
              recipient_name: meta.recipientName || undefined,
              message
            });
            logAuditAction(
              'CADEAUKAART_UIT_WINKELMAND_GEACTIVEERD',
              `Cadeaukaart ${finalCode} (€ ${Number(gcItem.price).toFixed(2)}) geactiveerd via betaalde bestelling #${newOrder.no}.`
            );
          } catch (err) {
            console.error('Error activating gift card from cart order:', err);
          }
        }
      }
      if (activatedCodes.length > 0) {
        showToast(
          `🎁 Cadeaukaart${activatedCodes.length > 1 ? 'en' : ''} geactiveerd: ${activatedCodes.join(', ')}`,
          'success'
        );
      }
    }

    // Broadcast thank-you confirmation to paired Kassa Klanten Scherm
    publishCustomerDisplaySnapshot({
      no: newOrder.no,
      total: finalTotal,
      ts: Date.now()
    });

    // 5. Audio chime & print receipt (volgt account-regels & auto apparaat-detectie)
    AudioFX.bell();
    const allowedToPrint = canAccountPrintWithConfig(currentPosUserRef.current, method, receiptPrinterConfig);
    const shouldShowPopup =
      receiptPrinterConfig.showReceiptPopup !== false &&
      !(receiptPrinterConfig.hidePopupForBlockedAccounts && !allowedToPrint);

    if (shouldShowPopup) {
      setActiveReceiptOrder(newOrder);
    } else {
      if (receiptPrinterConfig.autoPrintOnOrder && allowedToPrint) {
        printOrderSmart(newOrder)
          .then((res) => {
            if (activatedGiftCards.length > 0 && res.success) {
              activatedGiftCards.forEach((gc, idx) => {
                window.setTimeout(() => {
                  printGiftCardReceipt(gc, { openPreviewOnFallback: false }).catch(() => {});
                }, 1400 * (idx + 1));
              });
            }
          })
          .catch(() => {});
      }
      setTrackedOrderNo(newOrder.no);
    }
    addMyOrderNumber(newOrder.no);

    // 6. Push to Firebase Cloud Firestore (with Offline Queue fallback)
    try {
      await saveOrderToFirestore(newOrder);
    } catch (err) {
      console.warn('Firestore insert order queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: newOrder });
    }

    // Instant cross-tab broadcast for other open windows
    broadcastSync('SYNC_ORDER_NEW', newOrder);

    return {
      success: true,
      message: `Bestelling #${newOrder.no} is succesvol geplaatst!`,
      order: newOrder
    };
  };

  // SumUp Standalone Terminal Payment (en optionele mobiele keukenbestelling)
  const processSumUpPayment = async (params: {
    amount: number;
    tipAmount?: number;
    description?: string;
    method: 'workpay' | 'cash';
    paymentMeta?: any;
    sendToKitchen?: boolean;
    orderType?: 'dine_in' | 'takeaway' | 'delivery';
    identifier?: string;
    items?: OrderItem[];
    notes?: string;
  }): Promise<{ success: boolean; message: string; order?: Order }> => {
    if (params.sendToKitchen && orderStopActive && (!currentPosUser || !currentPosUser.is_admin)) {
      return { success: false, message: 'Bestellingen zijn momenteel gepauzeerd door de bestelstop.' };
    }

    const baseAmount = Math.round((Number(params.amount) || 0) * 100) / 100;
    const tipAmount = Math.round((Number(params.tipAmount) || 0) * 100) / 100;
    const finalTotal = Math.round((baseAmount + tipAmount) * 100) / 100;

    if (finalTotal <= 0) {
      return { success: false, message: 'Voer een geldig bedrag hoger dan € 0,00 in.' };
    }

    const desc = (params.description || '').trim() || 'WerkPin Betaling';
    const currentBrandKey = activeBrand || 'koekploeg';
    const isKoekploegBrand = currentBrandKey === 'koekploeg';
    const brandName = isKoekploegBrand ? 'De Koekploeg' : 'Werkdonalds';
    const rawApprovalPin = params.paymentMeta?.approvalPin ? String(params.paymentMeta.approvalPin) : '';
    const meta: any = {
      ...(params.paymentMeta || {}),
      isSumUp: true,
      sumupDescription: desc,
      baseAmount,
      tipAmount,
      brand: currentBrandKey,
      brandName
    };
    delete meta.approvalPin;

    if (params.method === 'cash') {
      const hasCashStaffAuth = managerOverride || canAccess('manager_override') || authorizeCashStaffUser(currentPosUser);
      const pinCheck = rawApprovalPin ? await verifyCashApprovalPinAsync(rawApprovalPin) : { valid: false };

      if (!hasCashStaffAuth && !pinCheck.valid) {
        logAuditAction(
          'WERKPIN_CONTANT_GEBLOKKEERD',
          `Onbevoegde WerkPin contante betaling (€ ${finalTotal.toFixed(2)}) geblokkeerd voor ${currentPosUser?.username || 'gast'}.`
        );
        return {
          success: false,
          message: 'Geen contant-bevoegdheid (cash_pay). Voer eerst een bevoegde medewerker PIN in.'
        };
      }

      const receivedAmount = Number(meta.received);
      if (!Number.isFinite(receivedAmount) || receivedAmount < finalTotal - 0.01) {
        return {
          success: false,
          message: `Ontvangen contant bedrag is lager dan € ${finalTotal.toFixed(2)}.`
        };
      }

      const approver = pinCheck.valid
        ? (pinCheck.approverName || 'Medewerker')
        : (currentPosUser?.name || 'WerkPin Kassier');
      meta.received = Math.round(receivedAmount * 100) / 100;
      meta.change = Math.max(0, Math.round((receivedAmount - finalTotal) * 100) / 100);
      meta.accepted_by = approver;
      meta.cashier = approver;

      logAuditAction(
        'WERKPIN_CONTANT_GOEDGEKEURD',
        `WerkPin contante betaling #${orderNo} (€ ${finalTotal.toFixed(2)}) geaccepteerd door ${approver}.`
      );
    }

    if (params.method === 'workpay') {
      const mode = meta.mode || 'terminal';
      let chargedAccount: BankAccount | null = null;

      if (mode === 'quick') {
        if (!currentBankAccount) {
          return { success: false, message: 'Geen actief WerkPay account ingelogd!' };
        }
        const pin = String(meta.pin || '').trim();
        if (!pin) return { success: false, message: 'Voer de 4-cijferige pincode in.' };
        const validPin = await verifyBankAccountSecretAsync(currentBankAccount, pin, 'both');
        if (!validPin) return { success: false, message: 'Onjuiste pincode!' };
        chargedAccount = currentBankAccount;
      } else if (mode === 'login') {
        const username = String(meta.username || '').trim().replace(/^@+/, '').toLowerCase();
        const password = String(meta.password || '').trim();
        if (!username || !password) {
          return { success: false, message: 'Vul gebruikersnaam en wachtwoord/PIN in.' };
        }
        const localMatch = bankAccountsRef.current.find(
          (a) => String(a.username || '').trim().replace(/^@+/, '').toLowerCase() === username
        );
        if (localMatch && (await verifyBankAccountSecretAsync(localMatch, password, 'both'))) {
          chargedAccount = localMatch;
        }
        if (!chargedAccount) {
          try {
            const allDbAccs = await getAllBankAccountsFromFirestore();
            const remoteMatch = allDbAccs.find(
              (a) => String(a.username || '').trim().replace(/^@+/, '').toLowerCase() === username
            );
            if (remoteMatch && (await verifyBankAccountSecretAsync(remoteMatch, password, 'both'))) {
              chargedAccount = remoteMatch;
            }
          } catch {}
        }
      } else {
        const cleanUid = normalizeCardUid(meta.cardUid);
        const pin = String(meta.pin || '').trim();
        if (!cleanUid) return { success: false, message: 'Geen pasnummer of NFC kaart gescand!' };
        if (!pin) return { success: false, message: 'Voer de 4-cijferige pincode in.' };

        let cardAcc = bankAccountsRef.current.find((a) => accountMatchesUid(a, cleanUid)) || null;
        if (!cardAcc) {
          try {
            const allDbAccs = await getAllBankAccountsFromFirestore();
            cardAcc = allDbAccs.find((a) => accountMatchesUid(a, cleanUid)) || null;
          } catch {}
        }

        if (!cardAcc) {
          return {
            success: false,
            message: `Pas onbekend! NFC-pas (${cleanUid}) is nog niet gekoppeld aan een WerkPay account.`
          };
        }

        if (cardAcc.is_banned || cardAcc.is_suspended) {
          return { success: false, message: 'Deze WerkPay pas is geblokkeerd.' };
        }

        const pinMatches = await verifyBankAccountSecretAsync(cardAcc, pin, 'both');
        if (!pinMatches) {
          return { success: false, message: 'Onjuiste pincode voor deze NFC-pas!' };
        }

        chargedAccount = cardAcc;
      }

      if (!chargedAccount) {
        return { success: false, message: 'Ongeldige kaart, gebruiker of pincode!' };
      }

      if (!chargedAccount.is_admin && chargedAccount.balance < finalTotal) {
        return {
          success: false,
          message: `Onvoldoende saldo! Saldo is € ${chargedAccount.balance.toFixed(2)}, gevraagd is € ${finalTotal.toFixed(2)}.`
        };
      }

      let newBal = chargedAccount.is_admin
        ? chargedAccount.balance
        : Math.max(0, Math.round((chargedAccount.balance - finalTotal) * 100) / 100);

      if (!chargedAccount.is_admin && finalTotal > 0) {
        try {
          const txRes = await adjustBankBalanceTransaction(chargedAccount.username, -finalTotal, chargedAccount);
          if (!txRes.success) {
            return { success: false, message: txRes.error || 'WerkPin betaling op WerkPay rekening mislukt.' };
          }
          newBal = txRes.newBalance;
        } catch (err) {
          console.warn('Firestore WerkPin balance transaction queued offline:', err);
          enqueueOfflineMutation({
            type: 'bank_delta',
            payload: {
              username: chargedAccount.username,
              delta: -finalTotal,
              fallbackAccount: chargedAccount
            }
          });
        }
      }

      setBankAccounts(prev => prev.map(a => a.id === chargedAccount!.id ? { ...a, balance: newBal } : a));
      if (currentBankAccount && currentBankAccount.id === chargedAccount.id) {
        setCurrentBankAccount(prev => prev ? { ...prev, balance: newBal } : null);
      }

      const tx: BankTransaction = {
        id: Date.now(),
        from_account: chargedAccount.username,
        to_account: `${brandName} WerkPin`,
        amount: finalTotal,
        label: `WerkPin: ${desc} (#${orderNo})`,
        note: `WerkPin terminal via ${mode === 'terminal' ? 'Pico W Pinapparaat' : mode === 'card' ? 'NFC Pas' : 'WerkPay'} (${brandName})`,
        order_no: orderNo,
        when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
        timestamp: Date.now()
      };
      setBankTransactions(prev => [tx, ...prev]);

      saveBankTransactionToFirestore(tx).catch((err) => {
        console.warn('Firestore SumUp tx queued offline:', err);
        enqueueOfflineMutation({ type: 'bank_tx', payload: tx });
      });

      meta.account = chargedAccount.username;
      meta.balance_after = newBal;
    }

    const sendToKitchen = Boolean(params.sendToKitchen);
    const sumupItems: OrderItem[] = (params.items && params.items.length > 0)
      ? params.items.map(it => ({
          ...it,
          done: sendToKitchen ? false : true,
          stage: sendToKitchen ? ('wachten' as OrderItemStage) : ('klaar' as OrderItemStage)
        }))
      : [
          {
            name: desc,
            qty: 1,
            price: baseAmount,
            done: sendToKitchen ? false : true,
            stage: sendToKitchen ? ('wachten' as OrderItemStage) : ('klaar' as OrderItemStage)
          }
        ];

    if (tipAmount > 0) {
      sumupItems.push({
        name: 'Fooi (WerkPin)',
        qty: 1,
        price: tipAmount,
        done: true,
        stage: 'klaar'
      });
    }

    const newOrder: Order = {
      id: Date.now(),
      no: orderNo,
      items: sumupItems,
      total: finalTotal,
      discount: 0,
      orderType: params.orderType || 'takeaway',
      identifier: (params.identifier || '').trim() || desc,
      notes: (params.notes || '').trim() || `WerkPin Terminal (${currentPosUser?.name || 'Medewerker'})`,
      paymentMethod: params.method,
      paymentMeta: meta,
      cashier: meta.accepted_by || currentPosUser?.name || 'WerkPin Terminal',
      status: sendToKitchen ? 'new' : 'afgehaald',
      time: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };

    setOrders(prev => [newOrder, ...prev]);
    setOrderNo(prev => prev + 1);
    if (sendToKitchen && params.items && params.items.length > 0) {
      deductInventoryForItems(
        params.items.map((it, idx) => ({
          id: `sumup_${Date.now()}_${idx}`,
          productId: 0,
          name: it.name,
          price: it.price,
          qty: it.qty,
          itemNote: it.itemNote
        }))
      );
    }
    AudioFX.bell();

    try {
      await saveOrderToFirestore(newOrder);
    } catch (err) {
      console.warn('Firestore SumUp order queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: newOrder });
    }

    broadcastSync('SYNC_ORDER_NEW', newOrder);

    return {
      success: true,
      message: `WerkPin betaling #${newOrder.no} (€ ${finalTotal.toFixed(2)}) geslaagd!`,
      order: newOrder
    };
  };

  const refundSumUpTransaction = async (targetOrderNo: number): Promise<{ success: boolean; message: string }> => {
    const targetOrder = ordersRef.current.find(o => o.no === targetOrderNo);
    if (!targetOrder) {
      return { success: false, message: 'Transactie niet gevonden.' };
    }
    if (targetOrder.status === 'cancelled' || targetOrder.status === 'geannuleerd' || targetOrder.paymentMeta?.refunded) {
      return { success: false, message: 'Deze transactie is al terugbetaald/geannuleerd.' };
    }

    const refundedBy = currentPosUser?.name || 'Medewerker';
    const nextMeta = {
      ...(targetOrder.paymentMeta || {}),
      refunded: true,
      refundedAt: Date.now(),
      refundedBy
    };

    if (targetOrder.paymentMethod === 'workpay' && targetOrder.paymentMeta?.account) {
      const accUsername = targetOrder.paymentMeta.account.toLowerCase();
      let acc = bankAccountsRef.current.find(a => a.username.toLowerCase() === accUsername) || null;
      if (!acc) {
        try {
          const allDbAccs = await getAllBankAccountsFromFirestore();
          acc = allDbAccs.find(a => a.username.toLowerCase() === accUsername) || null;
        } catch {}
      }

      if (acc) {
        let nextBalance = acc.is_admin
          ? acc.balance
          : Math.round((acc.balance + targetOrder.total) * 100) / 100;

        if (!acc.is_admin && targetOrder.total > 0) {
          try {
            const res = await adjustBankBalanceTransaction(acc.username, targetOrder.total, acc);
            if (res.success) nextBalance = res.newBalance;
          } catch {
            enqueueOfflineMutation({
              type: 'bank_delta',
              payload: { username: acc.username, delta: targetOrder.total, fallbackAccount: acc }
            });
          }
        }

        setBankAccounts(prev => prev.map(a => a.id === acc!.id ? { ...a, balance: nextBalance } : a));
        if (currentBankAccount && currentBankAccount.id === acc.id) {
          setCurrentBankAccount(prev => prev ? { ...prev, balance: nextBalance } : null);
        }

        const refundTx: BankTransaction = {
          id: Date.now(),
          from_account: `${targetOrder.paymentMeta?.brandName || 'Werkdonalds'} WerkPin`,
          to_account: acc.username,
          amount: targetOrder.total,
          label: `Terugbetaling #${targetOrder.no}`,
          note: `WerkPin refund door ${refundedBy}`,
          order_no: targetOrder.no,
          when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
          timestamp: Date.now()
        };
        setBankTransactions(prev => [refundTx, ...prev]);

        saveBankTransactionToFirestore(refundTx).catch(() => {
          enqueueOfflineMutation({ type: 'bank_tx', payload: refundTx });
        });
      }
    }

    const now = Date.now();
    const updatedOrder: Order = {
      ...targetOrder,
      status: 'geannuleerd',
      paymentMeta: nextMeta,
      updatedAt: now
    };
    setOrders(prev => prev.map(o => o.no === targetOrderNo ? updatedOrder : o));
    recordLocalOrderMutation(targetOrderNo, { status: 'geannuleerd' });
    broadcastSync('SYNC_ORDER_STATUS', { orderNo: targetOrderNo, status: 'geannuleerd', updatedAt: now });

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch {
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }

    logAuditAction('WERKPIN_REFUND', `Transactie #${targetOrderNo} (€ ${targetOrder.total.toFixed(2)}) terugbetaald door ${refundedBy}.`);
    return {
      success: true,
      message: targetOrder.paymentMethod === 'workpay' && targetOrder.paymentMeta?.account
        ? `€ ${targetOrder.total.toFixed(2)} teruggeboekt naar @${targetOrder.paymentMeta.account}!`
        : `€ ${targetOrder.total.toFixed(2)} (contant/bon #${targetOrderNo}) terugbetaald!`
    };
  };

  const refundToWerkPayAccount = async (params: {
    amount: number;
    accountUsername?: string;
    cardUid?: string;
    description?: string;
  }): Promise<{
    success: boolean;
    message: string;
    account?: BankAccount;
    transaction?: BankTransaction;
    newBalance?: number;
  }> => {
    const safeAmount = Math.round((Number(params.amount) || 0) * 100) / 100;
    if (!Number.isFinite(safeAmount) || safeAmount <= 0 || safeAmount > 100000) {
      return { success: false, message: 'Voer een geldig terugboek-bedrag hoger dan € 0,00 in.' };
    }

    const cleanUser = (params.accountUsername || '').trim().replace(/^@+/, '').toLowerCase();
    const cleanUid = normalizeCardUid(params.cardUid || '');
    if (!cleanUser && !cleanUid) {
      return { success: false, message: 'Scan eerst een NFC-pas of kies een WerkPay account.' };
    }

    const findMatch = (list: BankAccount[]) => {
      if (cleanUser) {
        return list.find((a) => String(a.username || '').trim().toLowerCase() === cleanUser) || null;
      }
      return list.find((a) => accountMatchesUid(a, cleanUid)) || null;
    };

    let targetAcc = findMatch(bankAccountsRef.current);
    if (!targetAcc) {
      try {
        const allDbAccs = await getAllBankAccountsFromFirestore();
        targetAcc = findMatch(allDbAccs);
      } catch {}
    }

    if (!targetAcc) {
      return {
        success: false,
        message: cleanUid
          ? `Pas onbekend! NFC-pas (${cleanUid}) is nog niet gekoppeld aan een WerkPay account.`
          : `WerkPay account @${cleanUser} niet gevonden.`
      };
    }

    if (targetAcc.is_banned || targetAcc.is_suspended) {
      return { success: false, message: `Account @${targetAcc.username} is geblokkeerd.` };
    }

    let newBal = targetAcc.is_admin
      ? targetAcc.balance
      : Math.round((targetAcc.balance + safeAmount) * 100) / 100;

    if (!targetAcc.is_admin) {
      try {
        const txRes = await adjustBankBalanceTransaction(targetAcc.username, safeAmount, targetAcc);
        if (!txRes.success) {
          return { success: false, message: txRes.error || 'Terugboeking naar WerkPay mislukt.' };
        }
        newBal = txRes.newBalance;
      } catch (err) {
        console.warn('Firestore direct refund transaction queued offline:', err);
        enqueueOfflineMutation({
          type: 'bank_delta',
          payload: {
            username: targetAcc.username,
            delta: safeAmount,
            fallbackAccount: targetAcc
          }
        });
      }
    }

    setBankAccounts((prev) => prev.map((a) => (a.id === targetAcc!.id ? { ...a, balance: newBal } : a)));
    if (currentBankAccount && currentBankAccount.id === targetAcc.id) {
      setCurrentBankAccount((prev) => (prev ? { ...prev, balance: newBal } : null));
    }

    const currentBrandKey = activeBrand || 'koekploeg';
    const brandName = currentBrandKey === 'koekploeg' ? 'De Koekploeg' : 'Werkdonalds';
    const refundedBy = currentPosUser?.name || 'Medewerker';
    const cleanDesc = (params.description || '').trim();

    const refundTx: BankTransaction = {
      id: Date.now(),
      from_account: `${brandName} WerkPin Terugboeking`,
      to_account: targetAcc.username,
      amount: safeAmount,
      label: cleanDesc ? `Terugboeking: ${cleanDesc}` : 'WerkPin Terugboeking',
      note: `Direct teruggeboekt via WerkPin${cleanUid ? ` (Pas ${cleanUid})` : ''} door ${refundedBy}`,
      when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };
    setBankTransactions((prev) => [refundTx, ...prev]);

    saveBankTransactionToFirestore(refundTx).catch((err) => {
      console.warn('Firestore direct refund tx queued offline:', err);
      enqueueOfflineMutation({ type: 'bank_tx', payload: refundTx });
    });

    AudioFX.bell();
    logAuditAction(
      'WERKPIN_DIRECTE_TERUGBOEKING',
      `€ ${safeAmount.toFixed(2)} teruggeboekt naar ${targetAcc.account_holder} (@${targetAcc.username}) door ${refundedBy}${cleanDesc ? ` (${cleanDesc})` : ''}.`
    );

    return {
      success: true,
      message: `€ ${safeAmount.toFixed(2)} teruggeboekt naar ${targetAcc.account_holder} (@${targetAcc.username})!`,
      account: targetAcc,
      transaction: refundTx,
      newBalance: newBal
    };
  };

  const updateOrderStatus = async (orderNum: number, newStatus: OrderStatus) => {
    const now = Date.now();
    const currentOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!currentOrder) return;

    let items = currentOrder.items;
    let updatedItemsList: any[] | undefined = undefined;

    if (newStatus === 'klaar' || newStatus === 'done') {
      items = currentOrder.items.map(it => ({
        ...it,
        stage: 'klaar' as OrderItemStage,
        done: true
      }));
      updatedItemsList = items;
    } else if (newStatus === 'inpakken') {
      items = currentOrder.items.map(it => ({
        ...it,
        stage: (it.stage === 'wachten' || it.stage === 'bereiden') ? ('inpakken' as OrderItemStage) : it.stage
      }));
      updatedItemsList = items;
    }

    const updatedOrder: Order = {
      ...currentOrder,
      status: newStatus,
      items,
      updatedAt: now
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    recordLocalOrderMutation(orderNum, { status: newStatus, items: updatedItemsList });

    const wasAlreadyDone = currentOrder.status === 'done' || currentOrder.status === 'klaar';
    if ((newStatus === 'done' || newStatus === 'klaar') && !wasAlreadyDone && currentOrder.orderType !== 'delivery') {
      guardedSpeakOrder(orderNum, currentOrder.identifier, currentOrder.orderType);
    }

    broadcastSync('SYNC_ORDER_STATUS', { orderNo: orderNum, status: newStatus, items: updatedItemsList, updatedAt: now });

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore order status queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const updateOrderDeliveryMeta = async (
    orderNum: number,
    patch: {
      deliveryStatus?: 'wachten' | 'klaar' | 'onderweg' | 'bezorgd';
      driverName?: string;
      driverUsername?: string;
      claimedAt?: number;
      deliveryEtaMin?: number;
      etaTargetAt?: number;
      dispatchedAt?: number;
      deliveredAt?: number;
    }
  ) => {
    const now = Date.now();
    const currentOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!currentOrder) return;

    const nextPaymentMeta = {
      ...(currentOrder.paymentMeta || {}),
      ...(patch.deliveryStatus !== undefined ? { deliveryStatus: patch.deliveryStatus } : {}),
      ...(patch.driverName !== undefined ? { driverName: patch.driverName.trim().slice(0, 80) } : {}),
      ...(patch.driverUsername !== undefined ? { driverUsername: patch.driverUsername.trim().toLowerCase().slice(0, 64) } : {}),
      ...(patch.claimedAt !== undefined ? { claimedAt: patch.claimedAt } : {}),
      ...(patch.deliveryEtaMin !== undefined ? { deliveryEtaMin: patch.deliveryEtaMin } : {}),
      ...(patch.etaTargetAt !== undefined ? { etaTargetAt: patch.etaTargetAt } : {}),
      ...(patch.dispatchedAt !== undefined ? { dispatchedAt: patch.dispatchedAt } : {}),
      ...(patch.deliveredAt !== undefined ? { deliveredAt: patch.deliveredAt } : {}),
    };

    const updatedOrder: Order = {
      ...currentOrder,
      paymentMeta: nextPaymentMeta,
      updatedAt: now,
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    broadcastSync('SYNC_ORDER_STATUS', { orderNo: orderNum, status: updatedOrder.status, updatedAt: now });

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore delivery meta queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const claimDeliveryOrder = async (orderNum: number): Promise<{ success: boolean; message: string }> => {
    const activeUser = currentPosUserRef.current;
    if (!activeUser || activeUser.username === 'bestel_kassa' || activeUser.username === 'klant') {
      return { success: false, message: 'Log eerst in als bezorger of medewerker om een bestelling te nemen.' };
    }
    const myUsername = activeUser.username.trim().toLowerCase();
    const myName = activeUser.name.trim() || myUsername;

    const currentOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!currentOrder || currentOrder.orderType !== 'delivery') {
      return { success: false, message: 'Bezorgbestelling niet gevonden.' };
    }

    // Check local cache first
    const localOwner = String(currentOrder.paymentMeta?.driverUsername || '').trim().toLowerCase();
    if (localOwner && localOwner !== myUsername) {
      return { success: false, message: `Deze bestelling is al genomen door ${currentOrder.paymentMeta?.driverName || localOwner}.` };
    }

    // Verify against latest cloud document so two drivers cannot double-claim
    try {
      const remoteDoc = await fsGetDoc<Order>('orders', String(orderNum));
      if (remoteDoc) {
        const remoteOwner = String(remoteDoc.paymentMeta?.driverUsername || '').trim().toLowerCase();
        if (remoteOwner && remoteOwner !== myUsername) {
          return {
            success: false,
            message: `Deze bestelling is net genomen door ${remoteDoc.paymentMeta?.driverName || remoteOwner}.`
          };
        }
      }
    } catch {
      // Allow local fallback when offline
    }

    const now = Date.now();
    const etaMin = currentOrder.paymentMeta?.deliveryEtaMin || 20;
    const etaTargetAt = currentOrder.paymentMeta?.etaTargetAt || (now + etaMin * 60 * 1000);

    await updateOrderDeliveryMeta(orderNum, {
      driverUsername: myUsername,
      driverName: myName,
      claimedAt: now,
      deliveryEtaMin: etaMin,
      etaTargetAt,
      deliveryStatus: currentOrder.paymentMeta?.deliveryStatus || (currentOrder.status === 'klaar' || currentOrder.status === 'done' ? 'klaar' : 'wachten')
    });

    return { success: true, message: `Bestelling #${orderNum} is nu aan jou gekoppeld!` };
  };

  const releaseDeliveryOrder = async (orderNum: number): Promise<{ success: boolean; message: string }> => {
    const activeUser = currentPosUserRef.current;
    const currentOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!currentOrder) return { success: false, message: 'Bestelling niet gevonden.' };
    const myUsername = String(activeUser?.username || '').trim().toLowerCase();
    const owner = String(currentOrder.paymentMeta?.driverUsername || '').trim().toLowerCase();
    if (owner && owner !== myUsername && !activeUser?.is_admin && !activeUser?.perms?.includes('manager')) {
      return { success: false, message: `Alleen ${currentOrder.paymentMeta?.driverName || owner} of een manager kan deze bestelling vrijgeven.` };
    }

    const nextPaymentMeta = { ...(currentOrder.paymentMeta || {}) };
    delete nextPaymentMeta.driverName;
    delete nextPaymentMeta.driverUsername;
    delete nextPaymentMeta.claimedAt;
    if (nextPaymentMeta.deliveryStatus === 'onderweg') {
      nextPaymentMeta.deliveryStatus = currentOrder.status === 'klaar' || currentOrder.status === 'done' ? 'klaar' : 'wachten';
      delete nextPaymentMeta.dispatchedAt;
    }

    const updatedOrder: Order = {
      ...currentOrder,
      paymentMeta: nextPaymentMeta,
      updatedAt: Date.now()
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try { localStorage.setItem('wd_orders', JSON.stringify(next)); } catch {}
      return next;
    });

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
    return { success: true, message: `Bestelling #${orderNum} is weer vrijgegeven voor andere bezorgers.` };
  };

  const updateOrderItemStage = async (orderNum: number, itemIndex: number, stage: OrderItemStage) => {
    const now = Date.now();
    const targetOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!targetOrder) return;

    const nextItems = [...targetOrder.items];
    if (nextItems[itemIndex]) {
      nextItems[itemIndex] = {
        ...nextItems[itemIndex],
        stage,
        done: stage === 'klaar'
      };
    }

    const calculatedNextStatus = getMajorityStatus(nextItems);
    const statusChanged = targetOrder.status !== calculatedNextStatus;
    const updatedOrder: Order = {
      ...targetOrder,
      items: nextItems,
      status: statusChanged ? calculatedNextStatus : targetOrder.status,
      updatedAt: now
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    recordLocalOrderMutation(orderNum, { items: nextItems });
    broadcastSync('SYNC_ORDER_ITEMS', { orderNo: orderNum, items: nextItems, updatedAt: now });

    if (statusChanged) {
      recordLocalOrderMutation(orderNum, { status: calculatedNextStatus });
      broadcastSync('SYNC_ORDER_STATUS', { orderNo: orderNum, status: calculatedNextStatus, updatedAt: now });

      if (calculatedNextStatus === 'klaar' && targetOrder.orderType !== 'delivery') {
        guardedSpeakOrder(orderNum, targetOrder.identifier, targetOrder.orderType);
      }
    }

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore order item stage queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const toggleOrderItemDone = async (orderNum: number, itemIndex: number) => {
    const now = Date.now();
    const targetOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!targetOrder) return;

    const nextItems = [...targetOrder.items];
    if (nextItems[itemIndex]) {
      const nextDone = !nextItems[itemIndex].done;
      nextItems[itemIndex] = {
        ...nextItems[itemIndex],
        done: nextDone,
        stage: nextDone ? 'klaar' : 'wachten'
      };
    }

    const calculatedNextStatus = getMajorityStatus(nextItems);
    const statusChanged = targetOrder.status !== calculatedNextStatus;
    const updatedOrder: Order = {
      ...targetOrder,
      items: nextItems,
      status: statusChanged ? calculatedNextStatus : targetOrder.status,
      updatedAt: now
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    recordLocalOrderMutation(orderNum, { items: nextItems });
    broadcastSync('SYNC_ORDER_ITEMS', { orderNo: orderNum, items: nextItems, updatedAt: now });

    if (statusChanged) {
      recordLocalOrderMutation(orderNum, { status: calculatedNextStatus });
      broadcastSync('SYNC_ORDER_STATUS', { orderNo: orderNum, status: calculatedNextStatus, updatedAt: now });

      if (calculatedNextStatus === 'klaar' && targetOrder.orderType !== 'delivery') {
        guardedSpeakOrder(orderNum, targetOrder.identifier, targetOrder.orderType);
      }
    }

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore toggleOrderItemDone queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const toggleOrderPrio = async (orderNum: number) => {
    const now = Date.now();
    const targetOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!targetOrder) return;

    const targetPrio = !targetOrder.isPrio;
    const updatedOrder: Order = { ...targetOrder, isPrio: targetPrio, updatedAt: now };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    recordLocalOrderMutation(orderNum, { isPrio: targetPrio });
    broadcastSync('SYNC_ORDER_PRIO', { orderNo: orderNum, isPrio: targetPrio, updatedAt: now });

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore toggleOrderPrio queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const toggleOrderKitchenHold = async (orderNum: number, reason?: string) => {
    const now = Date.now();
    const targetOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!targetOrder) return;

    const nextHold = !targetOrder.paymentMeta?.kitchenOnHold;
    const updatedOrder: Order = {
      ...targetOrder,
      paymentMeta: {
        ...(targetOrder.paymentMeta || {}),
        kitchenOnHold: nextHold,
        kitchenHoldReason: nextHold ? (reason?.trim() || 'Wacht op klant / ingrediënt') : undefined,
        kitchenHoldAt: nextHold ? now : undefined
      },
      updatedAt: now
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    recordLocalOrderMutation(orderNum, { paymentMeta: updatedOrder.paymentMeta });
    broadcastSync('SYNC_ORDER_UPDATE', { order: updatedOrder, updatedAt: now });

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore toggleOrderKitchenHold queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const archivePreviousDayOrders = async (): Promise<{
    success: boolean;
    message: string;
    archivedCount: number;
    daysCount: number;
  }> => {
    const todayKey = new Date().toISOString().slice(0, 10);
    const finishedStatuses = new Set(['afgehaald', 'archived', 'cancelled', 'geannuleerd', 'done']);
    const toArchive = ordersRef.current.filter(o => {
      const ts = Number(o.timestamp || 0);
      if (!ts) return false;
      const dKey = new Date(ts).toISOString().slice(0, 10);
      return dKey < todayKey && finishedStatuses.has(String(o.status || ''));
    });

    if (toArchive.length === 0) {
      return {
        success: true,
        message: 'Er zijn geen afgeronde bestellingen van eerdere dagen om te archiveren.',
        archivedCount: 0,
        daysCount: 0
      };
    }

    const grouped = new Map<string, Order[]>();
    for (const o of toArchive) {
      const dKey = new Date(Number(o.timestamp || Date.now())).toISOString().slice(0, 10);
      const list = grouped.get(dKey) || [];
      list.push(o);
      grouped.set(dKey, list);
    }

    try {
      const archivedNos = new Set<number>();
      for (const [dateKey, dayOrders] of grouped.entries()) {
        const existing = await getOrderArchiveFromFirestore(dateKey).catch(() => null);
        const mergedMap = new Map<number, Order>();
        for (const o of existing?.orders || []) mergedMap.set(o.no, o);
        for (const o of dayOrders) mergedMap.set(o.no, o);
        const mergedOrders = Array.from(mergedMap.values()).sort((a, b) => Number(a.timestamp || 0) - Number(b.timestamp || 0));
        const totalRevenue = mergedOrders
          .filter(o => o.status !== 'cancelled' && o.status !== 'geannuleerd')
          .reduce((sum, o) => sum + Number(o.total || 0), 0);

        await saveOrderArchiveToFirestore({
          dateKey,
          ordersCount: mergedOrders.length,
          totalRevenue: Math.round(totalRevenue * 100) / 100,
          orders: mergedOrders,
          archivedAt: Date.now(),
          archivedBy: currentPosUser?.name || currentPosUser?.username || 'Manager'
        });

        for (const o of dayOrders) {
          archivedNos.add(o.no);
          deleteOrderFromFirestore(o.no).catch(() => {});
        }
      }

      setOrders(prev => {
        const next = prev.filter(o => !archivedNos.has(o.no));
        try {
          localStorage.setItem('wd_orders', JSON.stringify(next));
        } catch {}
        return next;
      });

      logAuditAction(
        'DAG_ARCHIEF_GEMAAKT',
        `${archivedNos.size} afgeronde bestellingen uit ${grouped.size} dag(en) veilig verplaatst naar dag-archief.`
      );

      return {
        success: true,
        message: `${archivedNos.size} bestellingen uit ${grouped.size} dag(en) gearchiveerd! Alles blijft ophaalbaar per datum.`,
        archivedCount: archivedNos.size,
        daysCount: grouped.size
      };
    } catch (err: any) {
      return {
        success: false,
        message: err?.message || 'Archiveren mislukt. Controleer je cloudverbinding.',
        archivedCount: 0,
        daysCount: 0
      };
    }
  };

  const loadOrderArchiveDay = async (dateKey: string): Promise<OrderArchiveDay | null> => {
    try {
      return await getOrderArchiveFromFirestore(dateKey);
    } catch {
      return null;
    }
  };

  const loadAllOrderArchives = async (): Promise<OrderArchiveDay[]> => {
    try {
      return await listOrderArchivesFromFirestore();
    } catch {
      return [];
    }
  };

  const setAllOrderItemsDone = async (orderNum: number, done: boolean) => {
    const now = Date.now();
    const targetOrder = ordersRef.current.find(o => o.no === orderNum);
    if (!targetOrder) return;

    const nextStage: OrderItemStage = done ? 'klaar' : 'wachten';
    const nextStatus: OrderStatus = done ? 'klaar' : 'wachten';
    const statusChanged = targetOrder.status !== nextStatus;
    const nextItems = targetOrder.items.map(it => ({ ...it, done, stage: nextStage }));

    const updatedOrder: Order = {
      ...targetOrder,
      items: nextItems,
      status: statusChanged ? nextStatus : targetOrder.status,
      updatedAt: now
    };

    setOrders(prev => {
      const next = prev.map(o => (o.no === orderNum ? updatedOrder : o));
      try {
        localStorage.setItem('wd_orders', JSON.stringify(next));
      } catch {}
      return next;
    });

    recordLocalOrderMutation(orderNum, { items: nextItems });
    broadcastSync('SYNC_ORDER_ITEMS', { orderNo: orderNum, items: nextItems, updatedAt: now });

    if (statusChanged) {
      recordLocalOrderMutation(orderNum, { status: nextStatus });
      broadcastSync('SYNC_ORDER_STATUS', { orderNo: orderNum, status: nextStatus, updatedAt: now });

      if (nextStatus === 'klaar' && targetOrder.orderType !== 'delivery') {
        guardedSpeakOrder(orderNum, targetOrder.identifier, targetOrder.orderType);
      }
    }

    try {
      await saveOrderToFirestore(updatedOrder);
    } catch (err) {
      console.warn('Firestore setAllOrderItemsDone queued offline:', err);
      enqueueOfflineMutation({ type: 'order', payload: updatedOrder });
    }
  };

  const cancelOrder = async (orderNum: number) => {
    await updateOrderStatus(orderNum, 'cancelled' as OrderStatus);
  };

  const deleteOrder = async (orderNum: number) => {
    recordDeletedOrder(orderNum);
    setOrders(prev => prev.filter(o => o.no !== orderNum));
    const currentStored = localStorage.getItem('wd_orders');
    if (currentStored) {
      try {
        const parsed: Order[] = JSON.parse(currentStored);
        const filtered = parsed.filter(o => o.no !== orderNum);
        localStorage.setItem('wd_orders', JSON.stringify(filtered));
      } catch {}
    }
    if (shouldBlockTableWrite(`Bestelling #${orderNum} verwijderen`)) return;
    broadcastSync('SYNC_ORDER_DELETE', { orderNo: orderNum });
    try {
      await deleteOrderFromFirestore(orderNum);
    } catch (err) {
      console.warn('Firestore delete order error:', err);
    }
  };

  // BroadcastChannel & LocalStorage sync for Cross-tab & Cash Requests
  useEffect(() => {
    if (typeof window === 'undefined') return;
    
    let cashCh: BroadcastChannel | null = null;
    let syncCh: BroadcastChannel | null = null;

    try {
      if ('BroadcastChannel' in window) {
        cashCh = new BroadcastChannel('wd_cash_requests_channel');
        cashCh.onmessage = (event) => {
          if (event.data && event.data.type === 'SYNC_CASH_REQUESTS') {
            setCashRequests(event.data.requests);
          }
        };

        syncCh = new BroadcastChannel('wd_unified_sync_channel');
        syncCh.onmessage = (event) => {
          const { type, payload } = event.data || {};
          if (!type) return;

          if (type === 'SYNC_ORDER_NEW') {
            const incoming: Order = payload;
            setOrders(prev => {
              if (prev.some(o => o.no === incoming.no)) return prev;
              AudioFX.bell();
              return [incoming, ...prev];
            });
            setOrderNo(prev => Math.max(prev, incoming.no + 1));
          } else if (type === 'SYNC_ORDER_STATUS') {
            const { orderNo: targetNo, status, updatedAt } = payload;
            recordLocalOrderMutation(targetNo, { status });
            let targetOrder: Order | undefined;
            let statusChangedToDone = false;
            setOrders(prev => {
              targetOrder = prev.find(o => o.no === targetNo);
              const isOldStatusDone = targetOrder && (targetOrder.status === 'done' || targetOrder.status === 'klaar');
              const isNewStatusDone = status === 'done' || status === 'klaar';
              if (isNewStatusDone && !isOldStatusDone) {
                statusChangedToDone = true;
              }
              return prev.map(o => o.no === targetNo ? { ...o, status, updatedAt: updatedAt || Date.now() } : o);
            });
            if (statusChangedToDone) {
              const matched = targetOrder || orders.find(o => o.no === targetNo);
              if (matched) {
                guardedSpeakOrder(targetNo, matched.identifier, matched.orderType, { fromBroadcast: true });
              } else {
                guardedSpeakOrder(targetNo, undefined, undefined, { fromBroadcast: true });
              }
            }
          } else if (type === 'SYNC_ORDER_ITEMS') {
            const { orderNo: targetNo, items, updatedAt } = payload;
            recordLocalOrderMutation(targetNo, { items });
            setOrders(prev => prev.map(o => o.no === targetNo ? { ...o, items, updatedAt: updatedAt || Date.now() } : o));
          } else if (type === 'SYNC_ORDER_PRIO') {
            const { orderNo: targetNo, isPrio, updatedAt } = payload;
            recordLocalOrderMutation(targetNo, { isPrio });
            setOrders(prev => prev.map(o => o.no === targetNo ? { ...o, isPrio, updatedAt: updatedAt || Date.now() } : o));
          } else if (type === 'SYNC_ORDER_DELETE') {
            const { orderNo: targetNo } = payload;
            recordDeletedOrder(targetNo);
            setOrders(prev => prev.filter(o => o.no !== targetNo));
          } else if (type === 'SYNC_BANK_ACCOUNTS') {
            setBankAccounts(payload);
          }
        };
      }
    } catch {}

    // Storage event listener fallback
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'wd_cash_requests' && e.newValue) {
        try {
          setCashRequests(JSON.parse(e.newValue));
        } catch {}
      } else if (e.key === 'wd_orders' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setOrders(prev => {
              const { merged } = mergeOrders(prev, parsed);
              return merged;
            });
          }
        } catch {}
      } else if (e.key === 'wd_order_stop') {
        setOrderStopActive(e.newValue === 'true');
      } else if (e.key === 'wd_pickup_closed') {
        setPickupClosed(e.newValue === 'true');
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      if (cashCh) cashCh.close();
      if (syncCh) syncCh.close();
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const syncCashRequests = (requests: CashPaymentRequest[]) => {
    setCashRequests(requests);
    localStorage.setItem('wd_cash_requests', JSON.stringify(requests));
    try {
      if ('BroadcastChannel' in window) {
        const channel = new BroadcastChannel('wd_cash_requests_channel');
        channel.postMessage({ type: 'SYNC_CASH_REQUESTS', requests });
        channel.close();
      }
    } catch {}
  };

  const createCashRequest = (
    orderNo: number,
    total: number,
    orderType: 'dine_in' | 'takeaway' | 'delivery',
    identifier: string
  ): CashPaymentRequest => {
    const reqId = `req_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const newReq: CashPaymentRequest = {
      id: reqId,
      orderNo,
      orderType,
      identifier,
      total,
      status: 'pending',
      requestedAt: Date.now()
    };
    const updated = [newReq, ...cashRequests];
    syncCashRequests(updated);

    saveCashRequestToFirestore(newReq).catch((err) => {
      console.warn('Firestore cash_requests insert queued offline:', err);
      enqueueOfflineMutation({ type: 'cash_request', payload: newReq });
    });

    return newReq;
  };

  const approveCashRequest = (
    requestId: string,
    approvedBy: string,
    received: number,
    change: number
  ): { success: boolean; message: string } => {
    const isAuthorized = managerOverride || canAccess('manager_override') || authorizeCashStaffUser(currentPosUser);
    if (!isAuthorized) {
      logAuditAction(
        'CONTANT_VERZOEK_GEBLOKKEERD',
        `Onbevoegde poging om contant verzoek ${requestId} goed te keuren door ${currentPosUser?.username || 'niet-ingelogd'}.`
      );
      return { success: false, message: 'Geen contant-bevoegdheid (cash_pay) om dit verzoek goed te keuren!' };
    }

    const targetReq = cashRequests.find(r => r.id === requestId);
    if (!targetReq) {
      return { success: false, message: 'Contant betaalverzoek niet gevonden.' };
    }
    if (targetReq.status !== 'pending') {
      return { success: false, message: 'Dit verzoek is al verwerkt.' };
    }
    if (!Number.isFinite(received) || received < targetReq.total - 0.01) {
      return { success: false, message: `Ontvangen contant (€ ${Number(received || 0).toFixed(2)}) is minder dan € ${targetReq.total.toFixed(2)}.` };
    }

    const verifiedApprover = currentPosUser?.name || approvedBy;
    const verifiedChange = Math.max(0, Math.round((received - targetReq.total) * 100) / 100);
    const roundedReceived = Math.round(received * 100) / 100;

    const approvedReq: CashPaymentRequest = {
      ...targetReq,
      status: 'approved',
      approvedBy: verifiedApprover,
      approvedByUsername: currentPosUser?.username,
      approvedAt: Date.now(),
      received: roundedReceived,
      change: verifiedChange
    };

    const updated = cashRequests.map(r => r.id === requestId ? approvedReq : r);
    syncCashRequests(updated);
    logAuditAction(
      'CONTANT_VERZOEK_GOEDGEKEURD',
      `Contant verzoek #${targetReq.orderNo} (€ ${targetReq.total.toFixed(2)}, ontvangen € ${roundedReceived.toFixed(2)}) goedgekeurd door ${verifiedApprover}.`
    );

    saveCashRequestToFirestore(approvedReq).catch((err) => {
      console.warn('Firestore cash_requests approve queued offline:', err);
      enqueueOfflineMutation({ type: 'cash_request', payload: approvedReq });
    });

    return { success: true, message: 'Contant verzoek goedgekeurd.' };
  };

  const rejectCashRequest = (requestId: string, reason?: string) => {
    const rejectedReason = reason || 'Geweigerd door medewerker';
    const targetReq = cashRequests.find(r => r.id === requestId);
    const rejectedReq: CashPaymentRequest | null = targetReq
      ? { ...targetReq, status: 'rejected', rejectedReason }
      : null;

    const updated = cashRequests.map(r =>
      r.id === requestId && rejectedReq ? rejectedReq : r
    );
    syncCashRequests(updated);

    if (targetReq) {
      logAuditAction(
        'CONTANT_VERZOEK_AFGEWEZEN',
        `Contant verzoek #${targetReq.orderNo} (€ ${targetReq.total.toFixed(2)}) afgewezen (${rejectedReason}).`
      );
    }

    if (rejectedReq) {
      saveCashRequestToFirestore(rejectedReq).catch((err) => {
        console.warn('Firestore cash_requests reject queued offline:', err);
        enqueueOfflineMutation({ type: 'cash_request', payload: rejectedReq });
      });
    }
  };

  const verifyBankAccountSecretAsync = async (
    acc: BankAccount,
    entered: string,
    mode: 'password' | 'pin' | 'both' = 'both'
  ): Promise<boolean> => {
    const cleanEntered = String(entered ?? '').trim();
    if (!cleanEntered) return false;

    let migratedAcc: BankAccount | null = null;

    if (mode === 'pin' || mode === 'both') {
      const pinRes = await verifySecretValue(cleanEntered, {
        hash: acc.pin_hash,
        salt: acc.pin_salt,
        legacyPlain: acc.pin_code,
      });
      if (pinRes.valid) {
        if (pinRes.needsMigration && acc.pin_code) {
          const hashedPin = await hashSecretPbkdf2(String(acc.pin_code).trim());
          migratedAcc = {
            ...acc,
            pin_hash: hashedPin.hash,
            pin_salt: hashedPin.salt,
            hash_algo: 'pbkdf2-sha256',
          };
          delete migratedAcc.pin_code;
        }
        if (migratedAcc) {
          saveBankAccountToFirestore(migratedAcc).catch(() => {});
        }
        return true;
      }
    }

    if (mode === 'password' || mode === 'both') {
      const passRes = await verifySecretValue(entered, {
        hash: acc.password_hash,
        salt: acc.password_salt,
        legacyPlain: acc.password,
      });
      if (passRes.valid) {
        if (passRes.needsMigration && acc.password) {
          const hashedPass = await hashSecretPbkdf2(String(acc.password).trim());
          migratedAcc = {
            ...acc,
            password_hash: hashedPass.hash,
            password_salt: hashedPass.salt,
            hash_algo: 'pbkdf2-sha256',
          };
          delete migratedAcc.password;
          saveBankAccountToFirestore(migratedAcc).catch(() => {});
        }
        return true;
      }
    }

    return false;
  };

  const verifyPosUserSecretAsync = async (user: PosUser, entered: string): Promise<boolean> => {
    const cleanEntered = String(entered ?? '').trim();
    if (!cleanEntered) return false;

    const passRes = await verifySecretValue(entered, {
      hash: user.password_hash,
      salt: user.password_salt,
      legacyPlain: user.password,
    });
    if (passRes.valid) {
      if (passRes.needsMigration && user.password) {
        const hashed = await hashSecretPbkdf2(String(user.password).trim());
        const migratedUser: PosUser = {
          ...user,
          password_hash: hashed.hash,
          password_salt: hashed.salt,
          hash_algo: 'pbkdf2-sha256',
        };
        delete migratedUser.password;
        savePosUserToFirestore(migratedUser, buildDbPermsForUser(migratedUser)).catch(() => {});
      }
      return true;
    }

    const pinRes = await verifySecretValue(cleanEntered, {
      hash: user.pin_hash,
      salt: user.pin_salt,
      legacyPlain: (user as any).pin_code,
    });
    return pinRes.valid;
  };

  // WerkPay Actions
  const loginWerkPay = async (
    username: string,
    secret: string,
    mode: 'password' | 'pin'
  ): Promise<{ success: boolean; message: string }> => {
    const cleanUser = username.trim().replace(/^@+/, '').toLowerCase();
    const cleanSecret = secret.trim();
    if (!cleanUser || !cleanSecret) {
      return { success: false, message: 'Vul gebruikersnaam en wachtwoord/pincode in.' };
    }

    const findMatchingBankAccount = async (list: BankAccount[]): Promise<BankAccount | undefined> => {
      const byUsername = list.find(
        (a) => String(a.username || '').trim().replace(/^@+/, '').toLowerCase() === cleanUser
      );
      if (byUsername && (await verifyBankAccountSecretAsync(byUsername, secret, mode === 'pin' ? 'pin' : 'both'))) {
        return byUsername;
      }

      const byHolder = list.filter(
        (a) => String(a.account_holder || '').trim().toLowerCase() === cleanUser
      );
      if (byHolder.length === 1 && (await verifyBankAccountSecretAsync(byHolder[0], secret, mode === 'pin' ? 'pin' : 'both'))) {
        return byHolder[0];
      }
      return undefined;
    };

    let acc: BankAccount | undefined;
    try {
      const dbBanks = await getAllBankAccountsFromFirestore();
      acc = await findMatchingBankAccount(dbBanks);
    } catch (err) {
      console.warn('Firestore loginWerkPay fetch error:', err);
    }
    if (!acc) {
      acc = await findMatchingBankAccount(bankAccountsRef.current);
    }

    if (!acc) {
      return { success: false, message: `Ongeldige gebruikersnaam of ${mode === 'pin' ? 'pincode' : 'wachtwoord'}.` };
    }

    const cleanU = String(acc.username || '').trim().toLowerCase();
    if (acc.is_banned || acc.is_suspended || blockedDevices.some(b => b.value.toLowerCase() === cleanU)) {
      logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerd WerkPay account @${cleanU} probeerde in te loggen.`);
      return { success: false, message: 'Dit account is geblokkeerd door de beheerder.' };
    }

    // Normale WerkPay login vraagt geen 2FA; 2FA wordt alleen gevraagd bij toegang tot het Manager Menu.
    setPending2FALogin(null);
    setCurrentBankAccount(acc);
    return { success: true, message: `Welkom terug, ${acc.account_holder || acc.username}!` };
  };

  const loginWerkPayWithCard = async (
    cardUid: string,
    pin?: string,
    requirePin: boolean = true
  ): Promise<{ success: boolean; message: string }> => {
    const normUid = normalizeCardUid(cardUid);
    if (!normUid) {
      return { success: false, message: 'Ongeldige of lege pas-UID ontvangen.' };
    }

    let matchedAcc: BankAccount | undefined;
    try {
      const dbBanks = await getAllBankAccountsFromFirestore();
      matchedAcc = dbBanks.find(a => accountMatchesUid(a, normUid));
    } catch (err) {
      console.warn('Firestore loginWerkPayWithCard fetch error:', err);
    }
    if (!matchedAcc) {
      matchedAcc = bankAccountsRef.current.find(a => accountMatchesUid(a, normUid));
    }
    if (!matchedAcc) {
      return { success: false, message: `Pas (${normUid}) is nog niet gekoppeld aan een WerkPay rekening.` };
    }

    const cleanU = matchedAcc.username.trim().toLowerCase();
    if (matchedAcc.is_banned || matchedAcc.is_suspended || blockedDevices.some(b => b.value.toLowerCase() === cleanU)) {
      logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerde pas (${normUid}) voor @${cleanU} probeerde in te loggen.`);
      return { success: false, message: 'Dit account is geblokkeerd door de beheerder.' };
    }

    if (requirePin) {
      const cleanPin = (pin || '').trim();
      const validPin = cleanPin ? await verifyBankAccountSecretAsync(matchedAcc, cleanPin, 'both') : false;
      if (!validPin) {
        return { success: false, message: 'Onjuiste pincode voor deze pas.' };
      }
    }

    setPending2FALogin(null);
    setCurrentBankAccount(matchedAcc);
    logAuditAction('WERKPAY_PAS_LOGIN', `@${cleanU} ingelogd bij WerkPay via NFC pas (${normUid}).`);
    return { success: true, message: `Welkom terug, ${matchedAcc.account_holder}!` };
  };

  const logoutWerkPay = () => {
    setCurrentBankAccount(null);
  };

  const topUpWerkPay = async (amount: number): Promise<{ success: boolean; message: string }> => {
    if (!currentBankAccount) {
      return { success: false, message: 'Niet ingelogd bij WerkPay.' };
    }
    if (!currentBankAccount.is_admin) {
      return {
        success: false,
        message: 'Klanten kunnen niet zelf saldo opwaarderen. Opwaarderen kan uitsluitend via de kassa of door een beheerder.'
      };
    }
    if (amount <= 0) {
      return { success: false, message: 'Voer een positief bedrag in.' };
    }

    const newBal = Math.round((currentBankAccount.balance + amount) * 100) / 100;
    const updated = { ...currentBankAccount, balance: newBal };
    setCurrentBankAccount(updated);
    setBankAccounts(prev => prev.map(a => a.id === updated.id ? updated : a));

    const tx: BankTransaction = {
      id: Date.now(),
      from_account: 'iDEAL / Bank Opwaardering',
      to_account: updated.username,
      amount: amount,
      label: 'Saldo opwaardering',
      when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };
    setBankTransactions(prev => [tx, ...prev]);

    try {
      await saveBankAccountToFirestore(updated);
      await saveBankTransactionToFirestore(tx);
    } catch {}

    return { success: true, message: `€ ${amount.toFixed(2)} succesvol bijgeschreven!` };
  };

  const claimGtaReward = async (score: number): Promise<{ success: boolean; message: string; reward: number }> => {
    if (!currentBankAccount) {
      return { success: false, message: 'Niet ingelogd bij WerkPay. Log in bij WerkPay om je GTA-winst op te nemen!', reward: 0 };
    }
    if (score <= 0) {
      return { success: false, message: 'Geen omzet score behaald in GTA.', reward: 0 };
    }

    // Reward: 1% of arcade score, min €0.25, max €15.00 per run
    const rawReward = Math.round((score * 0.01) * 100) / 100;
    const reward = Math.min(15.00, Math.max(0.25, rawReward));

    // Saldo cap check (€500 max for non-admin customers)
    if (!currentBankAccount.is_admin && (currentBankAccount.balance + reward > 500)) {
      const maxPossible = Math.round((500 - currentBankAccount.balance) * 100) / 100;
      if (maxPossible <= 0) {
        return {
          success: false,
          message: 'Max. WerkPay saldo van € 500,00 is al bereikt. Maak eerst saldo op.',
          reward: 0
        };
      }
    }

    const newBal = Math.round((currentBankAccount.balance + reward) * 100) / 100;
    const updated = { ...currentBankAccount, balance: newBal };
    setCurrentBankAccount(updated);
    setBankAccounts(prev => prev.map(a => a.id === updated.id ? updated : a));

    const tx: BankTransaction = {
      id: Date.now(),
      from_account: '🎮 GTA Arcade Beloning',
      to_account: updated.username,
      amount: reward,
      label: `GTA Shootout Winst (Score €${score})`,
      when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };
    setBankTransactions(prev => [tx, ...prev]);

    try {
      if (updated.is_admin) {
        await saveBankAccountToFirestore(updated);
      } else {
        await adjustBankBalanceTransaction(updated.username, reward, updated);
      }
      await saveBankTransactionToFirestore(tx);
    } catch {}

    return {
      success: true,
      message: `🎉 € ${reward.toFixed(2)} GTA-winst overgemaakt naar WerkPay saldo van ${updated.account_holder}!`,
      reward
    };
  };

  const blockDeviceOrIp = async (type: 'ip' | 'device', value: string, reason?: string): Promise<{ success: boolean; message: string }> => {
    const cleanVal = value.trim();
    if (!cleanVal) return { success: false, message: 'Voer een geldig IP-adres of Apparaat ID in.' };

    const newItem = {
      id: 'blk_' + Date.now(),
      type,
      value: cleanVal,
      reason: reason || 'Handmatig geblokkeerd door beheerder.',
      addedAt: new Date().toLocaleString('nl-NL')
    };

    const nextList = [newItem, ...blockedDevices.filter(b => b.value.toLowerCase() !== cleanVal.toLowerCase())];
    setBlockedDevices(nextList);
    localStorage.setItem('wd_blocked_devices', JSON.stringify(nextList));

    try {
      await savePosSettingsToFirestore({
        order_stop_active: orderStopActive,
        pickup_closed: pickupClosed,
        blocked_devices: nextList
      });
      await emitAudioBroadcastEvent('wd_device_blocked', { blocked_devices: nextList, newItem });
    } catch (err) {
      console.error('Error saving block:', err);
    }

    return { success: true, message: `${type === 'ip' ? 'IP-adres' : 'Apparaat'} "${cleanVal}" direct live geblokkeerd!` };
  };

  const unblockDeviceOrIp = async (value: string): Promise<{ success: boolean; message: string }> => {
    const cleanVal = value.trim().toLowerCase();
    const nextList = blockedDevices.filter(b => b.value.trim().toLowerCase() !== cleanVal);
    setBlockedDevices(nextList);
    localStorage.setItem('wd_blocked_devices', JSON.stringify(nextList));

    try {
      await savePosSettingsToFirestore({
        order_stop_active: orderStopActive,
        pickup_closed: pickupClosed,
        blocked_devices: nextList
      });
      await emitAudioBroadcastEvent('wd_device_blocked', { blocked_devices: nextList });
    } catch (err) {
      console.error('Error saving unblock:', err);
    }

    return { success: true, message: `Blokkade voor "${value}" direct live opgeheven.` };
  };

  const blockAllOtherDevices = async (): Promise<{ success: boolean; message: string }> => {
    const otherSessions = activeSessions.filter(s => s.device_id !== deviceId);
    if (otherSessions.length === 0) {
      return { success: false, message: 'Er zijn geen overige ingelogde apparaten gedetecteerd om te blokkeren.' };
    }

    const newBlocks = otherSessions.map((s, idx) => ({
      id: `blk_${Date.now()}_${idx}`,
      type: 'device' as const,
      value: s.device_id,
      reason: `Noodblokkade alle ingelogde apparaten door @${currentPosUser?.username || 'manager'}`,
      addedAt: new Date().toLocaleString('nl-NL')
    }));

    const existingValues = new Set(blockedDevices.map(b => b.value.toLowerCase()));
    const filteredNew = newBlocks.filter(b => !existingValues.has(b.value.toLowerCase()));
    const updated = [...filteredNew, ...blockedDevices];

    setBlockedDevices(updated);
    localStorage.setItem('wd_blocked_devices', JSON.stringify(updated));

    try {
      await savePosSettingsToFirestore({
        order_stop_active: orderStopActive,
        pickup_closed: pickupClosed,
        blocked_devices: updated
      });
      await emitAudioBroadcastEvent('wd_device_blocked', { blocked_devices: updated });
    } catch (err) {
      console.error('Error blocking all other devices:', err);
    }

    return { success: true, message: `Alle ${filteredNew.length} overige ingelogde apparaten zijn direct live geblokkeerd!` };
  };

  // Remote Session Monitor Control & Special Screen Execution
  const myLiveSession = useMemo(
    () => activeSessions.find(s => s.device_id === deviceId) || null,
    [activeSessions, deviceId]
  );

  const currentSessionSpecialScreen = useMemo(() => {
    if (!myLiveSession?.special_screen?.active) return null;
    return myLiveSession.special_screen;
  }, [myLiveSession]);

  const currentSessionRemoteLock = useMemo(() => {
    if (!myLiveSession?.remote_lock?.active) return null;
    return myLiveSession.remote_lock;
  }, [myLiveSession]);

  useEffect(() => {
    const cmd = myLiveSession?.remote_command;
    if (!cmd || !cmd.command_id) return;
    if (handledRemoteCommandsRef.current.has(cmd.command_id)) return;
    // Ignore stale commands older than 2 minutes on initial load
    if (Date.now() - Number(cmd.issued_at || 0) > 120000) {
      handledRemoteCommandsRef.current.add(cmd.command_id);
      return;
    }
    handledRemoteCommandsRef.current.add(cmd.command_id);

    if (cmd.reload) {
      window.location.reload();
      return;
    }
    if (cmd.target_app_mode) {
      setAppMode(cmd.target_app_mode);
      localStorage.setItem('wd_app_mode', cmd.target_app_mode);
    }
    if (cmd.target_pos_screen) {
      setPosScreen(cmd.target_pos_screen);
      localStorage.setItem('wd_pos_screen', cmd.target_pos_screen);
    }
    if (typeof cmd.force_tv_mode === 'boolean') {
      window.dispatchEvent(new CustomEvent('wd_remote_tv_mode', { detail: { tvMode: cmd.force_tv_mode } }));
    }
    showToast(`🖥️ Scherm bijgewerkt door ${cmd.issued_by || 'Beheerder'}`, 'info');
  }, [myLiveSession]);

  const sendRemoteSessionCommand = async (
    targetDeviceId: string,
    cmd: Omit<RemoteSessionCommand, 'command_id' | 'issued_at' | 'issued_by'>
  ): Promise<{ success: boolean; message: string }> => {
    const target = activeSessions.find(s => s.device_id === targetDeviceId);
    const fullCmd: RemoteSessionCommand = {
      ...cmd,
      command_id: `rcmd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      issued_by: currentPosUser?.name || currentPosUser?.username || 'Beheerder',
      issued_at: Date.now()
    };
    try {
      await sendRemoteSessionUpdateToFirestore(targetDeviceId, {
        remote_command: fullCmd,
        fallbackSession: target || undefined
      });
      return { success: true, message: `Commando verstuurd naar ${target?.device_label || target?.user_name || targetDeviceId}!` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Versturen naar monitor mislukt.' };
    }
  };

  const setSessionSpecialScreen = async (
    targetDeviceId: string,
    screen: RemoteSpecialScreen | null
  ): Promise<{ success: boolean; message: string }> => {
    const target = activeSessions.find(s => s.device_id === targetDeviceId);
    try {
      await sendRemoteSessionUpdateToFirestore(targetDeviceId, {
        special_screen: screen,
        fallbackSession: target || undefined
      });
      setActiveSessions(prev =>
        prev.map(s => (s.device_id === targetDeviceId ? { ...s, special_screen: screen } : s))
      );
      return {
        success: true,
        message: screen?.active
          ? `Speciaal beeld "${screen.title}" actief op ${target?.device_label || target?.user_name || targetDeviceId}!`
          : `Normaal scherm hersteld op ${target?.device_label || target?.user_name || targetDeviceId}.`
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Bijwerken van speciaal beeld mislukt.' };
    }
  };

  const setSessionRemoteLock = async (
    targetDeviceId: string,
    lock: RemoteDeviceLock | null
  ): Promise<{ success: boolean; message: string }> => {
    const target = activeSessions.find(s => s.device_id === targetDeviceId);
    try {
      await sendRemoteSessionUpdateToFirestore(targetDeviceId, {
        remote_lock: lock,
        fallbackSession: target || undefined
      });
      setActiveSessions(prev =>
        prev.map(s => (s.device_id === targetDeviceId ? { ...s, remote_lock: lock } : s))
      );
      return {
        success: true,
        message: lock?.active
          ? `Scherm geblokkeerd op ${target?.device_label || target?.user_name || targetDeviceId}!`
          : `Blokkade opgeheven op ${target?.device_label || target?.user_name || targetDeviceId}.`
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Bijwerken van schermblokkade mislukt.' };
    }
  };

  const renameSessionDevice = async (
    targetDeviceId: string,
    label: string
  ): Promise<{ success: boolean; message: string }> => {
    const target = activeSessions.find(s => s.device_id === targetDeviceId);
    const cleanLabel = label.trim().slice(0, 120);
    try {
      await sendRemoteSessionUpdateToFirestore(targetDeviceId, {
        device_label: cleanLabel,
        fallbackSession: target || undefined
      });
      setActiveSessions(prev =>
        prev.map(s => (s.device_id === targetDeviceId ? { ...s, device_label: cleanLabel } : s))
      );
      return { success: true, message: `Monitornaam opgeslagen als "${cleanLabel}".` };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Naam opslaan mislukt.' };
    }
  };

  const requestSessionPairingCode = async (targetDeviceId: string): Promise<{ success: boolean; message: string }> => {
    const target = activeSessions.find(s => s.device_id === targetDeviceId);
    const req: RemotePairingRequest = {
      from_device_id: deviceId,
      from_name: currentPosUser?.name || currentPosUser?.username || 'Medewerker',
      requested_at: Date.now()
    };
    try {
      await sendRemoteSessionUpdateToFirestore(targetDeviceId, {
        pairing_request: req,
        fallbackSession: target || undefined
      });
      return {
        success: true,
        message: `Bluetooth-koppelcode wordt nu getoond op ${target?.device_label || target?.user_name || targetDeviceId}!`
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Koppelcode opvragen mislukt.' };
    }
  };

  const dismissMyPairingRequest = async (): Promise<void> => {
    if (!deviceId) return;
    setActiveSessions(prev =>
      prev.map(s => (s.device_id === deviceId ? { ...s, pairing_request: null } : s))
    );
    try {
      await sendRemoteSessionUpdateToFirestore(deviceId, {
        pairing_request: null,
        fallbackSession: myLiveSession || undefined
      });
    } catch {}
  };

  const acceptMyPairingRequest = async (): Promise<void> => {
    if (!deviceId || !myLiveSession?.pairing_request) return;
    const nextReq: RemotePairingRequest = {
      ...myLiveSession.pairing_request,
      accepted: true,
      rejected: false,
      accepted_at: Date.now()
    };
    setActiveSessions(prev =>
      prev.map(s => (s.device_id === deviceId ? { ...s, pairing_request: nextReq } : s))
    );
    try {
      await sendRemoteSessionUpdateToFirestore(deviceId, {
        pairing_request: nextReq,
        fallbackSession: myLiveSession
      });
      showToast(`Monitor-koppeling met ${nextReq.from_name} geaccepteerd!`, 'success');
    } catch {}
  };

  const rejectMyPairingRequest = async (): Promise<void> => {
    if (!deviceId || !myLiveSession?.pairing_request) return;
    const nextReq: RemotePairingRequest = {
      ...myLiveSession.pairing_request,
      accepted: false,
      rejected: true
    };
    setActiveSessions(prev =>
      prev.map(s => (s.device_id === deviceId ? { ...s, pairing_request: nextReq } : s))
    );
    try {
      await sendRemoteSessionUpdateToFirestore(deviceId, {
        pairing_request: nextReq,
        fallbackSession: myLiveSession
      });
      showToast(`Koppelverzoek van ${nextReq.from_name} geweigerd.`, 'info');
    } catch {}
  };

  const savePortoChannels = async (channels: PortoChannel[]): Promise<{ success: boolean; message: string }> => {
    const normalized = normalizePortoChannelsList(channels);
    const chanSnap = JSON.stringify(normalized);
    cloudSnapshotsRef.current.portoChannels = chanSnap;
    setPortoChannels(normalized);
    try {
      localStorage.setItem('wd_porto_channels', chanSnap);
    } catch {}
    try {
      await savePosSettingsToFirestore({ porto_channels: normalized });
      return { success: true, message: 'Porto kanalen opgeslagen & gesynchroniseerd!' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Kanalen opslaan naar cloud mislukt.' };
    }
  };

  const sendPortoEmergencyAlert = async (text: string): Promise<{ success: boolean; message: string }> => {
    const clean = text.trim().slice(0, 400);
    if (!clean) {
      return { success: false, message: 'Typ eerst een noodmelding.' };
    }
    const alertObj: PortoEmergencyAlert = {
      id: `em_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      senderName: currentPosUser?.name || currentPosUser?.username || 'Medewerker',
      senderRole: currentPosUser?.is_admin ? 'Manager' : 'Medewerker',
      ts: Date.now()
    };
    const emSnap = JSON.stringify(alertObj);
    cloudSnapshotsRef.current.portoEmergency = emSnap;
    setPortoEmergencyAlert(alertObj);
    try {
      localStorage.setItem('wd_porto_emergency_alert', emSnap);
    } catch {}
    try {
      await savePosSettingsToFirestore({ porto_emergency_alert: alertObj });
      return { success: true, message: 'Noodmelding direct naar alle collega\'s verstuurd!' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Versturen van noodmelding mislukt.' };
    }
  };

  const clearPortoEmergencyAlert = async (): Promise<void> => {
    cloudSnapshotsRef.current.portoEmergency = 'null';
    setPortoEmergencyAlert(null);
    try {
      localStorage.removeItem('wd_porto_emergency_alert');
    } catch {}
    try {
      await savePosSettingsToFirestore({ porto_emergency_alert: null });
    } catch {}
  };

  // WerkPay Account Requests (Submit, Approve, Reject with reason)
  const submitAccountRequest = async (params: {
    desiredUsername: string;
    accountHolder: string;
    questionNote: string;
    password: string;
    pinCode: string;
  }): Promise<{ success: boolean; message: string; request?: WerkPayAccountRequest }> => {
    const cleanUsername = params.desiredUsername.trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
    const cleanHolder = params.accountHolder.trim();
    const cleanQuestion = params.questionNote.trim();
    const cleanPass = params.password.trim();
    const cleanPin = params.pinCode.trim();

    if (!cleanUsername || cleanUsername.length < 3) {
      return { success: false, message: 'Kies een geldige gebruikersnaam (minimaal 3 tekens).' };
    }
    if (!cleanHolder) {
      return { success: false, message: 'Vul je volledige naam in.' };
    }
    if (!cleanQuestion) {
      return { success: false, message: 'Vul je vraag of toelichting in waarom je een account aanvraagt.' };
    }
    if (cleanPass.length < 4) {
      return { success: false, message: 'Kies een wachtwoord van minimaal 4 tekens.' };
    }
    if (!/^\d{4,6}$/.test(cleanPin)) {
      return { success: false, message: 'Kies een pincode van 4 tot 6 cijfers.' };
    }

    const existsInBank = bankAccountsRef.current.some(
      a => String(a.username || '').trim().toLowerCase() === cleanUsername
    );
    if (existsInBank) {
      return { success: false, message: `Gebruikersnaam "@${cleanUsername}" is al in gebruik bij WerkPay.` };
    }

    const existsPending = accountRequests.some(
      r => r.desired_username.toLowerCase() === cleanUsername && r.status === 'pending'
    );
    if (existsPending) {
      return { success: false, message: `Er staat al een openstaande aanvraag voor "@${cleanUsername}".` };
    }

    try {
      const hashedPwd = await hashSecretPbkdf2(cleanPass);
      const hashedPin = await hashSecretPbkdf2(cleanPin);
      const req: WerkPayAccountRequest = {
        id: `wpreq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        desired_username: cleanUsername,
        account_holder: cleanHolder,
        question_note: cleanQuestion,
        password_hash: hashedPwd.hash,
        password_salt: hashedPwd.salt,
        pin_hash: hashedPin.hash,
        pin_salt: hashedPin.salt,
        hash_algo: 'pbkdf2-sha256',
        status: 'pending',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        device_id: deviceId
      };

      await saveAccountRequestToFirestore(req);
      setAccountRequests(prev => {
        const next = [req, ...prev.filter(r => r.id !== req.id)];
        try {
          localStorage.setItem('wd_werkpay_account_requests', JSON.stringify(next));
        } catch {}
        return next;
      });
      return {
        success: true,
        message: `Aanvraag voor "@${cleanUsername}" ingediend! Een beheerder beoordeelt je aanvraag zo snel mogelijk.`,
        request: req
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Aanvraag indienen mislukt.' };
    }
  };

  const approveAccountRequest = async (
    requestId: string,
    initialBalance = 10,
    managerNote = ''
  ): Promise<{ success: boolean; message: string }> => {
    const req = accountRequests.find(r => r.id === requestId);
    if (!req) return { success: false, message: 'Aanvraag niet gevonden.' };

    const cleanUsername = req.desired_username.trim().toLowerCase();
    const alreadyExists = bankAccountsRef.current.some(
      a => String(a.username || '').trim().toLowerCase() === cleanUsername
    );
    if (alreadyExists) {
      return { success: false, message: `Account "@${cleanUsername}" bestaat al in WerkPay.` };
    }

    const r1 = Math.floor(1000 + Math.random() * 9000);
    const r2 = Math.floor(1000 + Math.random() * 9000);
    const r3 = Math.floor(1000 + Math.random() * 9000);
    const r4 = Math.floor(1000 + Math.random() * 9000);

    const saveRes = await saveBankAccount({
      username: cleanUsername,
      account_holder: req.account_holder,
      password_hash: req.password_hash,
      password_salt: req.password_salt,
      pin_hash: req.pin_hash,
      pin_salt: req.pin_salt,
      hash_algo: req.hash_algo || 'pbkdf2-sha256',
      balance: Math.max(0, Number(initialBalance) || 0),
      is_admin: false,
      card_uid: `${r1} ${r2} ${r3} ${r4}`,
      created_at: new Date().toISOString()
    });

    if (!saveRes.success) {
      return { success: false, message: saveRes.message || 'Kon bankrekening niet aanmaken.' };
    }

    const reviewer = currentPosUser?.name || currentBankAccount?.account_holder || 'Beheerder';
    const updatedReq: WerkPayAccountRequest = {
      ...req,
      status: 'approved',
      initial_balance: Math.max(0, Number(initialBalance) || 0),
      manager_note: managerNote.trim() || undefined,
      reviewed_by: reviewer,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    await saveAccountRequestToFirestore(updatedReq);
    setAccountRequests(prev => prev.map(r => (r.id === req.id ? updatedReq : r)));
    logAuditAction('WERKPAY_AANVRAAG_GOEDGEKEURD', `WerkPay account @${cleanUsername} goedgekeurd met €${Number(initialBalance || 0).toFixed(2)} startsaldo.`);
    return { success: true, message: `Account "@${cleanUsername}" goedgekeurd en aangemaakt!` };
  };

  const rejectAccountRequest = async (
    requestId: string,
    rejectionReason: string
  ): Promise<{ success: boolean; message: string }> => {
    const req = accountRequests.find(r => r.id === requestId);
    if (!req) return { success: false, message: 'Aanvraag niet gevonden.' };
    const cleanReason = rejectionReason.trim();
    if (!cleanReason) {
      return { success: false, message: 'Geef een duidelijke reden op waarom de aanvraag is afgewezen.' };
    }

    const reviewer = currentPosUser?.name || currentBankAccount?.account_holder || 'Beheerder';
    const updatedReq: WerkPayAccountRequest = {
      ...req,
      status: 'rejected',
      rejection_reason: cleanReason,
      reviewed_by: reviewer,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    await saveAccountRequestToFirestore(updatedReq);
    setAccountRequests(prev => prev.map(r => (r.id === req.id ? updatedReq : r)));
    logAuditAction('WERKPAY_AANVRAAG_AFGEWEZEN', `Aanvraag @${req.desired_username} afgewezen. Reden: ${cleanReason}`);
    return { success: true, message: `Aanvraag voor "@${req.desired_username}" afgewezen.` };
  };

  const deleteAccountRequest = async (requestId: string): Promise<void> => {
    await deleteAccountRequestFromFirestore(requestId);
    setAccountRequests(prev => prev.filter(r => r.id !== requestId));
  };

  const transferWerkPay = async (
    to: string,
    amount: number,
    note?: string
  ): Promise<{ success: boolean; message: string; txId?: string | number; recipientLabel?: string }> => {
    if (!currentBankAccount) return { success: false, message: 'Niet ingelogd bij WerkPay.' };
    if (currentBankAccount.is_frozen) {
      return { success: false, message: 'Je rekening/pas staat tijdelijk op pauze (bevroren). Depauzeer eerst om over te boeken.' };
    }
    const cleanAmount = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) return { success: false, message: 'Ongeldig bedrag.' };

    const cleanQuery = to.trim().replace(/^@+/, '');
    const lowerQuery = cleanQuery.toLowerCase();

    // Check merchant aliases (Werkdonalds / De Koekploeg)
    const isWerkdonaldsAlias =
      lowerQuery === 'werkdonalds' ||
      lowerQuery === 'werkdonalds kassa' ||
      lowerQuery === 'werkpay kassa' ||
      lowerQuery === 'werkdonalds bank';
    const isKoekploegAlias =
      lowerQuery === 'koekploeg' ||
      lowerQuery === 'de koekploeg' ||
      lowerQuery === 'koekploeg kassa' ||
      lowerQuery === 'de koekploeg kassa';

    // Try matching a real user account first (load from Firestore if local list is empty)
    let accountPool = bankAccountsRef.current;
    if (accountPool.length === 0 && !isWerkdonaldsAlias && !isKoekploegAlias) {
      try {
        const fetched = await getAllBankAccountsFromFirestore();
        if (fetched.length > 0) accountPool = fetched;
      } catch {}
    }

    const recipient = accountPool.find(a => accountMatchesUid(a, cleanQuery));
    const isMerchantPayment = !recipient && (isWerkdonaldsAlias || isKoekploegAlias);

    if (!recipient && !isMerchantPayment) {
      return { success: false, message: `Geen rekeninghouder gevonden met username of pas-UID: "${to}"` };
    }

    if (recipient && recipient.id === currentBankAccount.id) {
      return { success: false, message: 'Je kunt geen geld naar jezelf overboeken.' };
    }

    if (!currentBankAccount.is_admin && currentBankAccount.balance < cleanAmount) {
      return { success: false, message: 'Onvoldoende WerkPay saldo voor deze overboeking.' };
    }

    let senderBal = currentBankAccount.is_admin
      ? currentBankAccount.balance
      : Math.max(0, Math.round((currentBankAccount.balance - cleanAmount) * 100) / 100);

    // Atomic Firestore debit for sender (strict — never fake success if cloud debit fails)
    if (!currentBankAccount.is_admin) {
      try {
        const debitRes = await adjustBankBalanceTransaction(currentBankAccount.username, -cleanAmount, currentBankAccount);
        if (!debitRes.success) {
          return { success: false, message: debitRes.error || 'Overboeking geweigerd door saldo check.' };
        }
        senderBal = debitRes.newBalance;
      } catch (err) {
        console.warn('Firestore sender debit error:', err);
        return { success: false, message: 'Verbinding met WerkPay mislukt. Probeer het opnieuw.' };
      }
    }

    const txId = `wp_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const orderMatch = (note || '').match(/#(\d+)/);
    const parsedOrderNo = orderMatch ? Number(orderMatch[1]) : undefined;

    if (isMerchantPayment) {
      const merchantLabel = isKoekploegAlias ? 'De Koekploeg Kassa' : 'Werkdonalds Kassa';
      const merchantShort = isKoekploegAlias ? 'De Koekploeg' : 'Werkdonalds';
      const updatedSender = { ...currentBankAccount, balance: senderBal };
      setCurrentBankAccount(updatedSender);
      setBankAccounts(prev => prev.map(a => (a.id === updatedSender.id ? updatedSender : a)));

      const tx: BankTransaction = {
        id: txId,
        from_account: currentBankAccount.username,
        to_account: merchantLabel,
        amount: cleanAmount,
        label: parsedOrderNo ? `${merchantShort} Bestelling #${parsedOrderNo}` : `Betaling aan ${merchantShort}`,
        note: note || `WerkPay betaalverzoek aan ${merchantShort}`,
        ...(parsedOrderNo && Number.isFinite(parsedOrderNo) ? { order_no: parsedOrderNo } : {}),
        when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
        timestamp: Date.now()
      };
      setBankTransactions(prev => [tx, ...prev]);
      saveBankTransactionToFirestore(tx).catch((err) => {
        console.warn('Firestore save merchant tx queued offline:', err);
        enqueueOfflineMutation({ type: 'bank_tx', payload: tx });
      });

      return {
        success: true,
        message: `€ ${cleanAmount.toFixed(2)} betaald aan ${merchantShort}!`,
        txId,
        recipientLabel: merchantLabel
      };
    }

    let recipientBal = recipient!.is_admin
      ? recipient!.balance
      : Math.round((recipient!.balance + cleanAmount) * 100) / 100;

    if (!recipient!.is_admin) {
      try {
        const creditRes = await adjustBankBalanceTransaction(recipient!.username, cleanAmount, recipient!);
        if (!creditRes.success) {
          // Best-effort rollback of sender debit
          if (!currentBankAccount.is_admin) {
            adjustBankBalanceTransaction(currentBankAccount.username, cleanAmount, { ...currentBankAccount, balance: senderBal }).catch(() => {});
          }
          return { success: false, message: creditRes.error || 'Kon bedrag niet bijschrijven bij ontvanger.' };
        }
        recipientBal = creditRes.newBalance;
      } catch (err) {
        console.warn('Firestore recipient credit error:', err);
        if (!currentBankAccount.is_admin) {
          adjustBankBalanceTransaction(currentBankAccount.username, cleanAmount, { ...currentBankAccount, balance: senderBal }).catch(() => {});
        }
        return { success: false, message: 'Bijschrijven bij ontvanger mislukt. Probeer opnieuw.' };
      }
    }

    const updatedSender = { ...currentBankAccount, balance: senderBal };
    const updatedRecipient = { ...recipient!, balance: recipientBal };
    setCurrentBankAccount(updatedSender);

    setBankAccounts(prev =>
      prev.map(a => {
        if (a.id === updatedSender.id) return updatedSender;
        if (a.id === updatedRecipient.id) return updatedRecipient;
        return a;
      })
    );

    const tx: BankTransaction = {
      id: txId,
      from_account: currentBankAccount.username,
      to_account: recipient!.username,
      amount: cleanAmount,
      label: `Overboeking naar ${recipient!.username}`,
      note: note || '',
      ...(parsedOrderNo && Number.isFinite(parsedOrderNo) ? { order_no: parsedOrderNo } : {}),
      when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now()
    };
    setBankTransactions(prev => [tx, ...prev]);

    saveBankTransactionToFirestore(tx).catch((err) => {
      console.warn('Firestore save bank tx queued offline:', err);
      enqueueOfflineMutation({ type: 'bank_tx', payload: tx });
    });

    return {
      success: true,
      message: `€ ${cleanAmount.toFixed(2)} overgemaakt naar ${recipient!.account_holder}!`,
      txId,
      recipientLabel: recipient!.account_holder
    };
  };

  const changeWerkPayPin = async (newPin: string): Promise<{ success: boolean; message: string }> => {
    if (!currentBankAccount) return { success: false, message: 'Niet ingelogd.' };
    const cleanPin = newPin.trim();
    if (cleanPin.length < 4) return { success: false, message: 'Pincode moet minstens 4 tekens lang zijn.' };

    const userKey = String(currentBankAccount.username || '').trim().toLowerCase();
    if (shouldBlockTableWrite(`WerkPay pincode wijzigen (@${userKey})`)) {
      return { success: false, message: 'Tabellen zijn vergrendeld (freeze modus).' };
    }

    const updated: BankAccount = { ...currentBankAccount, pin_code: cleanPin };
    const nextAccounts = bankAccountsRef.current.map(a =>
      a.id === updated.id || String(a.username || '').trim().toLowerCase() === userKey ? updated : a
    );

    if (userKey) {
      pendingBankWritesRef.current.set(userKey, { acc: updated, timestamp: Date.now() });
      if (deletedBankKeysRef.current.has(userKey)) {
        deletedBankKeysRef.current.delete(userKey);
        try {
          localStorage.setItem('wd_deleted_bank_usernames', JSON.stringify(Array.from(deletedBankKeysRef.current)));
        } catch {}
      }
    }

    setCurrentBankAccount(updated);
    setBankAccounts(nextAccounts);
    try {
      const snap = JSON.stringify(nextAccounts);
      cloudSnapshotsRef.current.bank = snap;
      localStorage.setItem('wd_bank_accounts', snap);
    } catch {}
    broadcastSync('SYNC_BANK_ACCOUNTS', nextAccounts);

    try {
      await saveBankAccountToFirestore(updated);
      if (userKey) {
        cloudKnownBankKeysRef.current.add(userKey);
        try {
          localStorage.setItem('wd_cloud_known_banks', JSON.stringify(Array.from(cloudKnownBankKeysRef.current)));
        } catch {}
      }
      return { success: true, message: 'Pincode succesvol opgeslagen in Firebase Cloud!' };
    } catch (err: any) {
      console.error('Firestore changeWerkPayPin error:', err);
      const errMsg = err?.message || 'Opslaan van pincode in Firebase mislukt.';
      showToast(`Kon pincode niet opslaan in Firebase: ${errMsg}`, 'error');
      return { success: false, message: `Fout bij opslaan in Firebase: ${errMsg}` };
    }
  };

  const toggleFreezeBankAccount = async (
    username?: string
  ): Promise<{ success: boolean; message: string; isFrozen?: boolean }> => {
    const targetKey = String(username || currentBankAccount?.username || '').trim().toLowerCase();
    if (!targetKey) return { success: false, message: 'Geen WerkPay account geselecteerd.' };

    const target = bankAccountsRef.current.find(
      a => String(a.username || '').trim().toLowerCase() === targetKey
    ) || (currentBankAccount?.username?.toLowerCase() === targetKey ? currentBankAccount : undefined);

    if (!target) return { success: false, message: 'WerkPay account niet gevonden.' };

    const nextFrozen = !Boolean(target.is_frozen);
    const updated: BankAccount = { ...target, is_frozen: nextFrozen };
    const nextAccounts = bankAccountsRef.current.map(a =>
      a.id === updated.id || String(a.username || '').trim().toLowerCase() === targetKey ? updated : a
    );

    if (currentBankAccount && currentBankAccount.username.toLowerCase() === targetKey) {
      setCurrentBankAccount(updated);
    }
    setBankAccounts(nextAccounts);
    try {
      const snap = JSON.stringify(nextAccounts);
      cloudSnapshotsRef.current.bank = snap;
      localStorage.setItem('wd_bank_accounts', snap);
    } catch {}
    broadcastSync('SYNC_BANK_ACCOUNTS', nextAccounts);

    try {
      await saveBankAccountToFirestore(updated);
    } catch (err) {
      console.warn('Firestore toggleFreezeBankAccount warning:', err);
    }

    logAuditAction(
      nextFrozen ? 'WERKPAY_PAS_GEPAUZEERD' : 'WERKPAY_PAS_HERVAT',
      `WerkPay rekening/pas @${targetKey} is ${nextFrozen ? 'tijdelijk gepauzeerd (bevroren)' : 'weer gedepauzeerd'}.`
    );

    return {
      success: true,
      isFrozen: nextFrozen,
      message: nextFrozen
        ? `Pas & rekening @${targetKey} gepauzeerd. Betalingen en overschrijvingen zijn geblokkeerd.`
        : `Pas & rekening @${targetKey} zijn weer actief!`
    };
  };

  const regenerateBackupCodesForUser = async (
    username: string
  ): Promise<{ success: boolean; message: string; codes: string[] }> => {
    const cleanU = String(username || '').trim().toLowerCase();
    if (!cleanU) return { success: false, message: 'Ongeldige gebruikersnaam.', codes: [] };
    if (cleanU === 'joas' && !isJoasUser(currentPosUser?.username)) {
      return { success: false, message: 'Noodcodes van Joas kunnen alleen door Joas zelf worden vernieuwd.', codes: [] };
    }

    const newCodes = generateRecoveryCodes(6);
    const posMatch = posUsersRef.current.find(u => u.username.toLowerCase() === cleanU);
    if (posMatch) {
      const updatedUser: PosUser = { ...posMatch, backup_codes: newCodes };
      const nextUsers = posUsersRef.current.map(u => (u.id === updatedUser.id ? updatedUser : u));
      setPosUsers(nextUsers);
      try {
        localStorage.setItem('wd_pos_users', JSON.stringify(nextUsers));
      } catch {}
      if (currentPosUser && currentPosUser.username.toLowerCase() === cleanU) {
        setCurrentPosUser(updatedUser);
      }
      await savePosUserToFirestore(updatedUser, buildDbPermsForUser(updatedUser)).catch(() => {});
    }

    const bankMatch = bankAccountsRef.current.find(a => a.username.toLowerCase() === cleanU);
    if (bankMatch) {
      const updatedBank: BankAccount = { ...bankMatch, backup_codes: newCodes };
      const nextBanks = bankAccountsRef.current.map(a => (a.id === updatedBank.id ? updatedBank : a));
      setBankAccounts(nextBanks);
      try {
        localStorage.setItem('wd_bank_accounts', JSON.stringify(nextBanks));
      } catch {}
      if (currentBankAccount && currentBankAccount.username.toLowerCase() === cleanU) {
        setCurrentBankAccount(updatedBank);
      }
      await saveBankAccountToFirestore(updatedBank).catch(() => {});
    }

    logAuditAction('2FA_NOODCODES_VERNIEUWD', `Nieuwe eenmalige noodcodes aangemaakt voor @${cleanU}.`);
    return { success: true, message: '6 nieuwe eenmalige noodcodes aangemaakt!', codes: newCodes };
  };

  const saveBankAccount = async (
    acc: Partial<BankAccount> & { id?: number | string }
  ): Promise<{ success: boolean; message?: string }> => {
    const cleanTargetUsername = acc.username ? acc.username.trim().toLowerCase() : '';
    let existingAcc = bankAccountsRef.current.find(
      a =>
        (acc.id !== undefined && a.id === acc.id) ||
        (cleanTargetUsername && String(a.username || '').trim().toLowerCase() === cleanTargetUsername)
    );

    // Voorkom dat een nog niet lokaal gesynchroniseerd Firestore account per ongeluk wordt overschreven met defaults (€0 / PIN 1234)
    let workingAccounts = [...bankAccountsRef.current];
    if (!existingAcc && cleanTargetUsername) {
      try {
        const dbBanks = await getAllBankAccountsFromFirestore();
        const remoteMatch = dbBanks.find(
          a => String(a.username || '').trim().toLowerCase() === cleanTargetUsername
        );
        if (remoteMatch) {
          existingAcc = remoteMatch;
          workingAccounts = [...workingAccounts, remoteMatch];
        }
      } catch {}
    }

    const normalizeAccountUidField = (raw?: string): string => {
      const trimmed = String(raw || '').trim();
      if (!trimmed) return generateVirtualCardUid();
      return isVirtualCardNumber(trimmed)
        ? normalizeCardUid(trimmed).replace(/(.{4})/g, '$1 ').trim()
        : normalizeCardUid(trimmed);
    };

    let nextAccounts: BankAccount[] = workingAccounts;
    let savedRecord: BankAccount;

    if (existingAcc) {
      const mergedCardUid =
        acc.card_uid !== undefined ? normalizeAccountUidField(acc.card_uid) : (existingAcc.card_uid || generateVirtualCardUid());
      const mergedLinkedUids: LinkedNfcTag[] =
        acc.linked_uids !== undefined
          ? parseLinkedUids(acc.linked_uids)
          : parseLinkedUids(existingAcc.linked_uids || []);

      savedRecord = {
        ...existingAcc,
        ...acc,
        id: existingAcc.id,
        username: (acc.username || existingAcc.username).trim().toLowerCase(),
        account_holder: (acc.account_holder ?? existingAcc.account_holder ?? existingAcc.username).trim(),
        card_uid: mergedCardUid,
        linked_uids: mergedLinkedUids,
      };
    } else {
      const newCardUid = normalizeAccountUidField(acc.card_uid);
      const newLinkedUids = parseLinkedUids(acc.linked_uids || []);
      const resolvedUsername = cleanTargetUsername || `klant_${Date.now()}`;
      const rawPassword = acc.password?.trim() || (!acc.password_hash ? generateSecureToken('wp_', 12) : undefined);
      const rawPin = acc.pin_code?.trim() || (!acc.pin_hash ? String(Math.floor(1000 + Math.random() * 9000)) : undefined);
      const hashedPwd = rawPassword ? await hashSecretPbkdf2(rawPassword) : undefined;
      const hashedPin = rawPin ? await hashSecretPbkdf2(rawPin) : undefined;
      savedRecord = {
        id: Date.now(),
        username: resolvedUsername,
        password_hash: acc.password_hash || hashedPwd?.hash,
        password_salt: acc.password_salt || hashedPwd?.salt,
        account_holder: acc.account_holder?.trim() || resolvedUsername,
        card_uid: newCardUid,
        linked_uids: newLinkedUids,
        pin_hash: acc.pin_hash || hashedPin?.hash,
        pin_salt: acc.pin_salt || hashedPin?.salt,
        hash_algo: 'pbkdf2-sha256',
        balance: Number(acc.balance || 0),
        is_admin: Boolean(acc.is_admin),
      };
    }

    const savedUserLower = String(savedRecord.username || '').trim().toLowerCase();

    // Verzamel alle UID's van dit account om eventuele dubbele koppelingen bij andere accounts netjes over te zetten
    const claimedPhysicalUids = new Set<string>();
    const primClean = normalizeCardUid(savedRecord.card_uid);
    if (primClean && !isVirtualCardNumber(primClean)) claimedPhysicalUids.add(primClean);
    for (const tag of savedRecord.linked_uids || []) {
      if (tag.uid) claimedPhysicalUids.add(tag.uid);
    }

    const displacedAccounts: BankAccount[] = [];
    nextAccounts = nextAccounts.map((other) => {
      const otherUserLower = String(other.username || '').trim().toLowerCase();
      if (other.id === savedRecord.id || (otherUserLower && otherUserLower === savedUserLower)) {
        return other;
      }
      let changed = false;
      let nextOtherCard = other.card_uid || '';
      if (claimedPhysicalUids.has(normalizeCardUid(other.card_uid))) {
        nextOtherCard = generateVirtualCardUid();
        changed = true;
      }
      const otherTags = parseLinkedUids(other.linked_uids || []);
      const filteredTags = otherTags.filter((t) => !claimedPhysicalUids.has(t.uid));
      if (filteredTags.length !== otherTags.length) {
        changed = true;
      }
      if (!changed) return other;
      const updatedOther: BankAccount = { ...other, card_uid: nextOtherCard, linked_uids: filteredTags };
      displacedAccounts.push(updatedOther);
      return updatedOther;
    });

    if (existingAcc) {
      nextAccounts = nextAccounts.map((a) =>
        a.id === savedRecord.id || String(a.username || '').trim().toLowerCase() === savedUserLower
          ? savedRecord
          : a
      );
    } else {
      nextAccounts = [...nextAccounts, savedRecord];
    }

    // Pending write locks & deletion list bijwerken vóór Firestore writes zodat onSnapshot tussentijds niets terugdraait
    const writeNow = Date.now();
    pendingBankWritesRef.current.set(savedUserLower, { acc: savedRecord, timestamp: writeNow });
    for (const oldAcc of displacedAccounts) {
      const k = String(oldAcc.username || '').trim().toLowerCase();
      if (k) pendingBankWritesRef.current.set(k, { acc: oldAcc, timestamp: writeNow });
    }
    if (deletedBankKeysRef.current.has(savedUserLower)) {
      deletedBankKeysRef.current.delete(savedUserLower);
      try {
        localStorage.setItem('wd_deleted_bank_usernames', JSON.stringify(Array.from(deletedBankKeysRef.current)));
      } catch {}
    }

    // Direct React state + localStorage + cross-tab bijwerken
    setBankAccounts(nextAccounts);
    if (
      currentBankAccount &&
      (currentBankAccount.id === savedRecord.id ||
        String(currentBankAccount.username || '').trim().toLowerCase() === savedUserLower)
    ) {
      setCurrentBankAccount(savedRecord);
    }
    try {
      const snap = JSON.stringify(nextAccounts);
      cloudSnapshotsRef.current.bank = snap;
      localStorage.setItem('wd_bank_accounts', snap);
    } catch {}
    broadcastSync('SYNC_BANK_ACCOUNTS', nextAccounts);

    const actionLabel = existingAcc
      ? `Bankrekening @${savedRecord.username} bewerken`
      : `Nieuwe bankrekening @${savedRecord.username} aanmaken`;
    if (shouldBlockTableWrite(actionLabel)) {
      return { success: false, message: 'Tabellen zijn vergrendeld (freeze modus).' };
    }

    try {
      // 1. Eerst oude houders van dezelfde fysieke UID vrijmaken in Firestore
      for (const oldAcc of displacedAccounts) {
        await saveBankAccountToFirestore(oldAcc);
        const k = String(oldAcc.username || '').trim().toLowerCase();
        if (k) cloudKnownBankKeysRef.current.add(k);
      }
      // 2. Daarna het doelaccount opslaan in Firestore
      await saveBankAccountToFirestore(savedRecord);
      cloudKnownBankKeysRef.current.add(savedUserLower);
      try {
        localStorage.setItem('wd_cloud_known_banks', JSON.stringify(Array.from(cloudKnownBankKeysRef.current)));
      } catch {}
      return { success: true, message: 'Opgeslagen in Firebase Cloud & lokaal.' };
    } catch (err: any) {
      console.error('Unexpected saveBankAccount Firestore error:', err);
      showToast(`Kon bankaccount/UID niet opslaan: ${err?.message || 'onbekende fout'}`, 'error');
      return { success: false, message: err?.message || 'Opslaan mislukt' };
    }
  };

  const deleteBankAccount = async (id: number | string) => {
    const accountToDelete = bankAccountsRef.current.find(a => a.id === id);
    if (!accountToDelete) return;

    const delKey = String(accountToDelete.username || '').trim().toLowerCase();
    if (delKey) {
      deletedBankKeysRef.current.add(delKey);
      cloudKnownBankKeysRef.current.delete(delKey);
      pendingBankWritesRef.current.delete(delKey);
      try {
        localStorage.setItem('wd_deleted_bank_usernames', JSON.stringify(Array.from(deletedBankKeysRef.current)));
        localStorage.setItem('wd_cloud_known_banks', JSON.stringify(Array.from(cloudKnownBankKeysRef.current)));
      } catch {}
    }

    const remainingAccounts = bankAccountsRef.current.filter(a => a.id !== id);
    setBankAccounts(remainingAccounts);
    if (currentBankAccount && currentBankAccount.id === id) {
      setCurrentBankAccount(null);
    }
    try {
      const snap = JSON.stringify(remainingAccounts);
      cloudSnapshotsRef.current.bank = snap;
      localStorage.setItem('wd_bank_accounts', snap);
    } catch {}

    if (shouldBlockTableWrite(`Bankrekening @${accountToDelete.username} verwijderen`)) return;

    try {
      await deleteBankAccountFromFirestore(accountToDelete.username);
    } catch (err) {
      console.warn('Firestore deleteBankAccount error:', err);
    }
    broadcastSync('SYNC_BANK_ACCOUNTS', remainingAccounts);
  };

  const quickMoneyAccount = async (id: number | string, delta: number) => {
    const targetAcc = bankAccountsRef.current.find(a => a.id === id);
    if (!targetAcc) return;
    const nextBal = targetAcc.is_admin ? targetAcc.balance : Math.max(0, Math.round((targetAcc.balance + delta) * 100) / 100);
    const updatedAcc = { ...targetAcc, balance: nextBal };

    setBankAccounts(prev => prev.map(a => (a.id === id ? updatedAcc : a)));
    if (currentBankAccount && currentBankAccount.id === id) {
      setCurrentBankAccount(updatedAcc);
    }

    if (!targetAcc.is_admin && !shouldBlockTableWrite(`Saldo @${targetAcc.username} aanpassen`)) {
      adjustBankBalanceTransaction(targetAcc.username, delta, targetAcc).catch(() => {
        enqueueOfflineMutation({
          type: 'bank_delta',
          payload: { username: targetAcc.username, delta, fallbackAccount: targetAcc }
        });
      });
    }
  };

  // POS Auth
  const finalizeOrChallengePosLogin = async (candidateUser: PosUser, keepPickupControl = true): Promise<{ success: boolean; message: string }> => {
    const cleanU = candidateUser.username.trim().toLowerCase();
    try {
      sessionStorage.removeItem(`wd_manager_unlocked_${cleanU}`);
    } catch {}

    const posMatch = posUsers.find(u => u.username.toLowerCase() === cleanU);
    const bankMatch = bankAccounts.find(a => a.username.toLowerCase() === cleanU);

    let is2faEnabled = Boolean(
      (candidateUser.is_2fa_enabled && candidateUser.totp_secret) ||
      (posMatch?.is_2fa_enabled && posMatch?.totp_secret) ||
      (bankMatch?.is_2fa_enabled && bankMatch?.totp_secret)
    );
    let totpSecret = candidateUser.totp_secret || posMatch?.totp_secret || bankMatch?.totp_secret || '';
    let backupCodes =
      (candidateUser.backup_codes && candidateUser.backup_codes.length > 0 ? candidateUser.backup_codes : undefined) ||
      (posMatch?.backup_codes && posMatch.backup_codes.length > 0 ? posMatch.backup_codes : undefined) ||
      bankMatch?.backup_codes ||
      [];

    if (!is2faEnabled || !totpSecret) {
      const live2FA = await resolveUser2FACredentials(cleanU);
      if (live2FA?.is_2fa_enabled && live2FA.totp_secret) {
        is2faEnabled = true;
        totpSecret = live2FA.totp_secret;
        if (live2FA.backup_codes.length > 0) backupCodes = live2FA.backup_codes;
      }
    }

    const enrichedUser: PosUser = {
      ...candidateUser,
      is_2fa_enabled: Boolean(is2faEnabled && totpSecret),
      totp_secret: totpSecret || undefined,
      backup_codes: backupCodes
    };

    // Normale POS-login gaat direct door zonder 2FA; het Manager Menu vraagt wel consequent om 2FA zodra dit aanstaat.
    setPending2FALogin(null);
    setCurrentPosUser(enrichedUser);
    setPosUsers(prev => [enrichedUser, ...prev.filter(u => u.username.toLowerCase() !== cleanU)]);
    setPosScreen(prev => (keepPickupControl && prev === 'pickup_control' ? 'pickup_control' : 'kassa'));
    return { success: true, message: `Welkom, ${enrichedUser.name}!` };
  };

  const syncServerSessionSilently = async (username: string, secret: string, isAdmin: boolean) => {
    try {
      await ensureAdminServerSession({
        username,
        secret: secret || undefined,
        isAdmin: Boolean(isAdmin || username.trim().toLowerCase() === 'joas'),
        forceRefresh: Boolean(secret),
      });
    } catch {}
  };

  const loginPos = async (username: string, pass: string): Promise<{ success: boolean; message: string }> => {
    const cleanU = username.trim().replace(/^@+/, '').toLowerCase();
    const cleanPass = pass.trim();

    // 0. Quick customer / bestel account login (exclusief bestel-scherm zonder admin- of beheerderstoegang)
    if (cleanU === 'bestel_kassa' || cleanU === 'klant' || cleanU === 'gast' || cleanU === 'bestellen') {
      const custUser = posUsersRef.current.find(u => u.username === 'klant') || ORDER_KIOSK_USER;
      setCurrentPosUser(custUser);
      setPosScreen('kassa');
      return { success: true, message: 'Ingelogd als Klant (Bestel Account)!' };
    }

    const findPosRowMatch = (list: Record<string, any>[]): Record<string, any> | undefined => {
      const byUsername = list.find(
        (u) => String(u.username || '').trim().replace(/^@+/, '').toLowerCase() === cleanU
      );
      if (byUsername) return byUsername;
      const byName = list.filter((u) => String(u.name || '').trim().toLowerCase() === cleanU);
      return byName.length === 1 ? byName[0] : undefined;
    };

    const findLocalPosMatch = (list: PosUser[]): PosUser | undefined => {
      const byUsername = list.find(
        (u) => String(u.username || '').trim().replace(/^@+/, '').toLowerCase() === cleanU
      );
      if (byUsername) return byUsername;
      const byName = list.filter((u) => String(u.name || '').trim().toLowerCase() === cleanU);
      return byName.length === 1 ? byName[0] : undefined;
    };

    const findBankMatch = (list: BankAccount[]): BankAccount | undefined => {
      const byUsername = list.find(
        (a) => String(a.username || '').trim().replace(/^@+/, '').toLowerCase() === cleanU
      );
      if (byUsername) return byUsername;
      const byHolder = list.filter((a) => String(a.account_holder || '').trim().toLowerCase() === cleanU);
      return byHolder.length === 1 ? byHolder[0] : undefined;
    };

    // 1. Check live in Firestore pos_users collection first
    try {
      const dbUsers = await fsGetCollection('pos_users');
      const matchedRow = findPosRowMatch(dbUsers);
      if (matchedRow) {
        const parsedDbUser = parsePosUserFromDb(matchedRow);
        const matchedCleanU = String(parsedDbUser.username || '').trim().replace(/^@+/, '').toLowerCase();
        if (parsedDbUser.is_banned || parsedDbUser.is_suspended || blockedDevices.some(b => b.value.toLowerCase() === matchedCleanU)) {
          logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerd account @${matchedCleanU} probeerde in te loggen.`);
          return { success: false, message: '⛔ Dit account is geblokkeerd door de beheerder. Toegang geweigerd.' };
        }
        if (await verifyPosUserSecretAsync(parsedDbUser, pass)) {
          const hasAdminRights = Boolean(
            parsedDbUser.is_admin || matchedCleanU === 'joas' || parsedDbUser.perms?.includes('manager')
          );
          syncServerSessionSilently(matchedCleanU, cleanPass, hasAdminRights);
          if (matchedCleanU === 'rpi') {
            setCurrentPosUser(parsedDbUser);
            setAppMode('pos');
            setPosScreen('loyalty_terminal');
            return { success: true, message: 'Ingelogd op Raspberry Pi Spaarpaal Kiosk!' };
          }
          return await finalizeOrChallengePosLogin(parsedDbUser);
        }
      }
    } catch (err) {
      console.warn('Firestore pos_users login error:', err);
    }

    // 2. Check live in Firestore bank_accounts
    try {
      const dbBanks = await getAllBankAccountsFromFirestore();
      const bankData = findBankMatch(dbBanks);
      if (bankData) {
        const matchedCleanU = String(bankData.username || '').trim().replace(/^@+/, '').toLowerCase();
        const matchingPosRecord = posUsersRef.current.find(u => u.username.toLowerCase() === matchedCleanU);
        if (
          bankData.is_banned ||
          bankData.is_suspended ||
          matchingPosRecord?.is_banned ||
          matchingPosRecord?.is_suspended ||
          blockedDevices.some(b => b.value.toLowerCase() === matchedCleanU)
        ) {
          logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerd account @${matchedCleanU} probeerde in te loggen.`);
          return { success: false, message: '⛔ Dit account is geblokkeerd door de beheerder. Toegang geweigerd.' };
        }
        if (await verifyBankAccountSecretAsync(bankData, pass, 'both')) {
          const hasAdminRights = Boolean(
            bankData.is_admin || matchedCleanU === 'joas' || matchingPosRecord?.is_admin || matchingPosRecord?.perms?.includes('manager')
          );
          syncServerSessionSilently(matchedCleanU, cleanPass, hasAdminRights);
          const bankUser: PosUser = {
            id: typeof bankData.id === 'number' ? bankData.id : Date.now(),
            name: bankData.account_holder,
            username: bankData.username,
            password_hash: bankData.password_hash,
            password_salt: bankData.password_salt,
            pin_hash: bankData.pin_hash,
            pin_salt: bankData.pin_salt,
            hash_algo: bankData.hash_algo,
            perms: matchingPosRecord?.perms || (bankData.is_admin
              ? ['pos', 'kitchen', 'pickup', 'voorraad', 'manager', 'medewerkers', 'producten', 'coupons_giftcards', 'cash_pay']
              : ['pos', 'pickup']),
            is_admin: bankData.is_admin,
            is_shadowbanned: Boolean(bankData.is_shadowbanned || matchingPosRecord?.is_shadowbanned),
            is_2fa_enabled: Boolean(bankData.is_2fa_enabled || matchingPosRecord?.is_2fa_enabled),
            totp_secret: bankData.totp_secret || matchingPosRecord?.totp_secret,
            backup_codes: bankData.backup_codes || matchingPosRecord?.backup_codes,
            theme: matchingPosRecord?.theme
          };
          return await finalizeOrChallengePosLogin(bankUser);
        }
      }
    } catch (err) {
      console.warn('Firestore bank_accounts login error:', err);
    }

    // 3. Try local cached users (fallback if offline or not yet synced)
    const localUser = findLocalPosMatch(posUsersRef.current);
    if (localUser && (await verifyPosUserSecretAsync(localUser, pass))) {
      const matchedCleanU = String(localUser.username || '').trim().replace(/^@+/, '').toLowerCase();
      if (localUser.is_banned || localUser.is_suspended || blockedDevices.some(b => b.value.toLowerCase() === matchedCleanU)) {
        logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerd account @${matchedCleanU} probeerde in te loggen.`);
        return { success: false, message: '⛔ Dit account is geblokkeerd door de beheerder. Toegang geweigerd.' };
      }
      const hasAdminRights = Boolean(
        localUser.is_admin || matchedCleanU === 'joas' || localUser.perms?.includes('manager')
      );
      syncServerSessionSilently(matchedCleanU, cleanPass, hasAdminRights);
      if (matchedCleanU === 'rpi') {
        setCurrentPosUser(localUser);
        setAppMode('pos');
        setPosScreen('loyalty_terminal');
        return { success: true, message: 'Ingelogd op Raspberry Pi Spaarpaal Kiosk!' };
      }
      return await finalizeOrChallengePosLogin(localUser);
    }

    // 4. Try local Bank Accounts (only if not banned/suspended/blocked)
    const bankAcc = findBankMatch(bankAccountsRef.current);
    if (bankAcc && (await verifyBankAccountSecretAsync(bankAcc, pass, 'both'))) {
      const matchedCleanU = String(bankAcc.username || '').trim().replace(/^@+/, '').toLowerCase();
      const matchingPosRecord = posUsersRef.current.find(u => u.username.toLowerCase() === matchedCleanU);
      if (
        bankAcc.is_banned ||
        bankAcc.is_suspended ||
        matchingPosRecord?.is_banned ||
        matchingPosRecord?.is_suspended ||
        blockedDevices.some(b => b.value.toLowerCase() === matchedCleanU)
      ) {
        logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerd account @${matchedCleanU} probeerde in te loggen.`);
        return { success: false, message: '⛔ Dit account is geblokkeerd door de beheerder. Toegang geweigerd.' };
      }
      const hasAdminRights = Boolean(
        bankAcc.is_admin || matchedCleanU === 'joas' || matchingPosRecord?.is_admin || matchingPosRecord?.perms?.includes('manager')
      );
      syncServerSessionSilently(matchedCleanU, cleanPass, hasAdminRights);
      const bankUser: PosUser = {
        id: typeof bankAcc.id === 'number' ? bankAcc.id : Date.now(),
        name: bankAcc.account_holder,
        username: bankAcc.username,
        password_hash: bankAcc.password_hash,
        password_salt: bankAcc.password_salt,
        pin_hash: bankAcc.pin_hash,
        pin_salt: bankAcc.pin_salt,
        hash_algo: bankAcc.hash_algo,
        perms: matchingPosRecord?.perms || (bankAcc.is_admin 
          ? ['pos', 'kitchen', 'pickup', 'voorraad', 'manager', 'medewerkers', 'producten', 'coupons_giftcards', 'cash_pay']
          : ['pos', 'pickup']),
        is_admin: bankAcc.is_admin,
        is_2fa_enabled: Boolean(bankAcc.is_2fa_enabled || matchingPosRecord?.is_2fa_enabled),
        totp_secret: bankAcc.totp_secret || matchingPosRecord?.totp_secret,
        backup_codes: bankAcc.backup_codes || matchingPosRecord?.backup_codes,
        theme: matchingPosRecord?.theme
      };
      return await finalizeOrChallengePosLogin(bankUser);
    }

    logAuditAction('FOUTE_LOGIN_POGING', `Mislukte inlogpoging voor @${cleanU || 'onbekend'}.`);
    return { success: false, message: 'Onjuiste gebruikersnaam of wachtwoord! Controleer je invoer.' };
  };

  const loginPosWithCard = async (
    cardUid: string,
    pin?: string,
    requirePin: boolean = true
  ): Promise<{ success: boolean; message: string }> => {
    const normUid = normalizeCardUid(cardUid);
    if (!normUid) {
      return { success: false, message: 'Ongeldige of lege pas-UID ontvangen.' };
    }

    let matchedAcc: BankAccount | undefined;
    try {
      const dbBanks = await getAllBankAccountsFromFirestore();
      matchedAcc = dbBanks.find(a => accountMatchesUid(a, normUid));
    } catch (err) {
      console.warn('Firestore loginPosWithCard fetch error:', err);
    }
    if (!matchedAcc) {
      matchedAcc = bankAccountsRef.current.find(a => accountMatchesUid(a, normUid));
    }
    if (!matchedAcc) {
      return { success: false, message: `Pas (${normUid}) is niet bekend. Koppel deze pas eerst via Medewerkers of WerkPin.` };
    }

    const cleanU = matchedAcc.username.trim().toLowerCase();
    if (matchedAcc.is_banned || matchedAcc.is_suspended || blockedDevices.some(b => b.value.toLowerCase() === cleanU)) {
      logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerde pas (${normUid}) voor @${cleanU} probeerde op POS in te loggen.`);
      return { success: false, message: 'Dit account is geblokkeerd door de beheerder.' };
    }

    if (requirePin) {
      const cleanPin = (pin || '').trim();
      const pinOk = cleanPin ? await verifyBankAccountSecretAsync(matchedAcc, cleanPin, 'both') : false;
      if (!pinOk) {
        return { success: false, message: 'Onjuiste pincode voor deze pas.' };
      }
    }

    let matchedPosUser: PosUser | undefined;
    try {
      const dbUsers = await fsGetCollection('pos_users');
      const row = dbUsers.find((u: any) => String(u.username || '').trim().toLowerCase() === cleanU);
      if (row) {
        matchedPosUser = parsePosUserFromDb(row);
      }
    } catch {}
    if (!matchedPosUser) {
      matchedPosUser = posUsers.find(u => u.username.toLowerCase() === cleanU);
    }

    if (matchedPosUser) {
      if (matchedPosUser.is_banned || matchedPosUser.is_suspended) {
        logAuditAction('GEBLOKKEERDE_LOGIN_POGING', `Geblokkeerd POS account @${cleanU} probeerde via NFC pas in te loggen.`);
        return { success: false, message: 'Dit POS account is geblokkeerd.' };
      }
      const hasAdminRights = Boolean(
        matchedPosUser.is_admin || cleanU === 'joas' || matchedPosUser.perms?.includes('manager')
      );
      if (hasAdminRights) {
        syncServerSessionSilently(cleanU, (pin || '').trim(), true);
      }
      logAuditAction('POS_PAS_LOGIN', `@${cleanU} ingelogd op kassa via NFC pas (${normUid}).`);
      return await finalizeOrChallengePosLogin(matchedPosUser);
    }

    const bankUser: PosUser = {
      id: typeof matchedAcc.id === 'number' ? matchedAcc.id : Date.now(),
      name: matchedAcc.account_holder,
      username: matchedAcc.username,
      password_hash: matchedAcc.password_hash,
      password_salt: matchedAcc.password_salt,
      pin_hash: matchedAcc.pin_hash,
      pin_salt: matchedAcc.pin_salt,
      hash_algo: matchedAcc.hash_algo,
      perms: matchedAcc.is_admin
        ? ['pos', 'kitchen', 'pickup', 'voorraad', 'manager', 'medewerkers', 'producten', 'coupons_giftcards', 'cash_pay']
        : ['pos', 'pickup'],
      is_admin: matchedAcc.is_admin,
      is_shadowbanned: Boolean(matchedAcc.is_shadowbanned),
      is_2fa_enabled: Boolean(matchedAcc.is_2fa_enabled),
      totp_secret: matchedAcc.totp_secret,
      backup_codes: matchedAcc.backup_codes
    };
    if (matchedAcc.is_admin || cleanU === 'joas') {
      syncServerSessionSilently(cleanU, (pin || '').trim(), true);
    }
    logAuditAction('POS_PAS_LOGIN', `@${cleanU} ingelogd op kassa via NFC pas (${normUid}).`);
    return await finalizeOrChallengePosLogin(bankUser);
  };

  const unlockSystemWithCard = async (
    cardUid: string,
    pin?: string,
    requirePin: boolean = true,
    twoFactorCode?: string
  ): Promise<{ success: boolean; message: string; requires2FA?: boolean }> => {
    const activeStaff = currentPosUserRef.current;
    if (!activeStaff) {
      return { success: false, message: 'Geen vergrendeld medewerker-account gevonden.' };
    }
    const normUid = normalizeCardUid(cardUid);
    if (!normUid) {
      return { success: false, message: 'Ongeldige of lege pas-UID ontvangen.' };
    }

    const activeUsernameLower = activeStaff.username.trim().toLowerCase();
    let matchedAcc: BankAccount | undefined;
    try {
      const dbBanks = await getAllBankAccountsFromFirestore();
      matchedAcc = dbBanks.find((a) => accountMatchesUid(a, normUid));
    } catch {}
    if (!matchedAcc) {
      matchedAcc = bankAccountsRef.current.find((a) => accountMatchesUid(a, normUid));
    }
    if (!matchedAcc) {
      return { success: false, message: `Pas (${normUid}) is onbekend.` };
    }

    if (matchedAcc.username.trim().toLowerCase() !== activeUsernameLower) {
      logAuditAction(
        'LOCK_PAS_WEIGERING',
        `Pas van @${matchedAcc.username} gebruikt om sessie van @${activeStaff.username} te ontgrendelen.`
      );
      return {
        success: false,
        message: `Deze pas hoort bij @${matchedAcc.username}, niet bij vergrendeld account @${activeStaff.username}.`
      };
    }

    if (requirePin) {
      const cleanPin = (pin || '').trim();
      const pinOk = cleanPin ? await verifyBankAccountSecretAsync(matchedAcc, cleanPin, 'both') : false;
      if (!pinOk) {
        return { success: false, message: 'Onjuiste pincode voor deze pas.' };
      }
    }

    if (activeStaff.is_2fa_enabled) {
      const clean2FA = (twoFactorCode || '').trim();
      if (!clean2FA) {
        return {
          success: false,
          requires2FA: true,
          message: 'Voer eerst je 6-cijferige 2FA Authenticator code of Noodcode in.'
        };
      }
      const is2FAValid = await verify2FACodeForUser(activeUsernameLower, clean2FA);
      if (!is2FAValid) {
        return {
          success: false,
          requires2FA: true,
          message: 'Ongeldige 2FA Authenticator code of Noodcode!'
        };
      }
    }

    setIsSystemLocked(false);
    logAuditAction('SYSTEEM_ONTGRENDELD_PAS', `@${activeStaff.username} ontgrendelde terminal via NFC pas (${normUid}).`);
    return { success: true, message: `🔓 Welkom terug, ${activeStaff.name}!` };
  };

  const canAccess = (perm: string): boolean => {
    if (!currentPosUser) return false;
    if (currentPosUser.is_admin) return true;
    if (currentPosUser.username.toLowerCase() === 'joas') return true;
    if (!currentPosUser.perms || !Array.isArray(currentPosUser.perms)) return false;
    return currentPosUser.perms.includes(perm);
  };

  const logoutPos = () => {
    try {
      Object.keys(sessionStorage).forEach(k => {
        if (k.startsWith('wd_manager_unlocked_')) {
          sessionStorage.removeItem(k);
        }
      });
    } catch {}
    setServerSessionToken('');
    setCurrentPosUser(null);
    sessionStorage.removeItem('wd_pos_user');
    setAppMode('pos');
    setPosScreen('kassa');
  };

  const updatePosUser = async (u: PosUser): Promise<{ success: boolean; message: string }> => {
    const userKey = String(u.username || '').trim().toLowerCase();
    const actorIsJoas = isJoasUser(currentPosUser?.username);

    // Joas can only be edited by Joas
    if (userKey === 'joas' && !actorIsJoas) {
      return { success: false, message: 'Joas kan alleen worden aangepast wanneer je als Joas bent ingelogd!' };
    }

    const existing = posUsersRef.current.find(x => x.id === u.id || String(x.username || '').trim().toLowerCase() === userKey);
    const wasPrivileged = Boolean(existing?.is_admin || userHasManagerPerm(existing?.perms));
    const willBePrivileged = Boolean(u.is_admin || userHasManagerPerm(u.perms));

    // Only Joas may grant, revoke, or modify admin/manager privileges (fixes classmates elevating themselves or others)
    if (!actorIsJoas && (wasPrivileged !== willBePrivileged || (willBePrivileged && existing && existing.username.toLowerCase() !== currentPosUser?.username?.toLowerCase()))) {
      logAuditAction('RECHTEN_WIJZIGING_GEWEIGERD', `@${currentPosUser?.username || 'onbekend'} probeerde manager/admin rechten te wijzigen voor @${userKey}.`);
      return { success: false, message: 'Alleen hoofdbeheerder Joas kan manager- of beheerdersrechten toekennen of wijzigen.' };
    }

    const hasNewPass = Boolean(u.password && u.password.trim().length > 0);
    const hashedNew = hasNewPass ? await hashSecretPbkdf2(u.password!.trim()) : undefined;

    const finalUser: PosUser = {
      ...existing,
      ...u,
      username: (u.username || existing?.username || '').trim().toLowerCase(),
      is_admin: actorIsJoas ? Boolean(u.is_admin) : Boolean(existing?.is_admin),
      perms: actorIsJoas
        ? (u.perms || [])
        : (u.perms || []).filter(p => p !== 'manager' || userHasManagerPerm(existing?.perms)),
      password: undefined,
      password_hash: hashedNew?.hash ?? u.password_hash ?? existing?.password_hash,
      password_salt: hashedNew?.salt ?? u.password_salt ?? existing?.password_salt,
      hash_algo: (hashedNew || u.password_hash || existing?.password_hash) ? 'pbkdf2-sha256' : existing?.hash_algo,
    };

    if (wasPrivileged !== Boolean(finalUser.is_admin || userHasManagerPerm(finalUser.perms))) {
      logAuditAction(
        'ROL_GEWIJZIGD',
        `Manager/admin rechten voor @${finalUser.username} ${finalUser.is_admin || userHasManagerPerm(finalUser.perms) ? 'toegekend' : 'ingetrokken'} door @${currentPosUser?.username || 'joas'}.`
      );
    }

    const updated = posUsersRef.current.some(x => x.id === finalUser.id)
      ? posUsersRef.current.map(x => x.id === finalUser.id ? finalUser : x)
      : [...posUsersRef.current, finalUser];
    setPosUsers(updated);
    try {
      const snap = JSON.stringify(updated);
      cloudSnapshotsRef.current.users = snap;
      localStorage.setItem('wd_pos_users', snap);
    } catch {}
    if (userKey && deletedPosKeysRef.current.has(userKey)) {
      deletedPosKeysRef.current.delete(userKey);
      try {
        localStorage.setItem('wd_deleted_pos_usernames', JSON.stringify(Array.from(deletedPosKeysRef.current)));
      } catch {}
    }

    if (currentPosUser && currentPosUser.id === finalUser.id) {
      setCurrentPosUser(finalUser);
    }

    if (shouldBlockTableWrite(`Medewerker @${finalUser.username} bewerken`)) {
      return { success: true, message: `Gebruiker ${finalUser.name} succesvol opgeslagen!` };
    }

    try {
      await savePosUserToFirestore(finalUser, buildDbPermsForUser(finalUser));
      if (userKey) {
        cloudKnownPosKeysRef.current.add(userKey);
        try {
          localStorage.setItem('wd_cloud_known_pos_users', JSON.stringify(Array.from(cloudKnownPosKeysRef.current)));
        } catch {}
      }
      return { success: true, message: `Gebruiker ${finalUser.name} succesvol opgeslagen in Firebase Cloud!` };
    } catch (err: any) {
      console.error('Firestore updatePosUser error:', err);
      const errMsg = err?.message || 'Kon medewerker niet opslaan in Firebase.';
      showToast(`Opslaan in Firebase mislukt: ${errMsg}`, 'error');
      return { success: false, message: `Fout bij opslaan in Firebase: ${errMsg}` };
    }
  };

  const createPosUser = async (u: Omit<PosUser, 'id'>): Promise<{ success: boolean; message: string }> => {
    const cleanUsername = String(u.username || '').trim().toLowerCase();
    const actorIsJoas = isJoasUser(currentPosUser?.username);
    if (!actorIsJoas && (u.is_admin || userHasManagerPerm(u.perms))) {
      logAuditAction('RECHTEN_WIJZIGING_GEWEIGERD', `@${currentPosUser?.username || 'onbekend'} probeerde nieuw manager/admin account @${cleanUsername} aan te maken.`);
      return { success: false, message: 'Alleen hoofdbeheerder Joas kan managers of beheerders aanmaken.' };
    }
    const newId = Date.now();
    const newUser: PosUser = {
      ...u,
      username: cleanUsername,
      is_admin: actorIsJoas ? Boolean(u.is_admin) : false,
      perms: actorIsJoas ? (u.perms || []) : (u.perms || []).filter(p => p !== 'manager'),
      id: newId
    };
    const updated = [...posUsersRef.current, newUser];
    setPosUsers(updated);
    try {
      const snap = JSON.stringify(updated);
      cloudSnapshotsRef.current.users = snap;
      localStorage.setItem('wd_pos_users', snap);
    } catch {}
    if (cleanUsername && deletedPosKeysRef.current.has(cleanUsername)) {
      deletedPosKeysRef.current.delete(cleanUsername);
      try {
        localStorage.setItem('wd_deleted_pos_usernames', JSON.stringify(Array.from(deletedPosKeysRef.current)));
      } catch {}
    }

    if (shouldBlockTableWrite(`Nieuwe medewerker @${cleanUsername} aanmaken`)) {
      return { success: true, message: `Nieuwe medewerker ${u.name} aangemaakt!` };
    }

    try {
      await savePosUserToFirestore(newUser, buildDbPermsForUser(newUser));
      if (cleanUsername) {
        cloudKnownPosKeysRef.current.add(cleanUsername);
        try {
          localStorage.setItem('wd_cloud_known_pos_users', JSON.stringify(Array.from(cloudKnownPosKeysRef.current)));
        } catch {}
      }
      return { success: true, message: `Nieuwe medewerker ${u.name} aangemaakt & gesynchroniseerd!` };
    } catch (err: any) {
      console.error('Firestore createPosUser error:', err);
      const errMsg = err?.message || 'Kon medewerker niet opslaan in Firebase.';
      showToast(`Opslaan in Firebase mislukt: ${errMsg}`, 'error');
      return { success: false, message: `Lokaal aangemaakt, maar Firebase opslaan mislukte: ${errMsg}` };
    }
  };

  const deletePosUser = async (userId: number): Promise<{ success: boolean; message: string }> => {
    const target = posUsers.find(x => x.id === userId);
    if (!target) return { success: false, message: 'Gebruiker niet gevonden.' };

    if (target.username.toLowerCase() === 'joas') {
      return { success: false, message: 'De hoofdbeheerder Joas kan niet worden verwijderd!' };
    }
    if (target.username === 'bestel_kassa') {
      return { success: false, message: 'Het standaard bestelaccount kan niet worden verwijderd.' };
    }

    const delKey = String(target.username || '').trim().toLowerCase();
    if (delKey) {
      deletedPosKeysRef.current.add(delKey);
      cloudKnownPosKeysRef.current.delete(delKey);
      try {
        localStorage.setItem('wd_deleted_pos_usernames', JSON.stringify(Array.from(deletedPosKeysRef.current)));
        localStorage.setItem('wd_cloud_known_pos_users', JSON.stringify(Array.from(cloudKnownPosKeysRef.current)));
      } catch {}
    }

    const updated = posUsers.filter(x => x.id !== userId);
    setPosUsers(updated);
    localStorage.setItem('wd_pos_users', JSON.stringify(updated));

    if (shouldBlockTableWrite(`Medewerker @${target.username} verwijderen`)) {
      return { success: true, message: `Gebruiker ${target.name} verwijderd.` };
    }

    try {
      await deletePosUserFromFirestore(userId);
    } catch {}

    return { success: true, message: `Gebruiker ${target.name} verwijderd.` };
  };

  // Products (synced inclusief keuzemenu's / options, brand en recepten!)
  // When realRestaurantMode is active, product CRUD operates exclusively on customBranding.realRestaurantProducts
  const createProduct = async (p: Omit<Product, 'id'>) => {
    const newP: Product = { ...p, id: Date.now() };
    if (customBrandingRef.current.realRestaurantMode) {
      const curList = Array.isArray(customBrandingRef.current.realRestaurantProducts)
        ? customBrandingRef.current.realRestaurantProducts
        : [];
      await updateCustomBranding({ realRestaurantProducts: [...curList, newP] });
      return;
    }
    if (deletedProductIdsRef.current.has(Number(newP.id))) {
      deletedProductIdsRef.current.delete(Number(newP.id));
      try {
        localStorage.setItem('wd_deleted_product_ids', JSON.stringify(Array.from(deletedProductIdsRef.current)));
      } catch {}
    }
    const nextProducts = [...productsRef.current, newP];
    productsRef.current = nextProducts;
    const prodSnap = JSON.stringify(nextProducts);
    cloudSnapshotsRef.current.products = prodSnap;
    setProducts(nextProducts);
    try { localStorage.setItem('wd_products', prodSnap); } catch {}
    if (shouldBlockTableWrite(`Product "${p.name}" aanmaken`)) return;
    try {
      await saveProductToFirestore(newP);
    } catch (err) {
      console.error('Firestore createProduct queued offline:', err);
      enqueueOfflineMutation({ type: 'product', payload: newP });
    }
  };

  const updateProduct = async (p: Product) => {
    if (customBrandingRef.current.realRestaurantMode) {
      const curList = Array.isArray(customBrandingRef.current.realRestaurantProducts)
        ? customBrandingRef.current.realRestaurantProducts
        : [];
      await updateCustomBranding({ realRestaurantProducts: curList.map(x => (x.id === p.id ? p : x)) });
      return;
    }
    const nextProducts = productsRef.current.map(x => (x.id === p.id ? p : x));
    productsRef.current = nextProducts;
    const prodSnap = JSON.stringify(nextProducts);
    cloudSnapshotsRef.current.products = prodSnap;
    setProducts(nextProducts);
    try { localStorage.setItem('wd_products', prodSnap); } catch {}
    if (shouldBlockTableWrite(`Product "${p.name}" wijzigen naar €${p.price}`)) return;
    try {
      await saveProductToFirestore(p);
    } catch (err) {
      console.error('Firestore updateProduct queued offline:', err);
      enqueueOfflineMutation({ type: 'product', payload: p });
    }
  };

  const deleteProduct = async (id: number) => {
    if (customBrandingRef.current.realRestaurantMode) {
      const curList = Array.isArray(customBrandingRef.current.realRestaurantProducts)
        ? customBrandingRef.current.realRestaurantProducts
        : [];
      await updateCustomBranding({ realRestaurantProducts: curList.filter(x => x.id !== id) });
      return;
    }
    const prod = productsRef.current.find(x => x.id === id);
    if (shouldBlockTableWrite(`Product "${prod?.name || id}" verwijderen`)) {
      setProducts(prev => prev.filter(x => x.id !== id));
      return;
    }
    saveDisasterRecoverySnapshot();
    deletedProductIdsRef.current.add(Number(id));
    try {
      localStorage.setItem('wd_deleted_product_ids', JSON.stringify(Array.from(deletedProductIdsRef.current)));
    } catch {}
    const nextProducts = productsRef.current.filter(x => x.id !== id);
    productsRef.current = nextProducts;
    const prodSnap = JSON.stringify(nextProducts);
    cloudSnapshotsRef.current.products = prodSnap;
    setProducts(nextProducts);
    try { localStorage.setItem('wd_products', prodSnap); } catch {}
    try {
      await deleteProductFromFirestore(id);
    } catch (err) {
      console.error('Firestore deleteProduct queued offline:', err);
      enqueueOfflineMutation({ type: 'product_delete', payload: { id } });
    }
  };

  const toggleProductSale = async (id: number) => {
    if (customBrandingRef.current.realRestaurantMode) {
      const curList = Array.isArray(customBrandingRef.current.realRestaurantProducts)
        ? customBrandingRef.current.realRestaurantProducts
        : [];
      await updateCustomBranding({
        realRestaurantProducts: curList.map(p => (p.id === id ? { ...p, onSale: !p.onSale } : p))
      });
      return;
    }
    const prod = productsRef.current.find(p => p.id === id);
    if (!prod) return;
    const updatedProd: Product = { ...prod, onSale: !prod.onSale };
    const nextProducts = productsRef.current.map(p => (p.id === id ? updatedProd : p));
    productsRef.current = nextProducts;
    const prodSnap = JSON.stringify(nextProducts);
    cloudSnapshotsRef.current.products = prodSnap;
    setProducts(nextProducts);
    try { localStorage.setItem('wd_products', prodSnap); } catch {}
    if (shouldBlockTableWrite(`Product "${prod.name}" actie wijzigen`)) return;
    try {
      await saveProductToFirestore(updatedProd);
    } catch (err) {
      console.error('Firestore toggleProductSale queued offline:', err);
      enqueueOfflineMutation({ type: 'product', payload: updatedProd });
    }
  };

  const resetProductsToDefault = async () => {
    const isManagerCaller = Boolean(
      currentPosUser &&
      !currentPosUser.is_terminal_locked &&
      currentPosUser.username !== 'bestel_kassa' &&
      currentPosUser.username !== 'klant' &&
      currentPosUser.username !== 'rpi' &&
      (currentPosUser.is_admin || currentPosUser.perms?.includes('manager'))
    );
    if (!isManagerCaller) {
      showToast('Alleen managers mogen het menu resetten.', 'error');
      return;
    }
    if (shouldBlockTableWrite('Menulijst resetten')) {
      setProducts(ALL_DEFAULT_PRODUCTS);
      return;
    }
    saveDisasterRecoverySnapshot();
    deletedProductIdsRef.current.clear();
    try { localStorage.removeItem('wd_deleted_product_ids'); } catch {}
    productsRef.current = ALL_DEFAULT_PRODUCTS;
    const prodSnap = JSON.stringify(ALL_DEFAULT_PRODUCTS);
    cloudSnapshotsRef.current.products = prodSnap;
    localStorage.setItem('wd_products', prodSnap);
    localStorage.setItem('wd_products_version', 'v9_voordeelmenus');
    setProducts(ALL_DEFAULT_PRODUCTS);
    try {
      await saveProductsBatchToFirestore(ALL_DEFAULT_PRODUCTS);
    } catch (err) {
      console.error('Firestore sync error on reset:', err);
    }
  };

  const syncProducts = async () => {
    setSyncStatus('syncing');
    try {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await flushOfflineQueueNow().catch(() => {});
      }
      const data = await fsGetCollection('products');
      if (data && data.length > 0) {
        const parsed = mergeMissingVoordeelMenus(
          data
            .map(fromFirestoreProduct)
            .filter(p => !deletedProductIdsRef.current.has(Number(p.id)))
            .sort((a, b) => a.id - b.id)
        );
        productsRef.current = parsed;
        const prodSnap = JSON.stringify(parsed);
        cloudSnapshotsRef.current.products = prodSnap;
        setProducts(parsed);
        localStorage.setItem('wd_products', prodSnap);
        showToast(`📦 ${parsed.length} producten (incl. keuzemenu's) gesynchroniseerd met Firebase Cloud!`, 'success');
      } else {
        await saveProductsBatchToFirestore(productsRef.current.length > 0 ? productsRef.current : ALL_DEFAULT_PRODUCTS);
        showToast('📦 Menulijst & keuzemenu’s geüpload naar Firebase Cloud!', 'success');
      }
      setIsOnline(true);
    } catch (err: any) {
      console.error('Sync products error:', err);
      showToast('Fout bij laden producten: ' + (err.message || 'Onbekende fout'), 'error');
    } finally {
      setSyncStatus('synced');
    }
  };

  // Inventory (ref-safe for loops & multi-device Firebase sync + total_expenses sync)
  const buyInventory = (id: number, amount: number) => {
    const cleanAmount = Math.max(0, Number(amount) || 0);
    if (cleanAmount <= 0) return;
    const item = inventoryRef.current.find(x => Number(x.id) === Number(id));
    if (!item) return;

    const cost = Math.round(cleanAmount * item.cost_price * 100) / 100;
    const updatedItem: InventoryItem = {
      ...item,
      stock_qty: Math.round((item.stock_qty + cleanAmount) * 100) / 100
    };
    const nextInv = inventoryRef.current.map(x => (Number(x.id) === Number(id) ? updatedItem : x));
    const nextExpenses = Math.round((totalExpensesRef.current + cost) * 100) / 100;
    const nowTs = Date.now();

    inventoryRef.current = nextInv;
    totalExpensesRef.current = nextExpenses;
    totalExpensesUpdatedAtRef.current = nowTs;

    const invSnap = JSON.stringify(nextInv);
    cloudSnapshotsRef.current.inventory = invSnap;
    setInventory(nextInv);
    setTotalExpenses(nextExpenses);
    try {
      localStorage.setItem('wd_inventory', invSnap);
      localStorage.setItem('wd_expenses', String(nextExpenses));
      localStorage.setItem('wd_expenses_updated_at', String(nowTs));
    } catch {}

    if (!shouldBlockTableWrite(`Voorraad "${item.item_name}" inkopen (+${cleanAmount})`)) {
      saveInventoryItemToFirestore(updatedItem)
        .then(() => {
          cloudKnownInventoryIdsRef.current.add(Number(updatedItem.id));
          try {
            localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(cloudKnownInventoryIdsRef.current)));
          } catch {}
        })
        .catch(() => {
          enqueueOfflineMutation({ type: 'inventory_batch', payload: [updatedItem] });
        });

      const expPatch = { total_expenses: nextExpenses, total_expenses_updated_at: nowTs };
      savePosSettingsToFirestore(expPatch).catch(() => {
        enqueueOfflineMutation({ type: 'pos_settings', payload: expPatch });
      });
    }
  };

  const addInventoryItem = (item: Omit<InventoryItem, 'id'>) => {
    const newItem: InventoryItem = { ...item, id: Date.now() };
    const nextInv = [...inventoryRef.current, newItem];
    inventoryRef.current = nextInv;
    const invSnap = JSON.stringify(nextInv);
    cloudSnapshotsRef.current.inventory = invSnap;
    setInventory(nextInv);
    try {
      localStorage.setItem('wd_inventory', invSnap);
    } catch {}

    if (!shouldBlockTableWrite(`Voorraadartikel "${item.item_name}" toevoegen`)) {
      saveInventoryItemToFirestore(newItem)
        .then(() => {
          cloudKnownInventoryIdsRef.current.add(Number(newItem.id));
          try {
            localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(cloudKnownInventoryIdsRef.current)));
          } catch {}
        })
        .catch(() => {
          enqueueOfflineMutation({ type: 'inventory_batch', payload: [newItem] });
        });
    }
  };

  const updateInventoryItem = (item: InventoryItem) => {
    const cleanItem: InventoryItem = {
      ...item,
      stock_qty: Math.max(0, Number(item.stock_qty) || 0),
      min_qty: Math.max(0, Number(item.min_qty) || 0),
      cost_price: Math.max(0, Number(item.cost_price) || 0)
    };
    const nextInv = inventoryRef.current.map(x => (Number(x.id) === Number(cleanItem.id) ? cleanItem : x));
    inventoryRef.current = nextInv;
    const invSnap = JSON.stringify(nextInv);
    cloudSnapshotsRef.current.inventory = invSnap;
    setInventory(nextInv);
    try {
      localStorage.setItem('wd_inventory', invSnap);
    } catch {}

    if (!shouldBlockTableWrite(`Voorraadartikel "${cleanItem.item_name}" bijwerken`)) {
      saveInventoryItemToFirestore(cleanItem)
        .then(() => {
          cloudKnownInventoryIdsRef.current.add(Number(cleanItem.id));
          try {
            localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(cloudKnownInventoryIdsRef.current)));
          } catch {}
        })
        .catch(() => {
          enqueueOfflineMutation({ type: 'inventory_batch', payload: [cleanItem] });
        });
    }
  };

  const deleteInventoryItem = (id: number) => {
    const target = inventoryRef.current.find(x => Number(x.id) === Number(id));
    deletedInventoryIdsRef.current.add(Number(id));
    cloudKnownInventoryIdsRef.current.delete(Number(id));
    try {
      localStorage.setItem('wd_deleted_inventory_ids', JSON.stringify(Array.from(deletedInventoryIdsRef.current)));
      localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(cloudKnownInventoryIdsRef.current)));
    } catch {}

    const nextInv = inventoryRef.current.filter(x => Number(x.id) !== Number(id));
    inventoryRef.current = nextInv;
    const invSnap = JSON.stringify(nextInv);
    cloudSnapshotsRef.current.inventory = invSnap;
    setInventory(nextInv);
    try {
      localStorage.setItem('wd_inventory', invSnap);
    } catch {}

    if (!shouldBlockTableWrite(`Voorraadartikel "${target?.item_name || id}" verwijderen`)) {
      deleteInventoryItemFromFirestore(id).catch(() => {
        enqueueOfflineMutation({ type: 'inventory_delete', payload: { id } });
      });
    }
  };

  const resetTotalExpenses = async () => {
    const nowTs = Date.now();
    totalExpensesRef.current = 0;
    totalExpensesUpdatedAtRef.current = nowTs;
    setTotalExpenses(0);
    try {
      localStorage.setItem('wd_expenses', '0');
      localStorage.setItem('wd_expenses_updated_at', String(nowTs));
    } catch {}
    if (shouldBlockTableWrite('Totale inkoopkosten resetten')) return;
    const expPatch = { total_expenses: 0, total_expenses_updated_at: nowTs };
    try {
      await savePosSettingsToFirestore(expPatch);
      showToast('Inkoopkosten teller gereset en gesynchroniseerd met cloud.', 'success');
    } catch {
      enqueueOfflineMutation({ type: 'pos_settings', payload: expPatch });
      showToast('Inkoopkosten lokaal gereset (wordt gesynchroniseerd zodra online).', 'warning');
    }
  };

  const syncInventory = async () => {
    setSyncStatus('syncing');
    try {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await flushOfflineQueueNow().catch(() => {});
      }
      const [remoteRows, dbSettings] = await Promise.all([
        fsGetCollection('inventory'),
        getPosSettingsFromFirestore().catch(() => null)
      ]);
      if (dbSettings) {
        applyRemoteSettings(dbSettings);
      }
      if (remoteRows && remoteRows.length > 0) {
        const remoteInv = remoteRows.map(fromFirestoreInventoryItem);
        const { merged, nextKnownCloudIds } = mergeByIdWithCloud({
          local: inventoryRef.current,
          remote: remoteInv,
          knownCloudIds: cloudKnownInventoryIdsRef.current,
          deletedIds: deletedInventoryIdsRef.current
        });
        merged.sort((a, b) => Number(a.id) - Number(b.id));
        cloudKnownInventoryIdsRef.current = nextKnownCloudIds;
        try {
          localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(nextKnownCloudIds)));
        } catch {}
        const invSnap = JSON.stringify(merged);
        cloudSnapshotsRef.current.inventory = invSnap;
        inventoryRef.current = merged;
        setInventory(merged);
        localStorage.setItem('wd_inventory', invSnap);
        showToast(`📦 ${merged.length} voorraadartikelen & inkoopkosten gesynchroniseerd!`, 'success');
      } else {
        const toUpload = inventoryRef.current.length > 0 ? inventoryRef.current : INITIAL_INVENTORY;
        await saveInventoryBatchToFirestore(toUpload);
        toUpload.forEach(item => cloudKnownInventoryIdsRef.current.add(Number(item.id)));
        try {
          localStorage.setItem('wd_cloud_known_inventory', JSON.stringify(Array.from(cloudKnownInventoryIdsRef.current)));
        } catch {}
        const expPatch = {
          total_expenses: totalExpensesRef.current,
          total_expenses_updated_at: totalExpensesUpdatedAtRef.current || Date.now()
        };
        await savePosSettingsToFirestore(expPatch).catch(() => {});
        showToast(`📦 ${toUpload.length} voorraadartikelen & inkoopkosten geüpload naar Firebase!`, 'success');
      }
      setIsOnline(true);
    } catch (err: any) {
      console.error('Sync inventory error:', err);
      showToast('Fout bij voorraad-sync: ' + (err?.message || 'Onbekende fout'), 'error');
    } finally {
      setSyncStatus('synced');
    }
  };

  // Coupons & Gift Cards
  const createGiftCard = async (
    code: string,
    amount: number,
    sender_name?: string,
    recipient_name?: string,
    recipient_phone?: string,
    notes?: string
  ) => {
    const cleanCode = code.toUpperCase();
    const isPrivate = Boolean(notes?.includes('Privé') || cleanCode.startsWith('PRV'));
    const newGc: GiftCard = {
      id: Date.now(),
      code: cleanCode,
      initial_balance: amount,
      current_balance: amount,
      sender_name,
      recipient_name,
      recipient_phone,
      message: notes,
      is_active: true,
      is_private: isPrivate,
      notes,
      created_at: new Date().toISOString()
    };
    const nextCards = [...giftCardsRef.current, newGc];
    const gcSnap = JSON.stringify(nextCards);
    cloudSnapshotsRef.current.giftCards = gcSnap;
    setGiftCards(nextCards);
    try { localStorage.setItem('wd_gift_cards', gcSnap); } catch {}

    if (shouldBlockTableWrite(`Cadeaubon ${cleanCode} aanmaken`)) return;

    try {
      await saveGiftCardToFirestore(newGc);
      cloudKnownGiftCardIdsRef.current.add(Number(newGc.id));
      try {
        localStorage.setItem('wd_cloud_known_gift_cards', JSON.stringify(Array.from(cloudKnownGiftCardIdsRef.current)));
      } catch {}
    } catch (err) {
      console.error('Error creating gift card in Firestore (queued offline):', err);
      enqueueOfflineMutation({ type: 'gift_card', payload: newGc });
    }

    // Link card to existing WerkLoyalty account if phone is provided
    if (recipient_phone) {
      try {
        issueVoucherForCustomer(recipient_phone, {
          title: `🎁 Cadeaukaart / Vrijkaart € ${amount.toFixed(2)} (${cleanCode})`,
          emoji: isPrivate ? '🔒' : '💳',
          discountType: 'fixed_discount',
          discountVal: amount,
          daysValid: 365
        });
      } catch (err) {
        console.warn('Error linking gift card voucher to customer:', err);
      }
    }
  };

  const canManageGiftCardsNow = (): boolean => Boolean(
    currentPosUser &&
    !currentPosUser.is_terminal_locked &&
    currentPosUser.username !== 'bestel_kassa' &&
    currentPosUser.username !== 'klant' &&
    currentPosUser.username !== 'rpi' &&
    (currentPosUser.is_admin ||
      currentPosUser.perms?.includes('manager') ||
      currentPosUser.perms?.includes('coupons_giftcards'))
  );

  const purchaseGiftCard = async (params: {
    code?: string;
    amount: number;
    paymentMethod: 'workpay' | 'cash_counter';
    senderName?: string;
    recipientName?: string;
    recipientPhone?: string;
    message?: string;
    counterPaymentConfirmed?: boolean;
  }): Promise<{ success: boolean; message: string; code?: string; card?: GiftCard }> => {
    const cleanAmount = Math.round(Number(params.amount) * 100) / 100;
    if (!Number.isFinite(cleanAmount) || cleanAmount < 5 || cleanAmount > 500) {
      return { success: false, message: 'Kies een geldig cadeaukaartbedrag tussen € 5,00 en € 500,00.' };
    }

    if (shouldBlockTableWrite('Cadeaukaart aankopen')) {
      return { success: false, message: 'Acties zijn tijdelijk bevroren door een beheerder.' };
    }

    const randomPart = (len: number) => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let out = '';
      try {
        const buf = new Uint8Array(len);
        crypto.getRandomValues(buf);
        for (let i = 0; i < len; i++) out += chars[buf[i] % chars.length];
      } catch {
        for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
      }
      return out;
    };
    const rawCode = (params.code || `GC-${randomPart(4)}-${randomPart(4)}`).trim().toUpperCase();
    const cleanCode = rawCode.startsWith('GC-') || rawCode.startsWith('PRV-') ? rawCode : `GC-${rawCode}`;

    if (giftCardsRef.current.some(g => g.code.toUpperCase() === cleanCode)) {
      return { success: false, message: 'Deze cadeaukaartcode bestaat al. Probeer opnieuw.' };
    }

    if (params.paymentMethod === 'workpay') {
      if (!currentBankAccount) {
        return {
          success: false,
          message: 'Log eerst in bij WerkPay Bank om deze cadeaukaart te betalen.'
        };
      }
      if (!currentBankAccount.is_admin && currentBankAccount.balance < cleanAmount) {
        return {
          success: false,
          message: `Onvoldoende WerkPay saldo (€ ${currentBankAccount.balance.toFixed(2).replace('.', ',')} beschikbaar).`
        };
      }

      if (!currentBankAccount.is_admin) {
        try {
          const debitRes = await adjustBankBalanceTransaction(
            currentBankAccount.username,
            -cleanAmount,
            currentBankAccount
          );
          if (!debitRes.success) {
            return {
              success: false,
              message: debitRes.error || 'Betaling via WerkPay geweigerd. Controleer je saldo.'
            };
          }
          const updatedAcc = { ...currentBankAccount, balance: debitRes.newBalance };
          setCurrentBankAccount(updatedAcc);
          setBankAccounts(prev => prev.map(a => (a.id === updatedAcc.id ? updatedAcc : a)));
        } catch (err: any) {
          return {
            success: false,
            message: err?.message || 'Kon WerkPay saldo nu niet afschrijven. Probeer opnieuw.'
          };
        }
      }

      const tx: BankTransaction = {
        id: Date.now(),
        from_account: currentBankAccount.username,
        to_account: 'Werkdonalds Gift Cards',
        amount: cleanAmount,
        label: `Cadeaukaart ${cleanCode}`,
        note: params.recipientName?.trim()
          ? `Voor ${params.recipientName.trim()}`
          : 'Digitale cadeaukaart aankoop',
        when: new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }),
        timestamp: Date.now()
      };
      setBankTransactions(prev => [tx, ...prev]);
      saveBankTransactionToFirestore(tx).catch(() => {
        enqueueOfflineMutation({ type: 'bank_tx', payload: tx });
      });

      logAuditAction(
        'CADEAUKAART_GEKOCHT_WERKPAY',
        `Cadeaukaart ${cleanCode} (€ ${cleanAmount.toFixed(2)}) betaald via WerkPay door @${currentBankAccount.username}.`
      );
    } else {
      if (!canManageGiftCardsNow()) {
        return {
          success: false,
          message: 'Alleen bevoegde medewerkers mogen een cadeaukaart aan de balie uitgeven.'
        };
      }
      if (!params.counterPaymentConfirmed) {
        return {
          success: false,
          message: 'Bevestig eerst dat de betaling (contant/pin) aan de balie is ontvangen.'
        };
      }
      logAuditAction(
        'CADEAUKAART_UITGEGEVEN_BALIE',
        `Cadeaukaart ${cleanCode} (€ ${cleanAmount.toFixed(2)}) uitgegeven na baliebetaling door ${currentPosUser?.name || currentPosUser?.username}.`
      );
    }

    const newGc: GiftCard = {
      id: Date.now(),
      code: cleanCode,
      initial_balance: cleanAmount,
      current_balance: cleanAmount,
      sender_name: params.senderName?.trim() || currentBankAccount?.account_holder || currentPosUser?.name || undefined,
      recipient_name: params.recipientName?.trim() || undefined,
      recipient_phone: params.recipientPhone?.trim() || undefined,
      message: params.message?.trim() || undefined,
      is_active: true,
      is_private: false,
      notes: params.message?.trim() || undefined,
      created_at: new Date().toISOString()
    };

    const nextCards = [...giftCardsRef.current, newGc];
    const gcSnap = JSON.stringify(nextCards);
    cloudSnapshotsRef.current.giftCards = gcSnap;
    setGiftCards(nextCards);
    try { localStorage.setItem('wd_gift_cards', gcSnap); } catch {}

    try {
      await saveGiftCardToFirestore(newGc);
      cloudKnownGiftCardIdsRef.current.add(Number(newGc.id));
      try {
        localStorage.setItem('wd_cloud_known_gift_cards', JSON.stringify(Array.from(cloudKnownGiftCardIdsRef.current)));
      } catch {}
    } catch (err) {
      console.error('Error saving purchased gift card in Firestore (queued offline):', err);
      enqueueOfflineMutation({ type: 'gift_card', payload: newGc });
    }

    if (params.recipientPhone?.trim()) {
      try {
        issueVoucherForCustomer(params.recipientPhone.trim(), {
          title: `🎁 Cadeaukaart € ${cleanAmount.toFixed(2)} (${cleanCode})`,
          emoji: '💳',
          discountType: 'fixed_discount',
          discountVal: cleanAmount,
          daysValid: 365
        });
      } catch (err) {
        console.warn('Error linking gift card voucher to customer:', err);
      }
    }

    return {
      success: true,
      message: `Cadeaukaart ${cleanCode} van € ${cleanAmount.toFixed(2).replace('.', ',')} betaald & geactiveerd!`,
      code: cleanCode,
      card: newGc
    };
  };

  const topUpGiftCard = async (id: number, amount: number) => {
    if (!canManageGiftCardsNow()) {
      showToast('Alleen bevoegde medewerkers mogen een cadeaukaart opwaarderen.', 'error');
      return;
    }
    const card = giftCardsRef.current.find(g => g.id === id);
    if (!card) return;
    const cleanAmt = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(cleanAmt) || cleanAmt <= 0 || cleanAmt > 500) {
      showToast('Ongeldig opwaardeerbedrag.', 'warning');
      return;
    }
    const updatedCard: GiftCard = { ...card, current_balance: Math.round((card.current_balance + cleanAmt) * 100) / 100 };
    const nextCards = giftCardsRef.current.map(g => (g.id === id ? updatedCard : g));
    const gcSnap = JSON.stringify(nextCards);
    cloudSnapshotsRef.current.giftCards = gcSnap;
    setGiftCards(nextCards);
    try { localStorage.setItem('wd_gift_cards', gcSnap); } catch {}
    if (shouldBlockTableWrite(`Cadeaubon #${id} opwaarderen`)) return;
    logAuditAction(
      'CADEAUKAART_OPGEWAARDEERD',
      `Cadeaukaart ${card.code} opgewaardeerd met € ${cleanAmt.toFixed(2)} door ${currentPosUser?.name || currentPosUser?.username}.`
    );
    try {
      await saveGiftCardToFirestore(updatedCard);
    } catch (err) {
      console.error('Error topping up gift card in Firestore (queued offline):', err);
      enqueueOfflineMutation({ type: 'gift_card', payload: updatedCard });
    }
  };

  const deleteGiftCard = async (id: number) => {
    deletedGiftCardIdsRef.current.add(Number(id));
    cloudKnownGiftCardIdsRef.current.delete(Number(id));
    try {
      localStorage.setItem('wd_deleted_gift_card_ids', JSON.stringify(Array.from(deletedGiftCardIdsRef.current)));
      localStorage.setItem('wd_cloud_known_gift_cards', JSON.stringify(Array.from(cloudKnownGiftCardIdsRef.current)));
    } catch {}
    const nextCards = giftCardsRef.current.filter(g => g.id !== id);
    const gcSnap = JSON.stringify(nextCards);
    cloudSnapshotsRef.current.giftCards = gcSnap;
    setGiftCards(nextCards);
    try { localStorage.setItem('wd_gift_cards', gcSnap); } catch {}
    if (shouldBlockTableWrite(`Cadeaubon #${id} verwijderen`)) return;
    try {
      await deleteGiftCardFromFirestore(id);
    } catch (err) {
      console.error('Error deleting gift card from Firestore (queued offline):', err);
      enqueueOfflineMutation({ type: 'gift_card_delete', payload: { id } });
    }
  };

  const createCoupon = async (coupon: Omit<Coupon, 'id'>) => {
    const newC: Coupon = { ...coupon, id: Date.now() };
    const nextCoupons = [...couponsRef.current, newC];
    const cSnap = JSON.stringify(nextCoupons);
    cloudSnapshotsRef.current.coupons = cSnap;
    setCoupons(nextCoupons);
    try { localStorage.setItem('wd_coupons', cSnap); } catch {}
    if (shouldBlockTableWrite(`Coupon ${newC.code} aanmaken`)) return;
    try {
      await saveCouponToFirestore(newC);
      cloudKnownCouponIdsRef.current.add(Number(newC.id));
      try {
        localStorage.setItem('wd_cloud_known_coupons', JSON.stringify(Array.from(cloudKnownCouponIdsRef.current)));
      } catch {}
    } catch (err) {
      console.error('Error creating coupon in Firestore (queued offline):', err);
      enqueueOfflineMutation({ type: 'coupon', payload: newC });
    }
  };

  const toggleCouponActive = async (id: number) => {
    const target = couponsRef.current.find(c => c.id === id);
    if (!target) return;
    const updatedCoupon: Coupon = { ...target, is_active: !target.is_active };
    const nextCoupons = couponsRef.current.map(c => (c.id === id ? updatedCoupon : c));
    const cSnap = JSON.stringify(nextCoupons);
    cloudSnapshotsRef.current.coupons = cSnap;
    setCoupons(nextCoupons);
    try { localStorage.setItem('wd_coupons', cSnap); } catch {}
    if (shouldBlockTableWrite(`Coupon #${id} status wijzigen`)) return;
    try {
      await saveCouponToFirestore(updatedCoupon);
    } catch (err) {
      console.error('Error toggling coupon active state in Firestore (queued offline):', err);
      enqueueOfflineMutation({ type: 'coupon', payload: updatedCoupon });
    }
  };

  // Determine if a specific order belongs to the currently active user/account/session
  const isUserOrder = useCallback((order: Order): boolean => {
    // 1. Check if the order was placed in this device session
    if (myOrderNumbers.includes(order.no)) return true;

    // 2. Check against logged-in WerkPay bank account
    if (currentBankAccount) {
      const accUser = String(currentBankAccount.username || '').toLowerCase();
      const accHolder = String(currentBankAccount.account_holder || currentBankAccount.username || '').toLowerCase();

      if (order.paymentMeta?.account && String(order.paymentMeta.account).toLowerCase() === accUser) {
        return true;
      }
      if (order.paymentMeta?.cardUid && accountMatchesUid(currentBankAccount, String(order.paymentMeta.cardUid))) {
        return true;
      }
      if (order.identifier) {
        const idLower = order.identifier.toLowerCase();
        if ((accUser && (idLower === accUser || idLower.includes(accUser))) || (accHolder && (idLower === accHolder || idLower.includes(accHolder)))) {
          return true;
        }
      }
      // Check transactions linked to order
      if (bankTransactions.some(tx => tx.order_no === order.no && (
        String(tx.from_account || '').toLowerCase() === accUser || String(tx.to_account || '').toLowerCase() === accUser
      ))) {
        return true;
      }
    }

    // 3. Check against POS user if logged in as a customer
    if (currentPosUser) {
      const pName = currentPosUser.name.toLowerCase();
      const pUname = currentPosUser.username.toLowerCase();
      if (order.identifier) {
        const idLower = order.identifier.toLowerCase();
        if (idLower === pName || idLower === pUname || idLower.includes(pName)) {
          return true;
        }
      }
    }

    return false;
  }, [myOrderNumbers, currentBankAccount, currentPosUser, bankTransactions]);

  const getUserOrders = useCallback((): Order[] => {
    return orders.filter(isUserOrder);
  }, [orders, isUserOrder]);

  const activeUserOrders = orders.filter(o =>
    isUserOrder(o) &&
    o.status !== 'afgehaald' &&
    o.status !== 'archived' &&
    o.status !== 'cancelled' &&
    o.status !== 'geannuleerd'
  );

  return (
    <AppContext.Provider
      value={{
        isEmbedMode,
        appMode,
        setAppMode,
        posScreen,
        setPosScreen,
        werkpayScreen,
        setWerkpayScreen,
        activeBrand,
        setActiveBrand,
        brandConfig,
        brandProducts,
        isOnline,
        connectionText,
        syncStatus,
        isRealtimeActive,
        lastSyncTime,
        forceSyncNow,
        testConnection,
        offlineQueueCount,
        offlineQueueItems,
        isFlushingOfflineQueue,
        flushOfflineQueueNow,
        products,
        cart,
        orders,
        orderNo,
        inventory,
        coupons,
        giftCards,
        totalExpenses,
        orderStopActive,
        orderStopText,
        orderStopConfig,
        pickupClosed,
        isSystemLocked,
        setIsSystemLocked,
        autoLockMinutes,
        setAutoLockMinutes,
        unlockSystemWithCard,
        setOrderStopActiveWithText,
        customBranding,
        updateCustomBranding,
        setRealRestaurantMode,
        clearRealRestaurantProducts,
        managerOverride: managerOverride || canAccess('manager_override'),
        activateManagerOverride,
        deactivateManagerOverride,
        currentPosUser,
        setCurrentPosUser,
        appliedDiscount,
        addToCart,
        updateCartQty,
        setCartItemQty,
        removeFromCart,
        emptyCart,
        applyCouponCode,
        removeCoupon,
        toggleOrderStop,
        togglePickupClosed,
        updateOrderStatus,
        updateOrderDeliveryMeta,
        claimDeliveryOrder,
        releaseDeliveryOrder,
        toggleOrderItemDone,
        updateOrderItemStage,
        toggleOrderPrio,
        toggleOrderKitchenHold,
        archivePreviousDayOrders,
        loadOrderArchiveDay,
        loadAllOrderArchives,
        setAllOrderItemsDone,
        cancelOrder,
        deleteOrder,
        trackedOrderNo,
        setTrackedOrderNo,
        processCheckout,
        processSumUpPayment,
        refundSumUpTransaction,
        refundToWerkPayAccount,
        cashRequests,
        createCashRequest,
        approveCashRequest,
        rejectCashRequest,
        authorizeCashStaffUser,
        verifyCashApprovalPin,
        verifyCashApprovalPinAsync,
        isCashStaffAvailable,
        isBellStaffAvailable,
        createProduct,
        updateProduct,
        deleteProduct,
        toggleProductSale,
        resetProductsToDefault,
        syncProducts,
        buyInventory,
        addInventoryItem,
        updateInventoryItem,
        deleteInventoryItem,
        resetTotalExpenses,
        syncInventory,
        createGiftCard,
        purchaseGiftCard,
        topUpGiftCard,
        deleteGiftCard,
        createCoupon,
        toggleCouponActive,
        canAccess,
        loginPos,
        loginPosWithCard,
        logoutPos,
        updatePosUser,
        createPosUser,
        deletePosUser,
        posUsers,
        currentBankAccount,
        bankAccounts,
        setBankAccounts,
        bankTransactions,
        setBankTransactions,
        loginWerkPay,
        loginWerkPayWithCard,
        logoutWerkPay,
        topUpWerkPay,
        transferWerkPay,
        changeWerkPayPin,
        toggleFreezeBankAccount,
        regenerateBackupCodesForUser,
        saveBankAccount,
        deleteBankAccount,
        quickMoneyAccount,
        activeReceiptOrder,
        setActiveReceiptOrder,
        activeCustomReceipt,
        setActiveCustomReceipt,
        receiptPrinterConfig,
        updateReceiptPrinterConfig,
        printerConnectionInfo,
        localPrinterHardware,
        printerHosts,
        activePrinterHost,
        canAccountPrint,
        canCurrentAccountPrint,
        scanAndSyncPrinterHost,
        printOrderSmart,
        printCustomReceiptSmart,
        pendingPrintApprovals,
        approvePrintJob,
        rejectPrintJob,
        printGiftCardReceipt,
        myOrderNumbers,
        addMyOrderNumber,
        isUserOrder,
        getUserOrders,
        activeUserOrders,
        claimGtaReward,
        blockedDevices,
        blockDeviceOrIp,
        unblockDeviceOrIp,
        blockAllOtherDevices,
        activeSessions,
        myLiveSession,
        myPairingCode,
        activeCustomerPreview,
        setActiveCustomerPreview,
        activeCustomerPayment,
        setActiveCustomerPayment,
        currentSessionSpecialScreen,
        currentSessionRemoteLock,
        sendRemoteSessionCommand,
        setSessionSpecialScreen,
        setSessionRemoteLock,
        renameSessionDevice,
        requestSessionPairingCode,
        dismissMyPairingRequest,
        acceptMyPairingRequest,
        rejectMyPairingRequest,
        firestoreQuotaBlocked,
        retryCloudConnection,
        portoChannels,
        savePortoChannels,
        portoEmergencyAlert,
        sendPortoEmergencyAlert,
        clearPortoEmergencyAlert,
        accountRequests,
        submitAccountRequest,
        approveAccountRequest,
        rejectAccountRequest,
        deleteAccountRequest,
        isBlocked,
        blockedReason,
        clientIp,
        deviceId,
        masterPin,
        verifyMasterPin,
        updateMasterPin,
        banAndSuspendUser,
        unbanUser,
        toggleShadowbanUser,
        enable2FAForUser,
        disable2FAForUser,
        verify2FACodeForUser,
        verify2FACardForUser,
        pending2FALogin,
        setPending2FALogin,
        confirm2FALogin,
        confirm2FALoginWithCard,
        tablesFrozen,
        toggleTablesFrozen,
        saveDisasterRecoverySnapshot,
        restoreDisasterRecoverySnapshot,
        auditLogs,
        logAuditAction,
        googleCloudUser,
        connectGoogleCloudAuth,
        disconnectGoogleCloudAuth,
        firstRunNeedsAdminSetup: Boolean(
          initialCloudChecked &&
          !firestoreQuotaError &&
          !firestoreQuotaBlocked &&
          !posUsers.some(
            (u) => u.is_admin && !['bestel_kassa', 'klant', 'rpi'].includes(u.username.toLowerCase())
          ) &&
          !bankAccounts.some((a) => a.is_admin)
        ),
        completeFirstRunAdminSetup: async ({ username, name, password, pinCode, masterPin: newMasterPin }) => {
          const cleanU = username.trim().replace(/^@+/, '').toLowerCase();
          const cleanName = name.trim() || cleanU;
          const cleanPwd = password.trim();
          const cleanPin = pinCode.trim();
          if (!cleanU || cleanPwd.length < 4 || !cleanPin) {
            return { success: false, message: 'Vul gebruikersnaam, wachtwoord (min. 4 tekens) en pincode in.' };
          }
          const hashedPwd = await hashSecretPbkdf2(cleanPwd);
          const hashedPin = await hashSecretPbkdf2(cleanPin);
          const newUser: PosUser = {
            id: Date.now(),
            username: cleanU,
            name: cleanName,
            password_hash: hashedPwd.hash,
            password_salt: hashedPwd.salt,
            pin_hash: hashedPin.hash,
            pin_salt: hashedPin.salt,
            hash_algo: 'pbkdf2-sha256',
            perms: ['pos', 'kitchen', 'pickup', 'voorraad', 'manager', 'medewerkers', 'producten', 'coupons_giftcards', 'cash_pay'],
            is_admin: true,
          };
          const newBank: BankAccount = {
            id: Date.now() + 1,
            username: cleanU,
            account_holder: cleanName,
            card_uid: generateVirtualCardUid(),
            linked_uids: [],
            password_hash: hashedPwd.hash,
            password_salt: hashedPwd.salt,
            pin_hash: hashedPin.hash,
            pin_salt: hashedPin.salt,
            hash_algo: 'pbkdf2-sha256',
            balance: 999999,
            is_admin: true,
          };
          setPosUsers((prev) => {
            const next = [newUser, ...prev.filter((u) => u.username.toLowerCase() !== cleanU)];
            localStorage.setItem('wd_pos_users', JSON.stringify(next));
            return next;
          });
          setBankAccounts((prev) => {
            const next = [newBank, ...prev.filter((a) => a.username.toLowerCase() !== cleanU)];
            localStorage.setItem('wd_bank_accounts', JSON.stringify(next));
            return next;
          });
          await savePosUserToFirestore(newUser, newUser.perms).catch(() => {});
          await saveBankAccountToFirestore(newBank).catch(() => {});
          if (newMasterPin && newMasterPin.trim()) {
            await updateMasterPin(newMasterPin.trim());
          } else {
            await updateMasterPin(cleanPin);
          }
          if (!isStaticDeploymentHost()) {
            try {
              const resp = await fetch('/api/auth/bootstrap-admin', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: cleanU, password: cleanPwd, pin: cleanPin }),
              });
              if (resp.ok) {
                const d = await resp.json();
                if (d?.token) setServerSessionToken(d.token);
                setServerBootstrapRequired(false);
              }
            } catch {}
          }
          setCurrentPosUser(newUser);
          setCurrentBankAccount(newBank);
          logAuditAction('EERSTE_BEHEERDER_INGESTELD', `Eerste beheerder @${cleanU} aangemaakt via installatiewizard.`);
          return { success: true, message: `Beheerder @${cleanU} veilig aangemaakt!` };
        },
        migrateLegacyCredentialHashes: async () => {
          let migratedUsers = 0;
          let migratedBanks = 0;
          for (const u of posUsersRef.current) {
            if (u.password && u.password.trim() && !u.password_hash) {
              await savePosUserToFirestore(u, buildDbPermsForUser(u));
              migratedUsers++;
            }
          }
          for (const a of bankAccountsRef.current) {
            if ((a.password && !a.password_hash) || (a.pin_code && !a.pin_hash)) {
              await saveBankAccountToFirestore(a);
              migratedBanks++;
            }
          }
          return { migratedUsers, migratedBanks };
        },
        verifyPosUserSecretAsync,
        verifyBankAccountSecretAsync
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
