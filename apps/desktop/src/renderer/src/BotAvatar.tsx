import type { BotSummary } from '@zer0bot/core';

/**
 * A bot's avatar: a coloured disc with the zer0 "ring eye" motif, or the bot's glyph.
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
  const glyph = bot.avatar?.trim();
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-[#0A0A0B] ${pulse ? 'z-pulse' : ''}`}
      style={{ width: size, height: size, background: bot.color, fontSize: size * 0.42 }}
    >
      {glyph ? (
        glyph
      ) : (
        <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="7.5" fill="none" stroke="#0A0A0B" strokeWidth="3.5" />
        </svg>
      )}
    </span>
  );
}
