-- Raidsort: sending a setup's Pally Power config to PallyPower.
--
-- PallyPower keeps its assignments in plain globals (its SavedVariables), so an addon in the same
-- game can fill them in: `PallyPower_Assignments[paladin][classColumn] = blessing` is the class
-- grid, `PallyPower_NormalAssignments[paladin][classColumn][player] = blessing` the per-player
-- overrides. Publishing them to the other paladins is PallyPower's own job: its Preset button
-- loads `PallyPower_SavedPresets` into those tables and sends them to the raid, which is exactly
-- what a preloaded config needs, so Raidsort borrows that path instead of composing PallyPower's
-- addon messages itself. PallyPower only takes a config from the raid leader or an assistant.
--
-- `plan` is worked out without the game (tested in dev/Raidsort/pally.spec.lua); `apply` is the
-- part that touches PallyPower.

local _, ns = ...
local Pally = {}
ns.Pally = Pally

--- Which column a class is in, as PallyPower has it. PallyPower owns this: the ninth column is
--- Shaman on WoW Forever and the pet on Classic Era.
function Pally.classColumn(class)
    local byClass = PallyPower and PallyPower.ClassToID
    return class and byClass and byClass[class:upper()] or nil
end

--- What to put in PallyPower's tables for `setup.blessings`, under the names the raid uses.
---
--- `roster` is everyone in the raid (`name`, `class`), `matched` Core.match's member by roster
--- position, and `column(class)` which PallyPower column a class is (Pally.classColumn in game).
--- Returns { classes = { [paladin] = { [column] = blessing } },
---            players = { [paladin] = { [column] = { [player] = blessing } } },
---            paladins, overrides (how many went), missing (names not in the raid),
---            unplaced (players whose class has no column) }.
function Pally.plan(setup, roster, matched, column)
    local plan = {
        classes = {}, players = {},
        paladins = 0, overrides = 0, missing = {}, unplaced = {},
    }
    if not setup.blessings then return plan end

    local person = {} -- the setup's member -> the person in the raid
    for index, member in pairs(matched) do person[member] = roster[index] end
    local listed = {}
    local function miss(list, name)
        if listed[name] then return end
        listed[name] = true
        list[#list + 1] = name
    end

    for _, config in ipairs(setup.blessings) do
        local paladin = person[config.member]
        if not paladin then
            miss(plan.missing, config.name)
        else
            plan.paladins = plan.paladins + 1
            local classes = {}
            for class, blessing in pairs(config.classes) do
                local at = column(class)
                -- A class PallyPower has no column for (the pet column on Classic Era) is skipped.
                if at then classes[at] = blessing else miss(plan.unplaced, class) end
            end
            plan.classes[paladin.name] = classes
            for _, override in ipairs(config.players) do
                local target = person[override.member]
                local at = target and column(target.class)
                if not target then
                    miss(plan.missing, override.name)
                elseif not at then
                    -- Its class isn't one PallyPower has a column for, so it has nowhere to go.
                    miss(plan.unplaced, target.name)
                else
                    local byClass = plan.players[paladin.name] or {}
                    plan.players[paladin.name] = byClass
                    byClass[at] = byClass[at] or {}
                    byClass[at][target.name] = override.blessing
                    plan.overrides = plan.overrides + 1
                end
            end
        end
    end
    return plan
end

--- Hands a plan to PallyPower: fills its preset, lets PallyPower load it (which sets the config
--- here and sends it to every paladin in the raid), then puts back whatever preset was saved
--- before, so the player's own Preset button still holds theirs. Returns true, or false and why.
function Pally.apply(plan)
    if not (PallyPower and PallyPower.LoadPreset and PallyPower_SavedPresets) then
        return false, "PallyPower isn't loaded."
    end
    -- CheckLeader reads the roster PallyPower last looked at; make sure that is this raid.
    if PallyPower.UpdateRoster then pcall(PallyPower.UpdateRoster, PallyPower) end
    if PallyPower.CheckLeader and not PallyPower:CheckLeader(PallyPower.player) then
        return false, "PallyPower only takes a config from the raid leader or an assistant."
    end

    local saved = PallyPower_SavedPresets
    PallyPower_SavedPresets = {
        PallyPower_Assignments = { [0] = plan.classes },
        PallyPower_NormalAssignments = { [0] = plan.players },
        -- Auras aren't ours, and loading a preset replaces them: hand back the ones already set.
        PallyPower_AuraAssignments = { [0] = PallyPower_AuraAssignments or {} },
    }
    local ok, err = pcall(PallyPower.LoadPreset, PallyPower)
    -- LoadPreset has copied the preset into PallyPower's own tables by now (it sends from those),
    -- so the player's saved preset can go straight back.
    PallyPower_SavedPresets = saved
    if not ok then return false, "PallyPower didn't take it: " .. tostring(err) end
    return true
end
