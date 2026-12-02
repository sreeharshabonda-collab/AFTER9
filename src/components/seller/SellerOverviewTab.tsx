import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Boxes,
  CheckCircle2,
  PackagePlus,
  Power,
  Receipt,
  ShoppingBag,
} from 'lucide-react';
import { formatInr, getAvailableStock } from '../../data/mockData';
import { SellerOverviewMetrics } from '../../services/marketplaceEngine';
import { PaymentRecord, SellerOrder, SellerPortalTab, Store } from '../../types/marketplace';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface SellerOverviewTabProps {
  store: Store;
  metrics: SellerOverviewMetrics;
  recentOnlineOrders: SellerOrder[];
  recentPayments: PaymentRecord[];
  onNavigateTab: (tab: SellerPortalTab) => void;
  onToggleStoreOpen: () => void;
}

export const SellerOverviewTab: React.FC<SellerOverviewTabProps> = ({
  store,
  metrics,
  recentOnlineOrders,
  onNavigateTab,
  onToggleStoreOpen,
}) => {
  return (
    <div className="space-y-6">
      {/* KPI Grid (actual database/engine metrics only) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Today&apos;s Sales</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#F5F5F5]">
            {metrics.todayCompletedSalesCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Today&apos;s Revenue</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#D4AF37]">
            {formatInr(metrics.todayRevenuePaise)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Realized Profit</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#22C55E]">
            {metrics.todayRealizedProfitPaise !== null
              ? formatInr(metrics.todayRealizedProfitPaise)
              : '—'}
          </p>
          {metrics.todayRealizedProfitPaise === null ? (
            <p className="text-[10px] text-[#9CA3AF]">Needs batch cost</p>
          ) : null}
        </Card>
        <Card className="p-4">
          <p className="text-[11px] text-[#9CA3AF]">Pending Pickups</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#F5F5F5]">
            {metrics.pendingOrdersCount}
          </p>
        </Card>
        <Card className="col-span-2 sm:col-span-1 p-4">
          <p className="text-[11px] text-[#9CA3AF]">Inventory (Avail / Held)</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#F5F5F5]">
            {metrics.availableInventoryUnits}{' '}
            <span className="text-sm font-normal text-[#9CA3AF]">
              / {metrics.reservedInventoryUnits}
            </span>
          </p>
        </Card>
      </div>

      {/* Quick Actions */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
          Quick Actions
        </h2>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <Button variant="secondary" size="sm" onClick={() => onNavigateTab('inventory')}>
            <PackagePlus className="h-3.5 w-3.5 text-[#D4AF37]" />
            Add Stock
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigateTab('offline_sales')}>
            <Banknote className="h-3.5 w-3.5 text-[#22C55E]" />
            Offline Sale
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigateTab('live_orders')}>
            <CheckCircle2 className="h-3.5 w-3.5 text-[#D4AF37]" />
            Complete Pickup
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigateTab('accounts')}>
            <Receipt className="h-3.5 w-3.5 text-[#D4AF37]" />
            Add Expense
          </Button>
          <Button variant="secondary" size="sm" onClick={() => onNavigateTab('products')}>
            <ShoppingBag className="h-3.5 w-3.5 text-[#D4AF37]" />
            Products
          </Button>
          <Button
            variant={store.isOpen ? 'danger' : 'success'}
            size="sm"
            onClick={onToggleStoreOpen}
          >
            <Power className="h-3.5 w-3.5" />
            {store.isOpen ? 'Close Store' : 'Open Store'}
          </Button>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Low Stock Alert */}
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#F5F5F5]">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              Low-Stock Products ({metrics.lowStockProducts.length})
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('inventory')}
              className="inline-flex items-center gap-1 text-xs text-[#D4AF37] hover:underline cursor-pointer"
            >
              Restock <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          {metrics.lowStockProducts.length === 0 ? (
            <p className="text-xs text-[#9CA3AF]">All active products are above threshold.</p>
          ) : (
            <div className="space-y-2">
              {metrics.lowStockProducts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-amber-500/20 bg-[#0B0B0D] px-3 py-2 text-xs"
                >
                  <span className="font-medium text-[#F5F5F5]">
                    {p.name} ({p.packInfo})
                  </span>
                  <span className="font-mono text-amber-400">
                    {getAvailableStock(p)} left (min {p.lowStockThreshold})
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Platform Fee Policy & Recent Transactions */}
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#F5F5F5]">
              <Boxes className="h-4 w-4 text-[#D4AF37]" />
              Sales Commission &amp; Subscription
            </h2>
            <Badge variant="success">₹0 Recurring</Badge>
          </div>
          <p className="text-xs text-[#9CA3AF]">
            Online: <span className="font-mono text-[#F5F5F5]">{formatInr(metrics.completedOnlineMonthPaise)}</span> •
            Offline: <span className="font-mono text-[#F5F5F5]">{formatInr(metrics.offlineSalesMonthPaise)}</span> •
            0% sales commission
          </p>

          <div className="border-t border-white/[0.07] pt-3">
            <p className="mb-2 text-xs font-medium text-[#9CA3AF]">Recent Online Orders</p>
            {recentOnlineOrders.length === 0 ? (
              <p className="text-xs text-[#9CA3AF]">No online transactions yet.</p>
            ) : (
              <div className="space-y-1.5">
                {recentOnlineOrders.slice(0, 4).map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between rounded-lg bg-[#0B0B0D] px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-[#F5F5F5]">{o.id}</span>
                    <span className="capitalize text-[#9CA3AF]">{o.status}</span>
                    <span className="font-mono text-[#D4AF37]">{formatInr(o.subtotalPaise)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};
