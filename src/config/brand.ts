/**
 * Central Brand & Platform Configuration — AFTER9
 */

export const BRAND_CONFIG = {
  shortName: import.meta.env.VITE_BRAND_SHORT || 'A9',
  fullName: import.meta.env.VITE_BRAND_FULL || 'AFTER9',
  displayTitle: import.meta.env.VITE_BRAND_FULL || 'AFTER9',
  tagline: import.meta.env.VITE_BRAND_TAGLINE || 'Campus After Dark.',
  logoSvgPath: '/assets/after9-logo.svg',
  faviconPath: '/favicon.svg',
  campusName: import.meta.env.VITE_CAMPUS_NAME || 'Main Campus',
  currencySymbol: '₹',
} as const;

export const MARKETPLACE_RULES = {
  buyerPlatformFeeInr: 0,
  customerRegistrationFeeInr: 0,
  retailActivationFeeInr: 49,
  retailActivationFeePaise: 4900,
  oneTimeSellerThresholdPaise: 50000, // ₹500.00 admin-approval threshold
  oneTimeSellerFeePaise: 0, // Free one-time resale policy
  oneTimeSellerFeeInr: 0,
  monthlySubscriptionInr: 0,
  salesCommissionPct: 0,
  listingFeeInr: 0,
  renewalFeeInr: 0,
  reservationDurationSeconds: 8 * 60, // 8 minutes exact stock lock (retail stores)
  reminderTriggerSecondsRemaining: 60, // 7th minute reminder (1 min left)
  pickupCodeDigits: 4,
  oneTimeMaxActiveListings: 1,
  defaultTimezone: 'Asia/Kolkata',
} as const;

export const SELLER_PLANS_COPY = {
  retail: {
    title: 'Retail Seller',
    priceLine: '₹49 — One-time registration and management fee.',
    benefits: [
      'For regular businesses.',
      'Multiple approved products.',
      'Dedicated storefront.',
      'Inventory management.',
      'Advanced accounting.',
      'Business analytics.',
      'Zero sales commission.',
      'No monthly subscription.',
    ],
    cta: 'Apply as Retail Seller',
  },
  oneTime: {
    title: 'One-Time Seller',
    freeLine: 'FREE — Zero listing or transaction fees.',
    paidLine: 'Auto-publishes below ₹500 • Admin-approved at ₹500+.',
    benefits: [
      'Sell unwanted products.',
      'One active listing.',
      'Fixed or negotiable pricing.',
      'Free registration.',
      'No monthly subscription.',
      'No percentage commission.',
      'Instant publish below ₹500.',
    ],
    cta: 'Sell an Item',
  },
} as const;
