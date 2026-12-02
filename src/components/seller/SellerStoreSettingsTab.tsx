import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { SellerApplication, Store } from '../../types/marketplace';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface SellerStoreSettingsTabProps {
  store: Store;
  applications: SellerApplication[];
  onUpdateSettings: (patch: Partial<Store>) => void;
}

export const SellerStoreSettingsTab: React.FC<SellerStoreSettingsTabProps> = ({
  store,
  applications,
  onUpdateSettings,
}) => {
  const [description, setDescription] = useState(store.description);
  const [operatingHours, setOperatingHours] = useState(store.operatingHours);
  const [roomNumber, setRoomNumber] = useState(store.roomNumber);
  const [reopeningDate, setReopeningDate] = useState(store.reopeningDate ?? '');
  const [threshold, setThreshold] = useState(String(store.lowStockDefaultThreshold));
  const [savedMsg, setSavedMsg] = useState(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      description,
      operatingHours,
      roomNumber,
      reopeningDate: reopeningDate || undefined,
      lowStockDefaultThreshold: Number(threshold) || 0,
    });
    setSavedMsg(true);
    window.setTimeout(() => setSavedMsg(false), 2000);
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <Card className="p-4 sm:p-5">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#F5F5F5]">
              Store Controls &amp; Availability
            </h2>
            <Badge variant={store.approvalStatus === 'approved' ? 'success' : 'warning'}>
              {store.approvalStatus.replace('_', ' ')}
            </Badge>
          </div>

          {/* Open / Closed & Vacation Mode */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onUpdateSettings({ isOpen: !store.isOpen })}
              className={`rounded-xl border p-3 text-left text-xs cursor-pointer ${
                store.isOpen
                  ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#F5F5F5]'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
              }`}
            >
              <p className="font-semibold">{store.isOpen ? 'Store Open' : 'Store Closed'}</p>
              <p className="mt-0.5 text-[10px] opacity-80">
                {store.isOpen ? 'Accepting new orders' : 'Blocks new orders only'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onUpdateSettings({ vacationMode: !store.vacationMode })}
              className={`rounded-xl border p-3 text-left text-xs cursor-pointer ${
                store.vacationMode
                  ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                  : 'border-white/10 bg-[#0B0B0D] text-[#9CA3AF]'
              }`}
            >
              <p className="font-semibold">
                {store.vacationMode ? 'Vacation Mode ON' : 'Vacation Mode OFF'}
              </p>
              <p className="mt-0.5 text-[10px] opacity-80">Controls store availability only</p>
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="block text-[#9CA3AF]">
              Approved Pickup Room
              <input
                value={roomNumber}
                onChange={(e) => setRoomNumber(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
            </label>
            <label className="block text-[#9CA3AF]">
              Operating Hours
              <input
                value={operatingHours}
                onChange={(e) => setOperatingHours(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
            </label>
            <label className="block text-[#9CA3AF]">
              Reopening Date (for Vacation Mode)
              <input
                type="date"
                value={reopeningDate}
                onChange={(e) => setReopeningDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
            </label>
            <label className="block text-[#9CA3AF]">
              Store Description
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-sm text-[#F5F5F5]"
              />
            </label>
            <label className="block text-[#9CA3AF]">
              Default Low-Stock Threshold
              <input
                type="number"
                min="0"
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 font-mono text-sm text-[#F5F5F5]"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2 text-xs text-[#F5F5F5]">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={store.notifyNewOrder}
                onChange={(e) => onUpdateSettings({ notifyNewOrder: e.target.checked })}
              />
              Notify on new customer reservations
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={store.notifyLowStock}
                onChange={(e) => onUpdateSettings({ notifyLowStock: e.target.checked })}
              />
              Notify when products fall below low-stock threshold
            </label>
          </div>

          <Button type="submit" variant="primary" size="md" fullWidth>
            {savedMsg ? 'Settings Saved' : 'Save Store Settings'}
          </Button>
        </form>
      </Card>

      {/* Transparent Pricing & Registration Status */}
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
          <h2 className="font-display text-sm font-bold text-[#F5F5F5]">
            Seller Registration &amp; Pricing Terms
          </h2>
        </div>

        <div className="rounded-xl border border-white/[0.07] bg-[#0B0B0D] p-3.5 text-xs space-y-1.5 text-[#9CA3AF]">
          <p>
            • <strong className="text-[#D4AF37]">₹49 — One-time registration and management fee.</strong>
          </p>
          <p>
            • Monthly subscription: <strong className="text-[#22C55E]">₹0</strong> • Sales commission:{' '}
            <strong className="text-[#22C55E]">0%</strong>
          </p>
          <p>
            • Founders: <strong className="text-[#D4AF37]">Exempt from activation fee</strong>
          </p>
          <p>• Vacation mode controls store availability only.</p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-[#9CA3AF]">Application Record</p>
          {applications.map((app) => (
            <div
              key={app.id}
              className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0B0B0D] px-3.5 py-2.5 text-xs"
            >
              <div>
                <p className="font-semibold text-[#F5F5F5]">{app.storeName}</p>
                <p className="text-[11px] text-[#9CA3AF]">
                  {app.pickupRoom} • {app.sellerModel.replace('_', ' ')}
                </p>
              </div>
              <Badge variant={app.status === 'approved' ? 'success' : 'warning'}>
                {app.status.replace('_', ' ')}
              </Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
