import React from 'react';
import { ShoppingBag, ClipboardList, User, Repeat, Crown } from 'lucide-react';
import { NavTab } from '../../types/marketplace';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  activeOrdersCount: number;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'shop', label: 'Shop', icon: ShoppingBag },
  { id: 'resale', label: 'Resale', icon: Repeat },
  { id: 'champions', label: 'Champions', icon: Crown },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'profile', label: 'Profile', icon: User },
];

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  activeOrdersCount,
}) => {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 inset-x-0 z-40 sm:hidden border-t border-white/[0.08] bg-[#0B0B0D]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 px-2 py-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 rounded-xl py-1.5 transition-colors cursor-pointer ${
                isActive ? 'text-[#D4AF37]' : 'text-[#9CA3AF] hover:text-[#F5F5F5]'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" />
                {item.id === 'orders' && activeOrdersCount > 0 ? (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D4AF37] px-1 text-[10px] font-mono font-bold text-[#0B0B0D]">
                    {activeOrdersCount}
                  </span>
                ) : null}
              </div>
              <span className={`text-[11px] font-medium ${isActive ? 'font-semibold' : ''}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
