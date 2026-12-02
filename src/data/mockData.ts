import { Category, InventoryBatch, Product, Store, UserProfile } from '../types/marketplace';

export const PROHIBITED_CATEGORIES = [
  'alcohol',
  'tobacco',
  'vapes',
  'weapons',
  'prescription_drugs',
] as const;

export const INITIAL_CATEGORIES: Category[] = [
  { id: 'biscuits', name: 'Biscuits & Cookies', iconName: 'cookie', isEnabled: true, createdAtMs: 1700000000000 },
  { id: 'noodles', name: 'Instant Noodles', iconName: 'utensils', isEnabled: true, createdAtMs: 1700000000000 },
  { id: 'snacks', name: 'Campus Snacks', iconName: 'package', isEnabled: true, createdAtMs: 1700000000000 },
];

export const DEMO_USERS: Record<string, UserProfile> = {
  buyer: {
    id: 'user-student-1',
    displayName: 'Demo Student (Customer)',
    campusEmail: 'student1@campus.edu',
    hostelBlock: 'Block A',
    role: 'student_buyer',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    notifyOrders: true,
  },
  buyer2: {
    id: 'user-student-2',
    displayName: 'Second Student (Customer)',
    campusEmail: 'student2@campus.edu',
    hostelBlock: 'Block B',
    role: 'student_buyer',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    notifyOrders: true,
  },
  sellerBiscuits: {
    id: 'seller-biscuits-130',
    displayName: 'Biscuits Store Owner (Room 130)',
    campusEmail: 'biscuits.owner@campus.edu',
    hostelBlock: 'Block A',
    role: 'business_seller',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    notifyOrders: true,
    ownedStoreId: 'biscuits-store',
  },
  sellerMaggi: {
    id: 'seller-maggi-527',
    displayName: 'Nokia (Maggi Store Owner)',
    campusEmail: 'maggi.owner@campus.edu',
    hostelBlock: 'Block B',
    role: 'business_seller',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: true,
    notifyOrders: true,
    ownedStoreId: 'maggi-store',
  },
  admin: {
    id: 'super-admin-1',
    displayName: 'Super Admin',
    campusEmail: 'admin@campus.edu',
    role: 'super_admin',
    studentVerified: true,
    registrationStatus: 'approved',
    isSuspended: false,
    leaderboardOptIn: false,
    notifyOrders: true,
  },
};

export const STORES: Store[] = [
  {
    id: 'biscuits-store',
    ownerId: DEMO_USERS.sellerBiscuits.id,
    name: 'Biscuits Store',
    roomNumber: 'Room 130',
    assignedCategories: ['biscuits'],
    sellerModel: 'business_seller',
    approvalStatus: 'approved',
    isOpen: true,
    vacationMode: false,
    operatingHours: '6:00 PM – 11:30 PM',
    lowStockDefaultThreshold: 3,
    notifyNewOrder: true,
    notifyLowStock: true,
    businessTimezone: 'Asia/Kolkata',
    openingCashPaise: 0,
    openingUpiPaise: 0,
    description: 'Chocolate & cream biscuits',
  },
  {
    id: 'maggi-store',
    ownerId: DEMO_USERS.sellerMaggi.id,
    name: 'Maggi Store',
    roomNumber: 'Room 527',
    assignedCategories: ['noodles'],
    sellerModel: 'business_seller',
    approvalStatus: 'approved',
    isOpen: true,
    vacationMode: false,
    operatingHours: '6:00 PM – 11:45 PM',
    lowStockDefaultThreshold: 3,
    notifyNewOrder: true,
    notifyLowStock: true,
    businessTimezone: 'Asia/Kolkata',
    openingCashPaise: 0,
    openingUpiPaise: 0,
    description: 'Single & 6-piece packs',
  },
];

// Clearly marked development test inventory until owners enter real stock
export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'bourbon-100g',
    storeId: 'biscuits-store',
    name: 'Bourbon',
    description: 'Chocolate cream sandwich biscuits',
    category: 'biscuits',
    packInfo: '100g',
    pricePaise: 2500,
    physicalStock: 12,
    reservedStock: 0,
    lowStockThreshold: 3,
    approvalStatus: 'approved',
    isActive: true,
    isArchived: false,
    isTestInventory: true,
    imageSrc: '/assets/bourbon-100g.jpg',
    cutoutMode: 'light',
  },
  {
    id: 'dark-fantasy-80g',
    storeId: 'biscuits-store',
    name: 'Dark Fantasy Biscuits',
    description: 'Dark choco-filled sandwich cookies',
    category: 'biscuits',
    packInfo: '80g',
    pricePaise: 2500,
    physicalStock: 10,
    reservedStock: 0,
    lowStockThreshold: 3,
    approvalStatus: 'approved',
    isActive: true,
    isArchived: false,
    isTestInventory: true,
    imageSrc: '/assets/dark-fantasy-80g.png',
    cutoutMode: 'blue-pack',
  },
  {
    id: 'oreo-125g',
    storeId: 'biscuits-store',
    name: 'Oreo',
    description: 'Choco crème chocolate sandwich cookies',
    category: 'biscuits',
    packInfo: '125g',
    pricePaise: 3500,
    physicalStock: 8,
    reservedStock: 0,
    lowStockThreshold: 3,
    approvalStatus: 'approved',
    isActive: true,
    isArchived: false,
    isTestInventory: true,
    imageSrc: '/assets/oreo-125g.png',
    cutoutMode: 'light',
  },
  {
    id: 'maggi-single',
    storeId: 'maggi-store',
    name: 'Maggi Single Unit',
    description: '2-Minute Masala instant noodles',
    category: 'noodles',
    packInfo: 'Single pack',
    pricePaise: 1500,
    physicalStock: 20,
    reservedStock: 0,
    lowStockThreshold: 4,
    approvalStatus: 'approved',
    isActive: true,
    isArchived: false,
    isTestInventory: true,
    imageSrc: '/assets/maggi-single.png',
    cutoutMode: 'light',
  },
  {
    id: 'maggi-6-pack',
    storeId: 'maggi-store',
    name: 'Maggi 6-Piece Pack',
    description: '6-pack family bundle of Masala noodles',
    category: 'noodles',
    packInfo: '6-piece pack',
    pricePaise: 9500,
    physicalStock: 6,
    reservedStock: 0,
    lowStockThreshold: 2,
    approvalStatus: 'approved',
    isActive: true,
    isArchived: false,
    isTestInventory: true,
    imageSrc: '/assets/maggi-6pack.jpg',
    cutoutMode: 'light',
  },
];

export function formatInr(paise: number): string {
  const rupees = Math.round(paise) / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

/**
 * Computes sellable available stock, excluding expired food batches when batch data is provided.
 */
export function getAvailableStock(
  product: Product,
  batches?: InventoryBatch[],
  todayIso = new Date().toISOString().slice(0, 10)
): number {
  const baseAvailable = Math.max(0, product.physicalStock - product.reservedStock);
  if (!batches) return baseAvailable;

  const productBatches = batches.filter((b) => b.productId === product.id);
  if (productBatches.length === 0) return baseAvailable;

  const expiredRemaining = productBatches
    .filter((b) => b.expiryDate && b.expiryDate < todayIso)
    .reduce((sum, b) => sum + b.remainingQty, 0);

  return Math.max(0, baseAvailable - expiredRemaining);
}
