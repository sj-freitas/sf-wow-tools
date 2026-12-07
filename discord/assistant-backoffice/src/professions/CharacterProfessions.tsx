import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fuzzyWordsScore } from '../fuzzy';
import { professionSlug } from '../guildPath';
import { SkeletonLines } from '../Loading';
import { timeAgo } from '../time';
import { showToast } from '../toast';
import { ADDON_URL } from './ImportProfessionsDrawer';
import { GameTooltip } from '../GameTooltip';
import { ChevronIcon } from '../Icons';
import { useGameTooltip } from '../useGameTooltip';
import { useConfirm } from '../useConfirm';
import {
  dropProfession,
  fetchCharacterProfessions,
  professionSections,
  SECONDARY_PROFESSIONS,
  type Profession,
  type Recipe,
} from './professionsApi';
import { RecipeTooltipBody } from './RecipeTooltipBody';
import './professions.css';

/** Wowhead's small icon for a spell or item. */
const iconUrl = (icon: string) => `https://wow.zamimg.com/images/wow/icons/small/${icon}.jpg`;

/**
 * What a character can craft, on its page: its professions, collapsed until opened (or while
 * searching), each with its recipes linking to Wowhead, and a search over them. Each profession
 * has its own address (`…/professions/blacksmithing`): opening one puts it in the address bar, and
 * the address opens it (and scrolls to it), so it can be linked to.
 */
export function CharacterProfessions({
  characterId,
  importGuilds,
  canDrop = false,
  linked,
  onLink,
}: {
  characterId: string;
  /** Its own player: the guilds to import professions in (a link to each one's import panel). */
  importGuilds?: { name: string; path: string }[];
  /** Its player, or an Officer of a guild it is in: "Drop this profession" on main professions. */
  canDrop?: boolean;
  /** The profession in the address (`blacksmithing`, see `professionSlug`): open. */
  linked?: string;
  /** Puts a profession in the address as it is opened, or takes it out (null) as it is closed. */
  onLink?: (profession: string | null) => void;
}) {
  const { confirm, dialog } = useConfirm();
  // Each recipe's tooltip (what it makes, its stats, its reagents): on hover, focus or a tap.
  const tooltipId = `recipe-tooltip-${characterId}`;
  const tooltip = useGameTooltip(tooltipId);
  const [professions, setProfessions] = useState<Profession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // Collapsed, or open while searching; a click flips one from that until the search starts or ends.
  const searching = query.trim() !== '';
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  useEffect(() => setToggled(new Set()), [searching]);
  const linkedName = professions?.find((p) => professionSlug(p.name) === linked)?.name;
  // The profession in the address is open (not while searching: the search decides then).
  useEffect(() => {
    if (!linkedName || searching) return;
    setToggled((current) => (current.has(linkedName) ? current : new Set(current).add(linkedName)));
  }, [linkedName, searching]);
  // Scrolled to once, when the page was opened at it (opening one by hand doesn't scroll).
  const scrollTo = useRef(linked);
  const sections = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (!linkedName || scrollTo.current !== linked) return;
    scrollTo.current = undefined;
    sections.current.get(linkedName)?.scrollIntoView({ block: 'start' });
  }, [linkedName, linked]);

  // Loading again (after a drop) keeps the list on screen until the new one arrives: only another
  // character starts from the placeholder.
  const load = useCallback(() => {
    fetchCharacterProfessions(characterId)
      .then(setProfessions)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [characterId]);
  useEffect(() => {
    setProfessions(null);
    load();
  }, [load]);

  // Unlearned in game: dropped here too, after asking. Its recipes go with it.
  const drop = (name: string, recipes: number) =>
    void confirm({
      title: `Drop ${name}?`,
      message: `This character's ${name} and its ${recipes} recipe${recipes === 1 ? '' : 's'} are removed from Guild Assistant. Importing them again from the addon brings them back.`,
      confirmLabel: 'Drop it',
      danger: true,
    }).then((ok) => {
      if (!ok) return;
      // A failed drop is a note over the page: a line above the list would push it down.
      dropProfession(characterId, name)
        .then(load)
        .catch((err: unknown) => showToast(err instanceof Error ? err.message : String(err), 8000));
    });

  const shown = useMemo(
    () =>
      (professions ?? [])
        .map((profession) => ({
          ...profession,
          recipes: searching
            ? profession.recipes.filter(
                (recipe) =>
                  fuzzyWordsScore(query, [recipe.name ?? String(recipe.id), profession.name]) !==
                  null,
              )
            : profession.recipes,
        }))
        .filter((profession) => !searching || profession.recipes.length > 0),
    [professions, query, searching],
  );

  const tooltipRecipe: Recipe | undefined = tooltip.shown
    ? professions
        ?.flatMap((profession) => profession.recipes)
        .find((recipe) => `${recipe.kind}:${recipe.id}` === tooltip.shown?.key)
    : undefined;

  // "Import professions" in the character's guild(s): its Professions page with the panel open.
  const importLinks =
    importGuilds && importGuilds.length > 0 ? (
      <p className="muted">
        Import professions{importGuilds.length > 1 ? ' in ' : ': '}
        {importGuilds.map((guild, index) => (
          <span key={guild.path}>
            {index > 0 && ', '}
            <Link to={`/${guild.path}/professions/import`}>
              {importGuilds.length > 1 ? guild.name : `in ${guild.name}`}
            </Link>
          </span>
        ))}
      </p>
    ) : null;

  if (error) return <p className="status-error">{error}</p>;
  if (!professions) return <SkeletonLines count={4} />;
  if (professions.length === 0) {
    return (
      <p className="empty">
        No professions imported yet. Its player imports them with the{' '}
        <a href={ADDON_URL} target="_blank" rel="noreferrer">
          GuildAssistant Professions addon
        </a>
        .{importLinks && ' '}
        {importLinks}
      </p>
    );
  }
  return (
    <div className="professions">
      {dialog}
      {importLinks}
      <div className="search-field">
        <input
          className="post-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search recipes…"
          aria-label="Search this character's recipes"
        />
      </div>
      {shown.length === 0 ? (
        <p className="empty">No recipes match.</p>
      ) : (
        professionSections(shown, (profession) => profession.name).map((section) => (
          <div key={section.title} className="profession-section">
            <h4 className="profession-section-title">{section.title}</h4>
            {section.items.map((profession) => {
              const open = searching !== toggled.has(profession.name);
              return (
                <section
                  key={profession.name}
                  className="guild-profession"
                  ref={(element) => {
                    if (element) sections.current.set(profession.name, element);
                    else sections.current.delete(profession.name);
                  }}
                >
                  {/* The heading opens and closes it; "Drop this profession" sits on its line,
                    open or not (a button can't hold another, so they are side by side). */}
                  <div className="guild-profession-line">
                    <button
                      type="button"
                      className="guild-profession-head"
                      aria-expanded={open}
                      onClick={() => {
                        setToggled((current) => {
                          const next = new Set(current);
                          if (!next.delete(profession.name)) next.add(profession.name);
                          return next;
                        });
                        // Opening one puts it in the address; closing the one there takes it out.
                        if (searching || !onLink) return;
                        if (!open) onLink(profession.name);
                        else if (profession.name === linkedName) onLink(null);
                      }}
                    >
                      <span className="guild-profession-chevron" aria-hidden="true">
                        <ChevronIcon />
                      </span>
                      <strong>{profession.name}</strong>
                      <span className="muted guild-profession-meta">
                        {profession.skill !== null &&
                          `${profession.skill}${profession.maxSkill ? `/${profession.maxSkill}` : ''} · `}
                        {profession.recipes.length} recipe
                        {profession.recipes.length === 1 ? '' : 's'} · imported{' '}
                        {timeAgo(profession.importedAt)}
                      </span>
                    </button>
                    {canDrop && !SECONDARY_PROFESSIONS.includes(profession.name) && (
                      <button
                        type="button"
                        className="profession-drop"
                        onClick={() => drop(profession.name, profession.recipes.length)}
                      >
                        {/* "Drop" on a phone, where the line is narrow. */}
                        <span className="wide-only">Drop this profession</span>
                        <span className="phone-only">Drop</span>
                      </button>
                    )}
                  </div>
                  {open && (
                    <ul className="guild-recipes">
                      {profession.recipes.map((recipe) => (
                        <li key={`${recipe.kind}:${recipe.id}`}>
                          <div className="guild-recipe">
                            <a
                              href={recipe.url}
                              target="_blank"
                              rel="noreferrer"
                              {...tooltip.anchor(`${recipe.kind}:${recipe.id}`, 'link')}
                            >
                              {recipe.icon && (
                                <img src={iconUrl(recipe.icon)} alt="" loading="lazy" />
                              )}
                              {recipe.name ??
                                `${recipe.kind === 'spell' ? 'Spell' : 'Item'} ${recipe.id}`}
                            </a>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        ))
      )}
      {tooltipRecipe && tooltip.shown && (
        <GameTooltip
          id={tooltipId}
          anchor={tooltip.shown.anchor}
          pinned={tooltip.shown.pinned}
          contentKey={tooltip.shown.key}
        >
          <RecipeTooltipBody
            characterId={characterId}
            recipe={tooltipRecipe}
            pinned={tooltip.shown.pinned}
          />
        </GameTooltip>
      )}
    </div>
  );
}
