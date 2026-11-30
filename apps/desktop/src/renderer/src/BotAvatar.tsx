import type { BotSummary } from '@zer0bot/core';
import { BOT_ICONS } from './botIcons';

/**
 * A bot's avatar: a coloured disc with a Lucide icon, or the zer0 ring motif when it has none.
 * Dark ink on bright colours keeps contrast without per-colour tuning.
 */
export function BotAvatar({
  bot,
  size = 40,
  pulse = false,
}: {
  bot: Pick<BotSummary, 'name' | 'avatar' | 'color'>;
  size?: number;
  pulse?: boolean;
}) {
  const Icon = bot.avatar ? BOT_ICONS[bot.avatar] : undefined;
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full text-[#0A0A0B] ${pulse ? 'z-pulse' : ''}`}
      style={{ width: size, height: size, background: bot.color }}
    >
      {Icon ? (
        <Icon size={size * 0.48} strokeWidth={2.25} />
      ) : (
        <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="7.5" fill="none" stroke="#0A0A0B" strokeWidth="3.5" />
        </svg>
      )}
    </span>
  );
}
