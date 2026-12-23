import { Link } from 'react-router-dom';
import { guildPath } from '../guildPath';
import type { Guild } from '../types';

/**
 * The switch between the two audits, which answer different questions and are easy to confuse.
 *
 *  - **Raid logs** reads one night's combat log: what people actually wore and drank at each pull.
 *  - **Enchants** scores the whole roster from the armory, which is wherever someone last logged
 *    out, and needs no log — it answers "who is unenchanted right now", raid or no raid.
 */
export function AuditTabs({ guild, current }: { guild: Guild; current: 'raids' | 'enchants' }) {
  const tabs = [
    { key: 'raids' as const, label: 'Raid logs', to: guildPath(guild, 'audit') },
    {
      key: 'enchants' as const,
      label: 'Enchants (armory)',
      to: guildPath(guild, 'audit/enchants'),
    },
  ];
  return (
    <nav className="audit-tabs" aria-label="Which audit">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          to={tab.to}
          className={tab.key === current ? 'audit-tab audit-tab-on' : 'audit-tab'}
          aria-current={tab.key === current ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
