import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { characterPath } from '../format';
import { fuzzyWordsScore } from '../fuzzy';
import { characterPagePath, guildPath, professionSlug } from '../guildPath';
import type { Guild } from '../types';
import { GameTooltip } from '../GameTooltip';
import { ChevronIcon, HammerIcon } from '../Icons';
import { SkeletonLines } from '../Loading';
import { OneLine } from '../OneLine';
import { useGameTooltip, type TooltipAnchor } from '../useGameTooltip';
import { RecipeTooltipBody } from './RecipeTooltipBody';
import { ADDON_URL, ImportProfessionsDrawer } from './ImportProfessionsDrawer';
import { fetchGuildProfessions, professionSections, type GuildProfessions } from './professionsApi';
import './professions.css';

/** Wowhead's small icon for a spell or item. */
const iconUrl = (icon: string) => `https://wow.zamimg.com/images/wow/icons/small/${icon}.jpg`;

/**
 * The guild's professions: per profession, every recipe the guild can craft and who, with search
 * (recipe, profession or crafter) kept in the address (`?q=copper`) so a search can be linked to.
 * Imported with the Guild Assistant Professions addon.
 */
export function ProfessionsPage({ guild }: { guild: Guild }) {
  const [data, setData] = useState<GuildProfessions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  // `/professions/<spell id>[/crafters]`: one recipe to show (its characters too with /crafters).
  const { craftId } = useParams();
  const target = craftId && /^\d+$/.test(craftId) ? Number(craftId) : null;
  const { pathname } = useLocation();
  const showCrafters = pathname.endsWith('/crafters');
  // Each recipe's tooltip (what it makes, its stats, its reagents): on hover, focus or a tap.
  const tooltip = useGameTooltip(`recipe-tooltip-${guild.id}`);
  const tooltipRecipe = tooltip.shown
    ? data?.recipes.find((recipe) => `${recipe.kind}:${recipe.id}` === tooltip.shown?.key)
    : undefined;
  // `/professions/import`: the import panel open, so it can be linked to (a character's page does).
  const importing = pathname.endsWith('/professions/import');
  const navigate = useNavigate();
  const query = params.get('q') ?? '';

  const load = useCallback(() => {
    setError(null);
    fetchGuildProfessions(guild.id)
      .then(setData)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [guild.id]);
  useEffect(load, [load]);

  const setQuery = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('q', value);
    else next.delete('q');
    setParams(next, { replace: true });
  };
  const clearSearch = () => setQuery('');

  const characters = useMemo(
    () => new Map((data?.characters ?? []).map((character) => [character.id, character])),
    [data],
  );
  // The recipes shown, by profession: every word of the search must match the recipe's name, its
  // profession or one of its crafters ("copper shivan": Shivan's copper recipes).
  const shown = useMemo(() => {
    const groups = new Map<string, GuildProfessions['recipes']>();
    for (const recipe of data?.recipes ?? []) {
      if (query.trim()) {
        const text = [
          recipe.name ?? String(recipe.id),
          recipe.profession,
          ...recipe.crafterIds.map((id) => characters.get(id)?.name ?? ''),
        ];
        if (fuzzyWordsScore(query, text) === null) continue;
      }
      groups.set(recipe.profession, [...(groups.get(recipe.profession) ?? []), recipe]);
    }
    return [...groups];
  }, [data, characters, query]);

  const shownCount = shown.reduce((sum, [, recipes]) => sum + recipes.length, 0);
  const filtering = query.trim() !== '';
  const unnamed = (data?.recipes ?? []).some((recipe) => !recipe.name);
  // Professions start collapsed and open while searching; a click flips one from
  // that (`toggled`), until the search starts or ends.
  const expanded = filtering;
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  useEffect(() => setToggled(new Set()), [expanded]);
  // The linked recipe's profession is open too (the page is about that recipe).
  const targetProfessions = useMemo(
    () => new Set((data?.recipes ?? []).filter((r) => r.id === target).map((r) => r.profession)),
    [data, target],
  );
  return (
    <div className="tasks">
      {importing && (
        <ImportProfessionsDrawer
          guildId={guild.id}
          onClose={() => {
            navigate(guildPath(guild, 'professions'));
            load();
          }}
        />
      )}
      <div className="tasks-head">
        <div>
          <h3>Professions</h3>
          <p className="muted">
            What the guild can craft, from the GuildAssistant Professions addon.
          </p>
        </div>
        <div className="settings-actions">
          <Link className="btn" to={guildPath(guild, 'professions/import')}>
            <HammerIcon /> Import professions
          </Link>
        </div>
      </div>

      {error ? (
        <div className="status status-error">
          <p>Could not load the professions: {error}</p>
          <button type="button" className="btn" onClick={load}>
            Retry
          </button>
        </div>
      ) : !data ? (
        <SkeletonLines count={8} />
      ) : data.recipes.length === 0 && data.characters.length === 0 ? (
        <p className="empty">
          No professions imported yet. Install the{' '}
          <a href={ADDON_URL} target="_blank" rel="noreferrer">
            GuildAssistant Professions addon
          </a>
          , open your professions’ windows in game, then Import professions here.
        </p>
      ) : (
        <>
          <div className="roster-filters">
            <div className="search-field">
              <input
                className="post-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search recipe, profession or crafter…"
                aria-label="Search the guild's recipes"
              />
            </div>
            {/* Always there, one line: typing a search never moves the list. */}
            <div className="roster-filter-summary">
              <span className="muted">
                {filtering
                  ? `${shownCount} of ${data.recipes.length} recipes`
                  : `${data.recipes.length} recipe${data.recipes.length === 1 ? '' : 's'}`}
              </span>
              {filtering && (
                <button type="button" className="btn btn-sm" onClick={clearSearch}>
                  Clear
                </button>
              )}
            </div>
          </div>
          {unnamed && (
            <p className="muted">Some recipe names are still being looked up on Wowhead.</p>
          )}
          {target !== null && targetProfessions.size === 0 && (
            <p className="muted">Nobody in the guild can craft that recipe (any more).</p>
          )}
          {shown.length === 0 ? (
            <p className="empty">No recipes match.</p>
          ) : (
            professionSections(shown, ([profession]) => profession).map((section) => (
              <div key={section.title} className="profession-section">
                <h4 className="profession-section-title">{section.title}</h4>
                {section.items.map(([profession, recipes]) => (
                  <ProfessionSection
                    key={profession}
                    guild={guild}
                    profession={profession}
                    recipes={recipes}
                    characters={characters}
                    target={target}
                    showCrafters={showCrafters}
                    tooltipAnchor={(recipe) =>
                      tooltip.anchor(`${recipe.kind}:${recipe.id}`, 'link')
                    }
                    open={
                      (expanded || targetProfessions.has(profession)) !== toggled.has(profession)
                    }
                    onToggle={() =>
                      setToggled((current) => {
                        const next = new Set(current);
                        if (!next.delete(profession)) next.add(profession);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
            ))
          )}
        </>
      )}
      {tooltipRecipe && tooltip.shown && (
        <GameTooltip
          id={`recipe-tooltip-${guild.id}`}
          anchor={tooltip.shown.anchor}
          pinned={tooltip.shown.pinned}
          contentKey={tooltip.shown.key}
        >
          <RecipeTooltipBody
            source={{ guildId: guild.id }}
            recipe={tooltipRecipe}
            pinned={tooltip.shown.pinned}
          />
        </GameTooltip>
      )}
    </div>
  );
}

type Character = GuildProfessions['characters'][number];
type Recipe = GuildProfessions['recipes'][number];

/** One profession: its name and recipe count, and when open, its recipes. */
function ProfessionSection({
  guild,
  profession,
  recipes,
  characters,
  target,
  showCrafters,
  tooltipAnchor,
  open,
  onToggle,
}: {
  guild: Guild;
  profession: string;
  recipes: Recipe[];
  characters: Map<string, Character>;
  /** The linked recipe's id: scrolled to and marked; `showCrafters` opens its characters. */
  target: number | null;
  showCrafters: boolean;
  /** The props of a recipe's link that show its tooltip. */
  tooltipAnchor: (recipe: Recipe) => TooltipAnchor;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="guild-profession">
      <button
        type="button"
        className="guild-profession-head"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="guild-profession-chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
        <strong>{profession}</strong>
        <span className="muted guild-profession-meta">
          {recipes.length} recipe{recipes.length === 1 ? '' : 's'}
        </span>
      </button>
      {open && (
        <ul className="guild-recipes">
          {recipes.map((recipe) => (
            <RecipeRow
              key={`${recipe.kind}:${recipe.id}`}
              guild={guild}
              recipe={recipe}
              linked={recipe.id === target}
              showCrafters={recipe.id === target && showCrafters}
              tooltipAnchor={tooltipAnchor(recipe)}
              crafters={recipe.crafterIds
                .map((id) => characters.get(id))
                .filter((c) => c !== undefined)
                .sort((a, b) => a.name.localeCompare(b.name))}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * A recipe (a Wowhead link) and how many can craft it; "View characters" lists them: each
 * character (its page), its player's Discord name, and a link to message them on Discord.
 */
function RecipeRow({
  guild,
  recipe,
  crafters,
  linked,
  showCrafters,
  tooltipAnchor,
}: {
  guild: Guild;
  recipe: Recipe;
  crafters: Character[];
  /** The recipe a link pointed at: scrolled into view and marked. */
  linked: boolean;
  /** Its characters open from the start. */
  showCrafters: boolean;
  /** Its link's props for its tooltip (on hover, focus, or a first tap on a phone). */
  tooltipAnchor: TooltipAnchor;
}) {
  const [showing, setShowing] = useState(showCrafters);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (linked) row.current?.scrollIntoView({ block: 'center' });
  }, [linked]);
  return (
    <li ref={row} className={linked ? 'guild-recipe-linked' : undefined}>
      {/* The whole row shows or hides the characters, except the Wowhead link. The button is
          there for the keyboard: its click bubbles up to the row. */}
      <div className="guild-recipe" onClick={() => setShowing((current) => !current)}>
        <a
          href={recipe.url}
          target="_blank"
          rel="noreferrer"
          {...tooltipAnchor}
          onClick={(event) => {
            // The link (or, on a phone, its tooltip) doesn't open the row's characters.
            event.stopPropagation();
            tooltipAnchor.onClick(event);
          }}
        >
          {recipe.icon && <img src={iconUrl(recipe.icon)} alt="" loading="lazy" />}
          <span>{recipe.name ?? `${recipe.kind === 'spell' ? 'Spell' : 'Item'} ${recipe.id}`}</span>
        </a>
        {/* Text with a chevron, like the profession headings; the row's click toggles it. */}
        <button
          type="button"
          className="recipe-crafters-toggle"
          aria-expanded={showing}
          aria-label="View Characters"
        >
          {/* On a phone just the chevron: the row is narrow, and tapping it opens the list. */}
          <span className="recipe-crafters-label">View Characters</span>
          <span className="guild-profession-chevron" aria-hidden="true">
            <ChevronIcon />
          </span>
        </button>
      </div>
      {showing && (
        // Clicking anywhere in the list but its links folds it away again, like its row opens it.
        <ul className="guild-recipe-crafters" onClick={() => setShowing(false)}>
          {crafters.map((character) => (
            <li key={character.id}>
              <Link
                // At the profession on the character's page.
                to={characterPagePath(
                  guild,
                  characterPath(character),
                  `professions/${professionSlug(recipe.profession)}`,
                )}
                onClick={(event) => event.stopPropagation()}
              >
                {character.name}
              </Link>
              {character.discordUserId && (
                <>
                  <OneLine
                    inline
                    className="muted crafter-discord"
                    text={`@${character.discordName ?? character.discordUserId}`}
                  />
                  {/* Discord's profile page, where "Message" opens a direct message. */}
                  <a
                    className="btn btn-sm"
                    href={`https://discord.com/users/${character.discordUserId}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(event) => event.stopPropagation()}
                  >
                    Message<span className="crafter-message-more"> on Discord</span>
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
