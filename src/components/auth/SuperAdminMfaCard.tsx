import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import {
  MfaStatusSummary,
  enrollSupabaseTotpMfa,
  getSupabaseMfaStatus,
  isSupabaseConfigured,
  verifySupabaseTotpMfa,
} from '../../lib/supabase';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface SuperAdminMfaCardProps {
  onToast: (msg: string) => void;
  onVerified?: () => void;
}

export const SuperAdminMfaCard: React.FC<SuperAdminMfaCardProps> = ({
  onToast,
  onVerified,
}) => {
  const [mfaStatus, setMfaStatus] = useState<MfaStatusSummary | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [enrollData, setEnrollData] = useState<{
    factorId: string;
    qrCode: string;
    secret: string;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);

  const refreshMfa = async () => {
    if (!isSupabaseConfigured) {
      setLoadingStatus(false);
      return;
    }
    setLoadingStatus(true);
    const status = await getSupabaseMfaStatus();
    setMfaStatus(status);
    setLoadingStatus(false);
  };

  useEffect(() => {
    void refreshMfa();
  }, []);

  if (!isSupabaseConfigured) return null;

  const isEnrolled = Boolean(mfaStatus?.verifiedTotpFactorId);
  const isAal2 = mfaStatus?.currentLevel === 'aal2';

  return (
    <Card className="p-5 space-y-4 border-[#D4AF37]/40 bg-[#19191F]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#D4AF37]/15 text-[#D4AF37]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-[#F5F5F5]">
              Security Settings — Super Admin MFA
            </h2>
            <p className="text-xs text-[#9CA3AF]">
              Authenticator TOTP required for <code className="text-[#D4AF37]">aal2</code> admin
              database access.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={isEnrolled ? 'success' : 'warning'}>
            {loadingStatus
              ? 'Checking MFA...'
              : isEnrolled
                ? 'Enrollment: Enrolled'
                : 'Enrollment: Not Enrolled'}
          </Badge>
          <Badge variant={isAal2 ? 'success' : 'warning'} dot>
            {isAal2 ? 'MFA Verified (aal2)' : 'Session: aal1'}
          </Badge>
        </div>
      </div>

      {!loadingStatus && !isEnrolled && !enrollData && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0B0B0D] p-3.5">
          <p className="text-xs text-[#9CA3AF]">
            Protect your Super Admin account by enrolling Google Authenticator or Authy.
          </p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={mfaBusy}
            onClick={async () => {
              setMfaBusy(true);
              setMfaError(null);
              const res = await enrollSupabaseTotpMfa();
              setMfaBusy(false);
              if (res.error || !res.factorId || !res.qrCode || !res.secret) {
                setMfaError(res.error || 'Could not start MFA enrollment');
              } else {
                setEnrollData({
                  factorId: res.factorId,
                  qrCode: res.qrCode,
                  secret: res.secret,
                });
              }
            }}
          >
            <KeyRound className="h-3.5 w-3.5" />
            {mfaBusy ? 'Starting...' : 'Enable MFA'}
          </Button>
        </div>
      )}

      {enrollData && (
        <div className="space-y-3 rounded-xl border border-[#D4AF37]/30 bg-[#0B0B0D] p-4">
          <p className="text-xs font-medium text-[#F5F5F5]">
            1. Scan this QR code with your Authenticator app (or copy the manual key):
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <img
              src={enrollData.qrCode}
              alt="Super Admin MFA QR Code"
              className="h-36 w-36 rounded-lg bg-white p-2"
            />
            <div className="space-y-1 text-xs">
              <p className="text-[#9CA3AF]">Manual Setup Key:</p>
              <code className="block rounded bg-[#19191F] px-2.5 py-1.5 font-mono text-[#D4AF37] select-all">
                {enrollData.secret}
              </code>
            </div>
          </div>
          <p className="text-xs font-medium text-[#F5F5F5]">
            2. Enter the 6-digit verification code to activate MFA:
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setMfaBusy(true);
              setMfaError(null);
              const { error } = await verifySupabaseTotpMfa(enrollData.factorId, mfaCode);
              setMfaBusy(false);
              if (error) {
                setMfaError(error);
              } else {
                setEnrollData(null);
                setMfaCode('');
                await refreshMfa();
                onToast('Super Admin MFA Verified (aal2)!');
                onVerified?.();
              }
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              required
              inputMode="numeric"
              maxLength={6}
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
              placeholder="6-digit code"
              aria-label="Six-digit MFA verification code"
              className="h-9 w-36 rounded-xl border border-white/10 bg-[#19191F] px-3 font-mono text-sm text-[#F5F5F5]"
            />
            <Button type="submit" variant="primary" size="sm" disabled={mfaBusy}>
              {mfaBusy ? 'Verifying...' : 'Verify & Activate MFA'}
            </Button>
          </form>
        </div>
      )}

      {isEnrolled && !isAal2 && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!mfaStatus?.verifiedTotpFactorId) return;
            setMfaBusy(true);
            setMfaError(null);
            const { error } = await verifySupabaseTotpMfa(
              mfaStatus.verifiedTotpFactorId,
              mfaCode
            );
            setMfaBusy(false);
            if (error) {
              setMfaError(error);
            } else {
              setMfaCode('');
              await refreshMfa();
              onToast('Admin session elevated to MFA Verified (aal2)');
              onVerified?.();
            }
          }}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#0B0B0D] p-3.5"
        >
          <input
            required
            inputMode="numeric"
            maxLength={6}
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
            placeholder="6-digit TOTP code"
            aria-label="Six-digit MFA verification code"
            className="h-9 w-40 rounded-xl border border-white/10 bg-[#19191F] px-3 font-mono text-sm text-[#F5F5F5]"
          />
          <Button type="submit" variant="primary" size="sm" disabled={mfaBusy}>
            {mfaBusy ? 'Verifying...' : 'Verify MFA (aal2)'}
          </Button>
        </form>
      )}

      {mfaError ? <p className="text-xs text-red-400">{mfaError}</p> : null}
      {mfaStatus?.error ? <p className="text-xs text-red-400">{mfaStatus.error}</p> : null}
    </Card>
  );
};
