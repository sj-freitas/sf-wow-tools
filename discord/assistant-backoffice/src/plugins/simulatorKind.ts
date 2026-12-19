import type { RosterSimulation } from '../simulator/simulatorApi';

/**
 * Roster Simulator, shown as one of the plugins: in the Plugins page's catalog and among the
 * guild's plugins. Like Honeypot it keeps its own data and API
 * (/api/guilds/:guildId/roster-simulations, /api/roster-simulations/:id), so the API's plugin
 * kinds don't list it; the backoffice adds it here, and nothing new goes in the navigation.
 */
export const SIMULATOR_KIND = {
  /** `plugins/create/simulator`. */
  path: 'simulator',
  label: 'Roster Simulator',
  description:
    'A raid setup with nobody signing up: everyone on the roster who passes its filters sits on the bench, and you put them in groups (or let Autosort do it) to try a composition. Officers only; it never posts anything.',
};

/** Its card's summary line: how many people it is for, and the filters that fill its bench. */
export function simulatorSummary(simulation: RosterSimulation): string {
  const size = `${simulation.raidSize}-man`;
  return simulation.filterText === ''
    ? `${size} · the whole roster`
    : `${size} · ${simulation.filterText}`;
}
