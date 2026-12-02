import React from 'react';
import { ShoppingBag, ClipboardList, User, Store, Repeat, ShieldCheck, Crown, Sun, Moon } from 'lucide-react';
import { BRAND_CONFIG } from '../../config/brand';
import { NavTab } from '../../types/marketplace';
import { BrandLogo } from '../ui/BrandLogo';

interface TopBarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeOrdersCount: number;
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  isSellerAccount?: boolean;
  isSellerPortalOpen?: boolean;
  onToggleSellerPortal?: () => void;
  isOneTimeSellerAccount?: boolean;
  isOneTimeDashboardOpen?: boolean;
  onToggleOneTimeDashboard?: () => void;
  isAdminAccount?: boolean;
  isAdminDashboardOpen?: boolean;
  onToggleAdminDashboard?: () => void;
}

const NAV_TABS: { id: NavTab; label: string; icon: React.ReactNode }[] = [
  { id: 'shop', label: 'Shop', icon: <ShoppingBag className="h-4 w-4" /> },
  { id: 'resale', label: 'Resale', icon: <Repeat className="h-4 w-4" /> },
  { id: 'champions', label: 'Champions', icon: <Crown className="h-4 w-4" /> },
  { id: 'orders', label: 'Orders', icon: <ClipboardList className="h-4 w-4" /> },
  { id: 'profile', label: 'Profile', icon: <User className="h-4 w-4" /> },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  activeOrdersCount,
  theme = 'dark',
  onToggleTheme,
  isSellerAccount = false,
  isSellerPortalOpen = false,
  onToggleSellerPortal,
  isOneTimeSellerAccount = false,
  isOneTimeDashboardOpen = false,
  onToggleOneTimeDashboard,
  isAdminAccount = false,
  isAdminDashboardOpen = false,
  onToggleAdminDashboard,
}) => {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#0B0B0D]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5 sm:px-6">
        <button
          type="button"
          onClick={() => onSelectTab('shop')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <BrandLogo size={36} />
          <div className="leading-tight">
            <span className="block font-display text-base font-bold tracking-tight text-[#F5F5F5]">
              {BRAND_CONFIG.fullName}
            </span>
            <span className="hidden sm:block text-[10px] text-[#D4AF37]">
              {BRAND_CONFIG.tagline}
            </span>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {onToggleTheme ? (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#19191F] text-[#D4AF37] transition-colors hover:border-[#D4AF37]/50 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          ) : null}

          {isAdminAccount && onToggleAdminDashboard ? (
            <button
              type="button"
              onClick={onToggleAdminDashboard}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                isAdminDashboardOpen
                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0B0B0D]'
                  : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37] hover:bg-[#D4AF37]/20'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{isAdminDashboardOpen ? 'Customer Shop' : 'Super Admin'}</span>
            </button>
          ) : null}

          {isOneTimeSellerAccount && onToggleOneTimeDashboard ? (
            <button
              type="button"
              onClick={onToggleOneTimeDashboard}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                isOneTimeDashboardOpen
                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0B0B0D]'
                  : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37] hover:bg-[#D4AF37]/20'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>{isOneTimeDashboardOpen ? 'Customer Shop' : 'My Listing'}</span>
            </button>
          ) : null}

          {isSellerAccount && onToggleSellerPortal ? (
            <button
              type="button"
              onClick={onToggleSellerPortal}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                isSellerPortalOpen
                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#0B0B0D]'
                  : 'border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37] hover:bg-[#D4AF37]/20'
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              <span>{isSellerPortalOpen ? 'Customer Shop' : 'Seller Portal'}</span>
            </button>
          ) : null}

          <nav aria-label="Primary navigation" className="hidden sm:flex items-center gap-1">
          {NAV_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#D4AF37] text-[#0B0B0D] font-semibold'
                    : 'text-[#9CA3AF] hover:text-[#F5F5F5] hover:bg-white/[0.05]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.id === 'orders' && activeOrdersCount > 0 ? (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono font-bold ${
                      isActive ? 'bg-[#0B0B0D] text-[#D4AF37]' : 'bg-[#D4AF37] text-[#0B0B0D]'
                    }`}
                  >
                    {activeOrdersCount}
                  </span>
                ) : null}
              </button>
            );
          })}
          </nav>
        </div>
      </div>
    </header>
  );
};
