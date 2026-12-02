# ACCOUNTING TEST REPORT — AK (Ammu Konu)

**Test Suite:** `src/services/__tests__/portfolioAccounting.test.ts`, `simplifiedPurchase.test.ts`, `accountingEngine.test.ts`  
**Execution Status:** **PASS** (all assertions executed via `vitest run` using integer-paise arithmetic).

## Verified Scenarios (1–8)
1. **Initial Investment & No Sales:** ₹1,000 capital + ₹1,000 inventory purchase → Portfolio ₹1,000, Profit ₹0, Simple Overall ROI `0%` (unsold stock is NOT treated as a loss).
2. **Partial Sales:** Sell 50 units (cost ₹500) for ₹750 → Remaining inventory ₹500, Cash ₹750, Portfolio ₹1,250, Profit +₹250, ROI `+25%`.
3. **Complete Sales:** Sell all 100 units for ₹1,500 → Remaining inventory ₹0, Portfolio ₹1,500, Profit +₹500, ROI `+50%`.
4. **Damaged Inventory:** ₹100 inventory damaged → Remaining inventory ₹900, Portfolio ₹900, Loss -₹100, ROI `-10%`.
5. **Reinvestment:** Reinvest ₹1,000 existing business cash into stock → Owner-invested capital remains ₹1,000, Portfolio ₹1,500, Profit +₹500, ROI `+50%`.
6. **Owner Withdrawal:** Withdraw ₹200 from ₹1,500 portfolio → Remaining portfolio ₹1,300, Withdrawals ₹200, Cumulative gain +₹500, ROI `+50%`.
7. **Additional Capital:** Contribute ₹500 new capital → Cumulative capital ₹1,500, Portfolio ₹1,800 (+₹200 withdrawn = ₹2,000), Gain +₹500, Simple Overall ROI `+33.33%`.
8. **Loss-Making Sale:** Sell ₹1,000 cost stock for ₹800 → Portfolio ₹800, Loss -₹200, ROI `-20%`.

## Purchase & Damaged Stock Integrity
- Damaged units during purchase are excluded from sellable inventory and recorded separately without double-counting cost.
- Unconfirmed selling price edits in the purchase form do not alter the published storefront price.
- Duplicate `addStockBatch` and `adjustStock` calls with the same `idempotencyKey` are blocked.
