import React, { useEffect, useMemo, useState } from 'react';
import { Crown, Award, Flame, ShoppingBag, Store, Tag, Sparkles } from 'lucide-react';
import {
  fetchSupabaseChampionsLeaderboard,
  isSupabaseConfigured,
  SupabaseChampionsData,
} from '../lib/supabase';
import { MarketplaceEngine } from '../services/marketplaceEngine';
import { LeaderboardPeriod } from '../types/marketplace';

interface LeaderboardPageProps {
  engine: MarketplaceEngine;
  currentUserId: string;
  isOptedIn?: boolean;
  onOpenProfile?: () => void;
}

export const LeaderboardPage: React.FC<LeaderboardPageProps> = ({
  engine,
  currentUserId,
  isOptedIn = true,
  onOpenProfile,
}) => {
  const [period, setPeriod] = useState<LeaderboardPeriod>('weekly');
  const [remoteData, setRemoteData] = useState<SupabaseChampionsData | null>(null);
  const [loadingRemote, setLoadingRemote] = useState<boolean>(isSupabaseConfigured);
  const [remoteError, setRemoteError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    setLoadingRemote(true);
    setRemoteError(null);
    void fetchSupabaseChampionsLeaderboard(period).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setRemoteError(error);
        setRemoteData(null);
      } else {
        setRemoteData(data);
      }
      setLoadingRemote(false);
    });
    return () => {
      active = false;
    };
  }, [period]);

  const localData = useMemo(() => engine.getLeaderboard({ period }), [engine, period]);

  const data = useMemo(() => {
    if (!isSupabaseConfigured) {
      return {
        config: localData.config,
        communityContributors: localData.topBuyers.map((r) => ({
          id: r.userId,
          displayName: r.displayName,
          score: r.score,
          isMe: r.userId === currentUserId,
        })),
        topRetailSellers: localData.topRetailSellers.map((r) => ({
          id: r.userId,
          displayName: r.displayName,
          score: r.score,
          isMe: r.userId === currentUserId,
        })),
        topOneTimeSellers: localData.topOneTimeSellers.map((r) => ({
          id: r.userId,
          displayName: r.displayName,
          score: r.score,
          isMe: r.userId === currentUserId,
        })),
        popularProducts: localData.popularProducts,
      };
    }
    return {
      config: localData.config,
      communityContributors: (remoteData?.communityContributors ?? []).map((r, idx) => ({
        id: `cc-${idx}-${r.display_name}`,
        displayName: r.display_name,
        score: r.score,
        isMe: r.is_me,
      })),
      topRetailSellers: (remoteData?.topRetailSellers ?? []).map((r, idx) => ({
        id: `rs-${idx}-${r.display_name}`,
        displayName: r.display_name,
        score: r.score,
        isMe: r.is_me,
      })),
      topOneTimeSellers: (remoteData?.topOneTimeSellers ?? []).map((r, idx) => ({
        id: `os-${idx}-${r.display_name}`,
        displayName: r.display_name,
        score: r.score,
        isMe: r.is_me,
      })),
      popularProducts: (remoteData?.popularProducts ?? []).map((p) => ({
        productId: p.product_id,
        name: p.name,
        imageSrc: p.image_src,
        unitsSold: p.units_sold,
      })),
    };
  }, [localData, remoteData, currentUserId]);

  const sections = [
    {
      key: 'communityContributors',
      title: 'Community Contributors',
      subtitle: 'Campus requests & community votes',
      icon: ShoppingBag,
      enabled: data.config.enabledCategories.topBuyers,
      rows: data.communityContributors.map((r) => ({
        id: r.id,
        name: r.displayName,
        value: `${r.score} pts`,
        isMe: r.isMe,
      })),
    },
    {
      key: 'topRetailSellers',
      title: 'Top Retail Sellers',
      subtitle: 'Completed store orders',
      icon: Store,
      enabled: data.config.enabledCategories.topRetailSellers,
      rows: data.topRetailSellers.map((r) => ({
        id: r.id,
        name: r.displayName,
        value: `${r.score} fulfilled`,
        isMe: r.isMe,
      })),
    },
    {
      key: 'topOneTimeSellers',
      title: 'Top One-Time Sellers',
      subtitle: 'Completed resale handovers',
      icon: Tag,
      enabled: data.config.enabledCategories.topOneTimeSellers,
      rows: data.topOneTimeSellers.map((r) => ({
        id: r.id,
        name: r.displayName,
        value: `${r.score} sold`,
        isMe: r.isMe,
      })),
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-3 py-1 text-xs font-medium text-[#D4AF37]">
            <Crown className="h-3.5 w-3.5" />
            AFTER9 Champions
          </div>
          <h1 className="mt-2 font-serif text-3xl font-bold tracking-tight text-[#F5F5F5]">
            Campus Marketplace Champions
          </h1>
          <p className="mt-1 text-sm text-[#9CA3AF]">
            Rankings update strictly from verified completed transactions. Opt out or set a nickname anytime in Profile.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-white/10 bg-[#19191F] p-1">
          {(
            [
              { id: 'weekly', label: 'Weekly' },
              { id: 'monthly', label: 'Monthly' },
              { id: 'all_time', label: 'All-Time' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPeriod(tab.id)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                period === tab.id
                  ? 'bg-[#D4AF37] text-[#0B0B0D] shadow'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F5]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!isOptedIn && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D4AF37]/30 bg-[#D4AF37]/10 px-4 py-3 text-xs text-[#F5F5F5]">
          <span>
            You are currently opted out of public Champions rankings. Enable{' '}
            <strong>AFTER9 Champions opt-in</strong> in Profile to appear here.
          </span>
          {onOpenProfile ? (
            <button
              type="button"
              onClick={onOpenProfile}
              className="rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-semibold text-[#0B0B0D] cursor-pointer"
            >
              Open Profile Privacy
            </button>
          ) : null}
        </div>
      )}

      {loadingRemote ? (
        <div className="mb-6 rounded-2xl border border-white/10 bg-[#19191F] p-6 text-center text-xs text-[#9CA3AF]">
          Loading verified campus rankings...
        </div>
      ) : remoteError ? (
        <div className="mb-6 rounded-2xl border border-red-500/30 bg-red-950/20 p-4 text-xs text-red-300">
          Unable to load live leaderboard right now ({remoteError}). Showing empty state until connection is restored.
        </div>
      ) : null}

      <div className="grid gap-5 md:grid-cols-3">
        {sections.map((sec) => {
          const Icon = sec.icon;
          if (!sec.enabled) return null;
          return (
            <div
              key={sec.key}
              className="rounded-2xl border border-white/10 bg-[#19191F] p-5 shadow-lg"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[#F5F5F5]">{sec.title}</h2>
                  <p className="text-xs text-[#9CA3AF]">{sec.subtitle}</p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37]/10 text-[#D4AF37]">
                  <Icon className="h-4 w-4" />
                </div>
              </div>

              {sec.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-[#9CA3AF]">
                  No completed transactions in this period yet.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {sec.rows.map((row, idx) => (
                    <li
                      key={row.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm ${
                        row.isMe
                          ? 'border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#D4AF37]'
                          : 'border-white/[0.08] bg-[#0B0B0D] text-[#F5F5F5]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            idx === 0
                              ? 'bg-[#D4AF37] text-[#0B0B0D]'
                              : idx === 1
                                ? 'bg-zinc-300 text-black'
                                : idx === 2
                                  ? 'bg-amber-700 text-white'
                                  : 'bg-[#22222A] text-[#9CA3AF]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="truncate font-medium">
                          {row.name}
                          {row.isMe ? ' (You)' : ''}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-[#D4AF37]">{row.value}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {data.config.enabledCategories.popularProducts && (
        <div className="mt-6 rounded-2xl border border-white/10 bg-[#19191F] p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-[#D4AF37]" />
              <div>
                <h2 className="text-base font-semibold text-[#F5F5F5]">Popular Products</h2>
                <p className="text-xs text-[#9CA3AF]">Most picked-up campus essentials</p>
              </div>
            </div>
            <Sparkles className="h-4 w-4 text-[#D4AF37]" />
          </div>

          {data.popularProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-[#9CA3AF]">
              Complete orders to see campus favorites here.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.popularProducts.map((prod, idx) => (
                <div
                  key={prod.productId}
                  className="flex items-center gap-3 rounded-xl border border-white/[0.08] bg-[#0B0B0D] p-3"
                >
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#22222A]">
                    <img
                      src={prod.imageSrc}
                      alt={prod.name}
                      className="h-full w-full object-contain p-1"
                    />
                    <span className="absolute left-1 top-1 rounded bg-black/80 px-1 text-[10px] font-bold text-[#D4AF37]">
                      #{idx + 1}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#F5F5F5]">{prod.name}</p>
                    <p className="text-xs text-[#D4AF37]">
                      <Award className="mr-1 inline h-3 w-3" />
                      {prod.unitsSold} units sold
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
