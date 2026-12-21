-- Tests of Raidsort/Raid.lua against a fake raid (the game's raid API, timers and events).
-- Run with `npm test` in addons/ (or any Lua 5.1+ from addons/: lua dev/Raidsort/raid.spec.lua).

local raid, timers, later, calls, printed = {}, {}, {}, {}, {}
local function reset(members)
    raid, timers, later, calls, printed = {}, {}, {}, {}, {}
    for i, m in ipairs(members) do raid[i] = { name = m[1], group = m[2], rank = m[3] or 0, role = m[4] } end
end

-- The game API Raid.lua uses -------------------------------------------------------------------
MAX_RAID_MEMBERS = 40
-- Long timers (giving up after minutes) wait in `later`, for a test to fire them.
C_Timer = {
    After = function(delay, fn)
        local queue = delay >= 60 and later or timers
        queue[#queue + 1] = fn
    end,
}
function GetNumGroupMembers() return #raid end
function InviteUnit(name) calls[#calls + 1] = "InviteUnit:" .. name end
function print(text) printed[#printed + 1] = text end
function IsInRaid() return true end
function IsInGroup() return true end
function InCombatLockdown() return false end
function UnitIsGroupLeader() return raid[1].rank == 2 end
function UnitIsGroupAssistant() return raid[1].rank == 1 end
function UnitIsUnit(unit, other) return unit == "raid1" and other == "player" end
function GetRaidRosterInfo(i)
    local m = raid[i]
    if m then return m.name, m.rank, m.group end
end
function GetPartyAssignment() return false end
function GetLootMethod() return "group" end
-- Group roles: what the raid frames show (NONE until someone sets one), and setting them.
local function member(unit) return raid[tonumber(unit:match("^raid(%d+)$"))] end
function UnitGroupRolesAssigned(unit) return member(unit).role or "NONE" end
function UnitSetRole(unit, role)
    calls[#calls + 1] = "UnitSetRole:" .. unit .. "," .. role
    member(unit).role = role
    return true
end
local function count(g)
    local n = 0
    for _, m in ipairs(raid) do if m.group == g then n = n + 1 end end
    return n
end
function SetRaidSubgroup(i, g)
    calls[#calls + 1] = "move"
    if count(g) < 5 then raid[i].group = g end -- the game ignores a move into a full group
end
function SwapRaidSubgroup(i, j)
    calls[#calls + 1] = "swap"
    raid[i].group, raid[j].group = raid[j].group, raid[i].group
end
for _, name in ipairs({ "PromoteToAssistant", "PromoteToLeader", "SetPartyAssignment", "SetRaidTarget" }) do
    _G[name] = function(...) calls[#calls + 1] = name .. ":" .. table.concat({ ... }, ",") end
end
function SetLootMethod(method, name) calls[#calls + 1] = "SetLootMethod:" .. method .. "," .. name end
-- The realm's clock, which a test sets (Auto-Invite).
local clock = 0
function GetServerTime() return clock end
function date(format, at) return ("%s@%d"):format(format, at) end
-- What the client can see around the player: a unit token -> its name and the marker on it.
-- `nearby` is set by the tests that mark bosses; otherwise there is nothing but the player.
nearby = {}
function UnitName(unit)
    if nearby[unit] then return nearby[unit].name end
    return raid[1] and raid[1].name
end
function UnitExists(unit) return nearby[unit] ~= nil end
function GetRaidTargetIndex(unit) return nearby[unit] and nearby[unit].mark or nil end
-- The chat: what was sent ("CHANNEL:text"), and whether the client has it locked (an encounter).
local chat, lockdown = {}, false
function SendChatMessage(text, channel) chat[#chat + 1] = channel .. ":" .. text end
C_ChatInfo = { InChatMessagingLockdown = function() return lockdown end }

local ns = {}
assert(loadfile("Raidsort/Core.lua"))("Raidsort", ns)
assert(loadfile("Raidsort/Raid.lua"))("Raidsort", ns)
local Core, Raid = ns.Core, ns.Raid

-- Runs what is waiting, as the game would: the raid updates after moves, then timers fire.
local function runGame()
    for _ = 1, 50 do
        if #timers == 0 then return end
        Raid.onRosterUpdate()
        local due = timers
        timers = {}
        for _, fn in ipairs(due) do fn() end
    end
    error("never finished")
end

local passed, failed = 0, 0
local function it(name, fn)
    local ok, err = pcall(fn)
    if ok then passed = passed + 1 else failed = failed + 1; io.write("FAIL ", name, "\n     ", tostring(err), "\n") end
end
local function has(list, text)
    for _, item in ipairs(list) do if item:find(text, 1, true) then return true end end
    error(("no %q in:\n  %s"):format(text, table.concat(list, "\n  ")), 2)
end

it("sorts a raid over rounds and then hands out the roles", function()
    reset({ { "Me", 1, 2 }, { "Tank", 2 }, { "Healer", 2 }, { "Loot", 3 }, { "Dps", 1 }, { "Stranger", 1 } })
    local setup = assert(Core.read([[{
        { "Me", { name = "Tank", mainTank = true, mark = "skull" } },
        { { name = "Healer", assist = true }, "Dps", "Loot" },
        masterLooter = "Loot", leader = "Healer",
    }]]))
    Raid.sort(setup)
    runGame()
    local where = {}
    for _, m in ipairs(raid) do where[m.name] = m.group end
    assert(where.Me == 1 and where.Tank == 1, "group 1")
    assert(where.Healer == 2 and where.Dps == 2, "group 2")
    has(printed, "Raid sorted.")
    has(printed, "Not in the setup (put in the free places): Stranger")
    has(calls, "PromoteToAssistant:raid3")
    has(calls, "SetRaidTarget:raid2,8")
    -- Only a click sets a main tank (Raid.assignmentMacro): a sort says so, and doesn't try.
    has(printed, "Press Invite & Sort again to set main tank Tank: the game sets them only on a click.")
    for _, call in ipairs(calls) do assert(not call:find("SetPartyAssignment"), "tried: " .. call) end
    has(calls, "SetLootMethod:master,Loot")
    assert(calls[#calls] == "PromoteToLeader:raid3", "the leader changes last, got " .. calls[#calls])
end)

it("only changes the loot when the master looter is in the raid", function()
    reset({ { "Me", 1, 2 }, { "Other", 1 } })
    Raid.sort(assert(Core.read('{ { "Me", "Other", "Looter" }, masterLooter = "Looter", assists = { "Other" } }')))
    runGame()
    has(printed, "Not in the raid: Looter")
    has(calls, "PromoteToAssistant:raid2")
    for _, call in ipairs(calls) do assert(not call:find("SetLootMethod"), "loot changed: " .. call) end
end)

it("says so when the game has no master loot", function()
    reset({ { "Me", 1, 2 }, { "Looter", 1 } })
    local real = SetLootMethod
    SetLootMethod = function() error("no master loot here") end
    assert(loadfile("Raidsort/Raid.lua"))("Raidsort", ns) -- picks up the client's functions again
    Raid = ns.Raid
    Raid.sort(assert(Core.read('{ { "Me", "Looter" }, masterLooter = "Looter" }')))
    runGame()
    has(printed, "Raid sorted.")
    has(printed, "Couldn't set master loot")
    SetLootMethod = real
end)

it("refuses to sort for someone who isn't leader or assistant", function()
    reset({ { "Me", 1, 0 }, { "Other", 2, 2 } })
    Raid.sort(assert(Core.read('{ { "Other" } }')))
    has(printed, "Only the raid leader or an assistant")
    assert(#calls == 0, "nothing moved")
end)

it("Invite & Sort invites who is missing and sorts again as they join", function()
    reset({ { "Me", 2, 2 }, { "Tank", 1 } })
    Raid.inviteAndSort(assert(Core.read('{ { "Me", "Tank", "Healer" } }')))
    has(calls, "InviteUnit:Healer")
    runGame()
    has(printed, "Sorted; waiting for: Healer")
    assert(raid[1].group == 1, "sorted before everyone is in")
    raid[3] = { name = "Healer", group = 4, rank = 0 }
    Raid.onRosterUpdate()
    runGame()
    assert(raid[3].group == 1, "the one who joined is sorted too")
    has(printed, "Raid sorted.")
    assert(not printed[#printed]:find("Not in the raid"), "everyone is in")
end)

it("Invite & Sort stops waiting after a while, with a last full sort", function()
    reset({ { "Me", 1, 2 } })
    Raid.inviteAndSort(assert(Core.read('{ { "Me", "Late" } }')))
    runGame()
    for _, fn in ipairs(later) do fn() end
    runGame()
    has(printed, "Stopped waiting for invites")
    has(printed, "Not in the raid: Late")
end)

it("Auto-Invite waits for the invite time, invites each minute, and stops at the start", function()
    reset({ { "Me", 1, 2 } })
    local setup = assert(Core.read('{ { "Me", "Tank", "Healer" }, startsAt = 2000, invitesAt = 1100 }'))
    clock = 1000
    Raid.setAutoInvite(setup, true)
    has(printed, "Auto-Invite is on")
    assert(#calls == 0, "nothing before the invite time")
    assert(#later == 1, "checks again in a minute")

    clock = 1100
    local tick = table.remove(later, 1)
    tick()
    has(calls, "InviteUnit:Tank")
    has(calls, "InviteUnit:Healer")
    assert(#later == 1, "and again in a minute")

    clock = 2000
    tick = table.remove(later, 1)
    tick()
    has(printed, "The raid has started: Auto-Invite is off.")
    assert(#later == 0, "stopped")
    assert(not Raid.autoInviting())
end)

it("Auto-Invite stops once everyone is in, and needs an invite time", function()
    reset({ { "Me", 1, 2 }, { "Tank", 1 } })
    clock = 1500
    Raid.setAutoInvite(assert(Core.read('{ { "Me", "Tank" }, startsAt = 2000, invitesAt = 1100 }')), true)
    has(printed, "Everyone in the setup is in the group: Auto-Invite is off.")
    assert(#later == 0)

    reset({ { "Me", 1, 2 } })
    Raid.setAutoInvite(assert(Core.read('{ { "Me", "Tank" } }')), true)
    has(printed, "has no invite time")
    assert(not Raid.autoInviting())
end)

-- A whispered "inv" ----------------------------------------------------------------------------

-- Auto-Invite on, before the invite time (so it invites nobody by itself).
local function autoOn(setupText)
    local setup = assert(Core.read(setupText))
    clock = 1000
    Raid.setAutoInvite(setup, true)
    return setup
end
local WHISPER_SETUP = '{ { "Me", "Shivan Darkwhisp" }, { "Wwolf Grimm" }, startsAt = 2000, invitesAt = 1100 }'

it("invites someone in the setup who whispers inv, and sorts the raid once they join", function()
    reset({ { "Me", 1, 2 }, { "Wwolf Grimm", 1 } })
    autoOn(WHISPER_SETUP)
    Raid.onWhisper(" INV ", "Shivan Darkwhisp")
    has(calls, "InviteUnit:Shivan Darkwhisp")
    has(printed, "Invited Shivan Darkwhisp: whispered inv.")
    raid[3] = { name = "Shivan Darkwhisp", group = 3, rank = 0 }
    Raid.onRosterUpdate()
    runGame()
    assert(raid[3].group == 1 and raid[2].group == 2, "sorted")
    has(printed, "Raid sorted.")
    -- Once: a later change doesn't sort again for them.
    local sorted = #printed
    Raid.onRosterUpdate()
    runGame()
    assert(#printed == sorted, "sorted once")
end)

it("knows them by the setup's name with a realm after it, or by a first name only they have", function()
    reset({ { "Me", 1, 2 } })
    autoOn(WHISPER_SETUP)
    Raid.onWhisper("inv", "Shivan Darkwhisp-RP")
    has(calls, "InviteUnit:Shivan Darkwhisp")
    has(printed, "Invited Shivan Darkwhisp: whispered inv (as Shivan Darkwhisp-RP).")
    Raid.onWhisper("inv", "Wwolf")
    has(calls, "InviteUnit:Wwolf Grimm")
end)

it("invites nobody outside the setup, already in, or while Auto-Invite is off", function()
    Raid.setAutoInvite(nil, false) -- the last test left it on
    reset({ { "Me", 1, 2 }, { "Wwolf Grimm", 1 } })
    Raid.onWhisper("inv", "Shivan Darkwhisp")
    assert(#calls == 0 and #printed == 0, "Auto-Invite is off: nothing")

    autoOn(WHISPER_SETUP)
    Raid.onWhisper("inv", "Stranger Danger")
    has(printed, "Stranger Danger whispered inv: not in the setup, not invited.")
    Raid.onWhisper("inv", "Wwolf Grimm")
    Raid.onWhisper("inv please", "Shivan Darkwhisp")
    Raid.onWhisper("hi", "Shivan Darkwhisp")
    assert(#calls == 0, "no invites, got " .. table.concat(calls, ", "))

    Raid.setAutoInvite(nil, false)
    Raid.onWhisper("inv", "Shivan Darkwhisp")
    assert(#calls == 0, "off again: nothing")
end)

it("can't invite for someone who isn't leader or assistant", function()
    reset({ { "Me", 1, 0 }, { "Lead", 1, 2 } })
    autoOn(WHISPER_SETUP)
    Raid.onWhisper("inv", "Shivan Darkwhisp")
    has(printed, "Shivan Darkwhisp whispered inv: only the leader or an assistant can invite.")
    assert(#calls == 0)
end)

-- Messages (raid warnings) ----------------------------------------------------------------------

local WITH_MESSAGES = '{ { "Me" }, messages = { { title = "Totems", lines = { "[Totems] {square} Windfury Totem: Me", "[Totems] {square} Grace of Air Totem: Tank" } } } }'

it("posts a message's lines as raid warnings, one at a time, without its title", function()
    reset({ { "Me", 1, 1 }, { "Tank", 1 } })
    chat, lockdown = {}, false
    assert(Raid.post(assert(Core.read(WITH_MESSAGES)), 1))
    assert(#chat == 1 and chat[1] == "RAID_WARNING:[Totems] {square} Windfury Totem: Me",
        "the first line at once, got " .. table.concat(chat, " | "))
    runGame()
    assert(#chat == 2, "then the next, got " .. table.concat(chat, " | "))
    assert(chat[2] == "RAID_WARNING:[Totems] {square} Grace of Air Totem: Tank")
end)

it("without lead or assist, posts in raid chat and says why", function()
    reset({ { "Me", 1, 0 }, { "Tank", 1 } })
    chat, lockdown = {}, false
    assert(Raid.post(assert(Core.read(WITH_MESSAGES)), 1))
    runGame()
    assert(chat[1] == "RAID:[Totems] {square} Windfury Totem: Me", "got " .. tostring(chat[1]))
    has(printed, "a raid warning needs lead or assist")
end)

local WITH_MARKS = [[{ { "Me" }, messages = { { title = "Council of Thorns: Tanks",
    lines = { "{diamond} Baelin tanked by Me" },
    marks = { { name = "Baelin Ashleaf", mark = "diamond" }, { name = "Mave Whisperwind", mark = "circle" } } } } }]]

it("puts the message's raid markers on the bosses it can see, and says which it can't", function()
    reset({ { "Me", 1, 1 } })
    chat, lockdown = {}, false
    nearby = {
        target = { name = "Baelin Ashleaf" },
        nameplate3 = { name = "Someone Else" },
    }
    assert(Raid.post(assert(Core.read(WITH_MARKS)), 1))
    has(calls, "SetRaidTarget:target,3")
    has(printed, "Not in sight to mark: Mave Whisperwind")
    nearby = {}
end)

it("leaves a boss that already carries its marker alone", function()
    reset({ { "Me", 1, 1 } })
    chat, lockdown, calls = {}, false, {}
    nearby = {
        target = { name = "Baelin Ashleaf", mark = 3 },
        nameplate1 = { name = "Mave Whisperwind", mark = 8 },
    }
    assert(Raid.post(assert(Core.read(WITH_MARKS)), 1))
    for _, call in ipairs(calls) do
        assert(call ~= "SetRaidTarget:target,3", "Baelin already has the diamond")
    end
    has(calls, "SetRaidTarget:nameplate1,2")
    nearby = {}
end)

it("doesn't mark without lead or assist in a raid", function()
    reset({ { "Me", 1, 0 } })
    chat, lockdown, calls = {}, false, {}
    nearby = { target = { name = "Baelin Ashleaf" } }
    assert(Raid.post(assert(Core.read(WITH_MARKS)), 1))
    assert(#calls == 0, "marked anyway: " .. table.concat(calls, " | "))
    has(printed, "Markers need lead or assist")
    nearby = {}
end)

it("posts nothing while the chat is locked, or for a message the setup doesn't have", function()
    reset({ { "Me", 1, 1 } })
    chat, lockdown = {}, true
    assert(not Raid.post(assert(Core.read(WITH_MESSAGES)), 1))
    has(printed, "The chat is locked right now")
    lockdown = false
    assert(not Raid.post(assert(Core.read(WITH_MESSAGES)), 2))
    has(printed, "This setup has no message 2.")
    assert(#chat == 0, "sent " .. table.concat(chat, " | "))
end)

-- Group roles and main tanks -------------------------------------------------------------------

it("sets each player's tank, healer or DPS role, unless they already have it", function()
    reset({ { "Me", 1, 2, "DAMAGER" }, { "Tank", 1 }, { "Healer", 1, 0, "DAMAGER" }, { "Dps", 1 }, { "Free", 1 } })
    Raid.sort(assert(Core.read([[{
        { "Me", "Tank", "Healer", "Dps", "Free" },
        tanks = { "Tank" }, healers = { "Healer" }, dps = { "Me", "Dps" },
    }]])))
    runGame()
    local roles = {}
    for _, call in ipairs(calls) do
        if call:find("^UnitSetRole") then roles[#roles + 1] = call end
    end
    assert(table.concat(roles, " ") == "UnitSetRole:raid2,TANK UnitSetRole:raid3,HEALER UnitSetRole:raid4,DAMAGER",
        "set " .. table.concat(roles, " "))
    assert(raid[5].role == nil, "someone without a role in the setup is left alone")
    has(printed, "Raid sorted.")
end)

it("sets a role again where the game keeps it secret, and says when it can't set them", function()
    reset({ { "Me", 1, 2 }, { "Tank", 1, 0, "SECRET" } })
    issecretvalue = function(value) return value == "SECRET" end
    Raid.sort(assert(Core.read('{ { "Me", "Tank" }, tanks = { "Tank" } }')))
    runGame()
    has(calls, "UnitSetRole:raid2,TANK")
    issecretvalue = nil

    reset({ { "Me", 1, 2 }, { "Tank", 1 } })
    local real = UnitSetRole
    UnitSetRole = function() error("blocked") end
    Raid.sort(assert(Core.read('{ { "Me", "Tank" }, tanks = { "Tank" } }')))
    runGame()
    has(printed, "Couldn't set the tank, healer and DPS roles")
    UnitSetRole = nil
    Raid.sort(assert(Core.read('{ { "Me", "Tank" }, tanks = { "Tank" } }')))
    runGame()
    has(printed, "Couldn't set the tank, healer and DPS roles")
    UnitSetRole = real
end)

it("writes the click's /maintank macro for the main tanks in the raid, and asks for no more", function()
    reset({ { "Me", 1, 2 }, { "Tank", 1 }, { "Other", 1 } })
    local setup = assert(Core.read('{ { "Me", "Tank", "Other", "Late" }, mainTanks = { "Tank", "Late" }, mainAssists = { "Other" } }'))
    assert(Raid.assignmentMacro(setup) == "/maintank raid2\n/mainassist raid3", "macro")
    -- The click's sort: the raid doesn't show them yet, and they were just set.
    Raid.sort(setup)
    runGame()
    for _, line in ipairs(printed) do assert(not line:find("Press Invite & Sort again"), line) end
    -- Late joins after the click: only they are asked for.
    raid[4] = { name = "Late", group = 3, rank = 0 }
    Raid.sort(setup)
    runGame()
    has(printed, "Press Invite & Sort again to set main tank Late:")
    assert(not printed[#printed]:find("Tank,"), printed[#printed])
end)

it("uses the game's own name for the command, and writes no macro when the click can't set them", function()
    reset({ { "Me", 1, 2 }, { "Tank", 1 } })
    local setup = assert(Core.read('{ { "Me", "Tank" }, mainTanks = { "Tank" } }'))
    SLASH_MAINTANKON1 = "/mt"
    assert(Raid.assignmentMacro(setup) == "/mt raid2", "the game's command")
    SLASH_MAINTANKON1 = nil
    assert(Raid.assignmentMacro(assert(Core.read('{ { "Me", "Tank" } }'))) == nil, "no main tanks")
    raid[1].rank = 0
    assert(Raid.assignmentMacro(setup) == nil, "not leader or assistant")
    raid[1].rank = 2
    local real = InCombatLockdown
    InCombatLockdown = function() return true end
    assert(Raid.assignmentMacro(setup) == nil, "in combat")
    InCombatLockdown = real
end)

io.write(("%d passed, %d failed\n"):format(passed, failed))
if failed > 0 then error(failed .. " failed", 0) end
