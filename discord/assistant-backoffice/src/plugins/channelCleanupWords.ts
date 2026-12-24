import type { ChannelCleanupConfig } from './pluginsApi';

type Kept = Pick<ChannelCleanupConfig, 'keepBotMessages' | 'keepPinned'>;

/**
 * What a Channel Clean Up leaves behind, as the form, the plugin list and the confirmations say
 * it: "pinned and bot messages", "pinned messages", "bot messages", or '' when both switches are
 * off and the channel is emptied. A plugin saved before pins could be deleted has no `keepPinned`
 * and keeps them, as it always did.
 */
export function cleanupKeeps(config: Kept): string {
  const kept = [
    config.keepPinned !== false ? 'pinned' : '',
    config.keepBotMessages ? 'bot' : '',
  ].filter(Boolean);
  return kept.length === 0 ? '' : `${kept.join(' and ')} messages`;
}

/**
 * The end of a sentence about deleting them: "keeping pinned and bot messages", or "pinned ones
 * too" when nothing is kept.
 */
export const cleanupKeepsPhrase = (config: Kept): string => {
  const kept = cleanupKeeps(config);
  return kept === '' ? 'pinned ones too' : `keeping ${kept}`;
};
