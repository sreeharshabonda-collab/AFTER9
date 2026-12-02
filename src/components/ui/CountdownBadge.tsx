import React, { useEffect, useState } from 'react';
import { Clock, AlertTriangle } from 'lucide-react';

interface CountdownBadgeProps {
  reservedUntilMs: number;
  onExpire?: () => void;
  onSeventhMinuteReminder?: () => void;
}

export const CountdownBadge: React.FC<CountdownBadgeProps> = ({
  reservedUntilMs,
  onExpire,
  onSeventhMinuteReminder,
}) => {
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.floor((reservedUntilMs - Date.now()) / 1000))
  );
  const [reminded, setReminded] = useState(false);

  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, Math.floor((reservedUntilMs - Date.now()) / 1000));
      setSecondsLeft(remaining);

      if (remaining > 0 && remaining <= 60 && !reminded) {
        setReminded(true);
        onSeventhMinuteReminder?.();
      }
      if (remaining === 0) {
        onExpire?.();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [reservedUntilMs, reminded, onExpire, onSeventhMinuteReminder]);

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const isFinalMinute = secondsLeft > 0 && secondsLeft <= 60;

  if (secondsLeft === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 border border-red-500/30 px-2.5 py-1 text-xs font-mono font-semibold text-red-400">
        <AlertTriangle className="h-3.5 w-3.5" />
        Expired • Stock Restored
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-mono font-semibold transition-colors ${
        isFinalMinute
          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 animate-pulse'
          : 'bg-[#D4AF37]/15 border-[#D4AF37]/35 text-[#D4AF37]'
      }`}
      aria-live="polite"
    >
      <Clock className="h-3.5 w-3.5" />
      {formatted} {isFinalMinute ? '• 7m Alert' : 'left'}
    </span>
  );
};
