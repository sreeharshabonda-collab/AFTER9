import React, { useState } from 'react';
import { Lock, Moon, ShieldCheck, Sparkles, Sun } from 'lucide-react';
import { BRAND_CONFIG } from '../config/brand';
import { signInWithGoogle } from '../lib/supabase';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { BrandLogo } from '../components/ui/BrandLogo';

interface LoginPageProps {
  theme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  onDevBypass?: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ theme = 'light', onToggleTheme, onDevBypass }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPolicy, setShowPolicy] = useState<'privacy' | 'terms' | null>(null);

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    const { error: authErr } = await signInWithGoogle();
    if (authErr) {
      setError(authErr);
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#0B0B0D] px-4 py-12 text-[#F5F5F5]">
      {onToggleTheme && (
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Day Mode' : 'Switch to Night Mode'}
          aria-label={theme === 'dark' ? 'Switch to Day Mode' : 'Switch to Night Mode'}
          className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#141418] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] transition hover:border-[#D4AF37]/40 hover:text-[#D4AF37]"
        >
          {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-[#D4AF37]" /> : <Moon className="h-3.5 w-3.5 text-[#D4AF37]" />}
          <span>{theme === 'dark' ? 'Day Mode' : 'Night Mode'}</span>
        </button>
      )}
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="flex justify-center">
            <BrandLogo size={56} className="shadow-lg shadow-[#D4AF37]/20 rounded-full" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold tracking-tight">
            {BRAND_CONFIG.fullName}
          </h1>
          <p className="mt-1 text-xs font-medium text-[#D4AF37]">{BRAND_CONFIG.tagline}</p>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Campus Self-Pickup Marketplace • Zero Buyer Fees • 8-Minute Reservations
          </p>
        </div>

        <Card className="p-6 space-y-5 border-[#D4AF37]/25">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
              <Sparkles className="h-3 w-3" />
              Free Student Registration
            </div>
            <h2 className="font-display text-lg font-bold">Sign in to continue</h2>
            <p className="text-xs text-[#9CA3AF]">
              First-time sign-in automatically creates your free customer profile. No waiting for
              registration approval.
            </p>
          </div>

          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            disabled={loading}
            onClick={handleGoogleLogin}
          >
            {loading ? 'Redirecting to Google...' : 'Continue with Google'}
          </Button>

          {error ? (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              {error}
            </p>
          ) : null}

          {import.meta.env.DEV && onDevBypass ? (
            <button
              type="button"
              onClick={onDevBypass}
              className="w-full rounded-xl border border-white/10 py-2 text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              Development Preview Mode (Local Test Engine)
            </button>
          ) : null}

          <div className="flex items-center justify-center gap-2 pt-1 text-[11px] text-[#9CA3AF]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#D4AF37]" />
            <span>Protected by Supabase Auth • Minimal OAuth scopes only</span>
          </div>
        </Card>

        <div className="flex items-center justify-center gap-4 text-xs text-[#9CA3AF]">
          <button
            type="button"
            onClick={() => setShowPolicy(showPolicy === 'privacy' ? null : 'privacy')}
            className="hover:text-[#D4AF37] underline cursor-pointer"
          >
            Privacy Policy
          </button>
          <span>•</span>
          <button
            type="button"
            onClick={() => setShowPolicy(showPolicy === 'terms' ? null : 'terms')}
            className="hover:text-[#D4AF37] underline cursor-pointer"
          >
            Terms of Use
          </button>
        </div>

        {showPolicy && (
          <Card className="p-4 text-xs text-[#9CA3AF] space-y-1.5">
            <p className="flex items-center gap-1.5 font-semibold text-[#F5F5F5]">
              <Lock className="h-3.5 w-3.5 text-[#D4AF37]" />
              {showPolicy === 'privacy' ? 'Privacy Policy' : 'Campus Marketplace Terms'}
            </p>
            {showPolicy === 'privacy' ? (
              <p>
                AFTER9 requests only your Google name, email address, and profile avatar. We never
                request Gmail access or store passwords. Private pickup rooms and phone details are
                never exposed publicly.
              </p>
            ) : (
              <p>
                AFTER9 is a single-campus self-pickup website. Customers pay ₹0 platform fees. Real
                online payment gateways and public launch remain disabled until campus authorization
                is verified.
              </p>
            )}
          </Card>
        )}
      </div>
    </div>
  );
};
