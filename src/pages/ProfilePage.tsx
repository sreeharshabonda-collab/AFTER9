import React, { useState } from 'react';
import { Bell, CheckCircle2, LogIn, LogOut, Repeat, RotateCcw, ShieldAlert, ShieldCheck, Store, UserCheck } from 'lucide-react';
import { BRAND_CONFIG, SELLER_PLANS_COPY } from '../config/brand';
import { formatInr } from '../data/mockData';
import {
  applyForSellerInSupabase,
  isSupabaseConfigured,
  signInWithGoogle,
  signOutSupabase,
  submitActivationPaymentInSupabase,
  updateOwnProfileInSupabase,
} from '../lib/supabase';
import { MarketplaceEngine } from '../services/marketplaceEngine';
import { AppNotification, PaymentMethod, UserProfile } from '../types/marketplace';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { SuperAdminMfaCard } from '../components/auth/SuperAdminMfaCard';

interface ProfilePageProps {
  engine: MarketplaceEngine;
  activeUser: UserProfile;
  notifications: AppNotification[];
  isAuthenticated?: boolean;
  onSwitchUser: (userId: string) => void;
  onOpenSellerPortal?: () => void;
  onOpenOneTimeDashboard?: () => void;
  onOpenAdminDashboard?: () => void;
  onRefresh: () => void;
  onToast: (msg: string) => void;
  onResetDemo: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  engine,
  activeUser,
  notifications,
  isAuthenticated = false,
  onSwitchUser,
  onOpenSellerPortal,
  onOpenOneTimeDashboard,
  onOpenAdminDashboard,
  onRefresh,
  onToast,
  onResetDemo,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<'business_seller' | 'casual_seller' | null>(null);
  const [storeName, setStoreName] = useState('');
  const [pickupRoom, setPickupRoom] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('upi_pickup');
  const [txRef, setTxRef] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editName, setEditName] = useState(activeUser.displayName);
  const [editHostel, setEditHostel] = useState(activeUser.hostelBlock || '');
  const [lbOptIn, setLbOptIn] = useState(activeUser.leaderboardOptIn);
  const [lbAlias, setLbAlias] = useState(activeUser.leaderboardAlias || '');

  const state = engine.getState();
  const ownedStore =
    state.stores.find((s) => s.ownerId === activeUser.id && s.approvalStatus === 'approved') ??
    null;
  const activationRec = state.sellerActivationRecords.find(
    (r) => r.applicantId === activeUser.id
  );

  const userList = Object.values(state.users);

  const handleApplySeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    try {
      if (isSupabaseConfigured && isAuthenticated) {
        const { error: rpcErr } = await applyForSellerInSupabase({
          sellerType: selectedPlan,
          storeName: storeName || `${activeUser.displayName}`,
          pickupRoom: pickupRoom || 'Campus Safe Pickup',
          description:
            selectedPlan === 'business_seller'
              ? 'Retail seller application'
              : 'One-time seller application',
        });
        if (rpcErr) {
          setError(rpcErr);
          return;
        }
      }
      engine.applyForSeller({
        applicantId: activeUser.id,
        sellerType: selectedPlan,
        storeName: storeName || `${activeUser.displayName}`,
        pickupRoom: pickupRoom || 'Campus Safe Pickup',
        description:
          selectedPlan === 'business_seller'
            ? 'Retail seller application'
            : 'One-time seller application',
        agreedPricingTerms: true,
      });
      setSelectedPlan(null);
      setError(null);
      onRefresh();
      onToast('Application submitted to Super Admin');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Application failed');
    }
  };

  const canShowSellerPlans =
    !ownedStore &&
    activeUser.registrationStatus === 'approved' &&
    (activeUser.role === 'student_buyer' || activeUser.role === 'casual_seller');

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F5F5F5]">Profile &amp; Plans</h1>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Backend:{' '}
            <span className="text-[#D4AF37]">
              {isSupabaseConfigured
                ? 'Supabase Connected'
                : 'Local Persistent Engine (Supabase env not configured)'}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isSupabaseConfigured && !isAuthenticated && (
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                try {
                  await signInWithGoogle();
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Google Sign-In failed');
                }
              }}
            >
              <LogIn className="h-3.5 w-3.5" />
              Google Sign-In
            </Button>
          )}
          {isSupabaseConfigured && isAuthenticated && (
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await signOutSupabase();
                onToast('Signed out');
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </Button>
          )}
          {import.meta.env.DEV && !isSupabaseConfigured && (
            <Button variant="secondary" size="sm" onClick={onResetDemo}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Demo
            </Button>
          )}
        </div>
      </div>

      {/* Suspended Banner */}
      {activeUser.isSuspended ? (
        <Card className="border-red-500/35 bg-red-500/10 p-5">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-bold text-[#F5F5F5]">
                Account Suspended
              </h2>
              <p className="mt-1 text-sm text-[#F5F5F5]/90">
                {activeUser.suspensionReason || 'Your account is temporarily suspended by Super Admin.'}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Active Account */}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#D4AF37]/15 text-[#D4AF37]">
              {activeUser.role === 'super_admin' ? (
                <ShieldCheck className="h-6 w-6" />
              ) : activeUser.role === 'business_seller' ? (
                <Store className="h-6 w-6" />
              ) : activeUser.role === 'casual_seller' ? (
                <Repeat className="h-6 w-6" />
              ) : activeUser.registrationStatus === 'approved' ? (
                <UserCheck className="h-6 w-6" />
              ) : (
                <ShieldAlert className="h-6 w-6 text-amber-400" />
              )}
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#F5F5F5]">
                {activeUser.displayName}
              </h2>
              <p className="text-xs text-[#9CA3AF]">
                {BRAND_CONFIG.displayTitle} • {activeUser.campusEmail}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={activeUser.isSuspended ? 'danger' : 'success'}
              dot
            >
              {activeUser.isSuspended ? 'Suspended' : 'Google Verified'}
            </Badge>
            {(ownedStore || activeUser.role === 'business_seller') && onOpenSellerPortal ? (
              <Button variant="primary" size="sm" onClick={onOpenSellerPortal}>
                <Store className="h-3.5 w-3.5" />
                {ownedStore ? `Open ${ownedStore.name}` : 'Open Seller Portal'}
              </Button>
            ) : null}
            {!activeUser.isSuspended && activeUser.role !== 'super_admin' && onOpenOneTimeDashboard ? (
              <Button variant="secondary" size="sm" onClick={onOpenOneTimeDashboard}>
                <Repeat className="h-3.5 w-3.5" />
                One-Time Seller (1 Listing)
              </Button>
            ) : null}
            {activeUser.role === 'super_admin' && onOpenAdminDashboard ? (
              <Button variant="primary" size="sm" onClick={onOpenAdminDashboard}>
                <ShieldCheck className="h-3.5 w-3.5" />
                Open Super Admin
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Super Admin MFA Enrollment & Verification (directly on Profile) */}
      {activeUser.role === 'super_admin' && isSupabaseConfigured ? (
        <SuperAdminMfaCard onToast={onToast} onVerified={onRefresh} />
      ) : null}

      {/* Own Profile & AFTER9 Champions Privacy Settings */}
      <Card className="p-5">
        <h3 className="font-display text-sm font-bold text-[#F5F5F5] mb-3">
          Personal Profile &amp; AFTER9 Champions Privacy
        </h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              if (isSupabaseConfigured && isAuthenticated) {
                const { error: sbErr } = await updateOwnProfileInSupabase({
                  userId: activeUser.id,
                  displayName: editName,
                  hostelBlock: editHostel,
                  leaderboardOptIn: lbOptIn,
                  leaderboardAlias: lbAlias,
                });
                if (sbErr) {
                  setError(sbErr);
                  return;
                }
              }
              engine.updateOwnProfile({
                userId: activeUser.id,
                displayName: editName,
                hostelBlock: editHostel,
                leaderboardOptIn: lbOptIn,
                leaderboardAlias: lbAlias,
              });
              onRefresh();
              onToast('Profile updated');
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Update failed');
            }
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Display Name"
            className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
          />
          <input
            value={lbAlias}
            onChange={(e) => setLbAlias(e.target.value)}
            placeholder="Leaderboard Nickname (optional)"
            className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
          />
          <input
            value={editHostel}
            onChange={(e) => setEditHostel(e.target.value)}
            placeholder="Hostel / Block"
            className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5] sm:col-span-2"
          />
          <label className="flex items-center gap-2 text-xs text-[#F5F5F5] sm:col-span-2">
            <input
              type="checkbox"
              checked={lbOptIn}
              onChange={(e) => setLbOptIn(e.target.checked)}
            />
            Show me on AFTER9 Champions public leaderboards
          </label>
          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" size="sm">
              Save Profile Settings
            </Button>
          </div>
        </form>
      </Card>

      {/* Two Clearly Differentiated Seller Plans */}
      {canShowSellerPlans ? (
        <section className="space-y-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#F5F5F5]">
              {activeUser.role === 'casual_seller'
                ? 'Upgrade to Retail Seller'
                : 'Become an AFTER9 Seller'}
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Transparent pricing • Retail Seller: Admin-approved (₹49) • One-Time Seller: Free (Auto-publish &lt; ₹500)
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Retail Seller Plan */}
            <Card className="flex flex-col justify-between border-[#D4AF37]/30 p-5">
              <div>
                <Badge variant="gold">{SELLER_PLANS_COPY.retail.title}</Badge>
                <p className="mt-3 font-display text-base font-bold text-[#F5F5F5]">
                  {SELLER_PLANS_COPY.retail.priceLine}
                </p>
                <ul className="mt-3 space-y-1.5 text-xs text-[#9CA3AF]">
                  {SELLER_PLANS_COPY.retail.benefits.map((b) => (
                    <li key={b} className="flex items-center gap-2">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Button
                variant="primary"
                size="md"
                fullWidth
                className="mt-5"
                onClick={() => setSelectedPlan('business_seller')}
              >
                {activeUser.role === 'casual_seller'
                  ? 'Apply to Upgrade (₹49)'
                  : SELLER_PLANS_COPY.retail.cta}
              </Button>
            </Card>

            {/* One-Time Seller Plan */}
            {activeUser.role === 'student_buyer' ? (
              <Card className="flex flex-col justify-between p-5">
                <div>
                  <Badge variant="success">{SELLER_PLANS_COPY.oneTime.title}</Badge>
                  <p className="mt-3 font-display text-sm font-bold text-[#22C55E]">
                    {SELLER_PLANS_COPY.oneTime.freeLine}
                  </p>
                  <p className="mt-0.5 font-display text-sm font-bold text-[#F5F5F5]">
                    {SELLER_PLANS_COPY.oneTime.paidLine}
                  </p>
                  <ul className="mt-3 space-y-1.5 text-xs text-[#9CA3AF]">
                    {SELLER_PLANS_COPY.oneTime.benefits.map((b) => (
                      <li key={b} className="flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#22C55E] shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  fullWidth
                  className="mt-5"
                  onClick={() => setSelectedPlan('casual_seller')}
                >
                  {SELLER_PLANS_COPY.oneTime.cta}
                </Button>
              </Card>
            ) : null}
          </div>

          {selectedPlan ? (
            <Card className="p-5">
              <form onSubmit={handleApplySeller} className="space-y-3">
                <h3 className="font-display text-sm font-bold text-[#F5F5F5]">
                  {selectedPlan === 'business_seller'
                    ? 'Retail Seller Application (₹49 one-time after approval)'
                    : 'One-Time Seller Application (Free registration)'}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="Store / Seller name"
                    className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                  />
                  <input
                    required
                    value={pickupRoom}
                    onChange={(e) => setPickupRoom(e.target.value)}
                    placeholder="Approved pickup room / zone"
                    className="h-10 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                  />
                </div>
                {error ? <p className="text-xs text-red-400">{error}</p> : null}
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" size="sm">
                    Submit Application
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setSelectedPlan(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}

          {/* Pending Retail ₹49 Payment Submission */}
          {activationRec && activationRec.activationStatus === 'pending_payment' ? (
            <Card className="border-[#D4AF37]/30 p-5 space-y-3">
              <p className="text-xs text-[#F5F5F5]">
                Your Retail Seller application is approved! Submit your simulated{' '}
                <strong>{formatInr(activationRec.activationFeePaise)}</strong> one-time fee for
                Super Admin verification.
              </p>
              <div className="flex gap-2">
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-2 text-xs text-[#F5F5F5]"
                >
                  <option value="upi_pickup">UPI (Simulated)</option>
                  <option value="cash">Cash</option>
                </select>
                <input
                  value={txRef}
                  onChange={(e) => setTxRef(e.target.value)}
                  placeholder="Reference (optional)"
                  className="h-9 flex-1 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    try {
                      if (isSupabaseConfigured && isAuthenticated) {
                        const { error: rpcErr } = await submitActivationPaymentInSupabase({
                          paymentMethod: payMethod,
                          transactionRef: txRef,
                        });
                        if (rpcErr) {
                          setError(rpcErr);
                          return;
                        }
                      }
                      engine.submitActivationPayment({
                        applicantId: activeUser.id,
                        paymentMethod: payMethod,
                        transactionReference: txRef,
                      });
                      onRefresh();
                      onToast('₹49 payment submitted for Super Admin verification');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Payment submission failed');
                    }
                  }}
                >
                  Submit ₹49
                </Button>
              </div>
            </Card>
          ) : null}
        </section>
      ) : null}

      {/* Switch Demo Account (Development Only — Hidden in Production & Live OAuth) */}
      {import.meta.env.DEV && !isSupabaseConfigured && (
        <Card className="p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-[#F5F5F5]">
            Switch Demo Account (Development Only)
          </h2>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {userList.map((u) => {
              const active = u.id === activeUser.id;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => onSwitchUser(u.id)}
                  className={`rounded-xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'border-[#D4AF37] bg-[#D4AF37]/12 text-[#F5F5F5]'
                      : 'border-white/[0.08] bg-[#0B0B0D] text-[#9CA3AF] hover:text-[#F5F5F5]'
                  }`}
                >
                  <p className="font-semibold text-[#F5F5F5]">{u.displayName}</p>
                  <p className="mt-0.5 text-[11px] capitalize">
                    {u.role === 'casual_seller'
                      ? 'One-Time Seller'
                      : u.role === 'business_seller'
                        ? 'Retail Seller'
                        : u.role.replace('_', ' ')}
                  </p>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* In-Website Notification Centre */}
      <Card className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#D4AF37]" />
            <h2 className="font-display text-sm font-semibold text-[#F5F5F5]">
              In-Website Notification Centre ({notifications.length})
            </h2>
          </div>
          <span className="text-[11px] text-[#9CA3AF]">Live while website is open</span>
        </div>
        <p className="text-[11px] text-[#9CA3AF]">
          In-website notifications (7-minute pickup reminders, 8-minute expiry alerts, and order updates) appear while the website is open.
        </p>
        {notifications.length === 0 ? (
          <p className="text-xs text-[#9CA3AF]">No notifications yet.</p>
        ) : (
          <div className="space-y-2 max-h-56 overflow-y-auto">
            {notifications.slice(0, 8).map((n) => (
              <div
                key={n.id}
                className="rounded-xl border border-white/[0.06] bg-[#0B0B0D] px-3.5 py-2.5 text-xs"
              >
                <p className="font-semibold text-[#F5F5F5]">{n.title}</p>
                <p className="mt-0.5 text-[#9CA3AF]">{n.body}</p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
