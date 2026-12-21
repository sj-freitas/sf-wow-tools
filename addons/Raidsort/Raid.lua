-- Raidsort: what is done in the game. Sorting moves people a batch at a time and waits for the
-- raid to update before looking again (moving is not instant), until everyone is in place; then
-- it hands out the raid roles. Inviting asks everyone in the setup who isn't in the group yet.
-- Invite & Sort does both: it invites, then sorts again each time someone joins. Its click also
-- makes the main tanks (the game takes those only from a click: see Raid.assignmentMacro).

local _, ns = ...
local Core = ns.Core
local Raid = {}
ns.Raid = Raid

-- Rounds of moves before giving up (each round fixes most of the raid; a few are plenty).
local MAX_ROUNDS = 10
-- How long to wait for the raid to update after a round of moves, at most.
local ROUND_TIMEOUT = 2
-- After an update, wait this long for more of them before looking again.
local SETTLE = 0.3
-- Invite & Sort keeps sorting as people join for this long (invites expire after a while too).
local FOLLOW_TIME = 120
-- Auto-Invite invites everyone missing this often, from invitesAt until startsAt.
local AUTO_EVERY = 60

-- Classic and newer clients name these differently; use whichever this one has.
local InviteUnit = (C_PartyInfo and C_PartyInfo.InviteUnit) or InviteUnit
local ConvertToRaid = (C_PartyInfo and C_PartyInfo.ConvertToRaid) or ConvertToRaid

-- Master loot. Classic has GetLootMethod/SetLootMethod with "master"; newer clients have them in
-- C_PartyInfo with Enum.LootMethod numbers. Forever's client is built on the newer one and its
-- master looter window was removed (1.60.1 API changes), so master loot may not exist there at
-- all: setting it is tried, and a client without it is told, not an error.
local MASTER = Enum and Enum.LootMethod and (Enum.LootMethod.Masterlooter or Enum.LootMethod.MasterLooter)
local GetLootMethod = GetLootMethod or (C_PartyInfo and C_PartyInfo.GetLootMethod)
local SetLootMethod = SetLootMethod or (C_PartyInfo and C_PartyInfo.SetLootMethod)
local function isMasterLoot(method) return method == "master" or (MASTER ~= nil and method == MASTER) end

-- Group roles (UnitRole in the client's API documentation): the leader or an assistant may set
-- anyone's, as the raid frames' Set Role menu does. Where the game keeps a player's identity
-- secret (some maps), their role is a secret value: read as unknown, and set again.
local function readable(value)
    return value ~= nil and not (issecretvalue and issecretvalue(value))
end
local function roleOf(unit)
    if not UnitGroupRolesAssigned then return nil end
    local ok, role = pcall(UnitGroupRolesAssigned, unit)
    if ok and readable(role) then return role end
    return nil
end
local function assignedTo(assignment, unit)
    if not GetPartyAssignment then return false end
    local ok, yes = pcall(GetPartyAssignment, assignment, unit)
    return ok and readable(yes) and yes and true or false
end
--- Sets `unit`'s group role ("TANK", "HEALER", "DAMAGER"); false when this game won't.
local function setRole(unit, role)
    if not UnitSetRole then return false end
    return (pcall(UnitSetRole, unit, role))
end

--- Makes `name` master looter; false when this client can't.
local function setMasterLooter(name)
    if not SetLootMethod then return false end
    local method = (SetLootMethod == _G.SetLootMethod) and "master" or MASTER
    if method == nil then return false end
    return (pcall(SetLootMethod, method, name))
end

local function say(message, ...)
    print("|cff33ff99GuildAssistant RaidSort|r: " .. message:format(...))
end
Raid.say = say

local function list(names)
    return table.concat(names, ", ")
end

--- Everyone in the raid, as Core works with them.
local function readRoster()
    local roster = {}
    for index = 1, MAX_RAID_MEMBERS or 40 do
        local name, rank, group = GetRaidRosterInfo(index)
        if name then
            local unit = "raid" .. index
            roster[#roster + 1] = {
                index = index,
                unit = unit,
                name = name,
                group = group,
                rank = rank,
                -- "WARRIOR", "PALADIN", … (only the Pally Power config needs it).
                class = UnitClassBase and UnitClassBase(unit) or (UnitClass and select(2, UnitClass(unit))) or nil,
                mainTank = assignedTo("MAINTANK", unit),
                mainAssist = assignedTo("MAINASSIST", unit),
                role = roleOf(unit),
                mark = GetRaidTargetIndex(unit),
                isMe = UnitIsUnit(unit, "player"),
            }
        end
    end
    return roster
end

--- Who is master looter now: nil unless the loot method is master loot.
local function currentLootMaster()
    if not GetLootMethod then return nil end
    local ok, method, partyIndex, raidIndex = pcall(GetLootMethod)
    if not ok or not isMasterLoot(method) then return nil end
    if raidIndex then
        local name = GetRaidRosterInfo(raidIndex)
        return name
    end
    if partyIndex == 0 then return UnitName("player") end
    if partyIndex then return UnitName("party" .. partyIndex) end
    return nil
end

local sorting -- { setup, rounds, token } while a sort runs
local following -- { setup, members, token } while Invite & Sort waits for people to join
-- Who the last click made main tank or main assist (name key -> true): the raid may not show it
-- yet when the sort ends, and they aren't to be asked for again.
local clicked = {}

-- Main tanks and main assists: the game sets them only from Blizzard's own code (the raid
-- frames' menu, the /maintank and /mainassist commands, a secure button), never from an addon's.
-- So Invite & Sort is a button that runs a macro of those commands when it is clicked
-- (InsecureActionButtonTemplate, UI.lua): this is the macro, for the setup's main tanks and
-- main assists in the raid who aren't yet. Nil when there are none, or the click can't set them.
function Raid.assignmentMacro(setup)
    clicked = {}
    if not setup or not IsInRaid() or InCombatLockdown() then return nil end
    if not (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then return nil end
    local roster = readRoster()
    local list = Core.assignments(roster, Core.match(setup, roster))
    for _, item in ipairs(list) do clicked[Core.key(roster[item.i].name)] = true end
    return Core.assignmentMacro(roster, list, {
        MAINTANK = SLASH_MAINTANKON1 or "/maintank",
        MAINASSIST = SLASH_MAINASSISTON1 or "/mainassist",
    })
end

local function finish(roster, matched, plan)
    local me = { leader = UnitIsGroupLeader("player"), assist = UnitIsGroupAssistant("player") }
    local actions, skipped = Core.roleActions(roster, matched, me, currentLootMaster())
    local noMasterLoot, noRoles = false, false
    for _, action in ipairs(actions) do
        local person = roster[action.i]
        if action.op == "assist" then
            PromoteToAssistant(person.unit)
        elseif action.op == "role" then
            if not setRole(person.unit, action.role) then noRoles = true end
        elseif action.op == "mark" then
            SetRaidTarget(person.unit, action.mark)
        elseif action.op == "masterLooter" then
            noMasterLoot = not setMasterLooter(person.name)
        elseif action.op == "leader" then
            PromoteToLeader(person.unit)
        end
    end

    if following and #plan.missing > 0 then
        -- Still waiting for some to join: a short line, the full report once everyone is in.
        return say("Sorted; waiting for: %s.", list(plan.missing))
    end
    following = nil
    say("Raid sorted.")
    if #plan.missing > 0 then say("Not in the raid: %s.", list(plan.missing)) end
    if #plan.extras > 0 then say("Not in the setup (put in the free places): %s.", list(plan.extras)) end
    if #skipped > 0 then say("Only the raid leader can set: %s.", list(skipped)) end
    if noMasterLoot then say("Couldn't set master loot: this game doesn't seem to have it.") end
    if noRoles then say("Couldn't set the tank, healer and DPS roles: this game doesn't let addons.") end
    -- Main tanks and main assists who joined after the click (or a sort that wasn't one).
    local unset = {}
    for _, item in ipairs(Core.assignments(roster, matched)) do
        local person = roster[item.i]
        if not clicked[Core.key(person.name)] then
            unset[#unset + 1] = (item.assignment == "MAINTANK" and "main tank " or "main assist ") .. person.name
        end
    end
    if #unset > 0 then
        say("Press Invite & Sort again to set %s: the game sets them only on a click.", list(unset))
    end
end

local function round()
    if not sorting then return end
    if not IsInRaid() then
        sorting = nil
        return say("Stopped: you're no longer in a raid.")
    end
    local roster = readRoster()
    local matched = Core.match(sorting.setup, roster)
    local plan = Core.plan(sorting.setup, roster, matched)
    local moves = Core.moves(roster, plan.desired)
    if #moves == 0 then
        sorting = nil
        return finish(roster, matched, plan)
    end
    sorting.rounds = sorting.rounds + 1
    if sorting.rounds > MAX_ROUNDS then
        sorting = nil
        return say("Couldn't get everyone into place; press Invite & Sort again.")
    end
    for _, move in ipairs(moves) do
        if move.op == "move" then
            SetRaidSubgroup(roster[move.i].index, move.group)
        else
            SwapRaidSubgroup(roster[move.i].index, roster[move.j].index)
        end
    end
    -- Look again once the raid has updated, or after a while if no update comes.
    Raid.lookAgain(ROUND_TIMEOUT)
end

--- Looks at the raid again after `delay` seconds, unless something asks sooner.
function Raid.lookAgain(delay)
    if not sorting then return end
    sorting.token = sorting.token + 1
    local token = sorting.token
    C_Timer.After(delay, function()
        if sorting and sorting.token == token then round() end
    end)
end

function Raid.sort(setup)
    if not IsInRaid() then return say("You need to be in a raid to sort it.") end
    if not (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then
        return say("Only the raid leader or an assistant can sort the raid.")
    end
    if InCombatLockdown() then return say("You can't sort the raid in combat.") end
    sorting = { setup = setup, rounds = 0, token = 0 }
    round()
end

--- Sends the setup's Pally Power config to the paladins' PallyPower (see Pally.lua).
function Raid.blessings(setup)
    if not setup.blessings then
        return say("This setup has no Pally Power blessings in it.")
    end
    if not IsInRaid() then return say("You need to be in a raid to send the blessings.") end
    local roster = readRoster()
    local plan = ns.Pally.plan(setup, roster, Core.match(setup, roster), ns.Pally.classColumn)
    if plan.paladins == 0 then
        return say("None of the setup's paladins is in the raid: %s.", list(plan.missing))
    end
    local ok, problem = ns.Pally.apply(plan)
    if not ok then return say("Couldn't send the blessings: %s", problem) end
    say("Blessings sent to PallyPower: %d paladin%s, %d player override%s.",
        plan.paladins, plan.paladins == 1 and "" or "s",
        plan.overrides, plan.overrides == 1 and "" or "s")
    if #plan.missing > 0 then say("Not in the raid: %s.", list(plan.missing)) end
    if #plan.unplaced > 0 then say("PallyPower has no column for: %s.", list(plan.unplaced)) end
    say("Paladins the config says nothing about were cleared, as PallyPower's own Preset does.")
end

-- Raid warnings: a setup's messages (the event's assignments), posted line by line.
-- Newer clients have the chat in C_ChatInfo; Classic has the global.
local SendChat = (C_ChatInfo and C_ChatInfo.SendChatMessage) or SendChatMessage
-- Between two lines: the chat drops a burst of messages.
local CHAT_GAP = 0.3

--- Where a message goes: raid warnings for the leader or an assistant of a raid, else the raid or
--- party chat (a raid warning needs lead or assist); nil out of a group.
function Raid.warningChannel()
    if IsInRaid() then
        if UnitIsGroupLeader("player") or UnitIsGroupAssistant("player") then return "RAID_WARNING" end
        return "RAID"
    end
    if IsInGroup() then return "PARTY" end
    return nil
end

--- Every unit the client can see that could be a boss to mark: what is targeted, what the mouse
--- is over, the nameplates where the client has them, and what everyone in the group is on.
--- Each is `{ unit, name, mark }`, `mark` being the marker already on it. The same unit can be
--- reached by two tokens; `Core.markPlan` marks one per mob, so that is harmless.
local function unitsInSight()
    local seen, tokens = {}, { "target", "mouseover", "focus" }
    -- Nameplates: Classic has them as units, and a client that hasn't simply answers nothing.
    for i = 1, 40 do tokens[#tokens + 1] = "nameplate" .. i end
    if IsInRaid() then
        for i = 1, 40 do tokens[#tokens + 1] = "raid" .. i .. "target" end
    else
        tokens[#tokens + 1] = "playertarget"
        for i = 1, 4 do tokens[#tokens + 1] = "party" .. i .. "target" end
    end
    for _, unit in ipairs(tokens) do
        if UnitExists and UnitExists(unit) then
            local name = UnitName and UnitName(unit)
            if name then
                seen[#seen + 1] = {
                    unit = unit,
                    name = name,
                    mark = GetRaidTargetIndex and GetRaidTargetIndex(unit) or nil,
                }
            end
        end
    end
    return seen
end

--- Puts the message's raid markers on the bosses it names, out of what the client can see right
--- now (`Core.markPlan`). Marking needs lead or assist in a raid, as the game has it. Says what
--- it couldn't find, once, so a boss out of sight is not a silent miss. Gives back how many it
--- marked.
function Raid.mark(setup, index)
    local message = setup and setup.messages and setup.messages[index]
    local marks = message and message.marks
    if not marks or #marks == 0 then return 0 end
    if not SetRaidTarget then return 0 end
    if IsInRaid() and not (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then
        say("Markers need lead or assist, so %s wasn't marked.", message.title)
        return 0
    end
    local plan = Core.markPlan(marks, unitsInSight())
    local marked = 0
    for _, action in ipairs(plan.actions) do
        if pcall(SetRaidTarget, action.unit, action.mark) then marked = marked + 1 end
    end
    if #plan.missing > 0 then
        say("Not in sight to mark: %s. Press it again once they are.", list(plan.missing))
    end
    return marked
end

--- Posts the setup's message number `index`: each of its lines, one after the other (its title
--- only names its button: Guild Assistant starts each line with what it is about), and puts its
--- raid markers on the bosses it names. True when it started posting.
function Raid.post(setup, index)
    local message = setup and setup.messages and setup.messages[index]
    if not message then
        say("This setup has no message %s.", tostring(index))
        return false
    end
    local channel = Raid.warningChannel()
    if not channel then
        say("Join a group first: there is nobody to post %s to.", message.title)
        return false
    end
    -- Newer clients lock the chat for addons during some encounters.
    if C_ChatInfo and C_ChatInfo.InChatMessagingLockdown and C_ChatInfo.InChatMessagingLockdown() then
        say("The chat is locked right now (an encounter): post %s after it.", message.title)
        return false
    end
    local queue = {}
    local function add(text)
        for _, piece in ipairs(Core.chatLines(text)) do queue[#queue + 1] = piece end
    end
    for _, line in ipairs(message.lines) do add(line) end
    local i = 0
    local function sendNext()
        i = i + 1
        if not queue[i] then return end
        if not pcall(SendChat, queue[i], channel) then
            return say("Couldn't post: %s", queue[i])
        end
        if queue[i + 1] then C_Timer.After(CHAT_GAP, sendNext) end
    end
    sendNext()
    Raid.mark(setup, index)
    if channel ~= "RAID_WARNING" then
        say("Posted %s in %s chat: a raid warning needs lead or assist.", message.title,
            channel == "RAID" and "raid" or "party")
    end
    return true
end

-- Inviting: a party holds 5, so invite 4, make it a raid once someone joins, then the rest.
local inviting -- names still to invite

local function groupNames()
    local names = {}
    if IsInRaid() then
        for index = 1, MAX_RAID_MEMBERS or 40 do
            local name = GetRaidRosterInfo(index)
            if name then names[#names + 1] = { name = name } end
        end
    else
        names[1] = { name = UnitName("player") }
        for index = 1, 4 do
            local name = UnitName("party" .. index)
            if name then names[#names + 1] = { name = name } end
        end
    end
    return names
end

local function sendInvites()
    if not inviting then return end
    local room = IsInRaid() and #inviting or math.max(0, 5 - math.max(GetNumGroupMembers(), 1))
    local sent = {}
    while #sent < room and #inviting > 0 do
        local name = table.remove(inviting, 1)
        InviteUnit(name)
        sent[#sent + 1] = name
    end
    if #inviting == 0 then inviting = nil end
    return sent
end

--- Invites everyone in the setup who isn't in the group: false when it can't.
function Raid.invite(setup)
    if IsInGroup() and not (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then
        say("Only the leader or an assistant can invite.")
        return false
    end
    local people = groupNames()
    local matched = Core.match(setup, people)
    local inGroup = {}
    for _, member in pairs(matched) do inGroup[member] = true end
    inviting = {}
    for _, member in ipairs(setup.members) do
        if not inGroup[member] then inviting[#inviting + 1] = member.name end
    end
    if #inviting == 0 then
        inviting = nil
        say("Everyone in the setup is already in the group.")
        return true
    end
    local total = #inviting
    local sent = sendInvites()
    if inviting then
        say("Invited %d of %d; the rest once the group becomes a raid.", #sent, total)
    else
        say("Invited %d: %s.", #sent, list(sent))
    end
    return true
end

-- Auto-Invite ---------------------------------------------------------------------------------

local auto -- { setup, token } while on
-- Who whispered "inv" and was invited, until they join: the raid is sorted then.
local whispered = {} -- setup member -> the setup

-- The realm's clock (Unix seconds), else this computer's.
local function now() return (GetServerTime and GetServerTime()) or time() end

local function missingCount(setup)
    local matched = Core.match(setup, groupNames())
    local inGroup = 0
    for _ in pairs(matched) do inGroup = inGroup + 1 end
    return #setup.members - inGroup
end

local function autoTick(token)
    if not auto or auto.token ~= token then return end
    local setup = auto.setup
    local step = Core.autoInviteStep(setup, now(), missingCount(setup))
    if step == "started" then
        auto = nil
        say("The raid has started: Auto-Invite is off.")
    elseif step == "everyone" then
        auto = nil
        say("Everyone in the setup is in the group: Auto-Invite is off.")
    else
        if step == "invite" and not InCombatLockdown() then Raid.invite(setup) end
        C_Timer.After(AUTO_EVERY, function() autoTick(token) end)
    end
    if ns.UI and ns.UI.refresh then ns.UI.refresh() end
end

--- Whether Auto-Invite is on.
function Raid.autoInviting() return auto ~= nil end

--- Turns Auto-Invite on or off for the setup: every minute from its invitesAt until its startsAt
--- (or until everyone is in), it invites everyone missing.
function Raid.setAutoInvite(setup, on)
    if not on then
        if auto then say("Auto-Invite is off.") end
        auto = nil
        whispered = {}
        return
    end
    if not (setup and setup.invitesAt) then
        say("This setup has no invite time: export it again from an event with one.")
        return
    end
    local token = (auto and auto.token or 0) + 1
    auto = { setup = setup, token = token }
    local until_ = setup.startsAt and (" until %s"):format(date("%H:%M", setup.startsAt)) or ""
    say("Auto-Invite is on: invites every minute from %s%s.", date("%H:%M", setup.invitesAt), until_)
    autoTick(token)
end

--- Whether `member` of the setup is in the group.
local function inGroup(setup, member)
    for _, found in pairs(Core.match(setup, groupNames())) do
        if found == member then return true end
    end
    return false
end

--- A whisper (CHAT_MSG_WHISPER). While Auto-Invite is on, "inv" from someone in its setup who
--- isn't in the group invites them (their name as the setup has it), and the raid is sorted once
--- they join. Anyone else gets nothing; the chat says why, with the name the game gave.
function Raid.onWhisper(text, sender)
    if not auto or type(sender) ~= "string" or not Core.isInviteWhisper(text) then return end
    local setup = auto.setup
    local member = Core.whisperer(setup, sender)
    if not member then return say("%s whispered inv: not in the setup, not invited.", sender) end
    if inGroup(setup, member) then return end
    if IsInGroup() and not (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then
        return say("%s whispered inv: only the leader or an assistant can invite.", sender)
    end
    whispered[member] = setup
    inviting = inviting or {}
    for i = #inviting, 1, -1 do
        if inviting[i] == member.name then table.remove(inviting, i) end
    end
    table.insert(inviting, 1, member.name)
    local sent = sendInvites() or {}
    local as = Core.key(sender) == member.key and "" or (" (as %s)"):format(sender)
    if sent[1] == member.name then
        return say("Invited %s: whispered inv%s.", member.name, as)
    end
    -- A full party: a raid has room.
    if UnitIsGroupLeader("player") then ConvertToRaid() end
    say("Invited %s once the group is a raid: whispered inv%s.", member.name, as)
end

--- After a change in the group: sorts the raid for whoever whispered "inv" and has joined, once.
--- A party is made a raid first (by its leader); a sort already running takes them in.
local function sortWhisperers()
    local setup
    for member, of in pairs(whispered) do
        if inGroup(of, member) then setup = of end
    end
    if not setup then return end
    if not IsInRaid() then
        -- Unless the invites waiting for a raid already make it one (onRosterUpdate).
        if not inviting and UnitIsGroupLeader("player") then ConvertToRaid() end
        return
    end
    if InCombatLockdown() or not (UnitIsGroupLeader("player") or UnitIsGroupAssistant("player")) then
        return
    end
    for member, of in pairs(whispered) do
        if inGroup(of, member) then whispered[member] = nil end
    end
    if not sorting and not following then Raid.sort(setup) end
end

--- Invites everyone missing, makes the group a raid, and sorts it: now if it's a raid already,
--- and again each time someone joins, until everyone is in or FOLLOW_TIME runs out.
function Raid.inviteAndSort(setup)
    if InCombatLockdown() then return say("You can't sort the raid in combat.") end
    if not Raid.invite(setup) then return end
    local token = (following and following.token or 0) + 1
    following = { setup = setup, members = -1, token = token }
    C_Timer.After(FOLLOW_TIME, function()
        if following and following.token == token then
            following = nil
            say("Stopped waiting for invites; press Invite & Sort again for anyone joining later.")
            -- One last sort, for the full report of who is missing and what couldn't be set.
            if IsInRaid() and not sorting then Raid.sort(setup) end
        end
    end)
    Raid.followUp()
end

--- Invite & Sort: sorts when the raid has someone new (not on every change, as sorting causes
--- changes of its own).
function Raid.followUp()
    if not following or sorting or not IsInRaid() or InCombatLockdown() then return end
    local members = GetNumGroupMembers()
    if members == following.members then return end
    following.members = members
    Raid.sort(following.setup)
end

--- The group changed: carry on sorting or inviting.
function Raid.onRosterUpdate()
    if sorting then Raid.lookAgain(SETTLE) end
    if inviting then
        if IsInGroup() and not IsInRaid() then
            if UnitIsGroupLeader("player") then ConvertToRaid() end
        elseif IsInRaid() then
            local sent = sendInvites()
            if sent and #sent > 0 then say("Invited %d more: %s.", #sent, list(sent)) end
        end
    end
    -- Once a sort ends (or none runs), sort for whoever just joined.
    if following then C_Timer.After(SETTLE, Raid.followUp) end
    if next(whispered) then sortWhisperers() end
end
