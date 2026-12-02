import React, { useMemo, useState } from 'react';
import { Crown, Award, Flame, ShoppingBag, Store, Tag, Sparkles } from 'lucide-react';
import { MarketplaceEngine } from '../services/marketplaceEngine';
import { LeaderboardPeriod } from '../types/marketplace';

interface LeaderboardPageProps {
  engine: MarketplaceEngine;
  currentUserId: string;
}

export const LeaderboardPage: React.FC<LeaderboardPageProps> = ({ engine, currentUserId }) => {
  const [period, setPeriod] = useState<LeaderboardPeriod>('weekly');
  const data = useMemo(() => engine.getLeaderboard({ period }), [engine, period]);

  const sections = [
    {
      key: 'topBuyers',
      title: 'Top Buyers',
      subtitle: 'Completed checkouts',
      icon: ShoppingBag,
      enabled: data.config.enabledCategories.topBuyers,
      rows: data.topBuyers.map((r) => ({ id: r.userId, name: r.displayName, value: `${r.score} orders`, isMe: r.userId === currentUserId })),
    },
    {
      key: 'topRetailSellers',
      title: 'Top Retail Sellers',
      subtitle: 'Completed store orders',
      icon: Store,
      enabled: data.config.enabledCategories.topRetailSellers,
      rows: data.topRetailSellers.map((r) => ({ id: r.userId, name: r.displayName, value: `${r.score} fulfilled`, isMe: r.userId === currentUserId })),
    },
    {
      key: 'topOneTimeSellers',
      title: 'Top One-Time Sellers',
      subtitle: 'Completed resale handovers',
      icon: Tag,
      enabled: data.config.enabledCategories.topOneTimeSellers,
      rows: data.topOneTimeSellers.map((r) => ({ id: r.userId, name: r.displayName, value: `${r.score} sold`, isMe: r.userId === currentUserId })),
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Crown className="h-3.5 w-3.5" />
            AFTER9 Champions
          </div>
          <h1 className="mt-2 font-serif text-3xl font-bold tracking-tight text-white">
            Campus Marketplace Champions
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Rankings update strictly from verified completed transactions. Opt out or set a nickname anytime in Profile.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900/80 p-1">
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
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                period === tab.id
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-500 text-black shadow'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        {sections.map((sec) => {
          const Icon = sec.icon;
          if (!sec.enabled) return null;
          return (
            <div
              key={sec.key}
              className="rounded-2xl border border-zinc-800 bg-zinc-950/80 p-5 shadow-lg"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">{sec.title}</h2>
                  <p className="text-xs text-zinc-500">{sec.subtitle}</p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
                  <Icon className="h-4 w-4" />
                </div>
              </div>

              {sec.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-800 py-8 text-center text-xs text-zinc-500">
                  No completed transactions in this period yet.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {sec.rows.map((row, idx) => (
                    <li
                      key={row.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm ${
                        row.isMe
                          ? 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                          : 'border-zinc-800/80 bg-zinc-900/50 text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                            idx === 0
                              ? 'bg-amber-400 text-black'
                              : idx === 1
                                ? 'bg-zinc-300 text-black'
                                : idx === 2
                                  ? 'bg-amber-700 text-white'
                                  : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="font-medium">
                          {row.name}
                          {row.isMe ? ' (You)' : ''}
                        </span>
                      </div>
                      <span className="text-xs font-semibold text-amber-400">{row.value}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      {data.config.enabledCategories.popularProducts && (
        <div className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950/80 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-amber-400" />
              <div>
                <h2 className="text-base font-semibold text-white">Popular Products</h2>
                <p className="text-xs text-zinc-500">Most picked-up campus essentials</p>
              </div>
            </div>
            <Sparkles className="h-4 w-4 text-amber-400/70" />
          </div>

          {data.popularProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 py-8 text-center text-xs text-zinc-500">
              Complete orders to see campus favorites here.
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {data.popularProducts.map((prod, idx) => (
                <div
                  key={prod.productId}
                  className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3"
                >
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
                    <img
                      src={prod.imageSrc}
                      alt={prod.name}
                      className="h-full w-full object-contain p-1"
                    />
                    <span className="absolute left-1 top-1 rounded bg-black/80 px-1 text-[10px] font-bold text-amber-400">
                      #{idx + 1}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{prod.name}</p>
                    <p className="text-xs text-amber-400">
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
