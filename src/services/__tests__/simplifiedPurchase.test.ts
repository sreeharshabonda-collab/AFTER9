import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

describe('Simplified Retail Purchase, Damaged Stock & Accounting Integrity', () => {
  it('1. Records purchase with damaged stock separately, prevents duplicate submission, and keeps published price unless confirmed', () => {
    const engine = new MarketplaceEngine();
    const prodBefore = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    const initialPhys = prodBefore.physicalStock;
    const initialPrice = prodBefore.pricePaise; // 2500 paise (₹25)

    // Purchase 10 units at ₹180 + ₹20 travel = ₹200 landed, 2 damaged -> 8 sellable
    // Selling price preview ₹30 WITHOUT updatePublishedSellingPrice confirmation
    const batch1 = engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      individualUnits: 10,
      damagedQty: 2,
      totalCostPaise: 18000,
      deliveryChargePaise: 2000,
      otherExpensePaise: 0,
      sellingPricePaise: 3000,
      updatePublishedSellingPrice: false,
      idempotencyKey: 'idem-pur-1',
      purchaseDate: '2026-12-01',
      batchNumber: '',
    });

    expect(batch1.initialQty).toBe(10);
    expect(batch1.damagedQty).toBe(2);
    expect(batch1.remainingQty).toBe(8);
    expect(batch1.allocatedLandedCostPaise).toBe(20000);
    expect(prodBefore.physicalStock).toBe(initialPhys + 8); // Damaged units NOT added to sellable
    expect(prodBefore.pricePaise).toBe(initialPrice); // Unconfirmed price change does NOT publish

    // Duplicate submission with same idempotencyKey returns existing batch & does not double-add
    const dupBatch = engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      individualUnits: 10,
      damagedQty: 2,
      totalCostPaise: 18000,
      deliveryChargePaise: 2000,
      idempotencyKey: 'idem-pur-1',
      purchaseDate: '2026-12-01',
      batchNumber: '',
    });
    expect(dupBatch.id).toBe(batch1.id);
    expect(prodBefore.physicalStock).toBe(initialPhys + 8);

    // Explicit price update confirmation updates published price & logs price history
    const batch2 = engine.addStockBatch({
      sellerId: DEMO_USERS.sellerBiscuits.id,
      storeId: 'biscuits-store',
      productId: 'bourbon-100g',
      individualUnits: 5,
      damagedQty: 0,
      totalCostPaise: 11000,
      sellingPricePaise: 3000,
      updatePublishedSellingPrice: true,
      idempotencyKey: 'idem-pur-2',
      purchaseDate: '2026-12-01',
      batchNumber: '',
    });
    expect(batch2.unitCostPaise).toBe(2200);
    expect(batch1.unitCostPaise).toBe(2000); // Historical batch cost preserved!
    expect(prodBefore.pricePaise).toBe(3000);
    expect(
      engine.getState().productPriceHistory.some(
        (h) => h.productId === 'bourbon-100g' && h.oldPricePaise === 2500 && h.newPricePaise === 3000
      )
    ).toBe(true);
  });

  it('2. Post-purchase damaged stock adjustment removes sellable units, blocks negative stock, and prevents duplicates', () => {
    const engine = new MarketplaceEngine();
    const prod = engine.getState().products.find((p) => p.id === 'maggi-single')!;
    const before = prod.physicalStock;

    engine.adjustStock({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      productId: 'maggi-single',
      adjustmentType: 'damage',
      quantityDelta: -2,
      notes: 'Torn wrapper',
      idempotencyKey: 'idem-dmg-1',
    });
    expect(prod.physicalStock).toBe(before - 2);

    // Duplicate loss recording prevented
    engine.adjustStock({
      sellerId: DEMO_USERS.sellerMaggi.id,
      storeId: 'maggi-store',
      productId: 'maggi-single',
      adjustmentType: 'damage',
      quantityDelta: -2,
      notes: 'Torn wrapper',
      idempotencyKey: 'idem-dmg-1',
    });
    expect(prod.physicalStock).toBe(before - 2);

    // Negative inventory prevented
    expect(() =>
      engine.adjustStock({
        sellerId: DEMO_USERS.sellerMaggi.id,
        storeId: 'maggi-store',
        productId: 'maggi-single',
        adjustmentType: 'damage',
        quantityDelta: -(prod.physicalStock + 5),
      })
    ).toThrow(/Negative physical stock is not allowed/);
  });
});
