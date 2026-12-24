import { AttributeChip } from '../AttributeChip';
import { RoleMark } from '../RoleMark';
import { ROLE_LABELS, type Guild, type GuildAttribute, type Role } from '../types';
import type { useAuditFilters } from './useAuditFilters';

/** The roster's own filter row, so every audit page reads the same. */
export function AuditFilters({
  guild,
  attributes,
  state,
  placeholder,
  label,
}: {
  guild: Guild;
  attributes: readonly GuildAttribute[];
  state: ReturnType<typeof useAuditFilters>;
  placeholder: string;
  label: string;
}) {
  return (
    <div className="roster-filters">
      <div className="search-field">
        <input
          className="post-search"
          type="search"
          value={state.query}
          onChange={(event) => state.setQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={label}
        />
      </div>
      <div className="roster-attribute-filter">
        <span className="roster-pill-group" role="group" aria-label="Filter by main spec">
          {(Object.keys(ROLE_LABELS) as Role[]).map((role) => (
            <button
              key={role}
              type="button"
              aria-pressed={state.pickedRoles.includes(role)}
              className={
                state.pickedRoles.includes(role)
                  ? 'attribute-toggle attribute-toggle-on'
                  : 'attribute-toggle'
              }
              onClick={() => state.toggle('role', role)}
            >
              <span className="role-chip">
                <RoleMark gameVersion={guild.gameVersion} role={role} label="" />
                {ROLE_LABELS[role]}
              </span>
            </button>
          ))}
        </span>
        {attributes.length > 0 && (
          <span className="roster-pill-group" role="group" aria-label="Filter by attribute">
            {attributes.map((attribute) => (
              <button
                key={attribute.id}
                type="button"
                aria-pressed={state.pickedAttributes.includes(attribute.name)}
                className={
                  state.pickedAttributes.includes(attribute.name)
                    ? 'attribute-toggle attribute-toggle-on'
                    : 'attribute-toggle'
                }
                onClick={() => state.toggle('attr', attribute.name)}
              >
                <AttributeChip
                  name={attribute.name}
                  color={attribute.color}
                  hidden={attribute.hidden}
                />
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
