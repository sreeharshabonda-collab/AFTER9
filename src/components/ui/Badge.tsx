import React from 'react';

type BadgeVariant = 'gold' | 'success' | 'neutral' | 'warning' | 'danger';

interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
  dot?: boolean;
}

const variantClasses: Record<BadgeVariant, string> = {
  gold: 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/30',
  success: 'bg-[#22C55E]/15 text-[#22C55E] border-[#22C55E]/30',
  neutral: 'bg-[#F5F5F5]/8 text-[#F5F5F5]/80 border-[#F5F5F5]/12',
  warning: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  danger: 'bg-red-500/15 text-red-400 border-red-500/30',
};

const dotColors: Record<BadgeVariant, string> = {
  gold: 'bg-[#D4AF37]',
  success: 'bg-[#22C55E]',
  neutral: 'bg-[#F5F5F5]/60',
  warning: 'bg-amber-400',
  danger: 'bg-red-400',
};

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  className = '',
  dot = false,
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide ${variantClasses[variant]} ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full ${dotColors[variant]}`} aria-hidden="true" />}
      {children}
    </span>
  );
};
