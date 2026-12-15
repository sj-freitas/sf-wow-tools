-- Tests of GuildAssistantProfessions' Main.lua (the slash command and events) against a fake game,
-- outside WoW. Run with `npm test` in addons/ (or lua dev/GuildAssistantProfessions/main.spec.lua).

local realPrint = print -- the spec's own output; the addon's goes to the fake chat
local passed, failed = 0, 0
local function it(name, fn)
    local ok, err = pcall(fn)
    _G.print = realPrint -- the addon's goes to the fake chat only while a test runs
    if ok then
        passed = passed + 1
    else
        failed = failed + 1
        realPrint("FAIL " .. name .. "\n     " .. tostring(err))
    end
end

local function eq(actual, expected, what)
    if actual ~= expected then
        error(("%s: expected %s, got %s"):format(what or "value", tostring(expected), tostring(actual)), 2)
    end
end

-- The game, just enough for Main.lua: one event frame, the slash commands and a chat to read.
local chat, frame
local function said(text)
    for _, line in ipairs(chat) do
        if line:find(text, 1, true) then return true end
    end
    return false
end

-- `unknownEvents`: events this client doesn't have; registering one raises an error, as newer
-- clients do.
local function loadAddon(unknownEvents)
    chat, frame = {}, nil
    _G.print = function(text) chat[#chat + 1] = tostring(text) end
    _G.SlashCmdList = {}
    _G.GuildAssistantProfessionsDB = nil
    _G.CreateFrame = function()
        frame = { events = {} }
        function frame:RegisterEvent(event)
            if unknownEvents and unknownEvents[event] then
                error('Attempt to register unknown event "' .. event .. '"')
            end
            self.events[event] = true
        end
        function frame:UnregisterEvent(event) self.events[event] = nil end
        function frame:SetScript(_, handler) self.onEvent = handler end
        return frame
    end
    _G.UnitClass = function() return "Mage", "MAGE" end
    _G.UnitName = function() return "Luna" end
    _G.GetRealmName = function() return "Test Realm" end
    _G.time, _G.date = os.time, os.date -- the game's time() and date()
    _G.GetNumSkillLines = function() return 0 end
    _G.GetSkillLineInfo = function() end
    local ns = {}
    for _, file in ipairs({ "Core", "Recipes", "Scan", "Sync", "Sources", "Attunements", "Tooltip", "Main" }) do
        -- Recipes.lua: the fixture's (dev/), what the database job builds from a slice of the tables.
        local path = file == "Recipes" and "dev/GuildAssistantProfessions/Recipes.fixture.lua"
            or "GuildAssistantProfessions/" .. file .. ".lua"
        assert(loadfile(path))("GuildAssistantProfessions", ns)
    end
    return ns
end

local function fire(event, arg) frame.onEvent(frame, event, arg) end

it("says it's loaded, and only for its own ADDON_LOADED", function()
    loadAddon()
    fire("ADDON_LOADED", "Bagnon")
    eq(said("Loaded"), false, "loaded for another addon")
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    eq(said("GuildAssistant Professions|r: Loaded."), true, "loaded message")
    eq(type(GuildAssistantProfessionsDB), "table", "saved data created")
end)

it("answers its slash commands", function()
    loadAddon()
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    SlashCmdList.GAPROF("")
    eq(said("/ga-prof status"), true, "lists the commands")
    eq(said("/ga-prof export"), false, "no export command: the file is the export")
    SlashCmdList.GAPROF("status")
    eq(said("1 character, 0 professions, 0 recipes saved."), true, "status")
    eq(said("Recipe tooltips: on."), true, "the tooltips are on unless turned off")
    eq(said("Luna-Test Realm: no professions. Updated never."), true, "status per character")
    eq(said("Last update: never."), true, "last update")
    eq(said("File: WTF/Account/<account>/SavedVariables/GuildAssistantProfessions.lua"), true, "file")
end)

it("turns the recipe tooltips off and on, and keeps it for the account", function()
    loadAddon()
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    local db = GuildAssistantProfessionsDB
    SlashCmdList.GAPROF("tooltip")
    eq(said("recipe tooltips are on (/ga-prof tooltip on, /ga-prof tooltip off)."), true, "says which")
    SlashCmdList.GAPROF("tooltip OFF")
    eq(said("recipe tooltips are off."), true, "turned off")
    eq(db.tooltip, false, "saved for the account")
    SlashCmdList.GAPROF("status")
    eq(said("Recipe tooltips: off."), true, "status")
    SlashCmdList.GAPROF("tooltip maybe")
    eq(said("tooltip on, tooltip off, or tooltip and shift-click a recipe"), true, "anything else says how")
    eq(db.tooltip, false, "and changes nothing")
    SlashCmdList.GAPROF("tooltip on")
    eq(db.tooltip, true, "turned on again")
    SlashCmdList.GAPROF("")
    eq(said("/ga-prof tooltip on|off"), true, "listed with the commands")
end)

it("keeps the export in the saved data up to date, and says when it was updated", function()
    loadAddon()
    _G.GetNumSkillLines = function() return 2 end
    _G.GetSkillLineInfo = function(i)
        if i == 1 then return "Professions", true end
        return "Tailoring", false, nil, 280, nil, nil, 300
    end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    local db = GuildAssistantProfessionsDB
    eq(db.export, '{"addon":"GuildAssistantProfessions","characters":[],"format":2}', "export at load")
    fire("PLAYER_LOGIN")
    assert(db.export:find('"name":"Tailoring"', 1, true), "export after a change: " .. db.export)
    SlashCmdList.GAPROF("status")
    eq(said("Last update: " .. os.date("%Y-%m-%d %H:%M", db.characters["Luna-Test Realm"].updated)), true,
        "last update")
    db.export = nil
    fire("PLAYER_LOGOUT")
    assert(db.export, "export at logout")
end)

it("records the recipe items a vendor sells, quietly, and says so in the status", function()
    loadAddon()
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    _G.GetItemInfoInstant = function(id) return id, "", "", "", 0, id == 6047 and 9 or 7, 0 end
    _G.GetRealZoneText = function() return "Tanaris" end
    _G.GetMerchantNumItems = function() return 2 end
    _G.GetMerchantItemLink = function(i) return ("|Hitem:%d|h[x]|h"):format(i == 1 and 6047 or 2840) end
    local unitName = _G.UnitName
    _G.UnitName = function(unit) return unit == "npc" and "Krinkle Goodsteel" or unitName(unit) end
    local before = #chat
    fire("MERCHANT_SHOW")
    eq(#chat, before, "nothing said")
    assert(GuildAssistantProfessionsDB.sources.items[6047]["V:Tanaris=Krinkle Goodsteel"], "recorded")
    SlashCmdList.GAPROF("status")
    eq(said("Seen for GuildAssistant Database: 1 recipe item's sources, 0 trainer recipes."), true, "status")
    _G.UnitName = unitName
    _G.GetMerchantNumItems, _G.GetMerchantItemLink, _G.GetItemInfoInstant, _G.GetRealZoneText = nil, nil, nil, nil
end)

it("reports an error in the chat, once, instead of failing silently", function()
    loadAddon()
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    _G.GetNumSkillLines = function() error("broken") end
    fire("SKILL_LINES_CHANGED")
    fire("SKILL_LINES_CHANGED")
    local errors = 0
    for _, line in ipairs(chat) do
        if line:find("something went wrong", 1, true) then errors = errors + 1 end
    end
    eq(errors, 1, "error lines")
end)

it("works on a client that lacks some events, and saves which", function()
    -- WoW Forever's client: no TRADE_SKILL_UPDATE (seen in its General.log) nor CRAFT_ events.
    loadAddon({ TRADE_SKILL_UPDATE = true, CRAFT_SHOW = true, CRAFT_UPDATE = true })
    eq(frame.events.TRADE_SKILL_LIST_UPDATE, true, "the other events are still registered")
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    eq(said("Loaded."), true, "loaded message")
    eq(said("something went wrong"), false, "no error")
    local client = GuildAssistantProfessionsDB.client
    eq(table.concat(client.missingEvents, ","), "TRADE_SKILL_UPDATE,CRAFT_SHOW,CRAFT_UPDATE", "missing events")
    eq(client.functions[1], "GetNumSkillLines", "functions found")
    SlashCmdList.GAPROF("status")
    eq(said("1 character, 0 professions, 0 recipes saved."), false, "no login yet, so no character")
    eq(said("0 characters, 0 professions, 0 recipes saved."), true, "status")
end)

it("answers commands even if ADDON_LOADED never arrived", function()
    loadAddon()
    SlashCmdList.GAPROF("status")
    eq(said("something went wrong"), false, "no error")
    eq(said("0 characters, 0 professions, 0 recipes saved."), true, "status")
end)

it("drops an unlearned profession from the export, and says so", function()
    loadAddon()
    local skills = { { "Professions", true }, { "Tailoring", false, 280, 300 }, { "Mining", false, 200, 300 } }
    _G.GetNumSkillLines = function() return #skills end
    _G.GetSkillLineInfo = function(i)
        local s = skills[i]
        if s[2] then return s[1], true end
        return s[1], false, nil, s[3], nil, nil, s[4]
    end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    local db = GuildAssistantProfessionsDB
    assert(db.export:find('"name":"Mining"', 1, true), "Mining recorded")
    table.remove(skills, 3) -- Mining unlearned
    fire("SKILL_LINES_CHANGED")
    eq(said("Mining was unlearned: dropped from what is saved."), true, "says so")
    assert(not db.export:find('"name":"Mining"', 1, true), "gone from the export: " .. db.export)
    assert(db.export:find('"name":"Tailoring"', 1, true), "the rest kept")
end)

it("/ga-prof save writes the file: the export, then a reload (and log, its old name, too)", function()
    for _, command in ipairs({ "save", "log", " SAVE " }) do
        loadAddon()
        fire("ADDON_LOADED", "GuildAssistantProfessions")
        local exportAtReload
        _G.ReloadUI = function() exportAtReload = GuildAssistantProfessionsDB.export end
        GuildAssistantProfessionsDB.export = nil
        SlashCmdList.GAPROF(command)
        assert(exportAtReload, command .. ": export refreshed before reloading")
    end
end)

it("tells about save, not log", function()
    loadAddon()
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    SlashCmdList.GAPROF("")
    eq(said("/ga-prof save - write what is recorded to the file (reloads the screen)"), true, "save listed")
    eq(said("/ga-prof log"), false, "log not listed")
end)

-- WoW Forever's client: GetProfessions and the modern window, and IsPlayerSpell answering for the
-- recipes in `known` (a set of spell ids), whatever window is open.
local function forever(known)
    _G.GetNumSkillLines, _G.GetSkillLineInfo = nil, nil
    _G.GetProfessions = function() return 1, 2 end
    _G.GetProfessionInfo = function(index)
        if index == 1 then return "Blacksmithing", "icon", 120, 150 end
        if index == 2 then return "Enchanting", "icon", 50, 75 end
    end
    _G.C_TradeSkillUI = { GetAllRecipeIDs = function() return {} end }
    _G.IsPlayerSpell = function(id) return known[id] == true end
end
local function unforever()
    _G.GetProfessions, _G.GetProfessionInfo, _G.C_TradeSkillUI, _G.IsPlayerSpell, _G.C_Timer = nil, nil, nil, nil, nil
end

it("records the recipes you know at login on WoW Forever, quietly, no window needed, and those you learn", function()
    loadAddon()
    -- 9787: Weaponsmith, Blacksmithing's specialization (Recipes.fixture.lua lists it).
    local known = { [2660] = true, [2667] = true, [7418] = true, [9787] = true }
    forever(known)
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    eq(chat[#chat], "|cff7c5cffGuildAssistant Professions|r: Loaded.", "loaded, and nothing more")
    fire("PLAYER_LOGIN")
    eq(#chat, 1, "nothing said as it records")
    local db = GuildAssistantProfessionsDB
    local blacksmithing = db.characters["Luna-Test Realm"].professions.Blacksmithing
    eq(blacksmithing.recipes["spell:2660"], true); eq(blacksmithing.recipes["spell:2667"], true)
    eq(blacksmithing.recipes["spell:2662"], nil, "not one it doesn't know")
    eq(blacksmithing.recipes["spell:9787"], true, "its specialization, as a spell it knows")
    eq(blacksmithing.recipes["spell:17039"], nil, "not one it doesn't have")
    assert(db.export:find('"specializations":[9787]', 1, true), "the export gives it apart: " .. db.export)
    assert(not db.export:find('"spells":[2660,2667,9787]', 1, true), "not as a recipe")
    eq(blacksmithing.rank, 120, "the skill as the game says")
    eq(db.characters["Luna-Test Realm"].professions.Enchanting.recipes["spell:7418"], true, "and Enchanting's")
    assert(db.export:find("2667", 1, true), "in the export: " .. db.export)
    SlashCmdList.GAPROF("status")
    eq(said("Blacksmithing 120 (2 recipes), Enchanting 50 (1 recipes)"), true, "the status shows them")
    -- A recipe learned (from a trainer or plans): recorded, without a window, quietly.
    local before = #chat
    known[3503] = true
    fire("NEW_RECIPE_LEARNED", 3503)
    eq(blacksmithing.recipes["spell:3503"], true, "the new one")
    eq(#chat, before, "nothing said")
    SlashCmdList.GAPROF("")
    eq(said("Your recipes are recorded as you log in and learn them"), true, "the help says so")
    local functions = table.concat(db.client.functions, ",")
    assert(functions:find("IsPlayerSpell", 1, true), "client functions: " .. functions)
    unforever()
end)

it("asks the game again after login until it has the professions, no window opened", function()
    loadAddon()
    local known = { [2660] = true, [7418] = true }
    forever(known)
    -- The spellbook hasn't reached the client yet: GetProfessions answers with nothing, as it does
    -- when PLAYER_LOGIN fires.
    local ready = false
    _G.GetProfessions = function() if ready then return 1, 2 end end
    local timers = {}
    _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
    local function run()
        local due = timers
        timers = {}
        for _, fn in ipairs(due) do fn() end
    end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    run()
    local character = GuildAssistantProfessionsDB.characters["Luna-Test Realm"]
    eq(next(character.professions), nil, "nothing recorded while the game has none to give")
    assert(#timers > 0, "it asks again")
    -- The spellbook arrives. No event says so and no window is opened: the next try finds them.
    ready = true
    run()
    eq(character.professions.Blacksmithing.rank, 120, "the profession and its skill")
    eq(character.professions.Blacksmithing.recipes["spell:2660"], true, "and the recipes it knows")
    eq(character.professions.Enchanting.rank, 50, "every profession, not only the first")
    assert(GuildAssistantProfessionsDB.export:find('"name":"Enchanting"', 1, true), "in the export")
    run()
    eq(#timers, 0, "and it stops asking once the game has answered")
    eq(said("something went wrong"), false, "no error")
    unforever()
end)

it("records a profession trained later, and asks once for the spells it brings", function()
    loadAddon()
    local known = { [2660] = true }
    forever(known)
    -- One profession to begin with; Enchanting is trained later.
    local slots, asked = { { "Blacksmithing", 120, 150 } }, 0
    _G.GetProfessions = function()
        asked = asked + 1
        local indexes = {}
        for i = 1, #slots do indexes[i] = i end
        return (table.unpack or unpack)(indexes)
    end
    _G.GetProfessionInfo = function(index)
        local slot = slots[index]
        if slot then return slot[1], "icon", slot[2], slot[3] end
    end
    local timers = {}
    _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
    local function run()
        local due = timers
        timers = {}
        for _, fn in ipairs(due) do fn() end
    end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    run()
    local character = GuildAssistantProfessionsDB.characters["Luna-Test Realm"]
    eq(character.professions.Enchanting, nil, "not trained yet")
    -- Trained at a trainer: the game sends an event for each spell it brings, in a burst.
    slots[#slots + 1] = { "Enchanting", 1, 75 }
    known[7418] = true
    asked = 0
    fire("SPELLS_CHANGED")
    fire("LEARNED_SPELL_IN_TAB", 333)
    fire("NEW_RECIPE_LEARNED", 7418)
    eq(asked, 0, "not while the spells keep coming")
    run()
    eq(asked, 1, "once, a moment after the last")
    eq(character.professions.Enchanting.rank, 1, "the new profession, without a relog")
    eq(character.professions.Enchanting.recipes["spell:7418"], true, "and the recipe it brought")
    assert(GuildAssistantProfessionsDB.export:find('"name":"Enchanting"', 1, true), "in the export")
    eq(said("something went wrong"), false, "no error")
    unforever()
end)

it("asks the game once for a burst of events, a moment after the last", function()
    loadAddon()
    local asked = 0
    forever({})
    _G.IsPlayerSpell = function() asked = asked + 1; return false end
    local timers = {}
    _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    fire("SPELLS_CHANGED")
    fire("SKILL_LINES_CHANGED")
    eq(asked, 0, "not while events keep coming")
    for _, fn in ipairs(timers) do fn() end
    eq(asked, 12, "once: Blacksmithing's 8 recipes and 2 specializations, and Enchanting's 2 recipes")
    unforever()
end)

it("still needs the windows on Classic Era", function()
    loadAddon()
    _G.IsPlayerSpell = function() return true end
    _G.GetNumSkillLines = function() return 2 end
    _G.GetSkillLineInfo = function(i)
        if i == 1 then return "Professions", true end
        return "Blacksmithing", false, nil, 120, nil, nil, 150
    end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    eq(said("Open your professions' windows"), true, "loaded message")
    fire("PLAYER_LOGIN")
    eq(said("recorded your recipes"), false, "nothing recorded without a window")
    eq(next(GuildAssistantProfessionsDB.characters["Luna-Test Realm"].professions.Blacksmithing.recipes), nil)
    unforever()
end)

it("reads a profession window once it has settled", function()
    loadAddon()
    local timers, scans = {}, 0
    _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
    _G.C_TradeSkillUI = { GetAllRecipeIDs = function() scans = scans + 1; return {} end }
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("TRADE_SKILL_SHOW")
    fire("TRADE_SKILL_LIST_UPDATE")
    fire("TRADE_SKILL_DATA_SOURCE_CHANGED")
    eq(scans, 0, "not while events keep coming")
    for _, fn in ipairs(timers) do fn() end
    eq(scans, 1, "once, after the last")
    _G.C_Timer, _G.C_TradeSkillUI = nil, nil
end)

_G.print = realPrint
it("records the raids you are attuned to at login and when you hand a quest in", function()
    loadAddon()
    local completed = {}
    _G.UnitFactionGroup = function() return "Alliance" end
    _G.C_QuestLog = { IsQuestFlaggedCompleted = function(id) return completed[id] == true end }
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    local db = GuildAssistantProfessionsDB
    eq(db.characters["Luna-Test Realm"].attunements.ony, false, "looked at, not attuned")
    assert(db.export:find('"attunements":[{"attuned":false,"key":"ony"}]', 1, true), "in the export: " .. db.export)
    -- Onyxia's attunement handed in (6502, Alliance's).
    completed[6502] = true
    fire("QUEST_TURNED_IN")
    eq(db.characters["Luna-Test Realm"].attunements.ony, true, "attuned")
    assert(db.export:find('"attunements":[{"attuned":true,"key":"ony"}]', 1, true), "the export is rewritten")
    SlashCmdList.GAPROF("status")
    eq(said("Attunements: Onyxia's Lair: 1 of 1 character."), true, "the status says so")
    _G.UnitFactionGroup, _G.C_QuestLog = nil, nil
end)

it("reads the attunement again as the game sends the quest log, and once more after login", function()
    loadAddon()
    local completed, timers = {}, {}
    _G.C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
    _G.UnitFactionGroup = function() return "Alliance" end
    _G.C_QuestLog = {
        IsQuestFlaggedCompleted = function(id) return completed[id] == true end,
        -- Empty until the game has sent this character's completed quests, as at login.
        GetAllCompletedQuestIDs = function()
            local ids = {}
            for id in pairs(completed) do ids[#ids + 1] = id end
            return ids
        end,
    }
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    local db = GuildAssistantProfessionsDB
    eq(db.characters["Luna-Test Realm"].attunements, nil, "nothing recorded while the game is silent")
    -- The quest log reaches the client: now "not attuned" is an answer.
    completed[8344] = true
    fire("QUEST_LOG_UPDATE")
    eq(db.characters["Luna-Test Realm"].attunements.ony, false, "looked at, not attuned")
    -- Onyxia's attunement arrives late: the read set at login finds it, on a client that has no
    -- QUEST_LOG_UPDATE to say so.
    completed[6502] = true
    for _, fn in ipairs(timers) do fn() end
    eq(db.characters["Luna-Test Realm"].attunements.ony, true, "attuned")
    eq(said("something went wrong"), false, "no error")
    _G.UnitFactionGroup, _G.C_QuestLog, _G.C_Timer = nil, nil, nil
end)

it("records nothing of attunements on a client that can't say whether a quest is complete", function()
    loadAddon()
    _G.UnitFactionGroup, _G.C_QuestLog, _G.IsQuestFlaggedCompleted = nil, nil, nil
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    eq(said("something went wrong"), false, "no error")
    eq(GuildAssistantProfessionsDB.characters["Luna-Test Realm"].attunements, nil, "nothing recorded")
end)

it("saves no second character at a login the client hasn't named the realm at", function()
    local ns = loadAddon()
    -- This character as an earlier session saved it, with the realm the game named then.
    local saved = ns.Core.newDB()
    saved.realm = "Test Realm"
    saved.characters["Luna-Test Realm"] = { name = "Luna", realm = "Test Realm", class = "MAGE",
        source = "own", updated = 1, professions = { Mining = { rank = 32, max = 75, recipes = {} } } }
    _G.GuildAssistantProfessionsDB = saved
    _G.GetRealmName = function() return "" end -- WoW Forever's client, a login not yet through
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    local keys = {}
    for key in pairs(GuildAssistantProfessionsDB.characters) do keys[#keys + 1] = key end
    eq(table.concat(keys, ","), "Luna-Test Realm", "the entry it already had, not a second one")
    eq(GuildAssistantProfessionsDB.characters["Luna-Test Realm"].professions.Mining.rank, 32,
        "with what it had")
    eq(said("something went wrong"), false, "no error")
end)

it("saves nothing at all until some login names the realm", function()
    loadAddon()
    local realm = ""
    _G.GetRealmName = function() return realm end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    eq(next(GuildAssistantProfessionsDB.characters), nil, "no character keyed without a realm")
    eq(said("something went wrong"), false, "no error")
    realm = "Test Realm"
    fire("PLAYER_LOGIN")
    eq(GuildAssistantProfessionsDB.characters["Luna-Test Realm"] ~= nil, true, "saved once it is named")
    eq(GuildAssistantProfessionsDB.realm, "Test Realm", "and the realm is kept for the next login")
end)

it("folds in the copies 1.7.1 left behind, even on a client that names no realm at all", function()
    local ns = loadAddon()
    local saved = ns.Core.newDB() -- no `realm`: nothing has ever named one
    saved.characters["Luna-Test Realm"] = { name = "Luna", realm = "Test Realm", class = "MAGE",
        source = "own", guild = "Relic Hunters", updated = 1,
        professions = { Mining = { rank = 32, max = 75, recipes = {} } } }
    saved.characters["Luna-"] = { name = "Luna", realm = "", class = "MAGE", source = "own",
        guild = "Relic Hunters", updated = 9, attunements = { ony = true }, professions = {} }
    -- A guildmate's copy of this character under its first name alone (1.0.2's data), and one of
    -- theirs saved without a realm.
    saved.characters["Kael-"] = { name = "Kael", realm = "", source = "guild",
        guild = "Relic Hunters", updated = 9, professions = {} }
    _G.GuildAssistantProfessionsDB = saved
    _G.GetRealmName = function() return "" end
    _G.GetNormalizedRealmName, _G.UnitFullName, _G.GetAutoCompleteRealms = nil, nil, nil
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    local keys = {}
    for key in pairs(GuildAssistantProfessionsDB.characters) do keys[#keys + 1] = key end
    table.sort(keys)
    eq(table.concat(keys, ","), "Luna-Test Realm", "one entry of Luna, the guildmate's copy gone")
    local luna = GuildAssistantProfessionsDB.characters["Luna-Test Realm"]
    eq(luna.professions.Mining.rank, 32, "with what it had")
    eq(luna.attunements.ony, true, "and what the other copy had looked at")
    eq(said("something went wrong"), false, "no error")
end)

it("never takes the character's own name for a realm, whatever UnitFullName answers", function()
    loadAddon()
    _G.UnitName = function() return "Shivan", "Darkwhisp" end
    _G.GetRealmName = function() return "" end
    -- WoW Forever's client: no realm from either realm function, and UnitFullName gives the last
    -- name. Believing it keyed the character "Shivan Darkwhisp-Darkwhisp" (1.7.3).
    _G.GetNormalizedRealmName = function() return "" end
    _G.UnitFullName = function() return "Shivan", "Darkwhisp" end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    eq(GuildAssistantProfessionsDB.realm, nil, "no realm taken from a name")
    eq(next(GuildAssistantProfessionsDB.characters), nil, "and nothing keyed by one")
    eq(GuildAssistantProfessionsDB.client.realms.UnitFullName, "Darkwhisp",
        "what it answered is still kept, to tell what this client does")
    eq(said("something went wrong"), false, "no error")
    _G.UnitName = function() return "Luna" end
    _G.GetNormalizedRealmName, _G.UnitFullName = nil, nil
end)

it("takes the realm from whichever of the client's functions answers", function()
    loadAddon()
    _G.GetRealmName = function() return "" end
    _G.GetNormalizedRealmName = function() return "CAMWOWEU4Realm10RP" end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    eq(GuildAssistantProfessionsDB.realm, "RP", "the normalized name, read as its rule set")
    eq(GuildAssistantProfessionsDB.characters["Luna-RP"] ~= nil, true, "the character keyed by it")
    eq(GuildAssistantProfessionsDB.client.realms.GetNormalizedRealmName, "CAMWOWEU4Realm10RP",
        "and what each function said is kept, to tell which one this client answers")
    _G.GetNormalizedRealmName = nil
end)

it("keeps what the client answered about the guild, and says it in the status", function()
    -- Nothing is shared outside the guild these name, so a client that won't say shares nothing:
    -- what they answered is kept for the file and shown, rather than left to guess at.
    loadAddon()
    _G.IsInGuild = function() return true end
    _G.GetGuildInfo = function(unit) return unit == "player" and "Relic Hunters" or nil end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    local guild = GuildAssistantProfessionsDB.client.guild
    eq(guild.IsInGuild, "true")
    eq(guild.GetGuildInfo, "Relic Hunters")
    SlashCmdList.GAPROF("status")
    eq(said('The client\'s guild functions: GetGuildInfo = "Relic Hunters", IsInGuild = "true"'), true,
        table.concat(chat, "\n"))

    -- A client that won't say: shared with nobody, and plain to see.
    loadAddon()
    _G.IsInGuild = function() return nil end
    _G.GetGuildInfo = function() return nil end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    eq(next(GuildAssistantProfessionsDB.client.guild), nil, "nothing to keep")
    SlashCmdList.GAPROF("status")
    eq(said("The client's guild functions: the client says nothing"), true, table.concat(chat, "\n"))
    eq(said("Guild sharing: not in a guild, nothing is shared"), true)
    _G.IsInGuild, _G.GetGuildInfo = nil, nil
end)

it("forgets a guildmate the guild's roster doesn't name (renamed, left or deleted), and says so", function()
    local ns = loadAddon()
    local function entry(name, source)
        return { name = name, realm = "RP", class = "PALADIN", source = source, guild = "Relic Hunters",
            updated = os.time(), professions = { Blacksmithing = { rank = 296, max = 300, recipes = {} } } }
    end
    local saved = ns.Core.newDB()
    saved.characters["Shivan Darkwhisp-RP"] = entry("Shivan Darkwhisp", "own")
    saved.characters["Zya Milfred-RP"] = entry("Zya Milfred", "guild") -- renamed Cassian Sanctiel
    saved.characters["Mira Vale-RP"] = entry("Mira Vale", "guild")
    _G.GuildAssistantProfessionsDB = saved
    _G.UnitName = function() return "Shivan", "Darkwhisp" end
    _G.GetRealmName = function() return "CAMWOW EU4 Realm 10 RP" end
    _G.IsInGuild = function() return true end
    _G.GetGuildInfo = function(unit) return unit == "player" and "Relic Hunters" or nil end
    local asked = 0
    _G.C_GuildInfo = { GuildRoster = function() asked = asked + 1 end }
    local members = { "Shivan Darkwhisp-RP", "Cassian Sanctiel-RP", "Mira Vale-RP" }
    _G.GetNumGuildMembers = function() return #members, 1, 1 end
    _G.GetGuildRosterInfo = function(i) return members[i], "Member", 2 end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    eq(asked, 1, "the roster is asked for at login")
    eq(GuildAssistantProfessionsDB.characters["Zya Milfred-RP"] ~= nil, true, "kept until the roster says")
    fire("GUILD_ROSTER_UPDATE")
    eq(GuildAssistantProfessionsDB.characters["Zya Milfred-RP"], nil, "forgotten")
    eq(GuildAssistantProfessionsDB.characters["Mira Vale-RP"] ~= nil, true, "a guildmate on it stays")
    eq(GuildAssistantProfessionsDB.export:find("Zya Milfred", 1, true), nil, "nor in the export")
    eq(said("forgot Zya Milfred: not in Relic Hunters any more"), true, table.concat(chat, "\n"))
    local roster = GuildAssistantProfessionsDB.client.roster
    eq(roster.total, 3); eq(roster.named, 3); eq(roster.you, "Shivan Darkwhisp-RP"); eq(roster.why, nil)
    SlashCmdList.GAPROF("status")
    eq(said('Guild roster: 3 members, 3 named; you as "Shivan Darkwhisp-RP"; whoever it doesn\'t name is forgotten; last forgotten: Zya Milfred.'),
        true, table.concat(chat, "\n"))
    _G.IsInGuild, _G.GetGuildInfo, _G.C_GuildInfo = nil, nil, nil
    _G.GetNumGuildMembers, _G.GetGuildRosterInfo = nil, nil
end)

it("forgets nobody by a roster it can't take for the whole guild, and says why", function()
    local ns = loadAddon()
    local saved = ns.Core.newDB()
    saved.characters["Mira Vale-RP"] = { name = "Mira Vale", realm = "RP", source = "guild",
        guild = "Relic Hunters", updated = os.time(), professions = {} }
    _G.GuildAssistantProfessionsDB = saved
    _G.UnitName = function() return "Shivan", "Darkwhisp" end
    _G.GetRealmName = function() return "CAMWOW EU4 Realm 10 RP" end
    _G.IsInGuild = function() return true end
    _G.GetGuildInfo = function() return "Relic Hunters" end
    -- Only who is online, out of 40: everyone offline would look gone.
    _G.GetNumGuildMembers = function() return 40, 1, 1 end
    _G.GetGuildRosterInfo = function(i) return i == 1 and "Shivan Darkwhisp" or nil end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    fire("GUILD_ROSTER_UPDATE")
    eq(GuildAssistantProfessionsDB.characters["Mira Vale-RP"] ~= nil, true, "kept")
    SlashCmdList.GAPROF("status")
    eq(said('Guild roster: 40 members, 1 named; you as "Shivan Darkwhisp"; not used: the client named 1 of its 40 members.'),
        true, table.concat(chat, "\n"))

    -- A client whose roster names people some other way: the first name alone.
    ns = loadAddon()
    _G.GuildAssistantProfessionsDB = saved
    _G.UnitName = function() return "Shivan", "Darkwhisp" end
    _G.GetNumGuildMembers = function() return 2 end
    _G.GetGuildRosterInfo = function(i) return ({ "Shivan", "Mira" })[i] end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    fire("GUILD_ROSTER_UPDATE")
    eq(GuildAssistantProfessionsDB.characters["Mira Vale-RP"] ~= nil, true, "kept")
    eq(GuildAssistantProfessionsDB.client.roster.you, "Shivan", "what it calls you, to see the format")
    eq(GuildAssistantProfessionsDB.client.roster.why, 'it doesn\'t name you "Shivan Darkwhisp"')

    -- And one that errors: nothing forgotten, the error kept.
    ns = loadAddon()
    _G.GuildAssistantProfessionsDB = saved
    _G.UnitName = function() return "Shivan", "Darkwhisp" end
    _G.GetNumGuildMembers = function() error("not now") end
    fire("ADDON_LOADED", "GuildAssistantProfessions")
    fire("PLAYER_LOGIN")
    fire("GUILD_ROSTER_UPDATE")
    eq(GuildAssistantProfessionsDB.characters["Mira Vale-RP"] ~= nil, true, "kept")
    eq(GuildAssistantProfessionsDB.client.roster.why:find("reading it failed", 1, true), 1)
    eq(said("something went wrong"), false, "no error in the chat")
    _G.IsInGuild, _G.GetGuildInfo, _G.GetNumGuildMembers, _G.GetGuildRosterInfo = nil, nil, nil, nil
end)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error(failed .. " failed") end
