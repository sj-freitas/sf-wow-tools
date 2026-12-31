import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Help } from '../Help';
import { characterPagePath } from '../guildPath';
import { ExternalIcon, UserIcon, WandIcon } from '../Icons';
import type { Guild, Role } from '../types';
import { useConfirm } from '../useConfirm';
import { InlineSpinner } from '../Loading';
import { showToast } from '../toast';
import { useKeepInView } from '../useKeepInView';
import { useMenuOverScroller } from '../useMenuOverScroller';
import { ClassMark } from '../ClassMark';
import { useClassColor } from '../classColor';
import { MultiSelect } from '../MultiSelect';
import { RoleMark } from '../RoleMark';
import {
  ROLE_CATEGORIES,
  ROLE_NAME,
  entryName,
  errorText,
  formatEventTime,
  teamLabel,
} from './labels';
import { StatusIcon } from './StatusIcon';
import { toAddonSetup, type AddonExport } from './addonExport';
import { AddonExportDialog } from './AddonExportDialog';
import { PallyPowerDrawer } from './PallyPowerDrawer';
import { blessingsOf, isPaladin, type Blessings } from './blessings';
import { planBlessings } from './blessingPlan';
import { assignmentsOf, gameRaidOf, type RaidEvent } from './eventRaids';
import { describeRaidAssignments, describeTotems, splitsBySides } from './raids.ts';
import { useGames } from '../game';
import { describePick, pickRaid, type Candidate } from './raidComposition.ts';
import { arrangeGroups, arrangeSides, describeArrangement, describeSides } from './raidGroups.ts';
import { GROUP_ORDER, RAID_GROUP_RULES } from './raidGroupRules.ts';
import { RoleSwitchDialog } from './RoleSwitchDialog';
import { RaidTabs } from './RaidTabs';
import { TeamTabs } from './TeamTabs';
import {
  MAX_TEAMS,
  addTeam,
  fetchOfficerEntries,
  postSetup,
  removeSetupPost,
  removeTeam,
  runRaidAssignments,
  saveSetup,
  setEntryRole,
  type Entry,
  type Placement,
} from './signupApi';
import { Select } from '../Select';

/** How long after the last change the setup is saved (a few quick drags make one save). */
const SAVE_DELAY_MS = 700;

/** entry id -> its place (whose team's groups); people not in it are on the bench. */
type Places = Record<string, { team: number; group: number; slot: number }>;

const placesOf = (entries: Entry[]): Places =>
  Object.fromEntries(
    entries
      .filter((entry) => entry.groupNumber !== null && entry.groupSlot !== null)
      .map((entry) => [
        entry.id,
        { team: entry.team ?? 1, group: entry.groupNumber!, slot: entry.groupSlot! },
      ]),
  );

/** Each team's leader or master looter (team 1's leader is never null), by team. */
type TeamRoles = Record<number, string | null>;
const leadersOf = (event: RaidEvent): TeamRoles =>
  Object.fromEntries(event.teams.map((t) => [t.team, t.leaderDiscordUserId]));
const lootersOf = (event: RaidEvent): TeamRoles =>
  Object.fromEntries(event.teams.map((t) => [t.team, t.masterLooterDiscordUserId]));

/** Who a leader that isn't signed up is: the event's creator, or someone picked who left since. */
const leaderAway = (event: RaidEvent, discordUserId: string): string => {
  if (discordUserId === event.createdByDiscordId) return event.createdByName;
  const absent = event.entries.find((entry) => entry.discordUserId === discordUserId);
  return absent ? entryName(absent) : 'Someone who left';
};

const ROLE_ORDER = ROLE_CATEGORIES.map((category) => category.role);
/** The counts above the groups, in the sign-up post's order. */
const COUNT_LABELS: Record<Role, string> = {
  TANK: 'Tanks',
  HEALER: 'Healers',
  RANGED_DPS: 'Ranged',
  MELEE_DPS: 'Melee',
};
/** The roles someone can be switched to: those their character plays (any when not known). */
const otherRoles = (entry: Entry): Role[] =>
  entry.characterId === null
    ? []
    : ROLE_ORDER.filter(
        (role) =>
          role !== entry.role &&
          (entry.characterRoles.length === 0 || entry.characterRoles.includes(role)),
      );
const benchOrder = (a: Entry, b: Entry) =>
  (a.role ? ROLE_ORDER.indexOf(a.role) : 9) - (b.role ? ROLE_ORDER.indexOf(b.role) : 9) ||
  entryName(a).localeCompare(entryName(b));

/**
 * The raid setup: drag signed-up characters into the groups (five places each, as many groups as
 * the raid size takes: 4 for a 20-man); whoever isn't in a group is on the bench. On a phone, tap
 * someone and then tap a place. Every change saves by itself a moment later (no Save button),
 * which also updates the posted setup in Discord, and shows on everyone's open event page: the
 * page reloads on any change to the event (EventPage's realtime subscription), and the editor
 * takes the saved setup whenever it has nothing unsaved.
 *
 * A raid can be split into teams ("Split this event"): `team` is the one shown, each with its own
 * groups, raid roles, Pally Power, setup post and assignments. The sign-ups and the bench are
 * shared, and someone in one team's groups is in no other's.
 *
 * An event with several raids has a setup for each (eventRaids.ts): `event` is as the one shown
 * sees it, and each gets its own editor (`key`). Someone can be in the groups of all of them.
 */
export function SetupEditor({
  guild,
  event,
  onRaid,
  team,
  onTeam,
  onChanged,
}: {
  guild: Guild;
  event: RaidEvent;
  onRaid: (raid: number) => void;
  team: number;
  onTeam: (team: number) => void;
  onChanged: () => Promise<unknown>;
}) {
  // Absent people can't be placed; everyone else who answered can.
  const signedUp = useMemo(
    () => event.entries.filter((entry) => entry.status !== 'ABSENT'),
    [event.entries],
  );
  // Roles switched from a name's menu, shown at once while the change is on its way (then the
  // reloaded event has them).
  const [switched, setSwitched] = useState<Record<string, Role>>({});
  const people = useMemo(
    () =>
      signedUp.map((entry) =>
        switched[entry.id] ? { ...entry, role: switched[entry.id] } : entry,
      ),
    [signedUp, switched],
  );
  const [places, setPlaces] = useState<Places>(() => placesOf(people));
  // Changes not saved yet. `version` counts them: a save is done for good only if nothing changed
  // while it was on its way (else the newer state is saved next).
  const [dirty, setDirty] = useState(false);
  const [version, setVersion] = useState(0);
  const latest = useRef(0);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // Whose menu is open (opened by clicking their name): switch role, raid roles, its character
  // page, Check armory.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The menu closes on a click outside it or Escape; who was selected stays, to move them.
  useEffect(() => {
    if (!menuFor) return;
    const close = (event: MouseEvent) => {
      if (!menu.current?.parentElement?.contains(event.target as Node)) setMenuFor(null);
    };
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setMenuFor(null);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [menuFor]);
  // The team shown, and how its setup is posted (ticked here until posted, per team).
  const teamCount = event.teams.length;
  const shown = event.teams.find((t) => t.team === team) ?? event.teams[0];
  const split = teamCount > 1;
  const [mentions, setMentions] = useState<Record<number, boolean>>({});
  const [benches, setBenches] = useState<Record<number, boolean>>({});
  const mention = mentions[team] ?? shown.setupMentions;
  const showBench = benches[team] ?? shown.setupShowsBench;
  // Raid roles, saved with the setup: who leads each team (team 1: its creator unless changed;
  // a later team: nobody until picked), who is its master looter, and who has assist (Officers
  // get it when they sign up).
  const [leaders, setLeaders] = useState<TeamRoles>(() => leadersOf(event));
  const [looters, setLooters] = useState<TeamRoles>(() => lootersOf(event));
  // A team added since (its roles aren't in the state yet) has the saved ones.
  const leaderOf = (n: number) =>
    n in leaders
      ? leaders[n]
      : (event.teams.find((t) => t.team === n)?.leaderDiscordUserId ?? null);
  const looterOf = (n: number) =>
    n in looters
      ? looters[n]
      : (event.teams.find((t) => t.team === n)?.masterLooterDiscordUserId ?? null);
  const leader = leaderOf(team);
  const masterLooter = looterOf(team);
  const setLeader = (discordUserId: string | null) =>
    setLeaders((current) => ({ ...current, [team]: discordUserId }));
  const setMasterLooter = (discordUserId: string | null) =>
    setLooters((current) => ({ ...current, [team]: discordUserId }));
  const [assists, setAssists] = useState<string[]>(() =>
    event.entries.filter((entry) => entry.assist).map((entry) => entry.id),
  );
  // The Pally Power config, saved with the setup and carried by the addon export.
  const [blessings, setBlessings] = useState<Blessings>(event.blessings);
  const [pallyPower, setPallyPower] = useState(false);
  const [busy, setBusy] = useState(false);
  // Autosort is on its way (it asks the API who the Officers are, and may ask about switches).
  const [sorting, setSorting] = useState(false);
  // Autosort's question about switching roles, while it waits for the answer.
  const [switchQuestion, setSwitchQuestion] = useState<{
    switches: { entry: Entry; to: Role }[];
    answer: (accepted: string[] | null) => void;
  } | null>(null);
  const games = useGames();
  // The setup as the GuildAssistant RaidSort addon reads it, shown in a dialog to copy.
  const [exported, setExported] = useState<AddonExport | null>(null);
  const { confirm, dialog } = useConfirm();
  // Each name's right edge is its class colour (`.setup-chip-classed`).
  const classColor = useClassColor(guild.gameVersion);
  // A failed save or action is a note over the page: a line above the groups would push them down.
  const failed = (err: unknown) => showToast(errorText(err), 8000);
  // Near the screen's right edge (a phone), the raid-roles menu opens further left instead of being
  // cut off.
  useKeepInView(menu, menuFor);
  // On a wide screen the bench is a column that scrolls by itself: a bench name's menu goes over
  // the page there, and closes once its name scrolls out of the bench.
  const closeMenu = useCallback(() => setMenuFor(null), []);
  useMenuOverScroller(menu, menuFor, closeMenu);
  // How many groups and places: for a raid, groups of 5, as many as its size takes (4 for a
  // 20-man), in each team; one unlimited "Invited" list for a members event.
  const { groupCount, groupSize, groupName } = event.layout;
  const groupTitle = (group: number) => (groupSize === null ? groupName : `${groupName} ${group}`);
  const groups = Array.from({ length: groupCount }, (_, i) => i + 1);

  // Someone signed up or changed meanwhile: take the saved setup, or (with unsaved changes) keep
  // ours, dropping anyone who left or became absent.
  useEffect(() => {
    if (!dirty) {
      setPlaces(placesOf(signedUp));
      setLeaders(leadersOf(event));
      setLooters(lootersOf(event));
      setAssists(event.entries.filter((entry) => entry.assist).map((entry) => entry.id));
      return;
    }
    const ids = new Set(signedUp.map((entry) => entry.id));
    setPlaces((current) =>
      Object.fromEntries(Object.entries(current).filter(([id]) => ids.has(id))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedUp]);

  const byId = new Map(people.map((entry) => [entry.id, entry]));
  // A leader already leads: never also an assist (an Officer who creates the event gets both).
  const teamLeaders = new Set(event.teams.map((t) => leaderOf(t.team)));
  const assistIds = assists.filter(
    (id) => byId.has(id) && !teamLeaders.has(byId.get(id)!.discordUserId),
  );
  const chooseLeader = (discordUserId: string | null) => {
    setLeader(discordUserId);
    setAssists((current) => current.filter((id) => byId.get(id)?.discordUserId !== discordUserId));
  };
  /** In another team's groups: not on this team's bench, nor in its pick. */
  const elsewhere = (entryId: string) => (places[entryId]?.team ?? team) !== team;
  const at = (group: number, slot: number) =>
    Object.entries(places).find(
      ([, p]) => p.team === team && p.group === group && p.slot === slot,
    )?.[0] ?? null;
  // The bench is everyone in no team's groups: the teams share it.
  const bench = people.filter((entry) => !places[entry.id]).sort(benchOrder);
  // How many of each role are in this team's groups so far.
  const placed = people.filter((entry) => places[entry.id]?.team === team);
  const roleCount = (role: Role) => placed.filter((entry) => entry.role === role).length;
  // This team's Pally Power config (its paladins'), and the other teams' that it keeps.
  const otherBlessings = (current: Blessings, where: Places): Blessings =>
    Object.fromEntries(
      Object.entries(current).filter(([id]) => where[id] && where[id].team !== team),
    );
  const teamBlessings: Blessings = Object.fromEntries(
    Object.entries(blessings).filter(([id]) => !elsewhere(id)),
  );

  const edited = () => {
    setDirty(true);
    setVersion((v) => {
      latest.current = v + 1;
      return v + 1;
    });
  };
  const change = (update: (current: Places) => Places) => {
    setPlaces(update);
    edited();
    setSelected(null);
    setMenuFor(null);
  };

  /** Puts someone in a place; whoever was there takes their old place (or the bench). */
  const moveTo = (entryId: string, group: number, slot: number) =>
    change((current) => {
      const next = { ...current };
      const from = next[entryId];
      const occupant = Object.entries(next).find(
        ([id, p]) => id !== entryId && p.team === team && p.group === group && p.slot === slot,
      )?.[0];
      next[entryId] = { team, group, slot };
      if (occupant) {
        if (from) next[occupant] = from;
        else delete next[occupant];
      }
      return next;
    });

  const toBench = (entryId: string) =>
    change((current) => {
      const next = { ...current };
      delete next[entryId];
      return next;
    });

  /** Fills this team's empty places, in group order, from the bench (tanks and healers first). */
  const fill = () =>
    change((current) => {
      const next = { ...current };
      const waiting = [...bench];
      for (let group = 1; group <= groupCount; group++) {
        // An unlimited group takes everyone left (the loop ends when the bench is empty).
        for (let slot = 0; slot < (groupSize ?? Infinity); slot++) {
          const taken = Object.values(next).some(
            (p) => p.team === team && p.group === group && p.slot === slot,
          );
          const person = waiting.shift();
          if (!person) return next;
          if (taken) waiting.unshift(person);
          else next[person.id] = { team, group, slot };
        }
      }
      return next;
    });

  /** Empties this team's groups onto the bench. */
  const clear = () =>
    change((current) =>
      Object.fromEntries(Object.entries(current).filter(([, p]) => p.team !== team)),
    );

  /**
   * Autosort (autosort.md): fills this team's groups up to the event's raid size from the bench
   * (never taking anyone from another team) by the composition it wants (raidComposition.ts: Officers first, then the event's own pseudo-random
   * order), asking before it switches anyone's role to fill a tank or healer place; rearranges the
   * groups by `RAID_GROUP_RULES`; works the Pally Power config out from them; and writes which
   * shaman drops which raid totem as the team's Totems assignment, over the one it wrote before,
   * and the assignments of the raid the event's location names, one per boss: the API works both
   * out (`assistant-api/src/game/raid-scripts`), and redoes them when someone with a job signs
   * off. Then says over the page how it all came out. The groups save like a drag.
   */
  const autosort = async () => {
    if (groupSize === null) return;
    setSorting(true);
    try {
      // This team's groups, and the bench: anyone in another team's groups stays there, out of
      // the pick, the sort, Pally Power, the totems and the raid's scripts.
      const inRaid = (entry: Entry) => places[entry.id]?.team === team;
      const otherPlaces: Places = Object.fromEntries(
        Object.entries(places).filter(([, p]) => p.team !== team),
      );
      // Officers come first, so ask who they are, only when the bench has anyone to pick.
      const room = event.raidSize > placed.length && bench.length > 0;
      const officers = new Set(
        room
          ? (await fetchOfficerEntries(guild.id, event.id).catch(() => ({ entryIds: [] }))).entryIds
          : [],
      );
      const candidates = (list: readonly Entry[]): Candidate[] =>
        list
          .filter((entry) => !otherPlaces[entry.id])
          .map((entry) => ({
            id: entry.id,
            role: entry.role,
            characterRoles: entry.characterRoles,
            status: entry.status,
            placed: inRaid(entry),
          }));
      let roster: Entry[] = people.filter((entry) => !otherPlaces[entry.id]);
      const pickFrom = (list: readonly Entry[]) =>
        pickRaid({ people: candidates(list), officers, seed: event.id, size: event.raidSize });
      let pick = pickFrom(roster);

      // Short of tanks or healers: switch someone whose character plays it, if the organiser agrees.
      if (pick.switches.length > 0) {
        const offered = pick.switches.map((s) => ({ entry: byId.get(s.entryId)!, to: s.to }));
        const accepted = await new Promise<string[] | null>((answer) =>
          setSwitchQuestion({ switches: offered, answer }),
        );
        setSwitchQuestion(null);
        if (accepted === null) return;
        const made = offered.filter((s) => accepted.includes(s.entry.id));
        made.forEach(({ entry, to }) => switchRole(entry, to));
        roster = roster.map((entry) => {
          const made1 = made.find((s) => s.entry.id === entry.id);
          return made1 ? { ...entry, role: made1.to } : entry;
        });
        pick = pickFrom(roster);
      }

      // Everyone in the groups: who was there, in setup order, then who joins.
      const rosterById = new Map(roster.map((entry) => [entry.id, entry]));
      const before = roster
        .filter(inRaid)
        .sort(
          (a, b) =>
            places[a.id].group - places[b.id].group || places[a.id].slot - places[b.id].slot,
        );
      const joining = pick.chosen.map((id) => rosterById.get(id)!);
      // A raid that splits by group (Onyxia's sides) gets as many of each role in the odd groups
      // as in the even.
      const splits = splitsBySides(gameRaidOf(games, guild.gameVersion, event));
      const members = [...before, ...joining].map((entry) => ({
        id: entry.id,
        characterClass: entry.characterClass,
        role: entry.role,
        group: places[entry.id]?.group ?? null,
      }));
      const {
        groups: arranged,
        results,
        sides,
      } = splits
        ? arrangeSides(members, groupSize, groupCount)
        : { ...arrangeGroups(members, groupSize, groupCount), sides: [] };
      const inGroups = arranged.flat().map((id) => rosterById.get(id)!);

      // The Pally Power config, worked out from the groups as its Suggest does.
      const blessingPlan =
        event.layout.hasRaidRoles && inGroups.some(isPaladin)
          ? planBlessings(inGroups, blessingsOf(games, guild.gameVersion))
          : null;
      const arrangedPlaces: Places = {
        ...otherPlaces,
        ...Object.fromEntries(
          arranged.flatMap((ids, group) =>
            ids.map((id, slot) => [id, { team, group: group + 1, slot }]),
          ),
        ),
      };
      change(() => arrangedPlaces);
      // The other teams' paladins keep theirs.
      if (blessingPlan) {
        setBlessings((current) => ({
          ...otherBlessings(current, arrangedPlaces),
          ...blessingPlan.blessings,
        }));
      }

      // The team's Totems assignment and the raid's own: the API hands the raid totems out to
      // its shamans, and runs the scripts of the raid the event's location names on its groups,
      // one assignment per boss. Asks first before replacing any edited by hand.
      let raidNote = '';
      if (event.layout.hasAssignments) {
        const raidInput = (replaceEdited: boolean) => ({
          placements: roster.map((entry) => ({
            entryId: entry.id,
            team: arrangedPlaces[entry.id]?.team ?? team,
            group: arrangedPlaces[entry.id]?.group ?? null,
            slot: arrangedPlaces[entry.id]?.slot ?? null,
            // A switch just made may not be saved yet.
            role: entry.role,
          })),
          replaceEdited,
          raid: event.raid,
          team,
        });
        let raidResult = await runRaidAssignments(guild.id, event.id, raidInput(false));
        if (
          raidResult.kept.length > 0 &&
          (await confirm({
            title: 'Replace Autosort’s assignments?',
            message: `Edited by hand since Autosort wrote them: ${raidResult.kept.join('; ')}. Autosort writes them again from the new groups.`,
            confirmLabel: 'Replace',
          }))
        ) {
          raidResult = await runRaidAssignments(guild.id, event.id, raidInput(true));
        }
        raidNote = [describeTotems(raidResult), describeRaidAssignments(raidResult)]
          .filter(Boolean)
          .join(' ');
      }
      showToast(
        [
          describePick(pick, event.raidSize),
          describeArrangement(results),
          describeSides(sides),
          blessingPlan ? 'Pally Power set from the groups.' : '',
          raidNote,
        ]
          .filter(Boolean)
          .join(' '),
        15000,
      );
    } catch (err) {
      failed(err);
    } finally {
      setSorting(false);
    }
  };

  const run = (action: () => Promise<unknown>) => {
    setBusy(true);
    action()
      .then(onChanged)
      .catch(failed)
      .finally(() => setBusy(false));
  };

  const placements = (): Placement[] =>
    people.map((entry) => ({
      entryId: entry.id,
      team: places[entry.id]?.team ?? 1,
      group: places[entry.id]?.group ?? null,
      slot: places[entry.id]?.slot ?? null,
    }));
  // Someone who left or became absent can't stay master looter, nor lead a later team.
  const signedUpOrNull = (discordUserId: string | null) =>
    discordUserId && people.some((p) => p.discordUserId === discordUserId) ? discordUserId : null;
  // Members events have no raid roles: only the placements go.
  const save = () => {
    const saved = latest.current;
    return saveSetup(
      guild.id,
      event.id,
      event.raid,
      placements(),
      !event.layout.hasRaidRoles
        ? undefined
        : {
            // Team 1 always has one (its creator unless changed).
            leaderDiscordUserId: leaderOf(1) ?? event.leaderDiscordUserId,
            masterLooterDiscordUserId: signedUpOrNull(looterOf(1)),
            teams: event.teams
              .filter((t) => t.team > 1)
              .map((t) => ({
                team: t.team,
                leaderDiscordUserId: signedUpOrNull(leaderOf(t.team)),
                masterLooterDiscordUserId: signedUpOrNull(looterOf(t.team)),
              })),
            assistEntryIds: assistIds,
            blessings,
          },
    ).then(() => {
      if (latest.current === saved) setDirty(false);
    });
  };
  // Saves a moment after the last change: dragging several people is one save, not one each.
  useEffect(() => {
    if (version === 0) return;
    const timer = setTimeout(() => {
      setSaving(true);
      save()
        .catch(failed)
        .finally(() => setSaving(false));
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `save` reads this render's state
  }, [version]);
  // Another raid's setup takes this one's place, so what is on screen is saved first.
  const changeRaid = (next: number) => {
    if (!dirty) return onRaid(next);
    setSaving(true);
    save()
      .then(() => onRaid(next))
      .catch(failed)
      .finally(() => setSaving(false));
  };
  // Which of the event's setups this is, where it has more: "Barrow Deeps", "Barrow Deeps Team 2".
  const whose = [event.raidName, split ? teamLabel(team) : ''].filter(Boolean);
  // What is on screen, saved or not: the raid and team shown, its groups, roles and assignments.
  const exportForAddon = () =>
    setExported(
      toAddonSetup({
        title: [event.title, ...whose].join(' · '),
        when: formatEventTime(event.startsAt, event.timezone),
        startsAt: event.startsAt,
        invitesAt: event.invitesAt,
        entries: people,
        places: Object.fromEntries(
          Object.entries(places)
            .filter(([, p]) => p.team === team)
            .map(([id, p]) => [id, { group: p.group, slot: p.slot }]),
        ),
        groupCount,
        leaderDiscordUserId: leader,
        masterLooterDiscordUserId: masterLooter,
        assistEntryIds: assistIds,
        blessings: teamBlessings,
        assignments: event.layout.hasAssignments ? assignmentsOf(event, team) : [],
      }),
    );
  const changeRoles = (update: () => void) => {
    update();
    edited();
  };

  const onDrop = (e: DragEvent, target: { group: number; slot: number } | 'bench') => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    if (!byId.has(id)) return;
    if (target === 'bench') toBench(id);
    else moveTo(id, target.group, target.slot);
  };

  /** Switches someone's role (to another their character plays): shown at once, then saved. */
  const switchRole = (entry: Entry, role: Role) => {
    setMenuFor(null);
    setSelected(null);
    setSwitched((current) => ({ ...current, [entry.id]: role }));
    setEntryRole(guild.id, event.id, entry.id, role)
      .then(onChanged)
      .catch(failed)
      .finally(() =>
        // Unless they were switched again meanwhile.
        setSwitched((current) => {
          if (current[entry.id] !== role) return current;
          const next = { ...current };
          delete next[entry.id];
          return next;
        }),
      );
  };

  // A role picked from someone's menu: done, so nobody stays selected.
  const pickRole = (update: () => void) => {
    changeRoles(update);
    setMenuFor(null);
    setSelected(null);
  };
  const roleMenu = (entry: Entry) => {
    const isLeader = entry.discordUserId === leader;
    const isAssist = assistIds.includes(entry.id);
    const isLooter = entry.discordUserId === masterLooter;
    const item = (label: ReactNode, onPick: () => void) => (
      <button
        type="button"
        role="menuitem"
        className="dropdown-item dropdown-option"
        onClick={(e) => {
          e.stopPropagation();
          onPick();
        }}
      >
        {label}
      </button>
    );
    // Raid roles only on a raid (a members event has none).
    const roles = event.layout.hasRaidRoles;
    const switches = otherRoles(entry);
    return (
      <div
        className="dropdown-menu setup-chip-menu"
        role="menu"
        ref={menu}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Their role: another one their character plays. */}
        {switches.map((role) => (
          <Fragment key={role}>
            {item(
              <>
                <RoleMark gameVersion={guild.gameVersion} role={role} /> Switch to {ROLE_NAME[role]}
              </>,
              () => switchRole(entry, role),
            )}
          </Fragment>
        ))}
        {switches.length > 0 && (roles || entry.characterPath || entry.armoryLink) && (
          <div className="setup-chip-menu-divider" role="separator" />
        )}
        {roles &&
          !isLeader &&
          item(
            <>
              <RoleMark gameVersion={guild.gameVersion} role="LEADER" /> Make leader
            </>,
            () => pickRole(() => chooseLeader(entry.discordUserId)),
          )}
        {/* The leader already leads: no assist for them. */}
        {roles &&
          !isLeader &&
          item(
            <>
              <RoleMark gameVersion={guild.gameVersion} role="ASSIST" />{' '}
              {isAssist ? 'Remove assist' : 'Set assist'}
            </>,
            () =>
              pickRole(() =>
                setAssists(
                  isAssist ? assistIds.filter((id) => id !== entry.id) : [...assistIds, entry.id],
                ),
              ),
          )}
        {roles &&
          item(
            <>
              <RoleMark gameVersion={guild.gameVersion} role="MASTER_LOOTER" />{' '}
              {isLooter ? 'Remove master looter' : 'Set master looter'}
            </>,
            () => pickRole(() => setMasterLooter(isLooter ? null : entry.discordUserId)),
          )}
        {/* Their character's page here, with its stats open (as the Roster's menu opens it), in a
            new tab: the setup stays as it is, and a drag that hasn't saved yet isn't lost. */}
        {entry.characterPath && (
          <Link
            role="menuitem"
            className="dropdown-item dropdown-option"
            to={`${characterPagePath(guild, entry.characterPath)}?stats=open`}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.stopPropagation();
              setMenuFor(null);
              setSelected(null);
            }}
          >
            <UserIcon /> Character page
          </Link>
        )}
        {/* Their character's armory page, in a new tab; the setup stays as it is. */}
        {entry.armoryLink && (
          <a
            role="menuitem"
            className="dropdown-item dropdown-option"
            href={entry.armoryLink}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.stopPropagation();
              setMenuFor(null);
              setSelected(null);
            }}
          >
            <ExternalIcon /> Check armory
          </a>
        )}
        <small className="muted dropdown-hint">Or tap a place to move them.</small>
      </div>
    );
  };

  // Splitting: raids only (groups of 5 and raid roles), never an archived event.
  const canSplit = event.layout.hasRaidRoles && groupSize !== null && event.archivedAt === null;
  const splitTitle =
    'Adds a team with its own groups, leader, Pally Power, setup post and assignments. The sign-ups and the bench are shared.';
  const addTeamNow = () =>
    run(async () => {
      if (dirty) await save();
      const { team: added } = await addTeam(guild.id, event.id, event.raid);
      onTeam(added);
    });
  // Only the last team goes, once what is on screen is saved (its places would be saved after).
  const removeTeamNow = () =>
    void confirm({
      title: `Remove ${teamLabel(team)}?`,
      message: `Its players go back to the bench, and its assignments are deleted, with its messages in Discord. ${team === 2 ? 'Team 1 stays' : 'The other teams stay'} as ${team === 2 ? 'it is' : 'they are'}.`,
      confirmLabel: 'Remove team',
      danger: true,
    }).then(
      (ok) =>
        ok &&
        run(async () => {
          const removed = team;
          await removeTeam(guild.id, event.id, event.raid, removed);
          // Its players are on the bench now, before the reload says so.
          setPlaces((current) =>
            Object.fromEntries(Object.entries(current).filter(([, p]) => p.team !== removed)),
          );
          onTeam(removed - 1);
        }),
    );

  const chip = (entry: Entry) => (
    <div key={entry.id} className="setup-chip-wrap">
      {chipButton(entry)}
      {menuFor === entry.id && roleMenu(entry)}
    </div>
  );

  // A name has a menu when there is something in it: roles to switch to, raid roles, its character
  // page or its armory page.
  const hasMenu = (entry: Entry) =>
    otherRoles(entry).length > 0 ||
    event.layout.hasRaidRoles ||
    entry.characterPath !== null ||
    entry.armoryLink !== null;
  const chipButton = (entry: Entry) => (
    <button
      type="button"
      draggable
      onDragStart={(e) => {
        setMenuFor(null);
        e.dataTransfer.setData('text/plain', entry.id);
      }}
      onClick={(e) => {
        e.stopPropagation();
        const deselect = selected === entry.id;
        setSelected(deselect ? null : entry.id);
        // Raid roles, the character page and Check armory from a menu on the name.
        setMenuFor(deselect || !hasMenu(entry) ? null : entry.id);
      }}
      className={[
        'setup-chip',
        selected === entry.id && 'setup-chip-selected',
        entry.characterClass && 'setup-chip-classed',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        entry.characterClass
          ? ({ '--class-color': classColor(entry.characterClass) } as CSSProperties)
          : undefined
      }
      title={entry.note ?? undefined}
      aria-haspopup={hasMenu(entry) ? 'menu' : undefined}
      aria-expanded={hasMenu(entry) ? menuFor === entry.id : undefined}
    >
      {entry.role && <RoleMark gameVersion={guild.gameVersion} role={entry.role} />}
      <ClassMark gameVersion={guild.gameVersion} className={entry.characterClass} />
      <span className="setup-chip-name">{entryName(entry)}</span>
      {!event.layout.hasRaidRoles ? null : entry.discordUserId === leader ? (
        <RoleMark gameVersion={guild.gameVersion} role="LEADER" />
      ) : (
        assistIds.includes(entry.id) && <RoleMark gameVersion={guild.gameVersion} role="ASSIST" />
      )}
      {event.layout.hasRaidRoles && entry.discordUserId === masterLooter && (
        <RoleMark gameVersion={guild.gameVersion} role="MASTER_LOOTER" />
      )}
      {entry.status !== 'AVAILABLE' && (
        <span title={entry.status.toLowerCase()}>
          <StatusIcon status={entry.status} />
        </span>
      )}
    </button>
  );

  return (
    <div className="tasks">
      {dialog}
      {switchQuestion && (
        <RoleSwitchDialog
          gameVersion={guild.gameVersion}
          switches={switchQuestion.switches}
          onDone={switchQuestion.answer}
        />
      )}
      {exported && <AddonExportDialog exported={exported} onClose={() => setExported(null)} />}
      {pallyPower && (
        <PallyPowerDrawer
          guild={guild}
          placed={placed}
          everyone={people}
          blessings={teamBlessings}
          onChange={(next) =>
            changeRoles(() =>
              setBlessings((current) => ({ ...otherBlessings(current, places), ...next })),
            )
          }
          onClose={() => setPallyPower(false)}
        />
      )}
      <RaidTabs event={event} onRaid={changeRaid} />
      {/* A split raid's teams, and adding or removing one. */}
      {split && (
        <TeamTabs count={teamCount} team={team} onTeam={onTeam}>
          {canSplit && teamCount < MAX_TEAMS && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={addTeamNow}
              title={splitTitle}
            >
              + Team
            </button>
          )}
          {team === teamCount && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={busy || dirty || saving}
              title={dirty || saving ? 'Saving the setup first…' : undefined}
              onClick={removeTeamNow}
            >
              Remove {teamLabel(team)}
            </button>
          )}
        </TeamTabs>
      )}
      <div className="tasks-head">
        <div className="settings-actions">
          <button type="button" className="btn btn-sm" onClick={fill} disabled={bench.length === 0}>
            Fill from the bench
          </button>
          {/* Fills the groups up to the raid size, sorts them and plans the buffs: raids only. */}
          {event.layout.usesCharacters && groupSize !== null && (
            <button
              type="button"
              className="btn btn-sm setup-autosort"
              onClick={() => void autosort()}
              disabled={sorting || people.length < 2}
              title={`Fills the groups up to ${event.raidSize}, sorts them, writes who buffs what and the raid's boss assignments.`}
            >
              <span className="setup-autosort-icon" aria-hidden="true">
                {sorting ? <span className="spinner" /> : <WandIcon />}
              </span>
              Autosort
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={clear}
            disabled={placed.length === 0}
          >
            {groupSize === null ? 'Clear' : 'Clear groups'}
          </button>
          {/* Pally Power: only worth opening once a paladin is in the groups. */}
          {event.layout.hasRaidRoles && placed.some(isPaladin) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setPallyPower(true)}
              title="What each paladin buffs: sent to PallyPower in game by the addon's Send Blessings."
            >
              Pally Power
            </button>
          )}
          {/* The addon sorts raids: only for events with raid groups and roles. */}
          {event.layout.hasRaidRoles && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={exportForAddon}
              title={
                'The setup as the GuildAssistant RaidSort addon reads it, to paste in game.\n' +
                'Get GuildAssistant RaidSort from CurseForge (search "GuildAssistant RaidSort", or use the CurseForge app).'
              }
            >
              Export for addon
            </button>
          )}
          {/* More than one raid from these sign-ups: a second team (then more from its tabs). */}
          {canSplit && !split && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={addTeamNow}
              title={splitTitle}
            >
              {event.raidName ? 'Split this raid' : 'Split this event'}
            </button>
          )}
          {/* No Save button: what's on screen saves by itself (see `version`). */}
          <span className="muted setup-save-status" role="status">
            {saving ? <InlineSpinner label="Saving…" /> : dirty ? 'Unsaved…' : 'Saved'}
          </span>
          {/* How it works, next to the buttons (on its own it would take a row on a phone). */}
          <Help>
            Drag people in from the bench, or tap someone and then a place
            {event.layout.usesCharacters &&
              '; tapping someone also lets you switch their role to another their character plays'}
            {event.layout.hasRaidRoles && ', and set their raid roles'}. Changes save by themselves
            and show for everyone with this event open.
            {event.layout.usesCharacters &&
              ` There are as many groups as the raid size takes (${groupCount === 1 ? '1 group' : `${groupCount} groups`} of ${groupSize ?? 5} for ${event.raidSize}). Autosort fills them up to that size from the bench, Officers first, with the tanks, healers and DPS that size wants; short of tanks or healers, it asks before switching someone whose character also plays one. It keeps who is already in the groups. Then it rearranges the groups, most important first: ${RAID_GROUP_RULES.map(
                (rule, i) => `(${i + 1}) ${rule.why}`,
              ).join(
                ' ',
              )} It numbers the groups by what most of each is: ${GROUP_ORDER.map((side) => side.label).join(', then ')}. For a raid that splits by group (Onyxia: odd groups left, even right), it first shares the people between the odd and the even groups, as many tanks, healers, melee and ranged on each side, then sorts and numbers each side's groups the same way. Last, it sets Pally Power from the groups and writes which shaman drops which raid totem as the Totems assignment, replacing the one it wrote before. When the location names a raid (Hyjal, Barrow Deeps, Onyxia), it also writes that raid's assignments, one per boss: who removes which debuff, who interrupts, who does a job, which groups stand where. Autosort asks before replacing any of them edited by hand. If someone with one of those jobs signs off, someone of the same role comes in from the bench and they are written again by themselves.`}
            {canSplit &&
              ' Split it to run the raid more than once from these sign-ups: each team has its own groups, leader, Pally Power, setup post and assignments, and Autosort sorts the team shown. The teams share the bench, and someone in one team’s groups can’t be in another’s.'}
            {event.raids.length > 1 &&
              ' Each of the event’s raids has its own setup, and the same people can be in all of them.'}
          </Help>
        </div>
      </div>

      {/* Raid roles: not on members events. */}
      {event.layout.hasRaidRoles && (
        <div className="task-card setup-roles">
          <strong className="field-label">
            Lead and loot
            <Help>
              Shown after their names in the setup. Officers get assist when they sign up; the
              leader never has it, as leading covers it.
            </Help>
          </strong>
          <div className="form-grid">
            <label className="field">
              <span>
                <RoleMark gameVersion={guild.gameVersion} role="LEADER" /> Leader
              </span>
              <Select
                value={leader ?? ''}
                onChange={(v) => changeRoles(() => chooseLeader(v || null))}
              >
                {/* Team 1 always has one (its creator unless changed); a later team may not. */}
                {team !== 1 && <option value="">Nobody</option>}
                {team === 1 && leader && !people.some((p) => p.discordUserId === leader) && (
                  <option value={leader}>{leaderAway(event, leader)} (not signed up)</option>
                )}
                {people.map((entry) => (
                  <option key={entry.id} value={entry.discordUserId}>
                    {entryName(entry)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              <span>
                <RoleMark gameVersion={guild.gameVersion} role="MASTER_LOOTER" /> Master looter
              </span>
              <Select
                value={masterLooter ?? ''}
                onChange={(v) => changeRoles(() => setMasterLooter(v || null))}
              >
                <option value="">None</option>
                {people.map((entry) => (
                  <option key={entry.id} value={entry.discordUserId}>
                    {entryName(entry)}
                  </option>
                ))}
              </Select>
            </label>
            <div className="field">
              <span>
                <RoleMark gameVersion={guild.gameVersion} role="ASSIST" /> Assist
              </span>
              {/* This team's and the bench's: another team's assists are set on its own tab. */}
              <MultiSelect
                options={people
                  .filter((entry) => entry.discordUserId !== leader && !elsewhere(entry.id))
                  .map((entry) => ({ value: entry.id, label: entryName(entry) }))}
                value={assistIds.filter((id) => !elsewhere(id))}
                onChange={(value) =>
                  changeRoles(() => setAssists([...assistIds.filter(elsewhere), ...value]))
                }
                placeholder="Nobody"
              />
            </div>
          </div>
        </div>
      )}

      {/* How many tanks, healers, ranged and melee are in the groups so far: always there, and each
          count as wide as two digits, so placing someone changes only a number. */}
      {event.layout.usesCharacters && (
        <div
          className="setup-counts"
          role="group"
          aria-label={split ? `In ${teamLabel(team)}'s groups so far` : 'In the groups so far'}
        >
          {ROLE_ORDER.map((role) => (
            <span key={role} className="setup-count">
              <RoleMark gameVersion={guild.gameVersion} role={role} />
              <span>{COUNT_LABELS[role]}</span>
              <strong className="setup-count-number">{roleCount(role)}</strong>
            </span>
          ))}
          <span className="setup-count muted">
            <span>In groups</span>
            <strong className="setup-count-number setup-count-total">
              {placed.length}
              {groupSize !== null && `/${groupCount * groupSize}`}
            </strong>
          </span>
        </div>
      )}

      {/* The groups, and the bench: beside them on a wide screen, under them otherwise. */}
      <div className="setup-board">
        <div className="setup-groups">
          {groups.map((group) => {
            // An unlimited group shows who is in it plus one empty place to drop the next person.
            const used = Object.values(places).filter((p) => p.team === team && p.group === group);
            const slots =
              groupSize ?? (used.length === 0 ? 0 : Math.max(...used.map((p) => p.slot)) + 1) + 1;
            return (
              <section
                key={group}
                className={groupSize === null ? 'setup-group setup-group-open' : 'setup-group'}
              >
                {/* "Group 1:", as in the post ("Invited (7):" for one unlimited group). */}
                <h4>
                  {groupTitle(group)}
                  {groupSize === null && <span className="muted"> ({used.length})</span>}:
                </h4>
                {Array.from({ length: slots }, (_, slot) => {
                  const id = at(group, slot);
                  const entry = id ? byId.get(id) : undefined;
                  return (
                    <div
                      key={slot}
                      className={selected && !entry ? 'setup-slot setup-slot-target' : 'setup-slot'}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => onDrop(e, { group, slot })}
                      onClick={() => selected && moveTo(selected, group, slot)}
                    >
                      {entry ? (
                        chip(entry)
                      ) : (
                        <span className="setup-empty">
                          {groupSize === null ? 'Drop here' : 'Empty'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </section>
            );
          })}
        </div>

        <section
          className={selected && places[selected] ? 'setup-bench setup-slot-target' : 'setup-bench'}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => onDrop(e, 'bench')}
          onClick={() => selected && places[selected] && toBench(selected)}
          title={split ? 'The teams share the bench.' : undefined}
        >
          <h4>
            Bench <span className="muted">({bench.length})</span>
          </h4>
          {bench.length === 0 ? (
            <p className="muted">
              {groupSize === null
                ? `Everyone who signed up is in ${groupName}.`
                : 'Everyone who signed up is in a group.'}
            </p>
          ) : (
            <div className="setup-bench-list">{bench.map(chip)}</div>
          )}
        </section>
      </div>

      <div className="task-card">
        <strong>In Discord</strong>
        <p className="muted">
          {whose.length
            ? `Each ${split ? 'team' : 'raid'}’s ${event.layout.setupTitle.toLowerCase()} list is posted as its own message (“${whose.join(' · ')}” in its title), replying to the event’s post.`
            : `The ${event.layout.setupTitle.toLowerCase()} list is posted as its own message, replying to the event’s post.`}
          {shown.setupPostUrl && (
            <>
              {' '}
              <a href={shown.setupPostUrl} target="_blank" rel="noreferrer">
                Open the posted setup
              </a>
            </>
          )}
        </p>
        <label className="field-toggle">
          <input
            type="checkbox"
            checked={mention}
            onChange={(e) => setMentions((current) => ({ ...current, [team]: e.target.checked }))}
          />
          {groupSize === null
            ? `Mention (ping) everyone in ${groupName}`
            : 'Mention (ping) the players in groups'}
        </label>
        {event.layout.usesCharacters && (
          <label className="field-toggle">
            <input
              type="checkbox"
              checked={showBench}
              onChange={(e) => setBenches((current) => ({ ...current, [team]: e.target.checked }))}
            />
            List the bench too (never pinged)
          </label>
        )}
        <div className="settings-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || event.publishAt !== null}
            title={event.publishAt ? 'The event isn’t posted yet: post it first.' : undefined}
            onClick={() =>
              run(async () => {
                if (dirty) await save();
                await postSetup(guild.id, event.id, {
                  mention,
                  // A members event's bench is who wasn't invited: never listed.
                  bench: event.layout.usesCharacters && showBench,
                  raid: event.raid,
                  team,
                });
              })
            }
          >
            {shown.setupPostUrl
              ? 'Update the post'
              : whose.length
                ? `Post ${whose.join(' ')}’s list`
                : `Post the ${event.layout.setupTitle.toLowerCase()} list`}
          </button>
          {shown.setupPostUrl && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() =>
                void confirm({
                  title: whose.length
                    ? `Remove ${whose.join(' ')}’s list from Discord?`
                    : `Remove the ${event.layout.setupTitle.toLowerCase()} list from Discord?`,
                  message: 'The message is deleted. It stays here and can be posted again.',
                  confirmLabel: 'Remove',
                  danger: true,
                }).then(
                  (ok) => ok && run(() => removeSetupPost(guild.id, event.id, event.raid, team)),
                )
              }
            >
              Remove from Discord
            </button>
          )}
        </div>
        {/* Always there once posted: ticking the box doesn't add a line. */}
        {shown.setupPostUrl && (
          <p className="muted">
            Mentions only ping when a message is first posted: to ping after changing this, remove
            the setup and post it again.
          </p>
        )}
      </div>
    </div>
  );
}
