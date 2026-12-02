import React, { useState } from 'react';
import {
  Banknote,
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
} from 'lucide-react';
import { MarketplaceEngine } from '../services/marketplaceEngine';
import {
  DateFilterPreset,
  PaymentMethod,
  SellerPortalTab,
  Store,
  UserProfile,
} from '../types/marketplace';
import { Badge } from '../components/ui/Badge';
import {
  isSupabaseConfigured,
  sellerAddExpenseInSupabase,
  sellerAddReceivableInSupabase,
  sellerAddStockBatchInSupabase,
  sellerAdjustStockInSupabase,
  sellerArchiveProductInSupabase,
  sellerRecordCapitalOrWithdrawalInSupabase,
  sellerRecordOfflineSaleInSupabase,
  sellerRecordReceivableRepaymentInSupabase,
  sellerUpdateStoreSettingsInSupabase,
  sellerUpsertProductInSupabase,
  uploadProductImageInSupabase,
} from '../lib/supabase';
import { SellerOverviewTab } from '../components/seller/SellerOverviewTab';
import { SellerOrdersTab } from '../components/seller/SellerOrdersTab';
import { SellerProductsTab } from '../components/seller/SellerProductsTab';
import { SellerInventoryTab } from '../components/seller/SellerInventoryTab';
import { SellerOfflineSalesTab } from '../components/seller/SellerOfflineSalesTab';
import { SellerAccountsTab } from '../components/seller/SellerAccountsTab';
import { SellerStoreSettingsTab } from '../components/seller/SellerStoreSettingsTab';

interface SellerPortalProps {
  engine: MarketplaceEngine;
  seller: UserProfile;
  store: Store;
  onRefresh: () => void;
  onToast: (msg: string) => void;
  onCompleteOrder?: (params: {
    sellerOrderId: string;
    paymentMethod: PaymentMethod;
    pickupCode: string;
  }) => Promise<string | null> | string | null;
}

const TABS: {
  id: SellerPortalTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'live_orders', label: 'Live Orders', icon: ClipboardList },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'offline_sales', label: 'Offline Sales', icon: Banknote },
  { id: 'accounts', label: 'Accounts', icon: Receipt },
  { id: 'store_settings', label: 'Store Settings', icon: Settings },
];

export const SellerPortal: React.FC<SellerPortalProps> = ({
  engine,
  seller,
  store,
  onRefresh,
  onToast,
  onCompleteOrder,
}) => {
  const [activeTab, setActiveTab] = useState<SellerPortalTab>('overview');
  const [datePreset, setDatePreset] = useState<DateFilterPreset>('this_month');
  const state = engine.getState();

  const metrics = engine.getSellerOverviewMetrics(seller.id, store.id);
  const { startMs, endMs, summary } = engine.getAccountingSummary({
    sellerId: seller.id,
    storeId: store.id,
    preset: datePreset,
  });
  const bi = engine.getBusinessIntelligence(seller.id, store.id);
  const storeOrders = state.sellerOrders.filter((o) => o.storeId === store.id);
  const storeProducts = state.products.filter((p) => p.storeId === store.id);
  const storeBatches = state.inventoryBatches.filter((b) => b.storeId === store.id);
  const storeMovements = state.inventoryMovements.filter((m) => m.storeId === store.id);
  const storeOfflineSales = state.offlineSales.filter((s) => s.storeId === store.id);
  const storeReceivables = state.offlineReceivables.filter((r) => r.storeId === store.id);
  const storeExpenses = state.sellerExpenses.filter((e) => e.storeId === store.id);
  const storeLedger = state.financialLedger.filter((l) => l.storeId === store.id);
  const storePayments = state.paymentRecords.filter((p) => p.sellerId === seller.id);
  const storeApps = state.sellerApplications.filter((a) => a.applicantId === seller.id);

  return (
    <div className="space-y-6">
      {/* Compact Seller Store Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#19191F] p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-xl font-bold text-[#F5F5F5]">{store.name}</h1>
            <Badge variant={store.isOpen ? 'success' : 'danger'} dot>
              {store.isOpen ? 'Open' : 'Closed'}
            </Badge>
            {store.vacationMode ? <Badge variant="warning">Vacation</Badge> : null}
          </div>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">
            {store.roomNumber} • {store.operatingHours} • Seller Portal
          </p>
        </div>

        <Badge variant="gold">
          {store.sellerModel === 'founder' ? 'Founder Account' : 'Business Seller'}
        </Badge>
      </div>

      {/* Horizontal Scrollable Mobile-First Seller Nav */}
      <nav
        aria-label="Seller portal navigation"
        className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#D4AF37] text-[#0B0B0D] font-semibold'
                  : 'bg-[#19191F] text-[#9CA3AF] border border-white/[0.07] hover:text-[#F5F5F5]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              {t.id === 'live_orders' && metrics.pendingOrdersCount > 0 ? (
                <span
                  className={`rounded-full px-1.5 text-[10px] font-mono font-bold ${
                    active ? 'bg-[#0B0B0D] text-[#D4AF37]' : 'bg-[#D4AF37] text-[#0B0B0D]'
                  }`}
                >
                  {metrics.pendingOrdersCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Active Tab View */}
      {activeTab === 'overview' && (
        <SellerOverviewTab
          store={store}
          metrics={metrics}
          recentOnlineOrders={storeOrders}
          recentPayments={storePayments}
          onNavigateTab={setActiveTab}
          onToggleStoreOpen={() => {
            const nextOpen = !store.isOpen;
            engine.updateStoreSettings({
              sellerId: seller.id,
              storeId: store.id,
              isOpen: nextOpen,
            });
            if (isSupabaseConfigured) {
              void sellerUpdateStoreSettingsInSupabase({
                storeId: store.id,
                isOpen: nextOpen,
                vacationMode: store.vacationMode,
                operatingHours: store.operatingHours,
                pickupRoom: store.roomNumber,
                reopeningDate: store.reopeningDate,
              }).then(({ error }) => {
                if (error) onToast(`Supabase store sync error: ${error}`);
              });
            }
            onRefresh();
            onToast(store.isOpen ? 'Store closed for new orders' : 'Store is now open');
          }}
        />
      )}

      {activeTab === 'live_orders' && (
        <SellerOrdersTab
          orders={storeOrders}
          onCompleteOrder={async (params: {
            sellerOrderId: string;
            paymentMethod: PaymentMethod;
            pickupCode: string;
          }) => {
            if (onCompleteOrder) {
              return await onCompleteOrder(params);
            }
            try {
              engine.completeSellerOrder({
                sellerId: seller.id,
                ...params,
              });
              onRefresh();
              onToast(`Order ${params.sellerOrderId} completed!`);
              return null;
            } catch (err) {
              onRefresh();
              return err instanceof Error ? err.message : 'Verification failed';
            }
          }}
        />
      )}

      {activeTab === 'products' && (
        <SellerProductsTab
          products={storeProducts}
          assignedCategories={state.categories.filter((c) =>
            store.assignedCategories.includes(c.id)
          )}
          onUpsertProduct={(params) => {
            try {
              const saved = engine.upsertSellerProduct({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerUpsertProductInSupabase({
                  storeId: store.id,
                  productId: saved.id,
                  name: saved.name,
                  description: saved.description,
                  category: saved.category,
                  packInfo: saved.packInfo,
                  pricePaise: saved.pricePaise,
                  lowStockThreshold: saved.lowStockThreshold,
                  isActive: saved.isActive,
                  imageSrc: saved.imageSrc,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase product sync error: ${error}`);
                });
              }
              onRefresh();
              onToast('Product saved & published');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to save product';
            }
          }}
          onArchiveProduct={(productId) => {
            try {
              engine.archiveSellerProduct(seller.id, store.id, productId);
              if (isSupabaseConfigured) {
                void sellerArchiveProductInSupabase({
                  storeId: store.id,
                  productId,
                  archived: true,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase archive error: ${error}`);
                });
              }
              onRefresh();
              onToast('Product archived');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Cannot archive product';
            }
          }}
          onRestoreProduct={(productId) => {
            try {
              engine.restoreSellerProduct(seller.id, store.id, productId);
              if (isSupabaseConfigured) {
                void sellerArchiveProductInSupabase({
                  storeId: store.id,
                  productId,
                  archived: false,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase restore error: ${error}`);
                });
              }
              onRefresh();
              onToast('Product restored');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Cannot restore product';
            }
          }}
          onRequestCategoryExpansion={(requestedCategoryName, reason) => {
            try {
              engine.requestCategoryExpansion(
                seller.id,
                store.id,
                requestedCategoryName,
                reason
              );
              onRefresh();
              onToast('Category expansion request sent to Super Admin');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Request failed';
            }
          }}
          onUploadImage={
            isSupabaseConfigured
              ? (file) => uploadProductImageInSupabase(store.id, file)
              : undefined
          }
        />
      )}

      {activeTab === 'inventory' && (
        <SellerInventoryTab
          products={storeProducts}
          batches={storeBatches}
          movements={storeMovements}
          onAddBatch={(params) => {
            try {
              const batch = engine.addStockBatch({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                const payMethod =
                  (params as { paymentMethod?: 'cash' | 'upi_pickup' | 'non_cash' })
                    .paymentMethod ?? 'cash';
                const capPayMethod = payMethod === 'upi_pickup' ? 'upi_pickup' : 'cash';
                const syncBatch = async () => {
                  if (params.fundingSource === 'new_owner_capital' && batch.totalCostPaise > 0) {
                    const capRes = await sellerRecordCapitalOrWithdrawalInSupabase({
                      storeId: store.id,
                      kind: 'capital_contribution',
                      paymentMethod: capPayMethod,
                      amountPaise: batch.totalCostPaise,
                      direction: 'credit',
                      notes: `Owner capital funded purchase (${batch.batchNumber})`,
                    });
                    if (capRes.error) {
                      onToast(`Supabase capital sync error: ${capRes.error}`);
                    }
                  }
                  const { error } = await sellerAddStockBatchInSupabase({
                    storeId: store.id,
                    productId: params.productId,
                    batchLabel: batch.batchNumber,
                    qty: batch.initialQty,
                    totalCostPaise: batch.totalCostPaise,
                    purchaseDate: batch.purchaseDate,
                    expiryDate: batch.expiryDate,
                    paymentMethod: payMethod,
                    isTestInventory: false,
                  });
                  if (error) onToast(`Supabase stock batch error: ${error}`);
                };
                void syncBatch();
              }
              onRefresh();
              onToast('Stock batch added');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to add batch';
            }
          }}
          onAdjustStock={(params) => {
            try {
              engine.adjustStock({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerAdjustStockInSupabase({
                  storeId: store.id,
                  productId: params.productId,
                  movementType: params.adjustmentType,
                  qtyDelta: params.quantityDelta,
                  notes: params.notes,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase stock adjustment error: ${error}`);
                });
              }
              onRefresh();
              onToast('Stock adjusted');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Adjustment failed';
            }
          }}
        />
      )}

      {activeTab === 'offline_sales' && (
        <SellerOfflineSalesTab
          products={storeProducts}
          batches={storeBatches}
          offlineSales={storeOfflineSales}
          receivables={storeReceivables}
          onRecordOfflineSale={(params) => {
            try {
              const sale = engine.recordOfflineSale({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerRecordOfflineSaleInSupabase({
                  storeId: store.id,
                  productId: params.productId,
                  quantity: params.quantity,
                  unitPricePaise: sale.unitPricePaise,
                  paymentMethod: params.paymentMethod,
                  isPaid: params.isPaid,
                  customerLabel: params.customerLabel,
                  notes: params.notes,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase offline sale error: ${error}`);
                });
              }
              onRefresh();
              onToast('Offline sale recorded');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to record sale';
            }
          }}
          onMarkPaid={(saleId) => {
            engine.markOfflineSalePaid(seller.id, store.id, saleId);
            onRefresh();
            onToast('Marked as paid');
          }}
          onAddReceivable={(params) => {
            try {
              engine.addOfflineReceivable({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerAddReceivableInSupabase({
                  storeId: store.id,
                  customerIdentifier: params.customerIdentifier,
                  originalDate: params.originalDate,
                  originalAmountPaise: params.originalAmountPaise,
                  notes: params.notes,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase receivable sync error: ${error}`);
                });
              }
              onRefresh();
              onToast('Receivable added');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to add receivable';
            }
          }}
          onRecordRepayment={(params) => {
            try {
              engine.recordReceivableRepayment({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerRecordReceivableRepaymentInSupabase({
                  storeId: store.id,
                  receivableId: params.receivableId,
                  amountPaise: params.amountPaise,
                  paymentMethod: params.paymentMethod,
                  notes: params.notes,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase repayment sync error: ${error}`);
                });
              }
              onRefresh();
              onToast('Repayment recorded');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to record repayment';
            }
          }}
        />
      )}

      {activeTab === 'accounts' && (
        <SellerAccountsTab
          store={store}
          products={storeProducts}
          batches={storeBatches}
          sellerOrders={storeOrders}
          offlineSales={storeOfflineSales}
          expenses={storeExpenses}
          ledger={storeLedger}
          receivables={storeReceivables}
          paymentRecords={storePayments}
          refunds={state.saleRefunds.filter((r) => r.storeId === store.id)}
          preset={datePreset}
          onChangePreset={setDatePreset}
          summary={summary}
          bi={bi}
          startMs={startMs}
          endMs={endMs}
          onNavigateTab={setActiveTab}
          onAddExpense={(params) => {
            try {
              engine.addSellerExpense({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerAddExpenseInSupabase({
                  storeId: store.id,
                  title: params.title,
                  category: params.category,
                  amountPaise: params.amountPaise,
                  paymentMethod: params.paymentMethod,
                  expenseDate: params.expenseDate,
                  notes: params.notes,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase expense error: ${error}`);
                });
              }
              onRefresh();
              onToast('Expense logged');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to add expense';
            }
          }}
          onRecordCapitalOrWithdrawal={(params) => {
            try {
              engine.recordCapitalOrWithdrawal({
                sellerId: seller.id,
                storeId: store.id,
                ...params,
              });
              if (isSupabaseConfigured) {
                void sellerRecordCapitalOrWithdrawalInSupabase({
                  storeId: store.id,
                  kind: params.kind,
                  paymentMethod: params.paymentMethod,
                  amountPaise: params.amountPaise,
                  direction: params.direction,
                  notes: params.notes,
                }).then(({ error }) => {
                  if (error) onToast(`Supabase ledger sync error: ${error}`);
                });
              }
              onRefresh();
              onToast('Ledger entry recorded');
              return null;
            } catch (err) {
              return err instanceof Error ? err.message : 'Failed to record ledger entry';
            }
          }}
        />
      )}

      {activeTab === 'store_settings' && (
        <SellerStoreSettingsTab
          store={store}
          applications={storeApps}
          onUpdateSettings={(patch) => {
            const updated = engine.updateStoreSettings({
              sellerId: seller.id,
              storeId: store.id,
              ...patch,
            });
            if (isSupabaseConfigured) {
              void sellerUpdateStoreSettingsInSupabase({
                storeId: store.id,
                isOpen: updated.isOpen,
                vacationMode: updated.vacationMode,
                operatingHours: updated.operatingHours,
                pickupRoom: updated.roomNumber,
                reopeningDate: updated.reopeningDate,
              }).then(({ error }) => {
                if (error) onToast(`Supabase store settings error: ${error}`);
              });
            }
            onRefresh();
            onToast('Store settings updated');
          }}
        />
      )}
    </div>
  );
};
