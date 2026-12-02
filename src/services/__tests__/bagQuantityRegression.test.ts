import { describe, expect, it } from 'vitest';
import { DEMO_USERS } from '../../data/mockData';
import { MarketplaceEngine } from '../marketplaceEngine';

describe('Critical Bug Fix — Single Add to Bag, Quantity Step & Checkout Totals', () => {
  it('1. Adds exactly 1 unit per Add to Bag action, updates totals accurately, and never reserves stock in bag', () => {
    const engine = new MarketplaceEngine();
    const userId = DEMO_USERS.buyer.id;
    const bourbonBefore = engine.getState().products.find((p) => p.id === 'bourbon-100g')!;
    const initialAvail = bourbonBefore.physicalStock - bourbonBefore.reservedStock;

    // 1st Bourbon click -> 1 packet, ₹25
    engine.addToCart(userId, 'bourbon-100g', 1);
    let cart = engine.getCart(userId);
    expect(cart).toEqual([{ productId: 'bourbon-100g', quantity: 1 }]);
    expect(bourbonBefore.reservedStock).toBe(0); // Bag does NOT reserve stock
    expect(bourbonBefore.physicalStock - bourbonBefore.reservedStock).toBe(initialAvail);

    // 2nd Bourbon click -> 2 packets, ₹50
    engine.addToCart(userId, 'bourbon-100g', 1);
    cart = engine.getCart(userId);
    expect(cart).toEqual([{ productId: 'bourbon-100g', quantity: 2 }]);

    // 3rd Bourbon click -> 3 packets, ₹75
    engine.addToCart(userId, 'bourbon-100g', 1);
    cart = engine.getCart(userId);
    expect(cart).toEqual([{ productId: 'bourbon-100g', quantity: 3 }]);

    // 1 quantity decrease -> 2 packets, ₹50
    engine.addToCart(userId, 'bourbon-100g', -1);
    cart = engine.getCart(userId);
    expect(cart).toEqual([{ productId: 'bourbon-100g', quantity: 2 }]);

    // 1 Oreo click -> 1 additional Oreo (₹35), total ₹85
    engine.addToCart(userId, 'oreo-125g', 1);
    cart = engine.getCart(userId);
    expect(cart).toEqual([
      { productId: 'bourbon-100g', quantity: 2 },
      { productId: 'oreo-125g', quantity: 1 },
    ]);

    // Checkout totals match actual quantities (2 * ₹25 + 1 * ₹35 = ₹85 = 8500 paise)
    const { sellerOrders } = engine.confirmOrder({
      customerId: userId,
      idempotencyKey: 'idem-bag-reg-1',
      paymentMethod: 'cash',
    });
    expect(sellerOrders).toHaveLength(1);
    expect(sellerOrders[0].subtotalPaise).toBe(8500);
    expect(sellerOrders[0].buyerFeePaise).toBe(0);
    expect(sellerOrders[0].items).toEqual([
      { productId: 'bourbon-100g', name: 'Bourbon', packInfo: '100g', quantity: 2, unitPricePaise: 2500, lineTotalPaise: 5000 },
      { productId: 'oreo-125g', name: 'Oreo', packInfo: '125g', quantity: 1, unitPricePaise: 3500, lineTotalPaise: 3500 },
    ]);
  });
});
