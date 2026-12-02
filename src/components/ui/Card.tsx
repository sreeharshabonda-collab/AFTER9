import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({
  children,
  className = '',
  interactive = false,
  onClick,
}) => {
  return (
    <div
      onClick={onClick}
      className={`rounded-2xl bg-[#19191F] border border-white/[0.07] ${
        interactive
          ? 'transition-all duration-200 hover:border-[#D4AF37]/35 hover:bg-[#1E1E26] cursor-pointer'
          : ''
      } ${className}`}
    >
      {children}
    </div>
  );
};
