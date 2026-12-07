import { useEffect, useState } from 'react';
import { TooltipLines } from '../GameTooltip';
import { ExternalIcon } from '../Icons';
import {
  fetchRecipeTooltip,
  type Recipe,
  type RecipeSource,
  type RecipeTooltip,
} from './professionsApi';

/** How long a recipe is hovered before it is asked for: a pointer passing over a list asks nothing. */
const ASK_AFTER_MS = 150;

/**
 * What a recipe's tooltip says (inside `GameTooltip`): its name in the colour of the item it makes,
 * the item's stats, then its reagents, asked for when it is first shown ("Loading…" until then).
 * A tapped (pinned) one has the Wowhead link.
 */
export function RecipeTooltipBody({
  source,
  recipe,
  pinned,
}: {
  source: RecipeSource;
  recipe: Pick<Recipe, 'kind' | 'id' | 'name' | 'url'>;
  pinned: boolean;
}) {
  const key = `${recipe.kind}:${recipe.id}`;
  const [answer, setAnswer] = useState<{ key: string; tooltip?: RecipeTooltip; failed?: true }>();

  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      fetchRecipeTooltip(source, { kind: recipe.kind, id: recipe.id })
        .then((tooltip) => live && setAnswer({ key, tooltip }))
        .catch(() => live && setAnswer({ key, failed: true }));
    }, ASK_AFTER_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // The source is the page's: a new object each render, but the same character or guild.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe.kind, recipe.id, key]);

  const current = answer?.key === key ? answer : undefined;
  const name =
    current?.tooltip?.name ??
    recipe.name ??
    `${recipe.kind === 'spell' ? 'Spell' : 'Item'} ${recipe.id}`;
  return (
    <>
      <div className={`game-tooltip-name tq-${current?.tooltip?.quality ?? 'common'}`}>{name}</div>
      {current?.tooltip ? (
        <TooltipLines lines={current.tooltip.lines} />
      ) : (
        <div className="game-tooltip-line tone-gray">
          {current?.failed ? 'Couldn’t load this recipe.' : 'Loading…'}
        </div>
      )}
      {pinned && (
        <a className="game-tooltip-link" href={recipe.url} target="_blank" rel="noreferrer">
          <ExternalIcon /> Wowhead
        </a>
      )}
    </>
  );
}
