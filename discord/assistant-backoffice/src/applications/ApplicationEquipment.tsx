import { CharacterRender } from '../CharacterGear';
import { ChevronIcon } from '../Icons';
import type { Application, ApplicationItem } from './applicationsApi';

/**
 * What the character was wearing when it applied, and how it looks (Blizzard's picture, which
 * follows the character): folded for a decided application. Each item links to Wowhead.
 */
export function ApplicationEquipment({
  application: { characterName, renderUrl, status },
  equipment,
}: {
  application: Application;
  equipment: ApplicationItem[];
}) {
  return (
    <details className="application-equipment" open={status === 'PENDING'}>
      <summary>
        <span className="stats-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
        Equipment
      </summary>
      <div className={renderUrl ? 'application-gear application-gear-picture' : 'application-gear'}>
        {renderUrl && <CharacterRender name={characterName} src={renderUrl} />}
        <ul>
          {equipment.map((item) => (
            <li key={item.slot}>
              <a
                className={`gear-item gear-q-${item.quality}`}
                href={item.link}
                target="_blank"
                rel="noreferrer"
              >
                <span className="gear-icon">
                  {item.icon && (
                    <img
                      src={item.icon}
                      alt=""
                      loading="lazy"
                      onError={(event) => {
                        event.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </span>
                <span className="gear-text">
                  <span className="gear-name">{item.name}</span>
                  <span className="gear-sub">{item.slotName}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
