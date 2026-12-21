-- Tests of Raidsort/Core.lua, outside the game.
-- Run with `npm test` in addons/ (or any Lua 5.1+ from addons/: lua dev/Raidsort/core.spec.lua).

local ns = {}
assert(loadfile("Raidsort/Core.lua"))("Raidsort", ns)
local Core = ns.Core

-- `readfile` when run by npm test (fengari has no io.open), io.open in a real Lua.
local function read(path)
    if readfile then return readfile(path) end
    local file = assert(io.open(path))
    local text = file:read("*a")
    file:close()
    return text
end

local passed, failed = 0, 0
local function it(name, fn)
    local ok, err = pcall(fn)
    if ok then
        passed = passed + 1
    else
        failed = failed + 1
        print("FAIL " .. name .. "\n     " .. tostring(err))
    end
end

local function eq(actual, expected, what)
    if actual ~= expected then
        error(("%s: expected %s, got %s"):format(what or "value", tostring(expected), tostring(actual)), 2)
    end
end

local function fails(text, pattern)
    local setup, err = Core.read(text)
    eq(setup, nil, "setup of " .. text)
    if not err:find(pattern, 1, true) then error(("%q doesn't mention %q"):format(err, pattern), 2) end
end

-- Reading ---------------------------------------------------------------------------------------

it("reads plain names into groups", function()
    local setup = assert(Core.read('{ { "Dark Shivan", "Wwolf Test" }, { "Some Name" } }'))
    eq(#setup.members, 3, "members")
    eq(setup.groups[1][2].name, "Wwolf Test")
    eq(setup.groups[2][1].group, 2)
    eq(#setup.groups[8], 0, "group 8")
    eq(Core.describe(setup), "2 groups, 3 players")
end)

it("reads curly quotes as pasted from documents", function()
    local setup = assert(Core.read("{{\226\128\156Dark Shivan\226\128\157, \226\128\156Wwolf Test\226\128\157}, {\226\128\156Some Name\226\128\157}}"))
    eq(setup.members[3].name, "Some Name")
end)

it("reads raid roles on players and for the whole setup", function()
    local setup = assert(Core.read([[{
        { "Lead", { name = "Tank", mainTank = true, mark = "skull" }, { "Healer", assist = true } },
        { { name = "Looter", mark = 7 } },
        masterLooter = "looter", assists = { "Tank" }, leader = "Lead", mainAssists = { "Healer" },
    }]]))
    local by = {}
    for _, m in ipairs(setup.members) do by[m.name] = m end
    eq(by.Lead.leader, true, "leader")
    eq(by.Tank.mainTank, true, "main tank")
    eq(by.Tank.assist, true, "assist from the list")
    eq(by.Tank.mark, 8, "skull")
    eq(by.Healer.assist, true, "assist on the player")
    eq(by.Healer.mainAssist, true, "main assist")
    eq(by.Looter.masterLooter, true, "master looter, matched ignoring case")
    eq(by.Looter.mark, 7, "cross by number")
    eq(by.Healer.leader, false, "flags default to false")
end)

it("reads tank, healer and DPS roles on players and for the whole setup", function()
    local setup = assert(Core.read([[{
        { { name = "Tank", role = "Tank" }, "Healer", "Hunter", "Nobody" },
        tanks = { "Tank" }, healers = { "healer" }, dps = { "Hunter" },
    }]]))
    local by = {}
    for _, m in ipairs(setup.members) do by[m.name] = m end
    eq(by.Tank.role, "TANK", "on the player, any case, and the same in the list")
    eq(by.Healer.role, "HEALER", "healers")
    eq(by.Hunter.role, "DAMAGER", "dps is the game's DAMAGER")
    eq(by.Nobody.role, nil, "no role")
    fails('{ { { name = "A", role = "bard" } } }', 'A: "bard" isn\'t a role (tank, healer or dps)')
    fails('{ { "A" }, tanks = { "A" }, healers = { "A" } }', "A has two roles: tank and healer")
    fails('{ { { name = "A", role = "dps" } }, tanks = { "A" } }', "A has two roles: dps and tank")
    fails('{ { "A" }, healers = { "B" } }', "healers: B isn't in any group")
    fails('{ { "A" }, dps = "A" }', "dps must be a list of names")
end)

it("refuses what isn't a setup, saying why", function()
    fails("", "Paste a raid setup")
    fails("{ { 'A' }", "isn't a Lua table")
    fails("42", "must be a table")
    fails("{}", "no players")
    fails("{ {'A','B','C','D','E','F'} }", "Group 1 has 6 players")
    fails("{ {'A'}, [9] = {'B'} }", "at most 8 groups")
    fails("{ {'A'}, {'a'} }", "twice")
    fails("{ { { name = 'A', asist = true } } }", 'unknown setting "asist"')
    fails("{ { { name = 'A', assist = 'yes' } } }", "assist must be true or false")
    fails("{ { { name = 'A', mark = 'banana' } } }", "isn't a raid mark")
    fails("{ {'A'}, leader = 'B' }", "B isn't in any group")
    fails("{ { { name = 'A', leader = true }, { name = 'B', leader = true } } }", "Only one player can be leader")
    fails("{ {'A'}, colour = 'red' }", 'Unknown setting "colour"')
    fails("{ { name = 'A' } }", "its own braces")
end)

it("can't run code from the pasted text", function()
    fails("{ { print('hi') } }", "isn't a Lua table")
    fails("{ { os.exit() } }", "isn't a Lua table")
end)

it("reads a message's marks, and refuses one that names no marker", function()
    local setup = assert(Core.read([[{ { "Me" }, messages = { { title = "Council", lines = { "x" },
        marks = { { name = "Baelin Ashleaf", mark = "DIAMOND" }, { name = " Mave Whisperwind ", mark = "circle" },
                  { name = "Baelin Ashleaf", mark = "skull" } } } } }]]))
    local marks = setup.messages[1].marks
    eq(#marks, 2, "the same mob twice keeps the first marker")
    eq(marks[1].name, "Baelin Ashleaf")
    eq(marks[1].mark, 3, "diamond")
    eq(marks[2].name, "Mave Whisperwind", "trimmed")
    eq(marks[2].mark, 2, "circle")
    fails('{ { "Me" }, messages = { { title = "C", lines = { "x" }, marks = { { name = "B", mark = "banana" } } } } }',
        "has no raid marker")
    fails('{ { "Me" }, messages = { { title = "C", lines = { "x" }, marks = { { mark = "skull" } } } } }',
        "has no name")
    fails('{ { "Me" }, messages = { { title = "C", lines = { "x" }, marks = "skull" } } }',
        "marks must be a list")
end)

it("plans which units to mark, leaves the ones already right, and says what is missing", function()
    local marks = { { name = "Baelin Ashleaf", mark = 3 }, { name = "Mave Whisperwind", mark = 2 } }
    local plan = Core.markPlan(marks, {
        { unit = "target", name = "baelin ashleaf", mark = 8 },
        { unit = "nameplate1", name = "Someone Else" },
    })
    eq(#plan.actions, 1, "one to mark")
    eq(plan.actions[1].unit, "target")
    eq(plan.actions[1].mark, 3)
    eq(#plan.missing, 1)
    eq(plan.missing[1], "Mave Whisperwind")

    -- Already carrying it: nothing to do, and it is still not missing.
    local done = Core.markPlan(marks, {
        { unit = "target", name = "Baelin Ashleaf", mark = 3 },
        { unit = "nameplate2", name = "Mave Whisperwind", mark = 2 },
    })
    eq(#done.actions, 0, "nothing to change")
    eq(#done.missing, 0, "both in sight")
end)

it("reads Guild Assistant's export (export.fixture.lua, written by the backoffice's addonExport.ts)", function()
    local setup = assert(Core.read(read("dev/Raidsort/export.fixture.lua")))
    eq(setup.event, "Molten Core", "event")
    eq(Core.describe(setup), "Molten Core: 2 groups, 4 players, blessings for 1 paladin, 2 messages")
    eq(#setup.groups[1], 3, "group 1")
    eq(#setup.groups[2], 0, "group 2 is empty")
    eq(setup.groups[3][1].name, 'Some "Quoted" Name')
    eq(setup.groups[1][1].leader, true, "leader")
    eq(setup.groups[1][2].assist, true, "assist")
    eq(setup.groups[3][1].masterLooter, true, "master looter")
    -- Everyone's group role, and the tanks as main tanks.
    eq(setup.groups[1][2].role, "TANK", "tank")
    eq(setup.groups[1][2].mainTank, true, "main tank")
    eq(setup.groups[1][3].role, "HEALER", "healer")
    eq(setup.groups[1][1].role, "DAMAGER", "melee DPS")
    eq(setup.groups[3][1].role, "DAMAGER", "ranged DPS")
    eq(setup.startsAt, 1792519200, "start")
    eq(setup.invitesAt, 1792518300, "invites")
    -- The Pally Power config the backoffice's Setup tab wrote.
    eq(#setup.blessings, 1, "paladins with blessings")
    eq(setup.blessings[1].name, "Dark Shivan")
    eq(setup.blessings[1].classes.WARRIOR, 2, "warriors get might")
    eq(setup.blessings[1].classes.MAGE, 1, "mages get wisdom")
    eq(setup.blessings[1].players[1].name, "Tearyn")
    eq(setup.blessings[1].players[1].blessing, 4, "Tearyn gets salvation")
    -- The event's assignments, to post as raid warnings.
    eq(#setup.messages, 2, "messages")
    eq(setup.messages[1].title, "Totems")
    eq(setup.messages[1].lines[1],
        "[Totems] {square} Windfury Totem: Tearyn / Grace of Air Totem - raid: Dark Shivan")
    eq(setup.messages[2].title, "Ragnaros: Tanks")
    eq(setup.messages[2].lines[1], "[Ragnaros] Tank {skull}: Wwolf Test, On The Bench")
    -- The boss its marker goes on in game when the message is posted.
    eq(#setup.messages[2].marks, 1, "marks")
    eq(setup.messages[2].marks[1].name, "Ragnaros")
    eq(setup.messages[2].marks[1].mark, 8, "skull")
    eq(setup.messages[1].marks, nil, "a message with no marks has none")
end)

-- Messages (raid warnings) ----------------------------------------------------------------------

it("reads the messages to post, dropping empty lines and messages left with none", function()
    local setup = assert(Core.read(
        '{ { "Me" }, messages = { { title = " Buffs ", lines = { "a", " ", "b" } }, { title = "Empty", lines = {} } } }'))
    eq(#setup.messages, 1, "messages")
    eq(setup.messages[1].title, "Buffs")
    eq(#setup.messages[1].lines, 2, "lines")
    eq(Core.describe(setup), "1 group, 1 player, 1 message")
    eq(Core.read('{ { "Me" } }').messages, nil, "a setup without messages")
end)

it("says what is wrong with the messages", function()
    fails('{ { "Me" }, messages = "hi" }', "messages must be a list")
    fails('{ { "Me" }, messages = { "hi" } }', "message 1 must be a table")
    fails('{ { "Me" }, messages = { { lines = {} } } }', "message 1 has no title")
    fails('{ { "Me" }, messages = { { title = "A", lines = "x" } } }', "A: lines must be a list")
    fails('{ { "Me" }, messages = { { title = "A", lines = { 1 } } } }', "A: each line is text")
    fails('{ { "Me" }, messages = { { title = "A", lines = {}, color = "red" } } }', 'unknown setting "color"')
end)

it("puts a line on one line for the chat, without the chat's escape character", function()
    local pieces = Core.chatLines("  Tank|Two tanks\nSkull  ")
    eq(#pieces, 1, "pieces")
    eq(pieces[1], "Tank/Two tanks Skull")
    eq(#Core.chatLines("   "), 0, "nothing to say")
end)

it("cuts a long line into pieces the chat takes, between words, never inside a letter", function()
    local words = string.rep("word ", 60):sub(1, -2)
    local pieces = Core.chatLines(words)
    eq(#pieces, 2, "pieces")
    for _, piece in ipairs(pieces) do assert(#piece <= Core.MAX_CHAT, "too long: " .. #piece) end
    eq(table.concat(pieces, " "), words, "nothing lost")
    -- No spaces, two-byte letters: cut hard, but between letters.
    local letters = string.rep("\195\169", 200)
    pieces = Core.chatLines(letters)
    for _, piece in ipairs(pieces) do
        assert(#piece <= Core.MAX_CHAT and #piece % 2 == 0, "cut inside a letter: " .. #piece)
    end
    eq(table.concat(pieces), letters, "nothing lost")
end)

it("shortens a long title for its button", function()
    eq(Core.shortTitle("Buffs", 40), "Buffs")
    eq(Core.shortTitle(string.rep("a", 50), 40), string.rep("a", 37) .. "...")
    eq(Core.shortTitle(string.rep("\195\169", 50), 40), string.rep("\195\169", 37) .. "...")
end)

it("refuses an event that isn't a name", function()
    fails("{ {'A'}, event = 5 }", "event must be")
end)

it("reads when the raid and its invites start, and refuses times that make no sense", function()
    local setup = assert(Core.read("{ {'A'}, startsAt = 2000, invitesAt = 1100 }"))
    eq(setup.startsAt, 2000)
    eq(setup.invitesAt, 1100)
    eq(assert(Core.read("{ {'A'} }")).invitesAt, nil, "both optional")
    fails("{ {'A'}, startsAt = 'tonight' }", "startsAt must be a time")
    fails("{ {'A'}, startsAt = 1000, invitesAt = 1000 }", "invitesAt must be before startsAt")
end)

it("works out Auto-Invite's step: wait, invite, or stop when all in or started", function()
    local setup = { startsAt = 2000, invitesAt = 1100 }
    eq(Core.autoInviteStep(setup, 1000, 3), "wait", "before invites")
    eq(Core.autoInviteStep(setup, 1100, 3), "invite", "from the invite time")
    eq(Core.autoInviteStep(setup, 1500, 0), "everyone", "everyone in")
    eq(Core.autoInviteStep(setup, 2000, 3), "started", "the raid started")
    eq(Core.autoInviteStep({ invitesAt = 1100 }, 9999, 1), "invite", "no start: until all in")
end)

-- Matching --------------------------------------------------------------------------------------

it("matches names ignoring case, spaces and dashes, then by a unique first word", function()
    local setup = assert(Core.read('{ { "Dark Shivan", "Wwolf", "Kim", "Kimepo" } }'))
    local roster = {
        { name = "dark-shivan" },   -- same name, written differently
        { name = "Wwolf-Realm" },   -- shown with a realm
        { name = "Kim" },
        { name = "Stranger" },
    }
    local matched = Core.match(setup, roster)
    eq(matched[1] and matched[1].name, "Dark Shivan")
    eq(matched[2] and matched[2].name, "Wwolf")
    eq(matched[3] and matched[3].name, "Kim", "exact name wins over Kimepo")
    eq(matched[4], nil, "stranger")
end)

it("doesn't guess when a first word is ambiguous", function()
    local setup = assert(Core.read('{ { "Dark Shivan", "Dark Moon" } }'))
    local matched = Core.match(setup, { { name = "Dark-Realm" } })
    eq(matched[1], nil)
end)

-- Planning and moving ---------------------------------------------------------------------------

-- Applies moves as the game does, failing on one it wouldn't allow (a move into a full group).
local function apply(roster, moves)
    local count = {}
    for g = 1, 8 do count[g] = 0 end
    for _, p in ipairs(roster) do count[p.group] = count[p.group] + 1 end
    for _, move in ipairs(moves) do
        if move.op == "move" then
            local p = roster[move.i]
            assert(count[move.group] < 5, "moved into a full group " .. move.group)
            count[p.group] = count[p.group] - 1
            count[move.group] = count[move.group] + 1
            p.group = move.group
        else
            local a, b = roster[move.i], roster[move.j]
            assert(a.group ~= b.group, "swap within a group")
            a.group, b.group = b.group, a.group
        end
    end
    for g = 1, 8 do assert(count[g] <= 5, "group " .. g .. " overfull") end
end

local function sortOnce(setup, roster)
    local matched = Core.match(setup, roster)
    local plan = Core.plan(setup, roster, matched)
    local moves = Core.moves(roster, plan.desired)
    apply(roster, moves)
    for i, p in ipairs(roster) do eq(p.group, plan.desired[i], p.name .. "'s group") end
    eq(#Core.moves(roster, plan.desired), 0, "moves after sorting")
    return plan, moves
end

it("sorts a full raid in one round, with swaps where groups are full", function()
    local lines, roster = {}, {}
    for g = 1, 8 do
        local names = {}
        for s = 1, 5 do
            local name = ("P%d_%d"):format(g, s)
            names[#names + 1] = ("%q"):format(name)
            -- Everyone starts in the "wrong" group: reversed.
            roster[#roster + 1] = { name = name, group = 9 - g }
        end
        lines[#lines + 1] = "{" .. table.concat(names, ",") .. "}"
    end
    local setup = assert(Core.read("{" .. table.concat(lines, ",") .. "}"))
    local _, moves = sortOnce(setup, roster)
    for _, m in ipairs(moves) do eq(m.op, "swap", "full raid moves") end
end)

it("keeps people who aren't in the setup where they are when there is room", function()
    local setup = assert(Core.read('{ { "A", "B" } }'))
    local roster = { { name = "A", group = 3 }, { name = "X", group = 2 }, { name = "B", group = 1 } }
    local plan = sortOnce(setup, roster)
    eq(roster[2].group, 2, "X stays")
    eq(plan.extras[1], "X")
end)

it("moves people who aren't in the setup out of a group the setup fills, to the back", function()
    local setup = assert(Core.read('{ { "A", "B", "C", "D", "E" } }'))
    local roster = {
        { name = "X", group = 1 }, { name = "A", group = 1 }, { name = "B", group = 2 },
        { name = "C", group = 2 }, { name = "D", group = 3 }, { name = "E", group = 3 },
    }
    sortOnce(setup, roster)
    eq(roster[1].group, 8, "X goes to the last group")
end)

it("lists who in the setup isn't in the raid", function()
    local setup = assert(Core.read('{ { "A", "Gone" }, { "Away" } }'))
    local plan = sortOnce(setup, { { name = "A", group = 4 } })
    eq(table.concat(plan.missing, ","), "Gone,Away")
end)

it("sorts random raids correctly", function()
    math.randomseed(7)
    for _ = 1, 300 do
        -- A setup of up to 40 players in random groups, and a raid with some of them and others.
        local groups, names = {}, {}
        for g = 1, 8 do groups[g] = {} end
        local size = math.random(1, 40)
        for n = 1, size do
            local g
            repeat g = math.random(1, 8) until #groups[g] < 5
            groups[g][#groups[g] + 1] = ("%q"):format("N" .. n)
            names[#names + 1] = "N" .. n
        end
        local parts = {}
        for g = 1, 8 do parts[g] = "{" .. table.concat(groups[g], ",") .. "}" end
        local setup = assert(Core.read("{" .. table.concat(parts, ",") .. "}"))

        local roster, count = {}, {}
        for g = 1, 8 do count[g] = 0 end
        local function join(name)
            local g
            repeat g = math.random(1, 8) until count[g] < 5
            count[g] = count[g] + 1
            roster[#roster + 1] = { name = name, group = g }
        end
        for _, name in ipairs(names) do
            if math.random() < 0.8 and #roster < 40 then join(name) end
        end
        for e = 1, math.random(0, 6) do
            if #roster < 40 then join("Extra" .. e) end
        end
        sortOnce(setup, roster)
    end
end)

-- Pally Power blessings -------------------------------------------------------------------------

it("reads a Pally Power config, by paladin and by player", function()
    local setup = assert(Core.read([[{
        { "Dark Shivan", "Holy Hands", "Tearyn" },
        blessings = {
            ["Holy Hands"] = {
                classes = { WARRIOR = "might", mage = "Wisdom" },
                players = { ["Tearyn"] = "salvation" },
            },
            ["Dark Shivan"] = { classes = { PRIEST = "wisdom" } },
        },
    }]]))
    eq(#setup.blessings, 2, "paladins with a config")
    -- Sorted by name, so the same setup always sends in the same order.
    eq(setup.blessings[1].name, "Dark Shivan")
    eq(setup.blessings[2].name, "Holy Hands")
    local holy = setup.blessings[2]
    eq(holy.classes.WARRIOR, 2, "might")
    eq(holy.classes.MAGE, 1, "wisdom, however it was written")
    eq(#holy.players, 1, "player overrides")
    eq(holy.players[1].name, "Tearyn")
    eq(holy.players[1].blessing, 4, "salvation")
    eq(holy.players[1].member, setup.groups[1][3], "the player it means")
    eq(Core.describe(setup), "1 group, 3 players, blessings for 2 paladins")
end)

it("takes a setup without blessings as before", function()
    local setup = assert(Core.read('{ { "Dark Shivan" } }'))
    eq(setup.blessings, nil, "no blessings")
    eq(Core.describe(setup), "1 group, 1 player")
end)

it("says what is wrong with a Pally Power config", function()
    local with = function(blessings)
        return ('{ { "Dark Shivan", "Tearyn" }, blessings = %s }'):format(blessings)
    end
    fails(with('"might"'), "blessings must be a table of paladins")
    fails(with('{ ["Nobody"] = { classes = {} } }'), "blessings: Nobody isn't in any group")
    fails(with('{ ["Dark Shivan"] = "might" }'), "Dark Shivan must be a table of classes and players")
    fails(with('{ ["Dark Shivan"] = { class = {} } }'), 'unknown setting "class"')
    fails(with('{ ["Dark Shivan"] = { classes = "might" } }'), "classes must be a table")
    fails(with('{ ["Dark Shivan"] = { classes = { BARD = "might" } } }'), '"BARD" isn\'t a class')
    fails(with('{ ["Dark Shivan"] = { classes = { MAGE = "banana" } } }'), '"banana" isn\'t a blessing')
    fails(with('{ ["Dark Shivan"] = { players = { ["Nobody"] = "might" } } }'),
        "blessings: Dark Shivan: Nobody isn't in any group")
    fails(with('{ ["Dark Shivan"] = { players = { ["Tearyn"] = 3 } } }'), '"3" isn\'t a blessing')
end)

-- Raid roles ------------------------------------------------------------------------------------

it("works out raid roles, leader last, skipping what an assistant can't do", function()
    local setup = assert(Core.read([[{ {
        { name = "Lead", leader = true }, { name = "Tank", mainTank = true, mark = "skull", role = "tank" },
        { name = "Loot", masterLooter = true, assist = true, role = "dps" }, "Me",
    } }]]))
    local roster = {
        { name = "Me", rank = 2, isMe = true }, { name = "Lead", rank = 0 },
        { name = "Tank", rank = 0, mark = 8, role = "NONE" }, { name = "Loot", rank = 1, role = "DAMAGER" },
    }
    local matched = Core.match(setup, roster)

    local actions, skipped = Core.roleActions(roster, matched, { leader = true }, nil)
    local ops = {}
    for _, a in ipairs(actions) do ops[#ops + 1] = a.op .. ":" .. roster[a.i].name end
    eq(table.concat(ops, " "), "role:Tank masterLooter:Loot leader:Lead", "leader's actions")
    eq(actions[1].role, "TANK", "the role the game takes")
    eq(#skipped, 0, "nothing skipped")

    actions, skipped = Core.roleActions(roster, matched, { assist = true }, "Loot")
    ops = {}
    for _, a in ipairs(actions) do ops[#ops + 1] = a.op .. ":" .. roster[a.i].name end
    eq(table.concat(ops, " "), "role:Tank", "assistant's actions")
    eq(table.concat(skipped, ", "), "leader Lead", "assistant can't change the leader")

    actions, skipped = Core.roleActions(roster, matched, {}, "Loot")
    eq(#actions, 0, "nothing for someone who is neither")
    eq(table.concat(skipped, ", "), "role for Tank, leader Lead", "what they couldn't")
end)

it("lists the main tanks and main assists to set, and the macro that sets them", function()
    local setup = assert(Core.read('{ { "A", "B", "C", "D" }, mainTanks = { "A", "B" }, mainAssists = { "C" } }'))
    local roster = {
        { name = "C", unit = "raid1" }, { name = "B", unit = "raid2", mainTank = true },
        { name = "A", unit = "raid3" }, { name = "D", unit = "raid4" },
    }
    local list = Core.assignments(roster, Core.match(setup, roster))
    local got = {}
    for _, item in ipairs(list) do got[#got + 1] = roster[item.i].name .. ":" .. item.assignment end
    eq(table.concat(got, " "), "C:MAINASSIST A:MAINTANK", "who still needs it, in raid order")
    eq(Core.assignmentMacro(roster, list, { MAINTANK = "/maintank", MAINASSIST = "/mainassist" }),
        "/mainassist raid1\n/maintank raid3", "a line each, by raid unit")
    eq(Core.assignmentMacro(roster, {}, {}), nil, "no macro for nothing")
end)

it("reads a whispered inv, and who in the setup whispered it", function()
    for _, text in ipairs({ "inv", "INV", "  Inv " }) do
        eq(Core.isInviteWhisper(text), true, text)
    end
    for _, text in ipairs({ "invite", "inv pls", "", "hi" }) do
        eq(Core.isInviteWhisper(text), false, text)
    end
    eq(Core.isInviteWhisper(nil), false, "nothing")

    local setup = assert(Core.read('{ { "Shivan Darkwhisp", "Dark Shivan", "Dark Other" } }'))
    local name = function(sender)
        local member = Core.whisperer(setup, sender)
        return member and member.name or "nobody"
    end
    eq(name("Shivan Darkwhisp"), "Shivan Darkwhisp", "the same name")
    eq(name("shivan darkwhisp-RP"), "Shivan Darkwhisp", "any case, a realm after it")
    eq(name("Shivan"), "Shivan Darkwhisp", "a first name only one player has")
    eq(name("Dark"), "nobody", "a first name two players have")
    eq(name("Someone Else"), "nobody", "not in the setup")
end)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error(failed .. " failed", 0) end
