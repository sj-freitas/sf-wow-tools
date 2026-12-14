-- Tests of Raidsort/Pally.lua: what a setup's blessings become in PallyPower's tables, and what
-- happens when they are handed to a fake PallyPower.
-- Run with `npm test` in addons/ (or any Lua 5.1+ from addons/: lua dev/Raidsort/pally.spec.lua).

local ns = {}
assert(loadfile("Raidsort/Core.lua"))("Raidsort", ns)
assert(loadfile("Raidsort/Pally.lua"))("Raidsort", ns)
local Core, Pally = ns.Core, ns.Pally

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
local function has(list, text)
    for _, item in ipairs(list) do if item == text then return true end end
    error(("no %q in { %s }"):format(text, table.concat(list, ", ")), 2)
end

-- PallyPower's columns on WoW Forever (PallyPowerValues.lua): Shaman is the ninth, no pet column.
local FOREVER = {
    WARRIOR = 1, ROGUE = 2, PRIEST = 3, DRUID = 4, PALADIN = 5,
    HUNTER = 6, MAGE = 7, WARLOCK = 8, SHAMAN = 9,
}
local function column(class) return class and FOREVER[class:upper()] or nil end

local SETUP = [[{
    { "Holy Hands", "Tearyn", "Wwolf Test" },
    blessings = {
        ["Holy Hands"] = {
            classes = { WARRIOR = "might", MAGE = "wisdom" },
            players = { ["Tearyn"] = "salvation" },
        },
    },
}]]

-- Everyone in the raid, as Raid.lua reads them (name, class).
local function raid(...)
    local roster = {}
    for index, person in ipairs({ ... }) do
        roster[index] = { index = index, name = person[1], class = person[2] }
    end
    return roster
end

local function planFor(text, roster)
    local setup = assert(Core.read(text))
    return Pally.plan(setup, roster, Core.match(setup, roster), column), setup
end

it("puts the blessings in PallyPower's columns, under the names the raid uses", function()
    local plan = planFor(SETUP, raid(
        { "Holy Hands", "PALADIN" }, { "Tearyn", "WARRIOR" }, { "Wwolf Test", "MAGE" }))
    eq(plan.paladins, 1, "paladins")
    eq(plan.overrides, 1, "overrides")
    eq(plan.classes["Holy Hands"][1], 2, "warriors get might")
    eq(plan.classes["Holy Hands"][7], 1, "mages get wisdom")
    -- Per-player overrides sit under the player's own class column.
    eq(plan.players["Holy Hands"][1]["Tearyn"], 4, "Tearyn gets salvation")
    eq(#plan.missing, 0, "nobody missing")
end)

it("matches the setup's names to the raid's, as sorting does", function()
    -- "Holy" matches "Holy Hands" by its first word, and a realm suffix is ignored.
    local plan = planFor([[{
        { "Holy", "Tearyn" },
        blessings = { ["Holy"] = { players = { ["Tearyn"] = "light" } } },
    }]], raid({ "Holy Hands", "PALADIN" }, { "Tearyn-Realm 10", "PRIEST" }))
    eq(plan.classes["Holy Hands"] ~= nil, true, "the paladin as the raid names them")
    eq(plan.players["Holy Hands"][3]["Tearyn-Realm 10"], 5, "the player as the raid names them")
end)

it("reports who isn't in the raid, and sends nothing for them", function()
    local plan = planFor(SETUP, raid({ "Wwolf Test", "MAGE" }))
    eq(plan.paladins, 0, "no paladin of the config is here")
    has(plan.missing, "Holy Hands")
    eq(next(plan.classes), nil, "nothing to send")

    plan = planFor(SETUP, raid({ "Holy Hands", "PALADIN" }, { "Wwolf Test", "MAGE" }))
    eq(plan.paladins, 1, "the paladin is here")
    eq(plan.overrides, 0, "the player it overrides isn't")
    has(plan.missing, "Tearyn")
    eq(plan.classes["Holy Hands"][1], 2, "the class grid still goes")
end)

it("skips a class PallyPower has no column for", function()
    -- Classic Era's PallyPower has the pet in the ninth column, not the Shaman.
    local classic = function(class) return class ~= "SHAMAN" and column(class) or nil end
    local setup = assert(Core.read([[{
        { "Holy Hands", "Thrall" },
        blessings = {
            ["Holy Hands"] = { classes = { SHAMAN = "might" }, players = { ["Thrall"] = "light" } },
        },
    }]]))
    local roster = raid({ "Holy Hands", "PALADIN" }, { "Thrall", "SHAMAN" })
    local plan = Pally.plan(setup, roster, Core.match(setup, roster), classic)
    eq(next(plan.classes["Holy Hands"]), nil, "no column for shamans")
    eq(plan.overrides, 0, "nor for a shaman player")
    has(plan.unplaced, "SHAMAN")
    has(plan.unplaced, "Thrall")
end)

-- Handing it to PallyPower ----------------------------------------------------------------------

-- A fake PallyPower: the globals and the few functions Pally.apply uses.
local function fakePallyPower(options)
    options = options or {}
    PallyPower_Assignments = { ["Holy Hands"] = { [1] = 6 } }
    PallyPower_NormalAssignments = {}
    PallyPower_AuraAssignments = { ["Holy Hands"] = 3 }
    PallyPower_SavedPresets = {
        PallyPower_Assignments = { [0] = { mine = true } },
        PallyPower_NormalAssignments = { [0] = {} },
        PallyPower_AuraAssignments = { [0] = {} },
    }
    PallyPower = {
        player = "Holy Hands",
        ClassToID = FOREVER,
        rosterUpdates = 0,
        CheckLeader = function(_, name) return options.leader ~= false and name == "Holy Hands" end,
        UpdateRoster = function(self) self.rosterUpdates = self.rosterUpdates + 1 end,
        LoadPreset = function(self)
            if options.errors then error("boom", 0) end
            -- What PallyPower's own LoadPreset does: the preset becomes the live config, which is
            -- then sent to the raid.
            PallyPower_Assignments = PallyPower_SavedPresets.PallyPower_Assignments[0]
            PallyPower_NormalAssignments = PallyPower_SavedPresets.PallyPower_NormalAssignments[0]
            PallyPower_AuraAssignments = PallyPower_SavedPresets.PallyPower_AuraAssignments[0]
            self.loaded = true
        end,
    }
end
local function noPallyPower()
    PallyPower, PallyPower_Assignments, PallyPower_NormalAssignments = nil, nil, nil
    PallyPower_AuraAssignments, PallyPower_SavedPresets = nil, nil
end

it("loads the config through PallyPower's own preset, and gives the saved one back", function()
    fakePallyPower()
    local plan = planFor(SETUP, raid(
        { "Holy Hands", "PALADIN" }, { "Tearyn", "WARRIOR" }, { "Wwolf Test", "MAGE" }))
    eq(Pally.apply(plan), true, "applied")
    eq(PallyPower.loaded, true, "PallyPower loaded it")
    eq(PallyPower.rosterUpdates, 1, "the roster is read before the leader check")
    eq(PallyPower_Assignments["Holy Hands"][1], 2, "the class grid is now the config's")
    eq(PallyPower_NormalAssignments["Holy Hands"][1]["Tearyn"], 4, "and the player override")
    -- Auras are nobody else's business, and the player's own preset stays theirs.
    eq(PallyPower_AuraAssignments["Holy Hands"], 3, "auras kept")
    eq(PallyPower_SavedPresets.PallyPower_Assignments[0].mine, true, "the saved preset is back")
    noPallyPower()
end)

it("doesn't send without PallyPower, or without being leader or assistant", function()
    noPallyPower()
    local plan = planFor(SETUP, raid({ "Holy Hands", "PALADIN" }, { "Tearyn", "WARRIOR" }))
    local ok, why = Pally.apply(plan)
    eq(ok, false, "no PallyPower")
    eq(why, "PallyPower isn't loaded.")

    fakePallyPower({ leader = false })
    ok, why = Pally.apply(plan)
    eq(ok, false, "not leading")
    eq(why, "PallyPower only takes a config from the raid leader or an assistant.")
    eq(PallyPower.loaded, nil, "nothing was loaded")
    eq(PallyPower_SavedPresets.PallyPower_Assignments[0].mine, true, "the saved preset is untouched")

    fakePallyPower({ errors = true })
    ok, why = Pally.apply(plan)
    eq(ok, false, "PallyPower errored")
    eq(why, "PallyPower didn't take it: boom")
    eq(PallyPower_SavedPresets.PallyPower_Assignments[0].mine, true, "the saved preset is back even so")
    noPallyPower()
end)

it("reads the class column from PallyPower itself", function()
    fakePallyPower()
    eq(Pally.classColumn("SHAMAN"), 9, "Forever's ninth column")
    eq(Pally.classColumn("mage"), 7, "however it is written")
    eq(Pally.classColumn("BARD"), nil, "not a class")
    noPallyPower()
    eq(Pally.classColumn("MAGE"), nil, "no PallyPower, no columns")
end)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error(failed .. " failed", 0) end
