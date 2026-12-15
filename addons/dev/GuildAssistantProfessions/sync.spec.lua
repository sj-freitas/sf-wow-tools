-- Tests of GuildAssistantProfessions' guild sharing (Sync.lua with Core, Scan and Main): several
-- players' addons, each in its own fake game, talking over a fake guild channel with a fake clock.
-- Run with `npm test` in addons/ (or lua dev/GuildAssistantProfessions/sync.spec.lua).

local realPrint = print
local passed, failed = 0, 0
local function it(name, fn)
    local ok, err = pcall(fn)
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

-- The world: a clock with timers (C_Timer.After), and the guilds' addon channels.
local clock, timers, players, sent
local function reset()
    clock, timers, players, sent = 1792000000, {}, {}, {}
    math.randomseed(7)
end
local function run(seconds)
    local stop = clock + seconds
    while true do
        table.sort(timers, function(a, b) return a.at < b.at end)
        local next = timers[1]
        if not next or next.at > stop then break end
        table.remove(timers, 1)
        clock = math.max(clock, next.at)
        next.fn()
    end
    clock = stop
end

--- A player logged in with the addon: `guild` nil for none; `last` a last name (WoW Forever's);
--- `saved` the saved data it logs in with; `setup(env)` changes its game before the addon loads.
local function player(name, guild, last, saved, setup)
    local env = setmetatable({}, { __index = _G })
    env.GuildAssistantProfessionsDB = saved
    local me = { name = name, guild = guild, env = env, chat = {} }
    env.print = function(text) me.chat[#me.chat + 1] = tostring(text) end
    env.CreateFrame = function()
        local frame = { events = {} }
        function frame:RegisterEvent(event) self.events[event] = true end
        function frame:UnregisterEvent(event) self.events[event] = nil end
        function frame:SetScript(_, handler) self.onEvent = handler end
        me.frame = frame
        return frame
    end
    env.SlashCmdList = {}
    env.UnitClass = function() return "Mage", "MAGE" end
    env.UnitName = function() return name, last end
    env.GetRealmName = function() return "Test Realm" end
    env.IsInGuild = function() return me.guild ~= nil end
    env.GetGuildInfo = function() return me.guild end
    env.GetServerTime = function() return clock end
    env.time, env.date = function() return clock end, os.date
    env.GetNumSkillLines = function() return 0 end
    env.GetSkillLineInfo = function() end
    -- The attunement quests this character has handed in (Attunements.lua asks about them).
    me.quests = {}
    env.UnitFactionGroup = function() return "Alliance" end
    env.C_QuestLog = { IsQuestFlaggedCompleted = function(id) return me.quests[id] == true end }
    env.C_Timer = { After = function(seconds, fn) timers[#timers + 1] = { at = clock + seconds, fn = fn } end }
    env.C_ChatInfo = {
        RegisterAddonMessagePrefix = function(prefix) me.prefix = prefix end,
        SendAddonMessage = function(prefix, message, channel)
            sent[#sent + 1] = { from = name, message = message }
            -- The guild channel: everyone else online in the same guild, who registered the prefix.
            for _, other in ipairs(players) do
                if other ~= me and other.online and other.guild == me.guild and other.prefix == prefix then
                    other.frame.onEvent(other.frame, "CHAT_MSG_ADDON", prefix, message, channel,
                        name .. "-Test Realm")
                end
            end
        end,
    }
    if setup then setup(env) end
    local ns = {}
    for _, file in ipairs({ "Core", "Recipes", "Scan", "Sync", "Sources", "Attunements", "Main" }) do
        local path = file == "Recipes" and "dev/GuildAssistantProfessions/Recipes.fixture.lua"
            or "GuildAssistantProfessions/" .. file .. ".lua"
        local chunk = assert(loadfile(path, "t", env))
        chunk("GuildAssistantProfessions", ns)
    end
    me.ns, me.online = ns, true
    players[#players + 1] = me
    me.frame.onEvent(me.frame, "ADDON_LOADED", "GuildAssistantProfessions")
    return me
end

-- This character learned a profession with some recipes (as a scan would), then it is shared.
local function learn(p, profession, ...)
    local character = p.ns.Scan.current()
    local list = {}
    for _, id in ipairs({ ... }) do list[#list + 1] = { kind = "spell", id = id } end
    p.ns.Core.addRecipes(character, profession, 100, 300, list, clock)
    p.ns.Sync.ownChanged()
end

local function knows(p, name, profession, id)
    local character = p.ns.db.characters[name .. "-Test Realm"]
    if not character then return false end
    local entry = character.professions[profession]
    return entry ~= nil and (id == nil or entry.recipes["spell:" .. id] == true)
end

-- How many times `name` sent `whose` character (counting each message once, by its first piece).
local function sentBy(name, whose)
    local count = 0
    for _, s in ipairs(sent) do
        if s.from == name and s.message:match("^C[^\t]+\t1\t%d+\t" .. whose .. ";") then
            count = count + 1
        end
    end
    return count
end

it("sends a character's professions to the guild, quietly", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    run(60)
    learn(luna, "Tailoring", 2387, 3914)
    run(30)
    eq(knows(kael, "Luna", "Tailoring", 3914), true, "Kael has Luna's Tailoring")
    eq(kael.ns.db.characters["Luna-Test Realm"].source, "guild", "as a guild character")
    assert(kael.ns.db.export:find('"name":"Luna"', 1, true), "and in Kael's export")
    for _, line in ipairs(kael.chat) do
        assert(not line:find("Luna", 1, true), "nothing said in Kael's chat: " .. line)
    end
end)

it("sends what it records at login once, with its hello, and a recipe learned later on its own", function()
    reset()
    local kael = player("Kael", "Relic Hunters")
    run(60)
    -- Luna on WoW Forever: her recipes are recorded at login without a window (IsPlayerSpell).
    local known = { [2660] = true, [2667] = true }
    local luna = player("Luna", "Relic Hunters", nil, nil, function(env)
        env.GetNumSkillLines, env.GetSkillLineInfo = nil, nil
        env.GetProfessions = function() return 1 end
        env.GetProfessionInfo = function() return "Blacksmithing", "icon", 120, 150 end
        env.C_TradeSkillUI = { GetAllRecipeIDs = function() return {} end }
        env.IsPlayerSpell = function(id) return known[id] == true end
    end)
    luna.frame.onEvent(luna.frame, "PLAYER_LOGIN")
    run(60)
    eq(knows(kael, "Luna", "Blacksmithing", 2667), true, "Kael has what Luna's login recorded")
    eq(sentBy("Luna", "Luna"), 1, "sent once: with the hello, not before it too")
    known[3503] = true
    luna.frame.onEvent(luna.frame, "NEW_RECIPE_LEARNED", 3503)
    run(30)
    eq(knows(kael, "Luna", "Blacksmithing", 3503), true, "and the recipe she learned")
    eq(sentBy("Luna", "Luna"), 2, "on its own")
end)

it("catches up a guildmate who logs in later, through anyone who has it", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    run(60)
    learn(luna, "Tailoring", 2387)
    run(30)
    luna.online = false -- Luna logs out
    local mira = player("Mira", "Relic Hunters")
    run(120)
    eq(knows(mira, "Luna", "Tailoring", 2387), true, "Mira got Luna's through Kael")
    eq(knows(mira, "Kael", nil), false, "Kael has no professions: nothing to send")
end)

it("answers a newcomer once, not once per guildmate", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    local sol = player("Sol", "Relic Hunters")
    run(60)
    learn(luna, "Tailoring", 2387)
    run(30)
    luna.online = false
    sent = {}
    player("Mira", "Relic Hunters")
    run(120)
    eq(sentBy("Kael", "Luna") + sentBy("Sol", "Luna"), 1, "Luna sent by one of them")
end)

it("shares and passes on just the same when the client never names the realm", function()
    reset()
    -- WoW Forever's client has gone whole sessions without naming the realm. The characters saved
    -- from the days it did say where they are, and nothing else changes.
    local quiet = function(env) env.GetRealmName = function() return "" end end
    local function saved(name)
        return { characters = { [name .. "-Test Realm"] = { name = name, realm = "Test Realm",
            class = "MAGE", source = "own", guild = "Relic Hunters", updated = clock - 100,
            professions = {} } } }
    end
    local ana = player("Ana", "Relic Hunters", nil, saved("Ana"), quiet)
    local bo = player("Bo", "Relic Hunters", nil, saved("Bo"), quiet)
    local cai = player("Cai", "Relic Hunters", nil, saved("Cai"), quiet)
    run(60)
    eq(cai.ns.db.realm, nil, "no realm was ever named")
    eq(cai.ns.Scan.current().realm, "Test Realm", "the character is keyed by the realm it is on")

    -- Ana is away. Cai learns something, and Bo hears it.
    ana.online = false
    learn(cai, "Tailoring", 2387)
    run(30)
    eq(knows(bo, "Cai", "Tailoring", 2387), true, "Bo has it from Cai")
    eq(knows(ana, "Cai", "Tailoring", 2387), false, "Ana was away")

    -- Cai logs out, Ana comes back: Bo passes Cai's recipe on, though Cai is nowhere to be seen.
    cai.online = false
    ana.online = true
    ana.ns.Sync.hello()
    run(120)
    eq(knows(ana, "Cai", "Tailoring", 2387), true, "Bo passed Cai's recipe to Ana")
    eq(sentBy("Bo", "Cai"), 1, "once")
    eq(sentBy("Cai", "Cai") > 0, true, "and Cai did share it in the first place")
end)

it("doesn't share with another guild, or outside one", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local other = player("Kael", "Other Guild")
    local none = player("Sol", nil)
    run(60)
    learn(luna, "Tailoring", 2387)
    run(30)
    eq(knows(other, "Luna", "Tailoring"), false, "another guild")
    eq(knows(none, "Luna", "Tailoring"), false, "no guild")
end)

it("spreads a profession being replaced: the newer copy wins in every addon", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    run(60)
    learn(luna, "Blacksmithing", 2660)
    run(30)
    eq(knows(kael, "Luna", "Blacksmithing"), true, "Kael has Blacksmithing")
    -- Luna unlearns Blacksmithing and learns Engineering (what a login's skill list would say).
    run(60)
    local character = luna.ns.Scan.current()
    luna.ns.Core.setProfessions(character, { { name = "Engineering", rank = 1, max = 75 } }, clock)
    luna.ns.Sync.ownChanged()
    run(30)
    eq(knows(kael, "Luna", "Blacksmithing"), false, "Blacksmithing gone from Kael's copy too")
    eq(knows(kael, "Luna", "Engineering"), true, "Engineering instead")
end)

it("doesn't bring back a character's first-name entry from a guildmate's old copy", function()
    reset()
    local kael = player("Kael", "Relic Hunters")
    -- What Kael got from Luna's 1.0.2, which saved her under her first name alone.
    kael.ns.db.characters["Luna-Test Realm"] = { name = "Luna", realm = "Test Realm", class = "MAGE",
        source = "guild", guild = "Relic Hunters", updated = clock,
        professions = { Tailoring = { rank = 1, max = 75, recipes = { ["spell:2387"] = true } } } }
    local luna = player("Luna", "Relic Hunters", "Moonbrook")
    run(120)
    eq(luna.ns.db.characters["Luna-Test Realm"], nil, "not kept by Luna")
    learn(luna, "Tailoring", 2387)
    run(30)
    eq(knows(kael, "Luna Moonbrook", "Tailoring", 2387), true, "Luna shared under her full name")
end)

it("says what was shared and received in /ga-prof status", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    run(60)
    learn(luna, "Tailoring", 2387)
    run(30)
    kael.env.SlashCmdList.GAPROF("status")
    local text = table.concat(kael.chat, "\n")
    assert(text:find("Guild sharing (Relic Hunters): 1 guild character received so far", 1, true), text)
    assert(not text:find("Luna-Test Realm:", 1, true), "guild characters aren't listed one by one")
end)

local DAY = 24 * 60 * 60

-- A guild character `name` as kept by a guildmate's addon, updated `updated`.
local function guildCharacter(name, updated)
    return { name = name, realm = "Test Realm", class = "MAGE", source = "guild", guild = "Relic Hunters",
        updated = updated, professions = { Tailoring = { rank = 1, max = 75, recipes = { ["spell:2387"] = true } } } }
end

it("sends a backlog's characters once, even when asked again while they wait", function()
    reset()
    local saved = { characters = {} }
    for i = 1, 120 do saved.characters["P" .. i .. "-Test Realm"] = guildCharacter("P" .. i, clock) end
    player("Kael", "Relic Hunters", nil, saved)
    run(60)
    sent = {}
    local mira = player("Mira", "Relic Hunters")
    run(35) -- Kael's answers are being sent, one a second
    assert(#sent < 100, "still sending when Mira asks again")
    mira.ns.Sync.hello()
    run(600)
    for i = 1, 120 do eq(sentBy("Kael", "P" .. i), 1, "P" .. i .. " sent once") end
    eq(knows(mira, "P120", "Tailoring", 2387), true, "Mira has them all")
end)

it("rebuilds the export once for a burst of characters received, not once each", function()
    reset()
    local saved = { characters = {} }
    for i = 1, 30 do saved.characters["P" .. i .. "-Test Realm"] = guildCharacter("P" .. i, clock) end
    player("Kael", "Relic Hunters", nil, saved)
    run(60)
    local mira = player("Mira", "Relic Hunters")
    local rebuilds, refresh = 0, mira.ns.Core.refreshExport
    mira.ns.Core.refreshExport = function(...)
        rebuilds = rebuilds + 1
        return refresh(...)
    end
    run(300)
    assert(rebuilds <= 6, "rebuilt " .. rebuilds .. " times for 30 characters")
    assert(mira.ns.db.export:find('"name":"P30"', 1, true), "all of them in the export")
end)

it("restamps a character still played, so guildmates don't forget it", function()
    reset()
    local old = clock - 40 * DAY
    local mine = guildCharacter("Luna", old)
    mine.source = "own"
    player("Kael", "Relic Hunters", nil, { characters = { ["Luna-Test Realm"] = guildCharacter("Luna", old) } })
    local luna = player("Luna", "Relic Hunters", nil, { characters = { ["Luna-Test Realm"] = mine } })
    run(120)
    eq(luna.ns.db.characters["Luna-Test Realm"].updated > old, true, "Luna's restamped")
    local kael = players[1]
    eq(kael.ns.db.characters["Luna-Test Realm"].updated, luna.ns.db.characters["Luna-Test Realm"].updated,
        "and Kael has the new stamp")
end)

it("forgets at login a guildmate not heard of for 90 days", function()
    reset()
    local kael = player("Kael", "Relic Hunters", nil,
        { characters = { ["Gone-Test Realm"] = guildCharacter("Gone", clock - 91 * DAY) } })
    eq(kael.ns.db.characters["Gone-Test Realm"], nil, "forgotten")
end)

-- Recipe sources -----------------------------------------------------------------------------------

-- `p` opens a vendor selling recipe item `id`, as Sources.merchant records it and tells the guild.
local function sawVendor(p, id, vendor, zone)
    if p.ns.Core.recordItemSource(p.ns.db, id, "V", zone, vendor, clock) then
        p.ns.Sync.sourceChanged(p.ns.Core.itemRecord(id))
    end
end

local function sourcesOf(p, id)
    local entries = {}
    for entry in pairs(p.ns.db.sources and p.ns.db.sources.items and p.ns.db.sources.items[id] or {}) do
        entries[#entries + 1] = entry
    end
    table.sort(entries)
    return table.concat(entries, " | ")
end

it("sends a new finding of how a recipe is obtained to the guild, quietly", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    run(60)
    sawVendor(luna, 6047, "Krinkle Goodsteel", "Tanaris")
    run(30)
    eq(sourcesOf(kael, 6047), "V:Tanaris=Krinkle Goodsteel")
    eq(luna.ns.Core.recordTrainer(luna.ns.db, "item:2852", 50, "Stormwind City", "Grimand Elmore", clock), true)
    luna.ns.Sync.sourceChanged(luna.ns.Core.trainerRecord("item:2852"))
    run(30)
    eq(kael.ns.db.sources.recipes["item:2852"].cost, 50)
    eq(kael.ns.db.sources.recipes["item:2852"].trainers["Stormwind City=Grimand Elmore"] ~= nil, true)
    for _, line in ipairs(kael.chat) do
        assert(not line:find("Krinkle", 1, true), "nothing said in Kael's chat: " .. line)
    end
    eq(kael.ns.Sync.stats.sourcesReceived, 2)
end)

it("catches up a guildmate who logs in later, and merges what both found", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    run(60)
    sawVendor(luna, 6047, "Krinkle Goodsteel", "Tanaris")
    run(30)
    -- Kael found another vendor of it while Luna wasn't around, and logs in now.
    local kael = player("Kael", "Relic Hunters", nil, {
        characters = {},
        sources = { items = { [6047] = { ["V:Booty Bay=Narkk"] = clock - 100 } }, stamps = { i6047 = clock - 100 } },
    })
    run(120)
    eq(sourcesOf(kael, 6047), "V:Booty Bay=Narkk | V:Tanaris=Krinkle Goodsteel", "Kael got Luna's")
    eq(sourcesOf(luna, 6047), "V:Booty Bay=Narkk | V:Tanaris=Krinkle Goodsteel", "and Luna Kael's")
    -- And then it stops: nothing bounces back and forth.
    local function records()
        local n = 0
        for _, s in ipairs(sent) do if s.message:match("^R") then n = n + 1 end end
        return n
    end
    local before = records()
    run(600)
    eq(records(), before, "no more records sent")
end)

it("ignores a record that isn't one", function()
    reset()
    local core = player("Luna", "Relic Hunters").ns.Core
    eq(core.decodeSourceRecord("i6047\t\t\tV:Tanaris=Krinkle"), nil, "no stamp")
    eq(core.decodeSourceRecord("x6047\t1\t\tV=Krinkle"), nil, "unknown record")
    eq(core.decodeSourceRecord("i6047\t1\t\tGarbage"), nil, "not an entry")
    eq(core.decodeSourceRecord("i6047\t1\t"), nil, "no entries")
    eq(core.decodeSourceRecord("i6047\t1\t\tV=" .. ("x"):rep(200)), nil, "too long")
    eq(core.decodeSourceRecord("ritem:2852\t1\t1e\tZone=Trainer").cost, 50)
    eq(core.decodeSourceRecord("i6047\t1\t\tV:Tanaris=Krinkle").entries[1], "V:Tanaris=Krinkle")
    -- What a recipe requires: names, a few at most.
    eq(core.decodeSourceRecord("qitem:10577\t1\t\tGoblin Engineer").entries[1], "Goblin Engineer")
    eq(core.decodeSourceRecord("qname:goblin mortar\t1\t\tGoblin Engineer").record, "qname:goblin mortar")
    eq(core.decodeSourceRecord("qitem:10577\t1\t\tZone=Trainer"), nil, "not a name")
    eq(core.decodeSourceRecord("qitem:10577\t1\t\tA\tB\tC\tD"), nil, "too many")
    eq(core.decodeSourceRecord("q6047\t1\t\tGoblin Engineer"), nil, "not a recipe")
end)

it("shares what a recipe requires, and 1.4.0 and earlier take the trainer and leave it", function()
    reset()
    local luna = player("Luna", "Relic Hunters")
    local kael = player("Kael", "Relic Hunters")
    run(60)
    local new, newRequirement = luna.ns.Core.recordTrainer(luna.ns.db, "item:10577", 2800, "Tanaris",
        "Nixx Sprocketspring", clock, { "Goblin Engineer" })
    eq(new and newRequirement, true)
    luna.ns.Sync.sourceChanged(luna.ns.Core.trainerRecord("item:10577"))
    luna.ns.Sync.sourceChanged(luna.ns.Core.requiresRecord("item:10577"))
    run(30)
    local known = kael.ns.db.sources.recipes["item:10577"]
    eq(known.trainers["Tanaris=Nixx Sprocketspring"] ~= nil, true)
    eq(known.requires["Goblin Engineer"] ~= nil, true, "Kael has what it requires")
    eq(kael.ns.Sync.stats.sourcesReceived, 2)
    -- 1.4.0's decoder knew only "i" and "r" records: the trainer's record is one it still reads.
    local record = luna.ns.Core.encodeSourceRecord(luna.ns.db, "ritem:10577")
    eq(record:find("Goblin", 1, true), nil, "the trainer's record carries no requirement")
    eq(luna.ns.Core.encodeSourceRecord(luna.ns.db, "qitem:10577"):match("\t([^\t]+)$"), "Goblin Engineer")
end)

-- Attunements -------------------------------------------------------------------------------------

local function attuned(p, name)
    local character = p.ns.db.characters[name .. "-Test Realm"]
    return character and character.attunements and character.attunements.ony
end

-- A player logging in with the attunement quests of `quests` handed in: the addon reads them at
-- PLAYER_LOGIN (Attunements.lua).
local function logIn(name, guild, quests)
    local p = player(name, guild)
    for _, id in ipairs(quests or {}) do p.quests[id] = true end
    p.frame.onEvent(p.frame, "PLAYER_LOGIN")
    return p
end

-- WoW Forever's client as a real saved file shows build 16001: neither realm function answers.
-- (UnitFullName gives the character's last name, which is no realm and is never believed.) Nothing
-- here reads the professions either, so what a character knows comes from `learn` and the saved
-- data and no scan drops it mid-test.
local function quietClient(env)
    env.GetRealmName = function() return "" end
    env.GetNormalizedRealmName = function() return "" end
    env.GetNumSkillLines, env.GetSkillLineInfo = nil, nil
end

-- A guildmate already saved, so the guild says which realm it is on.
local function guildmate(name, last)
    return { characters = { [name .. " " .. last .. "-Test Realm"] = { name = name .. " " .. last,
        realm = "Test Realm", class = "MAGE", source = "own", guild = "Relic Hunters",
        updated = clock - 100, professions = {} } } }
end

it("records and shares a character it never saved, on a client that names no realm", function()
    reset()
    -- A guild is one realm's, so a guildmate's character says which realm this character is on
    -- too. Without that, a character the addon has no entry for -- a new alt, or every character
    -- of a fresh install -- couldn't be keyed at all on such a client: it heard its guild all
    -- session and never sent a thing.
    local kael = player("Kael", "Relic Hunters", "Stone", guildmate("Kael", "Stone"))
    local zilloa = player("Zilloa", "Relic Hunters", "Flintridge", { characters = {} }, quietClient)
    zilloa.frame.onEvent(zilloa.frame, "PLAYER_LOGIN")
    run(120)
    eq(zilloa.ns.db.realm, nil, "the client never named a realm")
    local current = zilloa.ns.Scan.current()
    assert(current ~= nil, "the character is recorded, keyed by the realm its guild is on")
    eq(current.realm, "Test Realm")
    eq(current.guild, "Relic Hunters")
    learn(zilloa, "Tailoring", 2387)
    run(60)
    eq(knows(kael, "Zilloa Flintridge", "Tailoring", 2387), true, "and shared with the guild")
end)

it("shares again a character 1.7.3 put aside without a realm", function()
    reset()
    -- 1.7.3 keyed a character by its own last name ("Zilloa Flintridge-Flintridge") and put the
    -- ones it took back aside without a realm. On a client that names none the character had
    -- nothing to say where it belonged, so it sat there: not exported, not shared, and nothing new
    -- recorded of it either. This account has a second character, in a guild of its own.
    local kael = player("Kael", "Relic Hunters", "Stone", guildmate("Kael", "Stone"))
    local account = { characters = {
        ["Zilloa Flintridge-Flintridge"] = { name = "Zilloa Flintridge", realm = "Flintridge",
            class = "MAGE", source = "own", guild = "Relic Hunters", updated = clock - 1000,
            professions = { Tailoring = { rank = 100, max = 300, recipes = { ["spell:2387"] = true } } } },
        ["Dat Otus-Otus"] = { name = "Dat Otus", realm = "Otus", class = "MAGE", source = "own",
            guild = "Other Guild", updated = clock - 1000,
            professions = { Mining = { rank = 100, max = 300, recipes = { ["spell:2575"] = true } } } },
    }, realm = "Flintridge" }
    local zilloa = player("Zilloa", "Relic Hunters", "Flintridge", account, quietClient)
    zilloa.frame.onEvent(zilloa.frame, "PLAYER_LOGIN")
    run(180)
    eq(account.characters["Zilloa Flintridge-"], nil, "no longer sitting there without a realm")
    local current = zilloa.ns.Scan.current()
    assert(current ~= nil, "the character is itself again")
    eq(current.realm, "Test Realm", "on the realm its guild is on")
    eq(current.professions.Tailoring.recipes["spell:2387"], true, "with what it knew")
    assert(account.export:find('"name":"Zilloa Flintridge"', 1, true), "in the export again")
    eq(knows(kael, "Zilloa Flintridge", "Tailoring", 2387), true, "and shared with the guild again")
    -- The account's character in another guild waits for its own login: this guild's realm says
    -- nothing about a character that isn't in it, and it may be on a realm of its own.
    assert(account.characters["Dat Otus-"] ~= nil, "the other guild's character is left where it is")
    eq(account.characters["Dat Otus-Test Realm"], nil, "not moved onto this guild's realm")
end)

it("tells the guild when a character is attuned, and who isn't", function()
    reset()
    local luna = logIn("Luna", "Relic Hunters")
    local kael = logIn("Kael", "Relic Hunters")
    run(60)
    eq(attuned(kael, "Luna"), false, "Kael knows Luna has been looked at and isn't attuned")
    luna.quests[6502] = true -- Onyxia's attunement, handed in
    luna.frame.onEvent(luna.frame, "QUEST_TURNED_IN")
    run(30)
    eq(attuned(luna, "Luna"), true)
    eq(attuned(kael, "Luna"), true, "and Kael hears about it")
    eq(kael.ns.Sync.stats.attunementsReceived > 0, true, "counted")
    for _, line in ipairs(kael.chat) do
        assert(not line:find("ttun", 1, true), "nothing said in Kael's chat: " .. line)
    end
end)

it("answers a guildmate who holds less, once, and says nothing to one who holds as much", function()
    reset()
    local luna = logIn("Luna", "Relic Hunters", { 6502 })
    local kael = logIn("Kael", "Relic Hunters")
    run(60)
    eq(attuned(kael, "Luna"), true, "shared at login")
    -- Mira installs the addon now: her hello brings her the characters, and her own attunements
    -- (Luna's missing from them) make whoever holds more answer.
    local before = #sent
    local mira = logIn("Mira", "Relic Hunters")
    run(120)
    eq(attuned(mira, "Luna"), true, "Mira catches up")
    local answers = 0
    for i = before + 1, #sent do
        if sent[i].message:match("^B") and sent[i].from ~= "Mira" then answers = answers + 1 end
    end
    eq(answers, 1, "one of them answers; the other hears it and says nothing")
end)

it("doesn't take an attunement for a character it doesn't know, nor from outside the guild", function()
    reset()
    local luna = logIn("Luna", "Relic Hunters")
    logIn("Brom", "Other Guild", { 6502 })
    run(60)
    eq(luna.ns.db.characters["Brom-Test Realm"], nil, "another guild's addon isn't heard")
    -- A message naming a character this addon never heard of: nothing is made up.
    luna.ns.Sync.onMessage("GAProf", "A1	1	1	Nobody-Test Realm=ony+", "GUILD", "Kael-Test Realm")
    eq(luna.ns.db.characters["Nobody-Test Realm"], nil)
end)

it("doesn't take back from a guildmate someone the guild's roster doesn't name", function()
    reset()
    -- Zya was renamed Cassian. Kael's addon reads the guild's roster, which names Cassian now.
    local members = { "Kael", "Cassian" }
    local kael = player("Kael", "Relic Hunters", nil, nil, function(env)
        env.GetNumGuildMembers = function() return #members end
        env.GetGuildRosterInfo = function(i) return members[i] and members[i] .. "-Test Realm" end
    end)
    kael.frame.onEvent(kael.frame, "PLAYER_LOGIN")
    kael.frame.onEvent(kael.frame, "GUILD_ROSTER_UPDATE")
    run(60)
    eq(kael.ns.db.client.roster.why, nil, "the roster is used")
    -- Cassian's account still holds Zya as its own (an addon that doesn't read the roster), and
    -- shares it with the hello.
    local saved = { characters = { ["Zya-Test Realm"] = { name = "Zya", realm = "Test Realm",
        class = "PALADIN", source = "own", guild = "Relic Hunters", updated = clock - 100,
        professions = { Blacksmithing = { rank = 296, max = 300, recipes = { ["spell:2660"] = true } } } } } }
    local cassian = player("Cassian", "Relic Hunters", nil, saved)
    cassian.frame.onEvent(cassian.frame, "PLAYER_LOGIN")
    run(120)
    learn(cassian, "Blacksmithing", 2660)
    run(30)
    -- Kael's next hello lacks Zya, which Cassian's addon answers.
    kael.ns.Sync.hello()
    run(60)
    eq(sentBy("Cassian", "Zya") > 0, true, "Zya was sent")
    eq(kael.ns.db.characters["Zya-Test Realm"], nil, "and not taken")
    eq(knows(kael, "Cassian", "Blacksmithing", 2660), true, "the new name arrives on its own")
end)

realPrint(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error(failed .. " failed") end
