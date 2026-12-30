import { limit } from 'firebase/firestore';
import {
  BankAccount,
  BankTransaction,
  CashPaymentRequest,
  Coupon,
  GiftCard,
  InventoryItem,
  Order,
  OrderArchiveDay,
  OrderStatus,
  PosSession,
  PosUser,
  PrinterHostInfo,
  Product,
  RemotePrintJob,
  WerkPayAccountRequest
} from '../types';
import { ALL_DEFAULT_PRODUCTS } from './defaultProducts';
import { LoyaltyCustomer } from './loyalty';
import {
  db,
  fsDeleteDoc,
  fsGetCollection,
  fsGetDoc,
  fsRunTransaction,
  fsSetDoc,
  OperationType,
  handleFirestoreError,
  sanitizeDocId,
  sanitizeForFirestore
} from './firebase';
import { doc, writeBatch } from 'firebase/firestore';
import { formatCardUid, isVirtualCardNumber, normalizeCardUid, parseLinkedUids } from './store';
import { hashSecretPbkdf2 } from './security';

// Document ID builders matching firestore.rules isValidId regex ^[a-zA-Z0-9_\-]+$
export const productDocId = (id: number | string) => `prod_${sanitizeDocId(String(id))}`;
export const orderDocId = (orderNo: number | string) => `ord_${sanitizeDocId(String(orderNo))}`;
export const bankAccountDocId = (username: string) => `acc_${sanitizeDocId(username.toLowerCase())}`;
export const bankTxDocId = (id: number | string) => `tx_${sanitizeDocId(String(id))}`;
export const posUserDocId = (id: number | string) => `usr_${sanitizeDocId(String(id))}`;
export const inventoryDocId = (id: number | string) => `inv_${sanitizeDocId(String(id))}`;
export const couponDocId = (id: number | string) => `coup_${sanitizeDocId(String(id))}`;
export const giftCardDocId = (id: number | string) => `gc_${sanitizeDocId(String(id))}`;
export const cashRequestDocId = (id: string) => sanitizeDocId(id);
export const loyaltyDocId = (id: string) => sanitizeDocId(id);
export const sessionDocId = (deviceId: string) => `sess_${sanitizeDocId(deviceId)}`;
export const tvPresetDocId = (id: string) => sanitizeDocId(id);
export const accountRequestDocId = (id: string) => sanitizeDocId(id);

function clampStr(val: unknown, max: number, fallback = ''): string {
  const s = val === undefined || val === null ? fallback : String(val);
  return s.slice(0, max);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

// ===============================================================
// Products (including full keuzemenu's / Product.options & recipes!)
// ===============================================================
export function toFirestoreProduct(p: Product): Record<string, any> {
  const docData: Record<string, any> = {
    id: clampNum(p.id, 0, 9999999999999, Date.now()),
    name: clampStr(p.name, 160, 'Product'),
    price: clampNum(p.price, 0, 100000, 0),
    salePrice: clampNum(p.salePrice, 0, 100000, 0),
    onSale: Boolean(p.onSale),
    cat: clampStr(p.cat, 80, 'Overig'),
    emoji: clampStr(p.emoji, 32, '🍔'),
    inStock: p.inStock !== false,
    updatedAt: Date.now()
  };

  // Preserve explicit empty array `[]` so deleting keuzemenu's persists!
  if (Array.isArray(p.options)) {
    docData.options = p.options
      .slice(0, 30)
      .filter((o) => o && typeof o === 'object')
      .map((o) => sanitizeForFirestore(o));
  }

  if (p.brand && (p.brand === 'werkpay' || p.brand === 'koekploeg' || p.brand === 'both')) {
    docData.brand = p.brand;
  }

  if (Array.isArray(p.recipe)) {
    docData.recipe = p.recipe
      .slice(0, 50)
      .filter((r) => r && typeof r === 'object')
      .map((r) => sanitizeForFirestore(r));
  }

  if (typeof p.recipeDescription === 'string' && p.recipeDescription.length > 0) {
    docData.recipeDescription = p.recipeDescription.slice(0, 1000);
  }

  if (typeof p.imageUrl === 'string' && p.imageUrl.trim().length > 0) {
    docData.imageUrl = p.imageUrl.trim().slice(0, 150000);
  }

  if (p.isDonation !== undefined) {
    docData.isDonation = Boolean(p.isDonation);
  }
  if (p.customFormPrice !== undefined) {
    docData.customFormPrice = Boolean(p.customFormPrice);
  }
  if (p.minPrice !== undefined && Number.isFinite(Number(p.minPrice))) {
    docData.minPrice = clampNum(p.minPrice, 0, 100000, 0);
  }

  if (Array.isArray(p.allergens)) {
    docData.allergens = Array.from(
      new Set(
        p.allergens
          .map((a) => String(a || '').trim().toLowerCase().slice(0, 32))
          .filter(Boolean)
      )
    ).slice(0, 15);
  }

  return docData;
}

export function fromFirestoreProduct(raw: any): Product {
  const numId = Number(raw.id);
  const defP = ALL_DEFAULT_PRODUCTS.find((d) => d.id === numId);

  // CRITICAL: Only fall back to default options if the field is completely absent (`=== undefined`),
  // so explicitly cleared choice menus (`options: []`) stay empty across devices!
  const options =
    raw.options !== undefined
      ? Array.isArray(raw.options)
        ? raw.options
        : []
      : defP?.options;

  const recipe =
    raw.recipe !== undefined
      ? Array.isArray(raw.recipe)
        ? raw.recipe
        : []
      : defP?.recipe;

  const allergens = Array.isArray(raw.allergens)
    ? Array.from(
        new Set<string>(
          raw.allergens
            .map((a: any) => String(a || '').trim().toLowerCase().slice(0, 32))
            .filter(Boolean)
        )
      ).slice(0, 15)
    : defP?.allergens;

  return {
    id: numId,
    name: String(raw.name || defP?.name || ''),
    price: Number(raw.price ?? defP?.price ?? 0),
    salePrice: Number(raw.salePrice ?? raw.sale_price ?? defP?.salePrice ?? 0),
    onSale: Boolean(raw.onSale ?? raw.on_sale),
    cat: String(raw.cat || defP?.cat || 'Overig'),
    emoji: String(raw.emoji || defP?.emoji || '🍔'),
    inStock: raw.inStock !== undefined ? Boolean(raw.inStock) : raw.in_stock !== undefined ? Boolean(raw.in_stock) : true,
    options,
    brand: raw.brand || defP?.brand,
    recipe,
    recipeDescription:
      raw.recipeDescription !== undefined
        ? raw.recipeDescription
        : raw.recipe_description !== undefined
        ? raw.recipe_description
        : defP?.recipeDescription,
    imageUrl:
      typeof raw.imageUrl === 'string' && raw.imageUrl.trim()
        ? raw.imageUrl.trim()
        : defP?.imageUrl,
    isDonation: raw.isDonation !== undefined ? Boolean(raw.isDonation) : defP?.isDonation,
    customFormPrice: raw.customFormPrice !== undefined ? Boolean(raw.customFormPrice) : defP?.customFormPrice,
    minPrice: raw.minPrice !== undefined && Number.isFinite(Number(raw.minPrice))
      ? Number(raw.minPrice)
      : defP?.minPrice,
    allergens
  };
}

export async function saveProductToFirestore(p: Product): Promise<void> {
  await fsSetDoc('products', productDocId(p.id), toFirestoreProduct(p));
}

export async function deleteProductFromFirestore(id: number): Promise<void> {
  await fsDeleteDoc('products', productDocId(id));
}

export async function saveProductsBatchToFirestore(list: Product[]): Promise<void> {
  try {
    const chunkSize = 400;
    for (let i = 0; i < list.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = list.slice(i, i + chunkSize);
      for (const p of chunk) {
        const ref = doc(db, 'products', productDocId(p.id));
        batch.set(ref, sanitizeForFirestore(toFirestoreProduct(p)));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

// ===============================================================
// Orders
// ===============================================================
const VALID_ORDER_STATUSES = new Set([
  'wachten',
  'bereiden',
  'oven_grill',
  'frituren',
  'inpakken',
  'klaar',
  'afgehaald',
  'geannuleerd',
  'new',
  'done',
  'archived',
  'cancelled'
]);

const VALID_PAYMENT_METHODS = new Set(['workpay', 'cash', 'giftcard']);

export function toFirestoreOrder(o: Order): Record<string, any> {
  const status = VALID_ORDER_STATUSES.has(o.status) ? o.status : 'wachten';
  const orderType =
    o.orderType === 'dine_in' || o.orderType === 'takeaway' || o.orderType === 'delivery'
      ? o.orderType
      : 'takeaway';

  const items = Array.isArray(o.items)
    ? o.items.slice(0, 150).map((it) => sanitizeForFirestore({ ...it }))
    : [];

  const docData: Record<string, any> = {
    id: o.id ?? o.no,
    no: clampNum(o.no, 0, 999999999, 1),
    items,
    total: clampNum(o.total, 0, 100000, 0),
    discount: clampNum(o.discount, 0, 100000, 0),
    orderType,
    identifier: clampStr(o.identifier, 160, 'Klant'),
    status,
    isPrio: Boolean(o.isPrio),
    time: clampStr(o.time, 32, ''),
    timestamp: clampNum(o.timestamp, 0, 9999999999999, Date.now()),
    updatedAt: clampNum(o.updatedAt, 0, 9999999999999, Date.now())
  };

  if (o.notes) docData.notes = clampStr(o.notes, 500);
  if (o.cashier) docData.cashier = clampStr(o.cashier, 100);
  if (o.paymentMethod && VALID_PAYMENT_METHODS.has(o.paymentMethod)) {
    docData.paymentMethod = o.paymentMethod;
  }
  if (o.paymentMeta && typeof o.paymentMeta === 'object') {
    docData.paymentMeta = sanitizeForFirestore(o.paymentMeta);
  }

  return docData;
}

export async function saveOrderToFirestore(o: Order): Promise<void> {
  await fsSetDoc('orders', orderDocId(o.no), toFirestoreOrder(o));
}

export async function deleteOrderFromFirestore(orderNo: number): Promise<void> {
  await fsDeleteDoc('orders', orderDocId(orderNo));
}

// ===============================================================
// Bank Accounts & Transactions
// ===============================================================
export function toFirestoreBankAccount(acc: BankAccount): Record<string, any> {
  const linked = parseLinkedUids(acc.linked_uids)
    .slice(0, 50)
    .map((u) => sanitizeForFirestore(u));

  const cardUids = Array.isArray(acc.card_uids)
    ? acc.card_uids.slice(0, 50).map((x) => String(x).slice(0, 64))
    : undefined;

  const cleanUsername = clampStr(String(acc.username || '').trim().toLowerCase(), 64, 'user') || 'user';
  const cleanCard = String(acc.card_uid || '').trim()
    ? isVirtualCardNumber(acc.card_uid)
      ? formatCardUid(acc.card_uid)
      : normalizeCardUid(acc.card_uid)
    : '';

  const docData: Record<string, any> = {
    id: acc.id ?? Date.now(),
    username: cleanUsername,
    account_holder: clampStr(acc.account_holder, 120, cleanUsername) || cleanUsername,
    balance: clampNum(acc.balance, 0, 100000000, 0),
    is_admin: Boolean(acc.is_admin),
    is_banned: Boolean(acc.is_banned),
    is_suspended: Boolean(acc.is_suspended),
    is_shadowbanned: Boolean(acc.is_shadowbanned),
    is_2fa_enabled: Boolean(acc.is_2fa_enabled),
    is_frozen: Boolean(acc.is_frozen),
    linked_uids: linked,
    updated_at: new Date().toISOString()
  };

  if (acc.password_hash && acc.password_salt) {
    docData.password_hash = clampStr(acc.password_hash, 128);
    docData.password_salt = clampStr(acc.password_salt, 64);
    docData.hash_algo = 'pbkdf2-sha256';
  } else if (acc.password !== undefined && acc.password !== '') {
    docData.password = clampStr(acc.password, 128);
  }
  if (cleanCard) docData.card_uid = clampStr(cleanCard, 64);
  if (cardUids && cardUids.length > 0) docData.card_uids = cardUids;
  if (acc.pin_hash && acc.pin_salt) {
    docData.pin_hash = clampStr(acc.pin_hash, 128);
    docData.pin_salt = clampStr(acc.pin_salt, 64);
    docData.hash_algo = 'pbkdf2-sha256';
  } else if (acc.pin_code !== undefined && acc.pin_code !== '') {
    docData.pin_code = clampStr(String(acc.pin_code).trim(), 32);
  }
  if (acc.totp_secret) docData.totp_secret = clampStr(acc.totp_secret, 128);
  if (Array.isArray(acc.backup_codes)) {
    docData.backup_codes = acc.backup_codes.slice(0, 20).map((c) => clampStr(c, 32));
  }
  if (acc.created_at) docData.created_at = clampStr(acc.created_at, 64);

  return docData;
}

export function fromFirestoreBankAccount(raw: any): BankAccount {
  const cleanUsername = String(raw.username || '').trim() || String(raw.id || 'user');
  const rawCard = String(raw.card_uid || '').trim();
  const numericBalance = Number(raw.balance ?? 0);
  return {
    id: raw.id ?? cleanUsername,
    username: cleanUsername,
    password: raw.password !== undefined && raw.password !== null ? String(raw.password) : undefined,
    password_hash: raw.password_hash ? String(raw.password_hash) : undefined,
    password_salt: raw.password_salt ? String(raw.password_salt) : undefined,
    account_holder: String(raw.account_holder || cleanUsername),
    card_uid: rawCard ? formatCardUid(rawCard) : '',
    linked_uids: parseLinkedUids(raw.linked_uids),
    card_uids: Array.isArray(raw.card_uids) ? raw.card_uids : undefined,
    pin_code: raw.pin_code !== undefined && raw.pin_code !== null ? String(raw.pin_code).trim() : undefined,
    pin_hash: raw.pin_hash ? String(raw.pin_hash) : undefined,
    pin_salt: raw.pin_salt ? String(raw.pin_salt) : undefined,
    hash_algo: raw.hash_algo === 'pbkdf2-sha256' ? 'pbkdf2-sha256' : undefined,
    balance: Number.isFinite(numericBalance) ? numericBalance : 0,
    is_admin: Boolean(raw.is_admin),
    is_banned: Boolean(raw.is_banned),
    is_suspended: Boolean(raw.is_suspended),
    is_shadowbanned: Boolean(raw.is_shadowbanned),
    is_2fa_enabled: Boolean(raw.is_2fa_enabled),
    is_frozen: Boolean(raw.is_frozen),
    totp_secret: raw.totp_secret ? String(raw.totp_secret) : undefined,
    backup_codes: Array.isArray(raw.backup_codes) ? raw.backup_codes : undefined,
    created_at: raw.created_at ? String(raw.created_at) : undefined
  };
}

export async function prepareHashedBankAccount(acc: BankAccount): Promise<BankAccount> {
  const next: BankAccount = { ...acc };
  if (next.password && next.password.trim()) {
    const hashed = await hashSecretPbkdf2(next.password.trim());
    next.password_hash = hashed.hash;
    next.password_salt = hashed.salt;
    next.hash_algo = 'pbkdf2-sha256';
    delete next.password;
  }
  if (next.pin_code && next.pin_code.trim()) {
    const hashedPin = await hashSecretPbkdf2(next.pin_code.trim());
    next.pin_hash = hashedPin.hash;
    next.pin_salt = hashedPin.salt;
    next.hash_algo = 'pbkdf2-sha256';
    delete next.pin_code;
  }
  return next;
}

export async function saveBankAccountToFirestore(acc: BankAccount): Promise<void> {
  const cleanUsername = String(acc.username || '').trim();
  if (!cleanUsername) throw new Error('Gebruikersnaam van WerkPay account ontbreekt.');
  const secured = await prepareHashedBankAccount(acc);
  await fsSetDoc('bank_accounts', bankAccountDocId(cleanUsername), toFirestoreBankAccount(secured));
}

export async function deleteBankAccountFromFirestore(username: string): Promise<void> {
  const cleanUsername = String(username || '').trim();
  if (!cleanUsername) return;
  await fsDeleteDoc('bank_accounts', bankAccountDocId(cleanUsername));
}

export function toFirestoreBankTransaction(tx: BankTransaction): Record<string, any> {
  const docData: Record<string, any> = {
    id: tx.id,
    from_account: clampStr(tx.from_account, 100, 'onbekend'),
    to_account: clampStr(tx.to_account, 100, 'onbekend'),
    amount: clampNum(tx.amount, 0, 100000000, 0),
    label: clampStr(tx.label, 160, 'Transactie'),
    when: clampStr(tx.when, 64, new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })),
    timestamp: clampNum(tx.timestamp, 0, 9999999999999, Date.now())
  };
  if (tx.note) docData.note = clampStr(tx.note, 500);
  if (typeof tx.order_no === 'number' && Number.isFinite(tx.order_no)) {
    docData.order_no = tx.order_no;
  }
  return docData;
}

export async function saveBankTransactionToFirestore(tx: BankTransaction): Promise<void> {
  await fsSetDoc('bank_transactions', bankTxDocId(tx.id), toFirestoreBankTransaction(tx));
}

export async function adjustBankBalanceTransaction(
  username: string,
  delta: number,
  fallbackAccount?: BankAccount
): Promise<{ success: boolean; newBalance: number; error?: string }> {
  const docId = bankAccountDocId(username);
  const path = `bank_accounts/${docId}`;
  return await fsRunTransaction(async (tx) => {
    const ref = doc(db, 'bank_accounts', docId);
    const snap = await tx.get(ref);
    let baseData: Record<string, any> | null = snap.exists() ? snap.data() : null;
    if (!baseData && fallbackAccount) {
      baseData = toFirestoreBankAccount(fallbackAccount);
    }
    if (!baseData) {
      return { success: false, newBalance: 0, error: 'WerkPay rekening niet gevonden.' };
    }
    const isAdmin = Boolean(baseData.is_admin);
    const currentBal = Number(baseData.balance || 0);
    if (!isAdmin && delta < 0 && currentBal + delta < -0.001) {
      return { success: false, newBalance: currentBal, error: 'Onvoldoende saldo op WerkPay rekening.' };
    }
    const nextBal = isAdmin
      ? currentBal
      : Math.max(0, Math.min(100000000, Math.round((currentBal + delta) * 100) / 100));

    const payload = sanitizeForFirestore({
      ...baseData,
      balance: nextBal,
      updated_at: new Date().toISOString()
    });
    tx.set(ref, payload);
    return { success: true, newBalance: nextBal };
  }, path);
}

// ===============================================================
// POS Users
// ===============================================================
export function toFirestorePosUser(u: PosUser, cleanPerms: string[]): Record<string, any> {
  const docData: Record<string, any> = {
    id: u.id,
    username: clampStr(u.username, 64, 'user'),
    name: clampStr(u.name, 120, u.username),
    perms: cleanPerms.slice(0, 50).map((p) => clampStr(p, 64)),
    is_admin: Boolean(u.is_admin),
    is_banned: Boolean(u.is_banned),
    is_suspended: Boolean(u.is_suspended),
    is_shadowbanned: Boolean(u.is_shadowbanned),
    is_2fa_enabled: Boolean(u.is_2fa_enabled),
    is_terminal_locked: Boolean(u.is_terminal_locked),
    updated_at: new Date().toISOString()
  };

  if (u.password_hash && u.password_salt) {
    docData.password_hash = clampStr(u.password_hash, 128);
    docData.password_salt = clampStr(u.password_salt, 64);
    docData.hash_algo = 'pbkdf2-sha256';
  } else if (u.password) {
    docData.password = clampStr(u.password, 128);
  }
  if (u.pin_hash && u.pin_salt) {
    docData.pin_hash = clampStr(u.pin_hash, 128);
    docData.pin_salt = clampStr(u.pin_salt, 64);
    docData.hash_algo = 'pbkdf2-sha256';
  }
  if (u.totp_secret) docData.totp_secret = clampStr(u.totp_secret, 128);
  if (Array.isArray(u.backup_codes)) {
    docData.backup_codes = u.backup_codes.slice(0, 20).map((c) => clampStr(c, 32));
  }
  if (u.assigned_screen) docData.assigned_screen = clampStr(u.assigned_screen, 64);
  if (u.session_token) docData.session_token = clampStr(u.session_token, 128);
  if (u.theme) docData.theme = clampStr(u.theme, 64);

  return docData;
}

export async function prepareHashedPosUser(u: PosUser): Promise<PosUser> {
  const next: PosUser = { ...u };
  if (next.password && next.password.trim()) {
    const hashed = await hashSecretPbkdf2(next.password.trim());
    next.password_hash = hashed.hash;
    next.password_salt = hashed.salt;
    next.hash_algo = 'pbkdf2-sha256';
    delete next.password;
  }
  return next;
}

export async function savePosUserToFirestore(u: PosUser, dbPerms: string[]): Promise<void> {
  const secured = await prepareHashedPosUser(u);
  await fsSetDoc('pos_users', posUserDocId(u.id), toFirestorePosUser(secured, dbPerms));
}

export async function deletePosUserFromFirestore(id: number | string): Promise<void> {
  await fsDeleteDoc('pos_users', posUserDocId(id));
}

// ===============================================================
// Inventory
// ===============================================================
export function toFirestoreInventoryItem(item: InventoryItem): Record<string, any> {
  return {
    id: clampNum(item.id, 0, 9999999999999, Date.now()),
    item_name: clampStr(item.item_name, 160, 'Artikel'),
    stock_qty: clampNum(item.stock_qty, 0, 1000000, 0),
    min_qty: clampNum(item.min_qty, 0, 1000000, 0),
    unit: clampStr(item.unit, 32, 'stuks'),
    cost_price: clampNum(item.cost_price, 0, 100000, 0),
    supplier_name: clampStr(item.supplier_name, 120, 'Leverancier'),
    updated_at: new Date().toISOString()
  };
}

export function fromFirestoreInventoryItem(raw: any): InventoryItem {
  return {
    id: Number(raw.id),
    item_name: String(raw.item_name || 'Artikel'),
    stock_qty: Number(raw.stock_qty ?? 0),
    min_qty: Number(raw.min_qty ?? 0),
    unit: String(raw.unit || 'stuks'),
    cost_price: Number(raw.cost_price ?? 0),
    supplier_name: String(raw.supplier_name || 'Leverancier')
  };
}

export async function saveInventoryItemToFirestore(item: InventoryItem): Promise<void> {
  await fsSetDoc('inventory', inventoryDocId(item.id), toFirestoreInventoryItem(item));
}

export async function deleteInventoryItemFromFirestore(id: number): Promise<void> {
  await fsDeleteDoc('inventory', inventoryDocId(id));
}

export async function saveInventoryBatchToFirestore(list: InventoryItem[]): Promise<void> {
  try {
    const chunkSize = 400;
    for (let i = 0; i < list.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = list.slice(i, i + chunkSize);
      for (const item of chunk) {
        batch.set(doc(db, 'inventory', inventoryDocId(item.id)), sanitizeForFirestore(toFirestoreInventoryItem(item)));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'inventory');
  }
}

// ===============================================================
// Coupons & Gift Cards
// ===============================================================
export function toFirestoreCoupon(c: Coupon): Record<string, any> {
  const validType = ['percent', 'fixed', 'product', 'threshold', 'free_item'].includes(c.discount_type)
    ? c.discount_type
    : 'fixed';
  const docData: Record<string, any> = {
    id: clampNum(c.id, 0, 9999999999999, Date.now()),
    code: clampStr(c.code.toUpperCase(), 64, 'CODE'),
    discount_type: validType,
    discount_val: clampNum(c.discount_val, 0, 100000, 0),
    is_active: Boolean(c.is_active),
    updated_at: new Date().toISOString()
  };
  if (typeof c.min_subtotal === 'number' && c.min_subtotal > 0) {
    docData.min_subtotal = clampNum(c.min_subtotal, 0, 100000, 0);
  }
  if (c.target_product_name) docData.target_product_name = clampStr(c.target_product_name, 160);
  if (c.target_category) docData.target_category = clampStr(c.target_category, 80);
  if (c.description) docData.description = clampStr(c.description, 300);
  return docData;
}

export async function saveCouponToFirestore(c: Coupon): Promise<void> {
  await fsSetDoc('coupons', couponDocId(c.id), toFirestoreCoupon(c));
}

export async function deleteCouponFromFirestore(id: number): Promise<void> {
  await fsDeleteDoc('coupons', couponDocId(id));
}

export function toFirestoreGiftCard(g: GiftCard): Record<string, any> {
  const docData: Record<string, any> = {
    id: clampNum(g.id, 0, 9999999999999, Date.now()),
    code: clampStr(g.code.toUpperCase(), 64, 'GC'),
    initial_balance: clampNum(g.initial_balance, 0, 100000, 0),
    current_balance: clampNum(g.current_balance, 0, 100000, 0),
    is_active: Boolean(g.is_active),
    is_private: Boolean(g.is_private),
    updated_at: new Date().toISOString()
  };
  if (g.sender_name) docData.sender_name = clampStr(g.sender_name, 120);
  if (g.recipient_name) docData.recipient_name = clampStr(g.recipient_name, 120);
  if (g.recipient_phone) docData.recipient_phone = clampStr(g.recipient_phone, 32);
  if (g.message) docData.message = clampStr(g.message, 500);
  if (g.notes) docData.notes = clampStr(g.notes, 500);
  if (g.created_at) docData.created_at = clampStr(g.created_at, 64);
  return docData;
}

export async function saveGiftCardToFirestore(g: GiftCard): Promise<void> {
  await fsSetDoc('gift_cards', giftCardDocId(g.id), toFirestoreGiftCard(g));
}

export async function deleteGiftCardFromFirestore(id: number): Promise<void> {
  await fsDeleteDoc('gift_cards', giftCardDocId(id));
}

// ===============================================================
// Cash Requests
// ===============================================================
export function toFirestoreCashRequest(req: CashPaymentRequest): Record<string, any> {
  const orderType =
    req.orderType === 'dine_in' || req.orderType === 'takeaway' || req.orderType === 'delivery'
      ? req.orderType
      : 'takeaway';
  const status =
    req.status === 'pending' ||
    req.status === 'approved' ||
    req.status === 'rejected' ||
    req.status === 'consumed'
      ? req.status
      : 'pending';

  const docData: Record<string, any> = {
    id: clampStr(req.id, 128),
    orderNo: clampNum(req.orderNo, 0, 999999999, 1),
    orderType,
    identifier: clampStr(req.identifier, 160, 'Klant'),
    total: clampNum(req.total, 0, 100000, 0),
    status,
    requestedAt: clampNum(req.requestedAt, 0, 9999999999999, Date.now())
  };

  if (req.approvedBy) docData.approvedBy = clampStr(req.approvedBy, 120);
  if (req.approvedByUsername) docData.approvedByUsername = clampStr(req.approvedByUsername, 64);
  if (typeof req.approvedAt === 'number') docData.approvedAt = req.approvedAt;
  if (typeof req.consumedAt === 'number') docData.consumedAt = req.consumedAt;
  if (typeof req.received === 'number') docData.received = clampNum(req.received, 0, 1000000, 0);
  if (typeof req.change === 'number') docData.change = clampNum(req.change, 0, 1000000, 0);
  if (req.rejectedReason) docData.rejectedReason = clampStr(req.rejectedReason, 300);

  return docData;
}

export async function saveCashRequestToFirestore(req: CashPaymentRequest): Promise<void> {
  await fsSetDoc('cash_requests', cashRequestDocId(req.id), toFirestoreCashRequest(req));
}

// ===============================================================
// Settings, Audio Broadcast Events, Sessions & Audit Logs
// ===============================================================
export async function savePosSettingsToFirestore(partial: Record<string, any>): Promise<void> {
  await fsSetDoc(
    'pos_settings',
    'default',
    {
      ...sanitizeForFirestore(partial),
      updated_at: new Date().toISOString()
    },
    { merge: true }
  );
}

export async function emitAudioBroadcastEvent(event: string, payload: Record<string, any>): Promise<void> {
  await fsSetDoc('audio_events', 'latest', {
    event: clampStr(event, 64, 'ping'),
    payload: sanitizeForFirestore(payload || {}),
    ts: Date.now()
  });
}

export async function saveAuditLogToFirestore(log: {
  action: string;
  user_name: string;
  details: string;
  timestamp: string;
}): Promise<void> {
  const id = `aud_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  await fsSetDoc('pos_audit_logs', id, {
    id,
    action: clampStr(log.action, 80, 'ACTION'),
    user_name: clampStr(log.user_name, 120, 'System'),
    details: clampStr(log.details, 500, ''),
    timestamp: clampStr(log.timestamp, 64, new Date().toISOString())
  });
}

export async function savePosSessionToFirestore(session: {
  device_id: string;
  ip_address: string;
  user_name: string;
  app_mode: string;
  pos_screen: string;
  user_agent: string;
  last_seen: string;
  viewport?: string;
  tv_mode?: boolean;
  pairing_code?: string;
  live_summary?: Record<string, any> | null;
}): Promise<void> {
  const payload: Record<string, any> = {
    device_id: clampStr(session.device_id, 128),
    ip_address: clampStr(session.ip_address, 64, 'Onbekend'),
    user_name: clampStr(session.user_name, 120, 'Gast'),
    app_mode: clampStr(session.app_mode, 32, 'pos'),
    pos_screen: clampStr(session.pos_screen, 64, 'kassa'),
    user_agent: clampStr(session.user_agent, 256, 'Browser'),
    last_seen: clampStr(session.last_seen, 64, new Date().toISOString())
  };
  if (session.viewport) payload.viewport = clampStr(session.viewport, 32);
  if (typeof session.tv_mode === 'boolean') payload.tv_mode = session.tv_mode;
  if (session.pairing_code) payload.pairing_code = clampStr(session.pairing_code, 16);
  if (session.live_summary !== undefined) {
    payload.live_summary = session.live_summary ? sanitizeForFirestore(session.live_summary) : null;
  }
  await fsSetDoc('pos_sessions', sessionDocId(session.device_id), payload, { merge: true });
}

export async function sendRemoteSessionUpdateToFirestore(
  targetDeviceId: string,
  patch: Partial<PosSession> & { fallbackSession?: Partial<PosSession> }
): Promise<void> {
  const safeId = sessionDocId(targetDeviceId);
  const { fallbackSession, ...rest } = patch;
  const baseFields: Record<string, any> = {
    device_id: clampStr(targetDeviceId, 128),
    user_name: clampStr(rest.user_name || fallbackSession?.user_name, 120, 'Monitor / Kiosk'),
    last_seen: clampStr(rest.last_seen || fallbackSession?.last_seen, 64, new Date().toISOString())
  };
  if (rest.device_label !== undefined) baseFields.device_label = clampStr(rest.device_label, 120);
  if (rest.pairing_request !== undefined) {
    baseFields.pairing_request = rest.pairing_request ? sanitizeForFirestore(rest.pairing_request) : null;
  }
  if (rest.remote_command !== undefined) {
    baseFields.remote_command = rest.remote_command ? sanitizeForFirestore(rest.remote_command) : null;
  }
  if (rest.special_screen !== undefined) {
    baseFields.special_screen = rest.special_screen ? sanitizeForFirestore(rest.special_screen) : null;
  }
  if (rest.remote_lock !== undefined) {
    baseFields.remote_lock = rest.remote_lock ? sanitizeForFirestore(rest.remote_lock) : null;
  }
  if (rest.live_summary !== undefined) {
    baseFields.live_summary = rest.live_summary ? sanitizeForFirestore(rest.live_summary) : null;
  }
  await fsSetDoc('pos_sessions', safeId, baseFields, { merge: true });
}

export async function updateCustomerDisplayInSession(params: {
  deviceId: string;
  userName: string;
  pairingCode?: string;
  posScreen?: string;
  snapshot: Record<string, any>;
}): Promise<void> {
  const safeId = sessionDocId(params.deviceId);
  const payload: Record<string, any> = {
    device_id: clampStr(params.deviceId, 128),
    user_name: clampStr(params.userName, 120, 'Kassa'),
    pos_screen: clampStr(params.posScreen, 64, 'kassa'),
    last_seen: new Date().toISOString(),
    live_summary: {
      customer_display: sanitizeForFirestore(params.snapshot)
    }
  };
  if (params.pairingCode) {
    payload.pairing_code = clampStr(params.pairingCode, 16);
  }
  await fsSetDoc('pos_sessions', safeId, payload, { merge: true });
}

export async function sendCustomerPaymentInputToSession(
  kassaDeviceId: string,
  input: Record<string, any> | null
): Promise<void> {
  const safeId = sessionDocId(kassaDeviceId);
  const payload: Record<string, any> = {
    device_id: clampStr(kassaDeviceId, 128),
    last_seen: new Date().toISOString(),
    live_summary: {
      customer_payment_input: input ? sanitizeForFirestore(input) : null
    }
  };
  await fsSetDoc('pos_sessions', safeId, payload, { merge: true });
}

export async function sendQrPaymentReceiptToSession(
  kassaDeviceId: string,
  receipt: Record<string, any> | null
): Promise<void> {
  const safeId = sessionDocId(kassaDeviceId);
  const payload: Record<string, any> = {
    device_id: clampStr(kassaDeviceId, 128),
    last_seen: new Date().toISOString(),
    live_summary: {
      qr_payment_receipt: receipt ? sanitizeForFirestore(receipt) : null
    }
  };
  await fsSetDoc('pos_sessions', safeId, payload, { merge: true });
}

// ===============================================================
// WerkPay Account Requests
// ===============================================================
export function toFirestoreAccountRequest(req: WerkPayAccountRequest): Record<string, any> {
  const docData: Record<string, any> = {
    id: clampStr(req.id, 128),
    desired_username: clampStr(String(req.desired_username || '').trim().toLowerCase(), 64, 'gebruiker'),
    account_holder: clampStr(req.account_holder, 120, 'Aanvrager'),
    question_note: clampStr(req.question_note, 1000, ''),
    status: req.status === 'approved' || req.status === 'rejected' ? req.status : 'pending',
    created_at: clampStr(req.created_at, 64, new Date().toISOString()),
    updated_at: new Date().toISOString()
  };
  if (req.password_hash && req.password_salt) {
    docData.password_hash = clampStr(req.password_hash, 128);
    docData.password_salt = clampStr(req.password_salt, 64);
    docData.hash_algo = 'pbkdf2-sha256';
  }
  if (req.pin_hash && req.pin_salt) {
    docData.pin_hash = clampStr(req.pin_hash, 128);
    docData.pin_salt = clampStr(req.pin_salt, 64);
    docData.hash_algo = 'pbkdf2-sha256';
  }
  if (req.rejection_reason) docData.rejection_reason = clampStr(req.rejection_reason, 500);
  if (req.manager_note) docData.manager_note = clampStr(req.manager_note, 500);
  if (typeof req.initial_balance === 'number') {
    docData.initial_balance = clampNum(req.initial_balance, 0, 100000, 0);
  }
  if (req.reviewed_by) docData.reviewed_by = clampStr(req.reviewed_by, 120);
  if (req.reviewed_at) docData.reviewed_at = clampStr(req.reviewed_at, 64);
  if (req.device_id) docData.device_id = clampStr(req.device_id, 128);
  return docData;
}

export function fromFirestoreAccountRequest(raw: any): WerkPayAccountRequest {
  return {
    id: String(raw.id || ''),
    desired_username: String(raw.desired_username || '').trim().toLowerCase(),
    account_holder: String(raw.account_holder || ''),
    question_note: String(raw.question_note || ''),
    password_hash: raw.password_hash ? String(raw.password_hash) : undefined,
    password_salt: raw.password_salt ? String(raw.password_salt) : undefined,
    pin_hash: raw.pin_hash ? String(raw.pin_hash) : undefined,
    pin_salt: raw.pin_salt ? String(raw.pin_salt) : undefined,
    hash_algo: raw.hash_algo === 'pbkdf2-sha256' ? 'pbkdf2-sha256' : undefined,
    status: raw.status === 'approved' || raw.status === 'rejected' ? raw.status : 'pending',
    rejection_reason: raw.rejection_reason ? String(raw.rejection_reason) : undefined,
    manager_note: raw.manager_note ? String(raw.manager_note) : undefined,
    initial_balance: typeof raw.initial_balance === 'number' ? raw.initial_balance : undefined,
    reviewed_by: raw.reviewed_by ? String(raw.reviewed_by) : undefined,
    reviewed_at: raw.reviewed_at ? String(raw.reviewed_at) : undefined,
    created_at: String(raw.created_at || new Date().toISOString()),
    updated_at: raw.updated_at ? String(raw.updated_at) : undefined,
    device_id: raw.device_id ? String(raw.device_id) : undefined
  };
}

export async function saveAccountRequestToFirestore(req: WerkPayAccountRequest): Promise<void> {
  await fsSetDoc('werkpay_account_requests', accountRequestDocId(req.id), toFirestoreAccountRequest(req), { merge: true });
}

export async function deleteAccountRequestFromFirestore(id: string): Promise<void> {
  await fsDeleteDoc('werkpay_account_requests', accountRequestDocId(id));
}

// ===============================================================
// Loyalty
// ===============================================================
export function toFirestoreLoyaltyCustomer(c: LoyaltyCustomer): Record<string, any> {
  const docData: Record<string, any> = {
    id: clampStr(c.id, 128),
    name: clampStr(c.name, 120, 'Vaste Klant'),
    phone: clampStr(c.phone, 32, ''),
    coins: clampNum(c.coins, 0, 100000000, 0),
    totalSpent: clampNum(c.totalSpent, 0, 100000000, 0),
    ordersCount: clampNum(c.ordersCount, 0, 1000000, 0),
    tier: clampStr(c.tier, 32, 'Brons'),
    joinedDate: clampStr(c.joinedDate, 32, new Date().toISOString().split('T')[0]),
    updatedAt: new Date().toISOString()
  };

  if (typeof c.level === 'number') docData.level = clampNum(c.level, 1, 10, 1);
  if (typeof c.currentMonthSpent === 'number') {
    docData.currentMonthSpent = clampNum(c.currentMonthSpent, 0, 100000000, 0);
  }
  if (typeof c.lastMonthSpent === 'number') {
    docData.lastMonthSpent = clampNum(c.lastMonthSpent, 0, 100000000, 0);
  }
  if (c.currentMonthKey) docData.currentMonthKey = clampStr(c.currentMonthKey, 16);
  if (typeof c.monthsBelowTarget === 'number') {
    docData.monthsBelowTarget = clampNum(c.monthsBelowTarget, 0, 100, 0);
  }
  if (c.tierGraceUntil) docData.tierGraceUntil = clampStr(c.tierGraceUntil, 32);
  if (c.lastSpinDate) docData.lastSpinDate = clampStr(c.lastSpinDate, 32);
  if (typeof c.totalSpins === 'number') docData.totalSpins = clampNum(c.totalSpins, 0, 1000000, 0);
  if (c.lastOrderDate) docData.lastOrderDate = clampStr(c.lastOrderDate, 32);
  if (typeof c.ordersTodayCount === 'number') {
    docData.ordersTodayCount = clampNum(c.ordersTodayCount, 0, 10000, 0);
  }
  if (Array.isArray(c.vouchers)) {
    docData.vouchers = c.vouchers.slice(0, 100).map((v) => sanitizeForFirestore(v));
  }
  if (c.vipSubscriptionActive !== undefined) {
    docData.vipSubscriptionActive = Boolean(c.vipSubscriptionActive);
  }
  if (c.vipSubscriptionExpires) {
    docData.vipSubscriptionExpires = clampStr(c.vipSubscriptionExpires, 32);
  }
  if (c.vipPlan) docData.vipPlan = clampStr(c.vipPlan, 32);
  const primaryUid = normalizeCardUid(c.cardUid);
  if (primaryUid) docData.cardUid = primaryUid;
  if (Array.isArray(c.nfcUids) && c.nfcUids.length > 0) {
    docData.nfcUids = Array.from(
      new Set(c.nfcUids.map((u) => normalizeCardUid(u)).filter(Boolean))
    ).slice(0, 10);
  }

  return docData;
}

export async function getAllBankAccountsFromFirestore(): Promise<BankAccount[]> {
  const rows = await fsGetCollection('bank_accounts', [limit(150)]);
  return rows.map(fromFirestoreBankAccount);
}

export async function getPosSettingsFromFirestore(): Promise<Record<string, any> | null> {
  return await fsGetDoc('pos_settings', 'default');
}

export async function updatePrinterHostInHub(host: PrinterHostInfo): Promise<void> {
  const safeDeviceId = sanitizeDocId(host.deviceId);
  await fsSetDoc(
    'pos_settings',
    'printer_hub',
    {
      receipt_printer_config: {
        hosts: {
          [safeDeviceId]: sanitizeForFirestore({
            ...host,
            deviceId: safeDeviceId,
            lastSeen: new Date().toISOString()
          })
        }
      },
      updated_at: new Date().toISOString()
    },
    { merge: true }
  );
}

export async function enqueueRemotePrintJobInHub(job: RemotePrintJob): Promise<void> {
  const safeJobId = sanitizeDocId(job.jobId);
  const ref = doc(db, 'pos_settings', 'printer_hub');
  await fsRunTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists() ? (snap.data() as Record<string, any>) : {};
    const hub = (existing.receipt_printer_config && typeof existing.receipt_printer_config === 'object')
      ? existing.receipt_printer_config
      : {};
    const prevJobs = (hub.printJobs && typeof hub.printJobs === 'object') ? hub.printJobs : {};

    const now = Date.now();
    const cleanedJobs: Record<string, any> = {};
    for (const [k, v] of Object.entries(prevJobs)) {
      if (!v || typeof v !== 'object' || typeof (v as any).createdAt !== 'number') continue;
      const ttl = (v as any).status === 'awaiting_approval' ? 600000 : 180000;
      if (now - (v as any).createdAt < ttl) {
        cleanedJobs[k] = v;
      }
    }
    cleanedJobs[safeJobId] = sanitizeForFirestore({
      ...job,
      jobId: safeJobId
    });

    tx.set(
      ref,
      sanitizeForFirestore({
        ...existing,
        receipt_printer_config: {
          ...hub,
          printJobs: cleanedJobs
        },
        updated_at: new Date().toISOString()
      })
    );
  }, 'pos_settings/printer_hub');
}

export async function updateRemotePrintJobStatusInHub(
  jobId: string,
  patch: Partial<RemotePrintJob>
): Promise<void> {
  const safeJobId = sanitizeDocId(jobId);
  const ref = doc(db, 'pos_settings', 'printer_hub');
  await fsRunTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const existing = snap.data() as Record<string, any>;
    const hub = (existing.receipt_printer_config && typeof existing.receipt_printer_config === 'object')
      ? existing.receipt_printer_config
      : {};
    const prevJobs = (hub.printJobs && typeof hub.printJobs === 'object') ? hub.printJobs : {};
    if (!prevJobs[safeJobId]) return;

    tx.set(
      ref,
      sanitizeForFirestore({
        ...existing,
        receipt_printer_config: {
          ...hub,
          printJobs: {
            ...prevJobs,
            [safeJobId]: {
              ...prevJobs[safeJobId],
              ...patch
            }
          }
        },
        updated_at: new Date().toISOString()
      })
    );
  }, 'pos_settings/printer_hub');
}

// ===============================================================
// Daily Order Archives (low startup reads, full history on demand)
// ===============================================================
export async function saveOrderArchiveToFirestore(archive: OrderArchiveDay): Promise<void> {
  const safeKey = sanitizeDocId(archive.dateKey);
  await fsSetDoc('order_archives', safeKey, sanitizeForFirestore({
    dateKey: clampStr(archive.dateKey, 32),
    ordersCount: clampNum(archive.ordersCount, 0, 5000, 0),
    totalRevenue: clampNum(archive.totalRevenue, 0, 10000000, 0),
    orders: (archive.orders || []).slice(0, 500).map(o => toFirestoreOrder(o)),
    archivedAt: clampNum(archive.archivedAt, 0, 9999999999999, Date.now()),
    ...(archive.archivedBy ? { archivedBy: clampStr(archive.archivedBy, 120) } : {})
  }));
}

export async function getOrderArchiveFromFirestore(dateKey: string): Promise<OrderArchiveDay | null> {
  const safeKey = sanitizeDocId(dateKey);
  const raw = await fsGetDoc('order_archives', safeKey);
  if (!raw || !Array.isArray(raw.orders)) return null;
  return {
    dateKey: String(raw.dateKey || dateKey),
    ordersCount: Number(raw.ordersCount || raw.orders.length),
    totalRevenue: Number(raw.totalRevenue || 0),
    orders: raw.orders as Order[],
    archivedAt: Number(raw.archivedAt || Date.now()),
    archivedBy: raw.archivedBy ? String(raw.archivedBy) : undefined
  };
}

export async function listOrderArchivesFromFirestore(): Promise<OrderArchiveDay[]> {
  const rows = await fsGetCollection('order_archives', [limit(90)]);
  return rows
    .filter((r: any) => r && r.dateKey && Array.isArray(r.orders))
    .map((raw: any) => ({
      dateKey: String(raw.dateKey),
      ordersCount: Number(raw.ordersCount || raw.orders.length),
      totalRevenue: Number(raw.totalRevenue || 0),
      orders: raw.orders as Order[],
      archivedAt: Number(raw.archivedAt || Date.now()),
      archivedBy: raw.archivedBy ? String(raw.archivedBy) : undefined
    }))
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}


