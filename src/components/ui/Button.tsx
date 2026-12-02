import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'success' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
}

const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-[#D4AF37] text-[#0B0B0D] font-semibold hover:bg-[#E5C76B] active:scale-[0.99] shadow-[0_6px_20px_rgba(212,175,55,0.22)]',
  secondary:
    'bg-[#19191F] text-[#F5F5F5] border border-white/12 hover:border-[#D4AF37]/50 hover:bg-[#22222A]',
  ghost: 'bg-transparent text-[#F5F5F5]/80 hover:text-[#F5F5F5] hover:bg-white/6',
  success:
    'bg-[#22C55E] text-[#0B0B0D] font-semibold hover:bg-[#22C55E]/90 shadow-[0_6px_20px_rgba(34,197,94,0.22)]',
  danger: 'bg-red-500/15 text-red-400 border border-red-500/30 hover:bg-red-500/25',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg',
  md: 'h-10 px-4 text-sm rounded-xl',
  lg: 'h-12 px-5 text-sm rounded-xl',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  loading = false,
  disabled,
  className = '',
  children,
  ...props
}) => {
  return (
    <button
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${variantStyles[variant]} ${sizeStyles[size]} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      {loading ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {children}
    </button>
  );
};
