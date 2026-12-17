import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileText,
  Search,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  adminAssignStoreOwnerInSupabase,
  adminCreateCategoryInSupabase,
  adminCreateStoreInSupabase,
  adminReactivateSellerInSupabase,
  adminRemoveSellerInSupabase,
  adminReviewSellerApplicationInSupabase,
  adminSetEmergencyClosureInSupabase,
  adminSetStoreCategoryInSupabase,
  adminSetUserSuspensionInSupabase,
  adminToggleCategoryInSupabase,
  adminVerifyActivationPaymentInSupabase,
  isSupabaseConfigured,
} from '../lib/supabase';
import { SuperAdminMfaCard } from '../components/auth/SuperAdminMfaCard';
import { formatInr } from '../data/mockData';
import { MarketplaceEngine } from '../services/marketplaceEngine';
import { AdminDashboardTab, ApprovalCategory, ApprovalRequest, UserProfile } from '../types/marketplace';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

interface AdminDashboardProps {
  engine: MarketplaceEngine;
  admin: UserProfile;
  onRefresh: () => void;
  onToast: (msg: string) => void;
}

const ADMIN_TABS: { id: AdminDashboardTab; label: string }[] = [
  { id: 'overview', label: 'Platform Overview' },
  { id: 'approvals', label: 'Approval Centre' },
  { id: 'users', label: 'All Users' },
  { id: 'seller_management', label: 'Seller Management' },
  { id: 'stores_products', label: 'Stores & Categories' },
  { id: 'categories', label: 'Categories' },
  { id: 'leaderboards', label: 'AFTER9 Champions' },
  { id: 'activation_fees', label: '₹49 Retail Fees' },
  { id: 'onetime_fees', label: 'Resale Fee Ledger (Free)' },
  { id: 'platform_finance', label: 'Platform Finance' },
  { id: 'casual_moderation', label: 'Resale Listings' },
  { id: 'complaints', label: 'Complaints' },
  { id: 'audit_logs', label: 'Audit Logs' },
  { id: 'settings', label: 'Security & Emergency' },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  engine,
  admin,
  onRefresh,
  onToast,
}) => {
  const [activeTab, setActiveTab] = useState<AdminDashboardTab>('approvals');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | ApprovalCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [reasonByReq, setReasonByReq] = useState<Record<string, string>>({});
  const [exemptReason, setExemptReason] = useState<Record<string, string>>({});
  const [emergReason, setEmergReason] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreOwnerId, setNewStoreOwnerId] = useState('');
  const [newStoreRoom, setNewStoreRoom] = useState('');
  const [confirmRemoveStoreId, setConfirmRemoveStoreId] = useState<string | null>(null);
  const [removeSellerReason, setRemoveSellerReason] = useState('');
  const [assignOwnerByStore, setAssignOwnerByStore] = useState<Record<string, string>>({});

  const state = engine.getState();
  const stats = engine.getSuperAdminStats(admin.id);
  const platformFinance = engine.getPlatformFinancialSummary(admin.id);

  const filteredRequests = useMemo(() => {
    return state.approvalRequests.filter((r) => {
      if (catFilter !== 'all' && r.category !== catFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          r.title.toLowerCase().includes(q) ||
          r.summary.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state.approvalRequests, catFilter, statusFilter, search]);

  const handleApprovalAction = async (
    req: ApprovalRequest,
    decision: 'approved' | 'rejected' | 'changes_requested'
  ) => {
    const reason = reasonByReq[req.id]?.trim();
    try {
      if (req.category === 'customer_registration') {
        engine.reviewCustomerRegistration({
          adminId: admin.id,
          registrationId: req.targetId,
          decision,
          reason,
        });
      } else if (
        req.category === 'business_seller_application' ||
        req.category === 'casual_seller_application'
      ) {
        if (isSupabaseConfigured && (decision === 'approved' || decision === 'rejected')) {
          const { error } = await adminReviewSellerApplicationInSupabase({
            applicationId: req.targetId,
            decision,
          });
          if (error) {
            onToast(`Approval failed: ${error}`);
            return;
          }
        }
        engine.reviewSellerApplication({
          adminId: admin.id,
          applicationId: req.targetId,
          decision,
          reason,
        });
      } else if (req.category === 'activation_fee_verification') {
        if (decision === 'approved') {
          if (isSupabaseConfigured) {
            const defaultCatIds = state.categories.filter((c) => c.isEnabled).slice(0, 1).map((c) => c.id);
            const { error } = await adminVerifyActivationPaymentInSupabase(req.targetId, defaultCatIds);
            if (error) {
              onToast(`Activation failed: ${error}`);
              return;
            }
          }
          engine.verifyActivationPayment({
            adminId: admin.id,
            activationRecordId: req.targetId,
          });
        }
      } else if (req.category === 'new_product_request') {
        engine.reviewProductOrRevision({
          adminId: admin.id,
          targetType: 'product',
          targetId: req.targetId,
          decision,
          reason,
        });
      } else if (
        req.category === 'price_change' ||
        req.category === 'product_modification'
      ) {
        engine.reviewProductOrRevision({
          adminId: admin.id,
          targetType: 'revision',
          targetId: req.targetId,
          decision,
          reason,
        });
      } else if (req.category === 'resale_listing') {
        engine.reviewCasualListing({
          adminId: admin.id,
          listingId: req.targetId,
          decision,
          reason,
        });
      }
      onRefresh();
      onToast(`Request ${decision.replace('_', ' ')}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const pendingCount = state.approvalRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Clearly visible Security Settings — Super Admin MFA */}
      <SuperAdminMfaCard onToast={onToast} onVerified={onRefresh} />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D4AF37]/30 bg-[#19191F] p-4 sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#D4AF37]" />
            <h1 className="font-display text-xl font-bold text-[#F5F5F5]">
              Super Admin Governance
            </h1>
            {state.emergencyClosed ? (
              <Badge variant="danger" dot>
                Emergency Closed
              </Badge>
            ) : (
              <Badge variant="success" dot>
                Marketplace Active
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[#9CA3AF]">
            Centralized Approval Centre • ₹49 Activation Verification • Audit Controls
          </p>
        </div>
        <Badge variant="gold">{pendingCount} Pending</Badge>
      </div>

      {/* Scrollable Admin Tabs */}
      <nav aria-label="Super admin modules" className="flex gap-1.5 overflow-x-auto pb-1">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-medium cursor-pointer ${
              activeTab === t.id
                ? 'bg-[#D4AF37] text-[#0B0B0D] font-semibold'
                : 'bg-[#19191F] text-[#9CA3AF] border border-white/[0.07]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* 1. PLATFORM OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Registered Students</p>
            <p className="mt-1 font-mono text-lg font-bold">{stats.totalRegisteredStudents}</p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Approved Customers</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#22C55E]">
              {stats.approvedCustomers}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Pending Customer Approvals</p>
            <p className="mt-1 font-mono text-lg font-bold text-amber-300">
              {stats.pendingCustomerApprovals}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Approved Sellers</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#D4AF37]">
              {stats.approvedSellers}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Pending Activation Fees</p>
            <p className="mt-1 font-mono text-lg font-bold text-amber-300">
              {stats.pendingActivationFees}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">₹49 Activation Receipts</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#22C55E]">
              {formatInr(stats.totalCollectedActivationFeesPaise)} ({stats.verifiedActivationReceipts})
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Seller Product Sales Vol</p>
            <p className="mt-1 font-mono text-lg font-bold text-[#F5F5F5]">
              {formatInr(stats.marketplaceSalesVolumePaise)}
            </p>
          </Card>
          <Card className="p-3.5">
            <p className="text-[11px] text-[#9CA3AF]">Active Stores / Products</p>
            <p className="mt-1 font-mono text-lg font-bold">
              {stats.activeStores} / {stats.approvedProducts}
            </p>
          </Card>
        </div>
      )}

      {/* 2. CENTRALIZED APPROVAL CENTRE */}
      {activeTab === 'approvals' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search approval requests..."
                className="h-10 w-full rounded-xl border border-white/10 bg-[#19191F] pl-9 pr-3 text-xs text-[#F5F5F5]"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value as 'all' | ApprovalCategory)}
              className="h-10 rounded-xl border border-white/10 bg-[#19191F] px-3 text-xs text-[#F5F5F5]"
            >
              <option value="all">All Categories</option>
              <option value="customer_registration">Customer Registrations</option>
              <option value="business_seller_application">Business Seller Apps</option>
              <option value="casual_seller_application">Casual Seller Apps</option>
              <option value="activation_fee_verification">₹49 Activation Fees</option>
              <option value="new_product_request">New Products</option>
              <option value="price_change">Price Changes</option>
              <option value="product_modification">Product Modifications</option>
              <option value="resale_listing">Resale Listings</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'pending' | 'approved' | 'rejected')
              }
              className="h-10 rounded-xl border border-white/10 bg-[#19191F] px-3 text-xs text-[#F5F5F5]"
            >
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All Statuses</option>
            </select>
          </div>

          {filteredRequests.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[#9CA3AF]">
              No requests match your current filter.
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((req) => (
                <Card key={req.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant="neutral">{req.category.replace(/_/g, ' ')}</Badge>
                        <Badge
                          variant={
                            req.status === 'approved'
                              ? 'success'
                              : req.status === 'rejected'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {req.status}
                        </Badge>
                      </div>
                      <h3 className="mt-1.5 font-display text-sm font-bold text-[#F5F5F5]">
                        {req.title}
                      </h3>
                      <p className="text-xs text-[#9CA3AF]">{req.summary}</p>
                    </div>
                    <span className="text-[11px] text-[#9CA3AF]">
                      {new Date(req.createdAtMs).toLocaleString()}
                    </span>
                  </div>

                  {req.status === 'pending' ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center border-t border-white/[0.06] pt-3">
                      <input
                        value={reasonByReq[req.id] ?? ''}
                        onChange={(e) =>
                          setReasonByReq((p) => ({ ...p, [req.id]: e.target.value }))
                        }
                        placeholder="Decision reason / correction notes"
                        className="h-9 flex-1 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
                      />
                      <div className="flex gap-1.5">
                        <Button
                          variant="success"
                          size="sm"
                          onClick={() => handleApprovalAction(req, 'approved')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleApprovalAction(req, 'changes_requested')}
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          Request Changes
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => handleApprovalAction(req, 'rejected')}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. ₹49 ACTIVATION FEE MANAGEMENT */}
      {activeTab === 'activation_fees' && (
        <div className="space-y-4">
          <Card className="p-4 text-xs text-[#9CA3AF]">
            Separate Platform Activation Fee Ledger: Total collected{' '}
            <strong className="font-mono text-[#22C55E]">
              {formatInr(stats.totalCollectedActivationFeesPaise)}
            </strong>{' '}
            • Never mixed with seller product sales and not auto-distributed between founders.
          </Card>

          <div className="space-y-3">
            {state.sellerActivationRecords.map((rec) => (
              <Card key={rec.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-display text-sm font-bold text-[#F5F5F5]">
                      {state.users[rec.applicantId]?.displayName ?? rec.applicantId} (
                      {rec.sellerType.replace('_', ' ')})
                    </p>
                    <p className="text-xs text-[#9CA3AF]">
                      Fee: {formatInr(rec.activationFeePaise)} • App: {rec.applicationStatus} •
                      Status: <strong className="text-[#D4AF37]">{rec.activationStatus}</strong>
                      {rec.receiptReference ? ` • Receipt: ${rec.receiptReference}` : ''}
                    </p>
                  </div>
                  <Badge
                    variant={
                      rec.activationStatus === 'activated' || rec.activationStatus === 'exempt'
                        ? 'success'
                        : 'warning'
                    }
                  >
                    {rec.activationStatus}
                  </Badge>
                </div>

                {rec.activationStatus === 'pending_verification' ||
                rec.activationStatus === 'pending_payment' ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-2.5">
                    {rec.activationStatus === 'pending_verification' ? (
                      <Button
                        variant="success"
                        size="sm"
                        onClick={async () => {
                          if (isSupabaseConfigured) {
                            const defaultCatIds = state.categories.filter((c) => c.isEnabled).slice(0, 1).map((c) => c.id);
                            const { error } = await adminVerifyActivationPaymentInSupabase(rec.id, defaultCatIds);
                            if (error) {
                              onToast(`Activation failed: ${error}`);
                              return;
                            }
                          }
                          engine.verifyActivationPayment({
                            adminId: admin.id,
                            activationRecordId: rec.id,
                          });
                          onRefresh();
                          onToast('₹49 activation verified & seller activated');
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Verify ₹49 &amp; Activate
                      </Button>
                    ) : null}
                    <input
                      value={exemptReason[rec.id] ?? ''}
                      onChange={(e) =>
                        setExemptReason((p) => ({ ...p, [rec.id]: e.target.value }))
                      }
                      placeholder="Exemption reason"
                      className="h-8 flex-1 rounded-lg border border-white/10 bg-[#0B0B0D] px-2.5 text-xs text-[#F5F5F5]"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        engine.grantActivationFeeExemption({
                          adminId: admin.id,
                          activationRecordId: rec.id,
                          reason: exemptReason[rec.id] || 'Admin-authorized exemption',
                        });
                        onRefresh();
                        onToast('Fee exemption granted');
                      }}
                    >
                      Grant Exemption
                    </Button>
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* 4. ONE-TIME RESALE FEE LEDGER (FREE POLICY) */}
      {activeTab === 'onetime_fees' && (
        <div className="space-y-3">
          <Card className="p-4 text-xs text-[#9CA3AF]">
            One-Time Resale Policy: ₹0 platform fee on all completed one-time resale handovers.
          </Card>
          {state.oneTimeFeeRecords.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[#9CA3AF]">
              No one-time seller fee records yet.
            </Card>
          ) : (
            state.oneTimeFeeRecords.map((f) => (
              <Card key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-display text-sm font-bold text-[#F5F5F5]">
                    {f.id} • Tx {f.transactionId} • Sale: {formatInr(f.finalSellingPricePaise)}
                  </p>
                  <p className="text-xs text-[#9CA3AF]">
                    Seller: {state.users[f.sellerId]?.displayName ?? f.sellerId} • Fee:{' '}
                    <strong className="text-[#D4AF37]">{formatInr(f.feePaise)}</strong> • Status:{' '}
                    {f.paymentStatus}
                  </p>
                </div>
                <div className="flex gap-2">
                  {f.feePaise > 0 &&
                  (f.paymentStatus === 'pending_verification' ||
                    f.paymentStatus === 'pending_payment') ? (
                    <>
                      <Button
                        variant="success"
                        size="sm"
                        onClick={() => {
                          engine.verifyOneTimeFeePayment(admin.id, f.id);
                          onRefresh();
                          onToast('₹19 fee verified');
                        }}
                      >
                        Verify ₹19
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          engine.grantOneTimeFeeExemption(admin.id, f.id, 'Admin exemption');
                          onRefresh();
                          onToast('Fee exempted');
                        }}
                      >
                        Exempt
                      </Button>
                    </>
                  ) : (
                    <Badge variant="success">{f.paymentStatus}</Badge>
                  )}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* 5. SEPARATE PLATFORM FINANCIAL MANAGEMENT */}
      {activeTab === 'platform_finance' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-[11px] text-[#9CA3AF]">Retail ₹49 Activation Collected</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#22C55E]">
                {formatInr(platformFinance.retailActivationCollectedPaise)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] text-[#9CA3AF]">Resale Fees Collected (Free Policy)</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#D4AF37]">
                {formatInr(platformFinance.oneTimeFeesCollectedPaise)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] text-[#9CA3AF]">Pending Resale Fees</p>
              <p className="mt-1 font-mono text-lg font-bold text-amber-300">
                {formatInr(platformFinance.oneTimeFeesPendingPaise)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] text-[#9CA3AF]">Platform Operating Expenses</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#F5F5F5]">
                {formatInr(platformFinance.totalPlatformExpensesPaise)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] text-[#9CA3AF]">Net Platform Income</p>
              <p className="mt-1 font-mono text-lg font-bold text-[#22C55E]">
                {formatInr(platformFinance.netPlatformIncomePaise)}
              </p>
            </Card>
          </div>
          <Card className="p-4 text-xs text-[#9CA3AF]">
            Platform fee income is strictly separated from individual retail sellers&apos; product
            sales and is not automatically distributed between founders.
          </Card>
        </div>
      )}

      {/* 6. CASUAL RESALE MODERATION */}
      {activeTab === 'casual_moderation' && (
        <div className="space-y-3">
          {state.casualResaleListings.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[#9CA3AF]">
              No casual resale listings submitted yet.
            </Card>
          ) : (
            state.casualResaleListings.map((l) => (
              <Card key={l.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-display text-sm font-bold text-[#F5F5F5]">{l.title}</p>
                  <p className="text-xs text-[#9CA3AF]">
                    {l.sellerName} • {formatInr(l.pricePaise)} • {l.condition} • Defects:{' '}
                    {l.defectDisclosure}
                  </p>
                </div>
                <Badge variant={l.approvalStatus === 'approved' ? 'success' : 'warning'}>
                  {l.approvalStatus}
                </Badge>
              </Card>
            ))
          )}
        </div>
      )}

      {/* 5. COMPLAINTS */}
      {activeTab === 'complaints' && (
        <div className="space-y-3">
          {state.complaints.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[#9CA3AF]">No open complaints.</Card>
          ) : (
            state.complaints.map((c) => (
              <Card key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-semibold text-[#F5F5F5]">{c.reason}</p>
                  <p className="text-xs text-[#9CA3AF]">
                    {c.targetType}: {c.targetId} • Status: {c.status}
                  </p>
                </div>
                {c.status === 'open' ? (
                  <Button
                    variant="success"
                    size="sm"
                    onClick={() => {
                      engine.resolveComplaint(admin.id, c.id, 'resolved', 'Resolved by admin');
                      onRefresh();
                    }}
                  >
                    Resolve
                  </Button>
                ) : null}
              </Card>
            ))
          )}
        </div>
      )}

      {/* ALL USERS */}
      {activeTab === 'users' && (
        <div className="space-y-3">
          {Object.values(state.users)
            .filter((u) => !isSupabaseConfigured || (!u.campusEmail.endsWith('@ak.local') && !u.id.startsWith('user-')))
            .map((u) => (
            <Card key={u.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-[#F5F5F5]">{u.displayName}</p>
                  <Badge variant={u.isSuspended ? 'danger' : 'gold'}>{u.role}</Badge>
                  {u.isSuspended && <Badge variant="danger">Suspended</Badge>}
                </div>
                <p className="text-xs text-[#9CA3AF]">
                  {u.campusEmail} • {u.hostelBlock || 'Campus'}
                </p>
              </div>
              {u.role !== 'super_admin' && (
                <div className="flex flex-wrap gap-2">
                  {u.role === 'business_seller' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        engine.revokeSellerPermissions(admin.id, u.id, 'Revoked by Super Admin');
                        onRefresh();
                        onToast(`Seller permissions revoked for ${u.displayName}`);
                      }}
                    >
                      Revoke Seller
                    </Button>
                  )}
                  <Button
                    variant={u.isSuspended ? 'success' : 'danger'}
                    size="sm"
                    onClick={async () => {
                      if (u.isSuspended) {
                        if (isSupabaseConfigured) {
                          const { error } = await adminSetUserSuspensionInSupabase({
                            userId: u.id,
                            suspended: false,
                          });
                          if (error) {
                            onToast(`Reactivate failed: ${error}`);
                            return;
                          }
                        }
                        engine.reactivateUser(admin.id, u.id);
                        onToast(`Reactivated ${u.displayName}`);
                      } else {
                        if (isSupabaseConfigured) {
                          const { error } = await adminSetUserSuspensionInSupabase({
                            userId: u.id,
                            suspended: true,
                            reason: 'Suspended by Super Admin',
                          });
                          if (error) {
                            onToast(`Suspend failed: ${error}`);
                            return;
                          }
                        }
                        engine.suspendUser(admin.id, u.id, 'Suspended by Super Admin');
                        onToast(`Suspended ${u.displayName}`);
                      }
                      onRefresh();
                    }}
                  >
                    {u.isSuspended ? 'Reactivate' : 'Suspend'}
                  </Button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      {/* SELLER MANAGEMENT (Founders, Retail & Manual Sellers) */}
      {activeTab === 'seller_management' && (
        <div className="space-y-4">
          <Card className="p-4 text-xs text-[#9CA3AF]">
            Manage all founders, retail sellers, and manually assigned store owners. Removing a seller
            converts them back to a <strong className="text-[#F5F5F5]">student_buyer</strong>, revokes
            Seller Portal access, deactivates their store, unpublishes active listings, and cancels
            pending reserved orders while preserving all historical orders, inventory, and financial
            records.
          </Card>

          {state.stores.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[#9CA3AF]">
              No seller stores registered yet.
            </Card>
          ) : (
            <div className="space-y-3">
              {state.stores.map((s) => {
                const owner = state.users[s.ownerId];
                const actRec = state.sellerActivationRecords.find(
                  (r) => r.applicantId === s.ownerId
                );
                const storeProducts = state.products.filter((p) => p.storeId === s.id && !p.isArchived);
                const activeListingsCount = storeProducts.filter((p) => p.isActive).length;
                const pendingOrdersCount = state.sellerOrders.filter(
                  (o) => o.storeId === s.id && o.status === 'reserved'
                ).length;
                const isPrimaryAdmin =
                  owner?.role === 'super_admin' || s.ownerId === admin.id;
                const isRevoked = s.approvalStatus === 'revoked';
                const sellerTypeLabel =
                  s.sellerModel === 'founder'
                    ? 'Founder'
                    : actRec?.isExempt && actRec.exemptionReason?.includes('Manual')
                      ? 'Manual Store'
                      : 'Retail Seller';
                const activationLabel =
                  actRec?.activationStatus ?? (s.sellerModel === 'founder' ? 'founder' : 'unknown');
                const isConfirming = confirmRemoveStoreId === s.id;

                return (
                  <Card key={s.id} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-sm font-bold text-[#F5F5F5]">
                            {s.name}
                          </p>
                          <Badge variant={isRevoked ? 'danger' : 'success'}>
                            {isRevoked ? 'removed' : s.approvalStatus}
                          </Badge>
                          <Badge variant="gold">{sellerTypeLabel}</Badge>
                          {isPrimaryAdmin && <Badge variant="neutral">Primary Super Admin</Badge>}
                        </div>
                        <p className="text-xs text-[#9CA3AF]">
                          Seller:{' '}
                          <strong className="text-[#F5F5F5]">
                            {owner?.displayName ?? s.ownerId}
                          </strong>{' '}
                          ({owner?.campusEmail ?? s.ownerId}) • Room: {s.roomNumber}
                        </p>
                        <p className="text-xs text-[#9CA3AF]">
                          Activation: <strong className="text-[#D4AF37]">{activationLabel}</strong>{' '}
                          • Active listings:{' '}
                          <strong className="text-[#F5F5F5]">
                            {activeListingsCount} / {storeProducts.length}
                          </strong>
                          {pendingOrdersCount > 0
                            ? ` • Pending reserved orders: ${pendingOrdersCount}`
                            : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {isRevoked ? (
                          <Button
                            variant="success"
                            size="sm"
                            onClick={async () => {
                              try {
                                if (isSupabaseConfigured) {
                                  const { error } = await adminReactivateSellerInSupabase(
                                    s.id,
                                    'Reactivated via Seller Management'
                                  );
                                  if (error) {
                                    onToast(`Reactivation failed: ${error}`);
                                    return;
                                  }
                                }
                                engine.adminReactivateSeller(
                                  admin.id,
                                  s.id,
                                  'Reactivated via Seller Management'
                                );
                                onRefresh();
                                onToast(`Reactivated seller ${owner?.displayName ?? s.name}`);
                              } catch (err) {
                                onToast(err instanceof Error ? err.message : 'Reactivation failed');
                              }
                            }}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Reactivate Seller
                          </Button>
                        ) : !isPrimaryAdmin ? (
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => {
                              setConfirmRemoveStoreId(isConfirming ? null : s.id);
                              setRemoveSellerReason('');
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Remove Seller
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="space-y-2.5 rounded-xl border border-red-500/30 bg-red-950/20 p-3">
                        <p className="text-xs font-semibold text-red-500">
                          Confirm Seller Removal for {s.name} ({owner?.displayName ?? s.ownerId})
                        </p>
                        <p className="text-[11px] text-[#9CA3AF]">
                          This will convert the user to a normal student_buyer, revoke Seller Portal
                          access, deactivate the store, unpublish {activeListingsCount} active
                          listing(s), and cancel {pendingOrdersCount} pending order(s). Historical
                          orders, inventory, and financial records are preserved.
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <input
                            value={removeSellerReason}
                            onChange={(e) => setRemoveSellerReason(e.target.value)}
                            placeholder="Removal reason (optional)"
                            className="h-8 flex-1 rounded-lg border border-white/10 bg-[#0B0B0D] px-2.5 text-xs text-[#F5F5F5]"
                          />
                          <div className="flex gap-2">
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={async () => {
                                try {
                                  const reason =
                                    removeSellerReason.trim() || 'Removed by Super Admin';
                                  if (isSupabaseConfigured) {
                                    const { error } = await adminRemoveSellerInSupabase(
                                      s.id,
                                      reason
                                    );
                                    if (error) {
                                      onToast(`Remove seller failed: ${error}`);
                                      return;
                                    }
                                  }
                                  engine.adminRemoveSeller(admin.id, s.id, reason);
                                  setConfirmRemoveStoreId(null);
                                  setRemoveSellerReason('');
                                  onRefresh();
                                  onToast(
                                    `Removed ${owner?.displayName ?? s.name} as seller; converted to student_buyer`
                                  );
                                } catch (err) {
                                  onToast(
                                    err instanceof Error ? err.message : 'Remove seller failed'
                                  );
                                }
                              }}
                            >
                              Confirm Remove Seller
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setConfirmRemoveStoreId(null);
                                setRemoveSellerReason('');
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STORES & CATEGORY ASSIGNMENT */}
      {activeTab === 'stores_products' && (
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-bold text-[#F5F5F5] mb-3">Create New Retail Store</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const ownerId = newStoreOwnerId || Object.values(state.users)[0]?.id;
                  const categories = state.categories[0] ? [state.categories[0].id] : [];
                  if (isSupabaseConfigured && ownerId) {
                    const { error } = await adminCreateStoreInSupabase({
                      name: newStoreName,
                      ownerId,
                      pickupRoom: newStoreRoom || 'Campus Pickup',
                      categoryIds: categories,
                    });
                    if (error) {
                      onToast(`Store creation failed: ${error}`);
                      return;
                    }
                  }
                  engine.adminCreateStore({
                    adminId: admin.id,
                    name: newStoreName,
                    ownerId,
                    pickupLocationHint: newStoreRoom || 'Campus Pickup',
                    assignedCategories: categories,
                  });
                  setNewStoreName('');
                  setNewStoreRoom('');
                  onRefresh();
                  onToast('Store created & owner assigned');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Failed to create store');
                }
              }}
              className="grid gap-2 sm:grid-cols-4"
            >
              <input
                required
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                placeholder="Store Name"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
              <select
                value={newStoreOwnerId}
                onChange={(e) => setNewStoreOwnerId(e.target.value)}
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              >
                <option value="">Select Owner</option>
                {Object.values(state.users)
                  .filter((u) => u.role !== 'super_admin')
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName}
                    </option>
                  ))}
              </select>
              <input
                required
                value={newStoreRoom}
                onChange={(e) => setNewStoreRoom(e.target.value)}
                placeholder="Room / Pickup Zone"
                className="h-9 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
              <Button type="submit" variant="primary" size="sm">
                Create Store
              </Button>
            </form>
          </Card>

          {state.stores
            .filter((s) => s.approvalStatus !== 'revoked')
            .map((s) => (
            <Card key={s.id} className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[#F5F5F5]">{s.name}</p>
                  <p className="text-xs text-[#9CA3AF]">
                    Owner: {state.users[s.ownerId]?.displayName || s.ownerId} (
                    {state.users[s.ownerId]?.campusEmail || 'unassigned'}) • {s.roomNumber}
                  </p>
                </div>
                <Badge variant="gold">{s.assignedCategories.length} categories</Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={assignOwnerByStore[s.id] ?? s.ownerId}
                  onChange={(e) =>
                    setAssignOwnerByStore((p) => ({ ...p, [s.id]: e.target.value }))
                  }
                  className="h-8 flex-1 min-w-[220px] rounded-lg border border-white/10 bg-[#0B0B0D] px-2.5 text-xs text-[#F5F5F5]"
                >
                  {Object.values(state.users).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.displayName} ({u.campusEmail}) — {u.role}
                    </option>
                  ))}
                </select>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const targetOwnerId = assignOwnerByStore[s.id] ?? s.ownerId;
                    if (!targetOwnerId || targetOwnerId === s.ownerId) {
                      onToast('Select a different user to assign ownership');
                      return;
                    }
                    try {
                      if (isSupabaseConfigured) {
                        const { error } = await adminAssignStoreOwnerInSupabase({
                          storeId: s.id,
                          ownerId: targetOwnerId,
                        });
                        if (error) {
                          onToast(`Owner assignment failed: ${error}`);
                          return;
                        }
                      }
                      engine.adminAssignStoreOwner(admin.id, s.id, targetOwnerId);
                      onRefresh();
                      const assignedUser = state.users[targetOwnerId];
                      onToast(
                        `Assigned ${s.name} to ${assignedUser?.displayName ?? targetOwnerId}`
                      );
                    } catch (err) {
                      onToast(err instanceof Error ? err.message : 'Owner assignment failed');
                    }
                  }}
                >
                  Assign Owner
                </Button>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {state.categories.map((c) => {
                  const assigned = s.assignedCategories.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={async () => {
                        if (isSupabaseConfigured) {
                          const { error } = await adminSetStoreCategoryInSupabase({
                            storeId: s.id,
                            categoryId: c.id,
                            assigned: !assigned,
                          });
                          if (error) {
                            onToast(`Category update failed: ${error}`);
                            return;
                          }
                        }
                        if (assigned) engine.removeCategoryFromStore(admin.id, s.id, c.id);
                        else engine.assignCategoryToStore(admin.id, s.id, c.id);
                        onRefresh();
                        onToast(
                          assigned
                            ? `Removed ${c.name} from ${s.name}`
                            : `Assigned ${c.name} to ${s.name}`
                        );
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer border ${
                        assigned
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#D4AF37]'
                          : 'border-white/10 bg-[#0B0B0D] text-[#9CA3AF]'
                      }`}
                    >
                      {assigned ? '✓ ' : '+ '}
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* CATEGORIES */}
      {activeTab === 'categories' && (
        <div className="space-y-4">
          <Card className="p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  if (isSupabaseConfigured) {
                    const { categoryId, error } = await adminCreateCategoryInSupabase({
                      name: newCatName,
                    });
                    if (error || !categoryId) {
                      onToast(`Category creation failed: ${error || 'Unknown error'}`);
                      return;
                    }
                  }
                  engine.createCategory({ adminId: admin.id, name: newCatName });
                  setNewCatName('');
                  onRefresh();
                  onToast('Category created');
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Failed');
                }
              }}
              className="flex gap-2"
            >
              <input
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="New category name (e.g. Beverages)"
                className="h-9 flex-1 rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
              />
              <Button type="submit" variant="primary" size="sm">
                Add Category
              </Button>
            </form>
          </Card>
          <div className="grid gap-2 sm:grid-cols-2">
            {state.categories.map((c) => (
              <Card key={c.id} className="flex items-center justify-between p-3.5">
                <div>
                  <p className="text-sm font-semibold text-[#F5F5F5]">{c.name}</p>
                  <p className="text-xs text-[#9CA3AF]">id: {c.id}</p>
                </div>
                <Button
                  variant={c.isEnabled ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={async () => {
                    if (isSupabaseConfigured) {
                      const { error } = await adminToggleCategoryInSupabase({
                        categoryId: c.id,
                        isEnabled: !c.isEnabled,
                      });
                      if (error) {
                        onToast(`Category toggle failed: ${error}`);
                        return;
                      }
                    }
                    engine.toggleCategory(admin.id, c.id, !c.isEnabled);
                    onRefresh();
                  }}
                >
                  {c.isEnabled ? 'Disable' : 'Enable'}
                </Button>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* LEADERBOARD MODERATION */}
      {activeTab === 'leaderboards' && (
        <Card className="p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-[#F5F5F5]">
            AFTER9 Champions Leaderboard Controls
          </h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ['topBuyers', 'Top Buyers'],
                ['topRetailSellers', 'Top Retail Sellers'],
                ['topOneTimeSellers', 'Top One-Time Sellers'],
                ['popularProducts', 'Popular Products'],
              ] as const
            ).map(([key, label]) => {
              const enabled = state.leaderboardConfig.enabledCategories[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    engine.adminModerateLeaderboard({
                      adminId: admin.id,
                      config: { [key]: !enabled },
                    });
                    onRefresh();
                  }}
                  className={`flex items-center justify-between rounded-xl border p-3 text-xs font-medium cursor-pointer ${
                    enabled
                      ? 'border-[#D4AF37]/50 bg-[#D4AF37]/10 text-[#F5F5F5]'
                      : 'border-white/10 bg-[#0B0B0D] text-[#9CA3AF]'
                  }`}
                >
                  <span>{label}</span>
                  <Badge variant={enabled ? 'success' : 'neutral'}>
                    {enabled ? 'Enabled' : 'Hidden'}
                  </Badge>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* 6. AUDIT LOGS */}
      {activeTab === 'audit_logs' && (
        <Card className="p-4 space-y-2 max-h-96 overflow-y-auto">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F5F5F5]">
            <FileText className="h-4 w-4 text-[#D4AF37]" />
            Immutable Audit Log ({state.auditLogs.length})
          </div>
          {state.auditLogs.slice(0, 25).map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0B0B0D] px-3 py-2 text-xs"
            >
              <span className="font-mono text-[#D4AF37]">{a.action}</span>
              <span className="text-[#9CA3AF]">
                {a.targetTable}:{a.targetId}
              </span>
              <span className="text-[11px] text-[#9CA3AF]">
                {new Date(a.createdAtMs).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </Card>
      )}

      {/* 7. SECURITY, MFA & EMERGENCY CLOSURE */}
      {activeTab === 'settings' && (
        <div className="space-y-4">
          <SuperAdminMfaCard onToast={onToast} onVerified={onRefresh} />

          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <AlertOctagon className="h-5 w-5 text-red-400" />
              <h2 className="font-display text-base font-bold text-[#F5F5F5]">
                Emergency Marketplace Closure
              </h2>
            </div>
            <p className="text-xs text-[#9CA3AF]">
              Immediately blocks all new customer order confirmations across the campus while
              preserving existing records.
            </p>
            <input
              value={emergReason}
              onChange={(e) => setEmergReason(e.target.value)}
              placeholder="Reason for closure (optional)"
              className="h-10 w-full rounded-xl border border-white/10 bg-[#0B0B0D] px-3 text-xs text-[#F5F5F5]"
            />
            <Button
              variant={state.emergencyClosed ? 'success' : 'danger'}
              size="md"
              onClick={async () => {
                const nextClosed = !state.emergencyClosed;
                if (isSupabaseConfigured) {
                  const { error } = await adminSetEmergencyClosureInSupabase({
                    closed: nextClosed,
                    reason: emergReason,
                  });
                  if (error) {
                    onToast(`Emergency closure update failed: ${error}`);
                    return;
                  }
                }
                engine.toggleEmergencyClosure(admin.id, nextClosed, emergReason);
                onRefresh();
                onToast(
                  nextClosed
                    ? 'Emergency marketplace closure activated'
                    : 'Marketplace reopened'
                );
              }}
            >
              {state.emergencyClosed ? 'Reopen Marketplace' : 'Activate Emergency Closure'}
            </Button>
          </Card>
        </div>
      )}
    </div>
  );
};
