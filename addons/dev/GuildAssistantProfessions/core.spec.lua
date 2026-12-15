-- Tests of GuildAssistantProfessions (Core.lua, and Scan.lua against a fake game), outside WoW.
-- Run with `npm test` in addons/ (or any Lua 5.1+ from addons/:
-- lua dev/GuildAssistantProfessions/core.spec.lua).

local ns = {}
assert(loadfile("GuildAssistantProfessions/Core.lua"))("GuildAssistantProfessions", ns)
local Core = ns.Core

local function read(path)
    if readfile then return readfile(path) end
    local file = assert(io.open(path))
    local text = file:read("*a")
    file:close()
    return text
end

local specPrint = print -- the spec's own output: the scan tests silence the addon's
local passed, failed = 0, 0
local function it(name, fn)
    local ok, err = pcall(fn)
    _G.print = specPrint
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

-- Links --------------------------------------------------------------------------------------

it("reads a recipe's spell from its link, else the item it makes", function()
    local spell = Core.recipeFromLink("|cffffd000|Henchant:20034|h[Enchant Weapon - Crusader]|h|r")
    eq(spell.kind, "spell"); eq(spell.id, 20034)
    eq(Core.recipeFromLink("|cffffd000|Hspell:3275|h[Linen Bandage]|h|r").id, 3275)
    local item = Core.recipeFromLink("|cff1eff00|Hitem:14146:0:0:0|h[Gloves of Spell Mastery]|h|r")
    eq(item.kind, "item"); eq(item.id, 14146)
    eq(Core.recipeFromLink(nil), nil)
    eq(Core.recipeFromLink("plain text"), nil)
end)

-- Recording ----------------------------------------------------------------------------------

it("keeps the professions the skill list shows and drops unlearned ones", function()
    local db = Core.newDB()
    local luna = Core.character(db, "Luna", "Test Realm", "MAGE")
    Core.setProfessions(luna, {
        { name = "Tailoring", rank = 280, max = 300 },
        { name = "Enchanting", rank = 300, max = 300 },
    })
    Core.addRecipes(luna, "Tailoring", nil, nil, { { kind = "spell", id = 3915 } })
    Core.setProfessions(luna, { { name = "Tailoring", rank = 285, max = 300 } })
    eq(luna.professions.Enchanting, nil, "unlearned Enchanting")
    eq(luna.professions.Tailoring.rank, 285)
    eq(luna.professions.Tailoring.recipes["spell:3915"], true, "recipes kept")
end)

it("only ever adds recipes, and counts the new ones", function()
    local luna = Core.character(Core.newDB(), "Luna", "Test Realm", "MAGE")
    eq(Core.addRecipes(luna, "Enchanting", 300, 300, {
        { kind = "spell", id = 20034 }, { kind = "spell", id = 13890 },
    }), 2)
    -- A filtered window shows fewer: nothing is lost, one is new.
    eq(Core.addRecipes(luna, "Enchanting", 300, 300, {
        { kind = "spell", id = 20034 }, { kind = "spell", id = 20025 },
    }), 1)
    local count = 0
    for _ in pairs(luna.professions.Enchanting.recipes) do count = count + 1 end
    eq(count, 3)
end)

it("picks the recipes a character knows from a profession's list of ids", function()
    local known = { [2660] = true, [2667] = true }
    local recipes = Core.knownRecipes("2660,2662,\n2667,3503", function(id) return known[id] == true end)
    eq(#recipes, 2)
    eq(recipes[1].kind, "spell"); eq(recipes[1].id, 2660)
    eq(recipes[2].id, 2667)
    eq(#Core.knownRecipes(nil, function() return true end), 0, "no list, none")
end)

it("replaces a profession's recipes with a full list, saying whether it changed", function()
    local luna = Core.character(Core.newDB(), "Luna", "Test Realm", "MAGE")
    -- Recorded wrongly before: Cooking's 2538 under Blacksmithing.
    Core.addRecipes(luna, "Blacksmithing", 25, 75, { { kind = "spell", id = 2538 }, { kind = "spell", id = 2660 } }, 100)
    eq(Core.setRecipes(luna, "Blacksmithing", 25, 75, { { kind = "spell", id = 2660 } }, 200), true)
    eq(luna.professions.Blacksmithing.recipes["spell:2538"], nil, "the wrong one is gone")
    eq(luna.updated, 200)
    eq(Core.setRecipes(luna, "Blacksmithing", 25, 75, { { kind = "spell", id = 2660 } }, 300), false, "same list")
    eq(luna.updated, 200)
    eq(Core.setRecipes(luna, "Blacksmithing", 26, 75, {
        { kind = "spell", id = 2660 }, { kind = "spell", id = 2662 },
    }, 400), true, "one more")
end)

it("keeps a specialization through a full list, and exports it apart from the recipes", function()
    ns.Recipes = { specializations = { Blacksmithing = "9787,17039" } }
    Core.specializationSpells = nil
    local db = Core.newDB()
    local luna = Core.character(db, "Luna", "Test Realm", "MAGE")
    Core.addRecipes(luna, "Blacksmithing", 120, 150, { { kind = "spell", id = 2660 }, { kind = "spell", id = 9787 } }, 100)
    eq(Core.isSpecialization("spell:9787"), true); eq(Core.isSpecialization("spell:2660"), false)
    -- The window lists recipes, not specializations: it stays, and nothing changed.
    eq(Core.setRecipes(luna, "Blacksmithing", 120, 150, { { kind = "spell", id = 2660 } }, 200), false)
    eq(luna.professions.Blacksmithing.recipes["spell:9787"], true)
    local json = Core.toJSON(Core.exportData(db))
    assert(json:find('"specializations":[9787],"spells":[2660]', 1, true), "apart from the recipes: " .. json)
    -- Shared with the guild as a spell: versions before 1.5.0 read it as a recipe and pass it on.
    local received = Core.decodeCharacter(Core.encodeCharacter(luna))
    eq(received.professions.Blacksmithing.recipes["spell:9787"], true)
    ns.Recipes, Core.specializationSpells = nil, nil
end)

it("drops an unlearned profession with its recipes and says which, but not on an empty list", function()
    local luna = Core.character(Core.newDB(), "Luna", "Test Realm", "MAGE")
    Core.setProfessions(luna, {
        { name = "Tailoring", rank = 280, max = 300 },
        { name = "Enchanting", rank = 300, max = 300 },
        { name = "Cooking", rank = 150, max = 225 },
    }, 100)
    Core.addRecipes(luna, "Tailoring", nil, nil, { { kind = "spell", id = 3915 } }, 100)
    -- The game lists nothing yet (at login): nothing is dropped.
    local changed, dropped = Core.setProfessions(luna, {}, 200)
    eq(changed, false, "empty list")
    eq(#dropped, 0)
    eq(luna.professions.Tailoring.recipes["spell:3915"], true, "kept")
    -- Tailoring unlearned.
    changed, dropped = Core.setProfessions(luna, {
        { name = "Enchanting", rank = 300, max = 300 },
        { name = "Cooking", rank = 150, max = 225 },
    }, 300)
    eq(changed, true)
    eq(table.concat(dropped, ","), "Tailoring")
    eq(luna.professions.Tailoring, nil, "gone, recipes and all")
    eq(luna.updated, 300)
end)

it("marks a character updated when something new is recorded, not otherwise", function()
    local luna = Core.character(Core.newDB(), "Luna", "Test Realm", "MAGE")
    eq(Core.setProfessions(luna, { { name = "Tailoring", rank = 280, max = 300 } }, 100), true)
    eq(luna.updated, 100)
    eq(Core.setProfessions(luna, { { name = "Tailoring", rank = 280, max = 300 } }, 200), false)
    eq(luna.updated, 100, "nothing changed")
    Core.addRecipes(luna, "Tailoring", nil, nil, { { kind = "spell", id = 3915 } }, 300)
    eq(luna.updated, 300, "new recipe")
    Core.addRecipes(luna, "Tailoring", nil, nil, { { kind = "spell", id = 3915 } }, 400)
    eq(luna.updated, 300, "known recipe")
end)

it("keeps a character seen through a link apart, until it turns out to be one's own", function()
    local db = Core.newDB()
    eq(Core.character(db, "Mira", "Test Realm", nil, "link").source, "link")
    eq(Core.character(db, "Mira", "Test Realm", "PRIEST", "own").source, "own", "logged in with it")
    eq(Core.character(db, "Mira", "Test Realm", nil, "link").source, "own", "stays own")
end)

-- Export -------------------------------------------------------------------------------------

local function sampleDB()
    local db = Core.newDB()
    local luna = Core.character(db, "Luna", "Test Realm", "MAGE")
    Core.setProfessions(luna, {
        { name = "Enchanting", rank = 300, max = 300 },
        { name = "Tailoring", rank = 280, max = 300 },
    }, 1791500000)
    Core.addRecipes(luna, "Enchanting", 300, 300, {
        { kind = "spell", id = 20034 }, { kind = "spell", id = 13890 },
    }, 1791600000)
    Core.addRecipes(luna, "Tailoring", 280, 300, {
        { kind = "spell", id = 18560 }, { kind = "item", id = 14146 },
    }, 1791700000)
    local bob = Core.character(db, "Bob", "Test Realm", "WARRIOR")
    Core.setProfessions(bob, { { name = "First Aid", rank = 300, max = 300 } }, 1791500000)
    Core.addRecipes(bob, "First Aid", 300, 300, { { kind = "spell", id = 18630 } }, 1791500000)
    local mira = Core.character(db, "Mira", "Test Realm", nil, "link")
    Core.addRecipes(mira, "Alchemy", 250, 300, { { kind = "spell", id = 11459 } }, 1792000000)
    -- A guildmate's character, received from the guild (guild sharing).
    Core.receive(db, "Relic Hunters", {
        name = "Kael", realm = "Test Realm", class = "PRIEST", updated = 1792100000,
        professions = { Herbalism = { rank = 150, max = 225, learned = 1791000000,
            updated = 1792100000, recipes = { ["spell:2366"] = true } } },
    }, 1792200000)
    -- The raids they are attuned to: this character's read from the game, the guildmate's received
    -- (Attunements.lua, Core.setAttunements). Bob has been looked at and isn't attuned.
    Core.setAttunements(luna, { ony = true })
    Core.setAttunements(bob, { ony = false })
    Core.setAttunements(db.characters["Kael-Test Realm"], { ony = true })
    return db
end

it("exports every character, sorted, with recipe ids sorted", function()
    local json = Core.toJSON(Core.exportData(sampleDB()))
    local prefix = '{"addon":"GuildAssistantProfessions","characters":[{'
    eq(json:sub(1, #prefix), prefix, "start")
    assert(json:find('"name":"Bob"', 1, true) < json:find('"name":"Luna"', 1, true), "Bob before Luna")
    assert(json:find('"spells":[13890,20034]', 1, true), "spells sorted: " .. json)
    assert(json:find('"items":[14146]', 1, true), "item fallback kept")
    assert(json:find('"spells":[18560]', 1, true), "tailoring spells")
end)

it("writes empty lists as [] and escapes text", function()
    eq(Core.toJSON({ spells = {} }), '{"spells":[]}')
    eq(Core.toJSON({ name = 'Dark "Shiv"\\\n' }), '{"name":"Dark \\"Shiv\\"\\\\\\n"}')
end)

it("matches the fixture the API's import test reads", function()
    local expected = read("dev/GuildAssistantProfessions/export.fixture.json"):gsub("%s+$", "")
    eq(Core.toJSON(Core.exportData(sampleDB())), expected, "export.fixture.json")
end)

it("exports each character's attunements, by key, leaving out those never looked at", function()
    local json = Core.toJSON(Core.exportData(sampleDB()))
    assert(json:find('"attunements":[{"attuned":true,"key":"ony"}],"class":"PRIEST","name":"Kael"', 1, true),
        "a guildmate's: " .. json)
    assert(json:find('"attunements":[{"attuned":false,"key":"ony"}]', 1, true), "Bob's, looked at: " .. json)
    local count = 0
    for _ in json:gmatch('"attunements"') do count = count + 1 end
    eq(count, 3, "the three looked at; not Mira's, seen through a link")
end)

it("describes an export", function()
    eq(Core.describe(Core.exportData(sampleDB())), "4 characters, 5 professions, 7 recipes")
end)

it("keeps the export in the saved data", function()
    local db = sampleDB()
    Core.refreshExport(db, 1792000000)
    eq(db.export, Core.toJSON(Core.exportData(db)))
    eq(db.updated, 1792000000)
    assert(db.export:find('"name":"Mira","professions":', 1, true), "linked character exported")
    assert(db.export:find('"source":"link","updated":1792000000', 1, true), "its source: " .. db.export)
end)

-- Scan (fake game) ---------------------------------------------------------------------------

_G.time = os.time -- the game's time()

it("records skills under the profession headers and the open window's recipes", function()
    local skills = {
        { "Class Skills", true }, { "Fire", false, 300, 300 },
        { "Professions", true }, { "Enchanting", false, 300, 300 },
        { "Secondary Skills", true }, { "Cooking", false, 150, 225 },
        { "Weapon Skills", true }, { "Staves", false, 300, 300 },
    }
    _G.UnitClass = function() return "Mage", "MAGE" end
    _G.UnitName = function() return "Luna" end
    _G.GetRealmName = function() return "Test Realm" end
    _G.GetNumSkillLines = function() return #skills end
    _G.GetSkillLineInfo = function(i)
        local s = skills[i]
        return s[1], s[2], nil, s[3], nil, nil, s[4]
    end
    local crafts = {
        { "Weapon", "header" },
        { "Enchant Weapon - Crusader", "optimal", "|Henchant:20034|h[Enchant Weapon - Crusader]|h" },
    }
    _G.GetNumCrafts = function() return #crafts end
    _G.GetCraftDisplaySkillLine = function() return "Enchanting", 300, 300 end
    _G.GetCraftInfo = function(i) return crafts[i][1], nil, crafts[i][2] end
    _G.GetCraftItemLink = function(i) return crafts[i][3] end
    local realPrint = print
    _G.print = function() end

    local game = { Core = Core, db = Core.newDB() }
    assert(loadfile("GuildAssistantProfessions/Scan.lua"))("GuildAssistantProfessions", game)
    game.Scan.skills()
    game.Scan.crafts()
    local luna = game.db.characters["Luna-Test Realm"]
    eq(luna.class, "MAGE")
    eq(luna.professions.Enchanting.rank, 300)
    eq(luna.professions.Cooking.max, 225)
    eq(luna.professions.Fire, nil, "class skills aren't professions")
    eq(luna.professions.Staves, nil, "weapon skills aren't professions")
    _G.print = realPrint
    eq(luna.professions.Enchanting.recipes["spell:20034"], true)
end)

it("reads professions and recipes with the modern API (WoW Forever's client)", function()
    for _, name in ipairs({ "GetNumSkillLines", "GetSkillLineInfo", "GetNumCrafts",
        "GetCraftDisplaySkillLine", "GetNumTradeSkills" }) do
        _G[name] = nil
    end
    _G.UnitClass = function() return "Priest", "PRIEST" end
    _G.UnitName = function() return "Sol" end
    _G.GetRealmName = function() return "Test Realm" end
    -- Primary, primary, archaeology, fishing, cooking: unlearned slots are nil.
    _G.GetProfessions = function() return 1, nil, nil, nil, 5 end
    local professions = { [1] = { "Tailoring", 280, 300 }, [5] = { "Cooking", 75, 150 } }
    _G.GetProfessionInfo = function(index)
        local p = professions[index]
        return p[1], "icon", p[2], p[3]
    end
    local linked = false
    local recipes = { [18560] = true, [3915] = true, [12088] = false } -- spell id: learned
    _G.C_TradeSkillUI = {
        GetAllRecipeIDs = function() return { 3915, 12088, 18560 } end,
        GetRecipeInfo = function(id) return { recipeID = id, learned = recipes[id] } end,
        GetBaseProfessionInfo = function() return { professionName = "Tailoring", skillLevel = 280, maxSkillLevel = 300 } end,
        IsTradeSkillLinked = function() return linked ~= false, linked or nil end,
    }
    local realPrint = print
    _G.print = function() end

    local game = { Core = Core, db = Core.newDB() }
    assert(loadfile("GuildAssistantProfessions/Scan.lua"))("GuildAssistantProfessions", game)
    game.Scan.skills()
    local sol = game.db.characters["Sol-Test Realm"]
    eq(sol.professions.Tailoring.rank, 280)
    eq(sol.professions.Cooking.max, 150)
    game.Scan.tradeSkills()
    eq(sol.professions.Tailoring.recipes["spell:18560"], true, "learned recipe")
    eq(sol.professions.Tailoring.recipes["spell:3915"], true, "learned recipe")
    eq(sol.professions.Tailoring.recipes["spell:12088"], nil, "unlearned recipe")

    -- Switching to Cooking: its name comes first, with Tailoring's list still there. Not Cooking's.
    local cooking = false
    C_TradeSkillUI.GetBaseProfessionInfo = function()
        if cooking then return { professionName = "Cooking", skillLevel = 75, maxSkillLevel = 150 } end
        return { professionName = "Tailoring", skillLevel = 280, maxSkillLevel = 300 }
    end
    cooking = true
    eq(game.Scan.tradeSkills(), false, "stale list")
    eq(next(sol.professions.Cooking.recipes), nil, "nothing recorded for Cooking")
    C_TradeSkillUI.GetAllRecipeIDs = function() return { 2538 } end
    recipes[2538] = true
    eq(game.Scan.tradeSkills(), true, "Cooking's own list")
    eq(sol.professions.Cooking.recipes["spell:2538"], true)
    cooking = false
    C_TradeSkillUI.GetAllRecipeIDs = function() return { 3915, 12088, 18560 } end

    linked, recipes[12088] = "Mira-Other Realm", true
    game.Scan.tradeSkills()
    eq(sol.professions.Tailoring.recipes["spell:12088"], nil, "not Sol's")
    local mira = game.db.characters["Mira-Other Realm"]
    eq(mira.source, "link")
    eq(mira.professions.Tailoring.recipes["spell:12088"], true, "recorded as Mira's")
    linked = "Kai"
    game.Scan.tradeSkills()
    eq(game.db.characters["Kai-Test Realm"].source, "link", "no realm in the link: ours")

    -- Sol's own link, with the full name a link carries: Sol's, and an earlier entry as someone
    -- else's goes.
    game.db.characters["Sol Dawnward-Test Realm"] = { name = "Sol Dawnward", realm = "Test Realm", professions = {}, source = "link" }
    linked, recipes[12088] = "Sol Dawnward", true
    game.Scan.tradeSkills()
    eq(game.db.characters["Sol Dawnward-Test Realm"], nil, "not someone else")
    eq(sol.professions.Tailoring.recipes["spell:12088"], true, "recorded as Sol's")
    linked = "Solveig"
    game.Scan.tradeSkills()
    eq(game.db.characters["Solveig-Test Realm"].source, "link", "a name that only starts like Sol's")
    _G.print = realPrint
    eq(table.concat(game.Scan.client(), ","),
        "GetProfessions,GetProfessionInfo,C_TradeSkillUI.GetAllRecipeIDs,C_TradeSkillUI.GetRecipeInfo,"
        .. "C_TradeSkillUI.GetBaseProfessionInfo,C_TradeSkillUI.IsTradeSkillLinked", "functions found")
    _G.C_TradeSkillUI, _G.GetProfessions, _G.GetProfessionInfo = nil, nil, nil
end)

-- Guild sharing -------------------------------------------------------------------------------

local G = "Relic Hunters"
local function guildmate(name, updated, professions)
    return { name = name, realm = "Test Realm", class = "PRIEST", updated = updated, professions = professions }
end
local function recipes(...)
    local set = {}
    for _, id in ipairs({ ... }) do set["spell:" .. id] = true end
    return set
end

it("writes numbers in base 36 and reads them back", function()
    for _, n in ipairs({ 0, 1, 35, 36, 20034, 1792100000 }) do
        eq(Core.fromBase36(Core.toBase36(n)), n, tostring(n))
    end
    eq(Core.fromBase36("x-1"), nil, "not a number")
end)

it("sends a character as text and reads it back, history included", function()
    local sent = guildmate("Kael Dawnward", 1792100000, {
        Herbalism = { rank = 150, max = 225, learned = 1791000000, updated = 1792100000,
            recipes = { ["spell:2366"] = true, ["item:14146"] = true } },
        ["First Aid"] = { rank = 75, max = 150, recipes = recipes(3275) },
    })
    local text = Core.encodeCharacter(sent)
    assert(not text:find("\t"), "no tabs: " .. text)
    local got = Core.decodeCharacter(text)
    eq(got.name, "Kael Dawnward"); eq(got.realm, "Test Realm"); eq(got.class, "PRIEST")
    eq(got.updated, 1792100000, "updated")
    eq(got.professions.Herbalism.rank, 150); eq(got.professions.Herbalism.max, 225)
    eq(got.professions.Herbalism.learned, 1791000000, "learned")
    eq(got.professions.Herbalism.recipes["item:14146"], true, "item kept")
    eq(got.professions["First Aid"].recipes["spell:3275"], true, "a profession with a space")
    eq(got.professions["First Aid"].learned, nil, "no history: none")
end)

it("refuses text that isn't a character", function()
    for _, bad in ipairs({ "", "x", "Name;;;1", "Name;Realm;;zz;Bad", "Name;Realm;;1;A,1,1,1,1,!!,", 42 }) do
        eq(Core.decodeCharacter(bad), nil, tostring(bad))
    end
end)

it("splits a long message in pieces and puts them back together, per sender", function()
    local payload = ("abcdefghij"):rep(60) -- 600 characters: 3 pieces
    local pieces = Core.pieces("C", "x1", payload)
    eq(#pieces, 3, "pieces")
    for _, piece in ipairs(pieces) do assert(#piece <= 255, "fits one addon message") end
    local assembler = Core.newAssembler()
    eq(assembler.add("Kael", pieces[1]), nil, "not yet")
    eq(assembler.add("Mira", Core.pieces("H", "x1", "Luna-Test Realm=1")[1]), "H", "another sender, whole")
    eq(assembler.add("Kael", pieces[3]), nil, "out of order")
    local kind, whole = assembler.add("Kael", pieces[2])
    eq(kind, "C"); eq(whole, payload, "payload")
    eq(assembler.add("Kael", "nonsense"), nil, "not a piece")
end)

it("shares only this guild's characters: the account's own and those received from it", function()
    local db = Core.newDB()
    local luna = Core.character(db, "Luna", "Test Realm", "MAGE")
    luna.guild, luna.updated = G, 10
    local alt = Core.character(db, "Alt", "Test Realm", "MAGE")
    alt.guild, alt.updated = "Other Guild", 10
    Core.character(db, "Mira", "Test Realm", nil, "link").updated = 10
    Core.receive(db, G, guildmate("Kael", 20, {}))
    eq(Core.digest(db, G), "Kael-Test Realm=k;Luna-Test Realm=a", "digest")
    eq(Core.digest(db, nil), "", "not in a guild: nothing")
    local theirs = Core.parseDigest("Kael-Test Realm=k;Luna-Test Realm=5")
    eq(theirs["Kael-Test Realm"], 20)
    eq(table.concat(Core.newerThan(db, G, theirs), ","), "Luna-Test Realm", "they have Luna older")
    eq(table.concat(Core.newerThan(db, G, {}), ","), "Kael-Test Realm,Luna-Test Realm", "they have none")
end)

it("keeps a received character; the newer copy wins, whoever's it is", function()
    local db = Core.newDB()
    eq(Core.receive(db, G, guildmate("Kael", 5, { Herbalism = { rank = 10, recipes = recipes(1) } })), true)
    local kael = db.characters["Kael-Test Realm"]
    eq(kael.source, "guild"); eq(kael.guild, G)
    eq(Core.receive(db, G, guildmate("Kael", 5, { Herbalism = { rank = 10, recipes = recipes(1) } })), false,
        "the same again: nothing new")
    -- One of the account's own (played from another computer, say): a newer copy wins too.
    local luna = Core.character(db, "Luna", "Test Realm", "MAGE")
    luna.updated = 10
    eq(Core.receive(db, G, guildmate("Luna", 20, { Alchemy = { recipes = recipes(1) } })), true, "newer")
    eq(luna.professions.Alchemy ~= nil, true, "taken")
    eq(luna.source, "own", "still the account's own")
end)

it("drops a profession a newer copy no longer has, and an older copy can't bring it back", function()
    local db = Core.newDB()
    Core.receive(db, G, guildmate("Kael", 100, {
        Blacksmithing = { rank = 150, learned = 10, updated = 100, recipes = recipes(1, 2) },
        Mining = { rank = 150, learned = 10, updated = 100, recipes = recipes(3) },
    }))
    -- Kael unlearned Blacksmithing and learned Engineering: his newer copy.
    eq(Core.receive(db, G, guildmate("Kael", 200, {
        Engineering = { rank = 1, learned = 190, updated = 200, recipes = recipes(4) },
        Mining = { rank = 160, learned = 10, updated = 150, recipes = recipes(3) },
    })), true)
    local kael = db.characters["Kael-Test Realm"]
    eq(kael.professions.Blacksmithing, nil, "Blacksmithing replaced")
    eq(kael.professions.Engineering ~= nil, true, "Engineering")
    eq(kael.professions.Mining.rank, 160, "Mining kept")
    -- Someone's old copy still has Blacksmithing.
    Core.receive(db, G, guildmate("Kael", 100, {
        Blacksmithing = { rank = 150, learned = 10, updated = 100, recipes = recipes(1, 2) },
    }))
    eq(kael.professions.Blacksmithing, nil, "not brought back")
end)

it("keeps a profession learned after a newer copy that doesn't list it yet", function()
    local db = Core.newDB()
    Core.receive(db, G, guildmate("Kael", 300, { Tailoring = { learned = 290, updated = 300, recipes = recipes(1) } }))
    Core.receive(db, G, guildmate("Kael", 400, { Mining = { learned = 10, updated = 400, recipes = recipes(2) } }))
    -- Tailoring's dates are before 400: dropped. One learned after the copy would stay:
    local kael = db.characters["Kael-Test Realm"]
    eq(kael.professions.Tailoring, nil, "unlearned before the newer copy")
    kael.professions.Alchemy = { learned = 500, updated = 500, recipes = recipes(9) }
    Core.receive(db, G, guildmate("Kael", 450, { Mining = { learned = 10, updated = 450, recipes = recipes(2) } }))
    eq(kael.professions.Alchemy ~= nil, true, "learned after it: kept")
end)

it("merges what arrives: recipes are added, never removed; skill and dates keep the higher", function()
    local db = Core.newDB()
    Core.receive(db, G, guildmate("Kael", 5, {
        Herbalism = { rank = 50, learned = 100, updated = 5, recipes = recipes(1, 2) },
        Alchemy = { rank = 10, recipes = recipes(9) },
    }))
    -- An older copy with other recipes (two guildmates saw different windows).
    eq(Core.receive(db, G, guildmate("Kael", 3, {
        Herbalism = { rank = 40, learned = 300, recipes = recipes(3) },
    }), 50), true, "something new")
    local kael = db.characters["Kael-Test Realm"]
    local herbalism = kael.professions.Herbalism
    eq(herbalism.recipes["spell:1"] and herbalism.recipes["spell:2"] and herbalism.recipes["spell:3"], true, "all three")
    eq(herbalism.rank, 50, "higher skill kept")
    eq(herbalism.learned, 300, "learned again later wins")
    eq(kael.professions.Alchemy ~= nil, true, "a profession missing from it isn't removed")
    eq(kael.updated, 5, "ours was newer: no restamp needed")
end)

it("restamps a merge that holds more than an as-new copy, so those with only that ask for it", function()
    local db = Core.newDB()
    Core.receive(db, G, guildmate("Kael", 5, { Herbalism = { recipes = recipes(1, 2) } }))
    Core.receive(db, G, guildmate("Kael", 7, { Herbalism = { recipes = recipes(3) } }), 50)
    eq(db.characters["Kael-Test Realm"].updated, 50, "restamped: newer than the copy with only 3")
end)

it("keeps each profession's history: learned once, updated on each change", function()
    local db = Core.newDB()
    local luna = Core.character(db, "Luna", "Test Realm", "MAGE")
    Core.setProfessions(luna, { { name = "Tailoring", rank = 1, max = 75 } }, 100)
    Core.addRecipes(luna, "Tailoring", 1, 75, { { kind = "spell", id = 2387 } }, 200)
    Core.setProfessions(luna, { { name = "Tailoring", rank = 5, max = 75 } }, 300)
    eq(luna.professions.Tailoring.learned, 100, "learned")
    eq(luna.professions.Tailoring.updated, 300, "updated")
    -- Unlearned, then learned again: a new date.
    Core.setProfessions(luna, { { name = "Mining", rank = 1, max = 75 } }, 400)
    Core.setProfessions(luna, { { name = "Mining", rank = 1, max = 75 }, { name = "Tailoring", rank = 1, max = 75 } }, 500)
    eq(luna.professions.Tailoring.learned, 500, "learned again")
end)

-- WoW Forever's names and realms -------------------------------------------------------------

it("saves WoW Forever's realm as its rule set, and any other realm as it is", function()
    eq(Core.realmName("CAMWOW EU4 Realm 10 RP"), "RP")
    eq(Core.realmName("CAMWOW EU5 Realm 2 PvP"), "PvP")
    eq(Core.realmName("CAMWOW EU1 Realm 3 RP-PvP"), "RP-PvP")
    eq(Core.realmName("Test Realm"), "Test Realm")
    eq(Core.realmName(nil), nil)
    eq(Core.parseDigest("Mira-CAMWOW EU4 Realm 10 RP=a;Kai-RP=b")["Mira-RP"], 10, "an old digest")
end)

it("joins WoW Forever's first and last name, and knows either as this player's", function()
    eq(Core.playerName("Shivan", "Darkwhisp"), "Shivan Darkwhisp")
    eq(Core.playerName("Luna", nil), "Luna", "Classic Era")
    eq(Core.playerName("Luna", ""), "Luna")
    eq(Core.isOwnName("Shivan", "Shivan", "Darkwhisp"), true, "the first name, as 1.0.2 saved it")
    eq(Core.isOwnName("Shivan Darkwhisp", "Shivan", "Darkwhisp"), true)
    eq(Core.isOwnName("Shivan Nightpath", "Shivan", "Darkwhisp"), false)
end)

it("renames 1.0.2's entries: the realm to its rule set, keeping the newer of two", function()
    local db = Core.newDB()
    db.characters["Sol-CAMWOW EU4 Realm 10 RP"] = { name = "Sol", realm = "CAMWOW EU4 Realm 10 RP", updated = 5, professions = {} }
    db.characters["Mira-CAMWOW EU4 Realm 10 RP"] = { name = "Mira", realm = "CAMWOW EU4 Realm 10 RP", updated = 1, professions = {} }
    db.characters["Mira-CAMWOW EU4 Realm 3 RP"] = { name = "Mira", realm = "CAMWOW EU4 Realm 3 RP", updated = 9, professions = {} }
    db.characters["Kai-Test Realm"] = { name = "Kai", realm = "Test Realm", professions = {} }
    Core.migrate(db)
    local keys = {}
    for key in pairs(db.characters) do keys[#keys + 1] = key end
    table.sort(keys)
    eq(table.concat(keys, ","), "Kai-Test Realm,Mira-RP,Sol-RP")
    eq(db.characters["Sol-RP"].realm, "RP")
    eq(db.characters["Mira-RP"].updated, 9, "the newer Mira")
end)

it("folds a copy saved without a realm into the character's own entry, realm or no realm", function()
    -- What a client that never names the realm leaves behind: the character is saved properly from
    -- an earlier session, and 1.7.1 saved it again with nothing after the dash. Nothing names the
    -- realm now either (no db.realm), so the entry that has one is what says where it belongs.
    local db = Core.newDB()
    db.characters["Shivan Darkwhisp-RP"] = { name = "Shivan Darkwhisp", realm = "RP", source = "own",
        guild = G, updated = 5, attunements = { ony = false },
        professions = { Mining = { rank = 10, max = 75, learned = 1, updated = 5, recipes = recipes(1) } } }
    db.characters["Shivan Darkwhisp-"] = { name = "Shivan Darkwhisp", realm = "", source = "own",
        guild = G, updated = 9, attunements = { ony = true },
        professions = { Mining = { rank = 32, max = 75, learned = 1, updated = 9, recipes = recipes(2) } } }
    eq(db.realm, nil, "no realm has ever been named")
    eq(Core.mergeRealmless(db), 1, "folded in")
    local keys = {}
    for key in pairs(db.characters) do keys[#keys + 1] = key end
    eq(table.concat(keys, ","), "Shivan Darkwhisp-RP", "one entry of the character")
    local shivan = db.characters["Shivan Darkwhisp-RP"]
    eq(shivan.professions.Mining.rank, 32, "the higher skill")
    eq(shivan.professions.Mining.recipes["spell:1"], true, "what each copy knew")
    eq(shivan.professions.Mining.recipes["spell:2"], true)
    eq(shivan.attunements.ony, true, "attuned, as the copy that looked saw it")
end)

it("folds one in as soon as a realm is named, not only when the data is read", function()
    local db = Core.newDB()
    -- No other entry of this character, so there is nothing to say where it belongs yet.
    db.characters["Luna-"] = { name = "Luna", realm = "", source = "own", updated = 9,
        professions = { Mining = { rank = 32, max = 75, recipes = {} } } }
    eq(Core.mergeRealmless(db), 0, "nothing to fold it into")
    eq(db.characters["Luna-"] ~= nil, true, "kept: it is all that character has")
    -- The client answers at last, mid-session: Core.realm folds it then and there.
    eq(Core.realm(db, "CAMWOW EU4 Realm 10 RP"), "RP")
    eq(db.characters["Luna-"], nil, "folded in without waiting for the next login")
    eq(db.characters["Luna-RP"].professions.Mining.rank, 32)
end)

it("reads the realm whichever way the client names it", function()
    -- GetRealmName gives the name with its spaces, GetNormalizedRealmName without them: the same
    -- realm either way, so a character keeps one key whichever function answered.
    eq(Core.realmName("CAMWOW EU4 Realm 10 RP"), "RP", "with spaces")
    eq(Core.realmName("CAMWOWEU4Realm10RP"), "RP", "without them")
    eq(Core.realmName("CAMWOWEU4Realm10RP-PVP"), "RP-PVP", "and a hyphenated rule set")
    eq(Core.realmName("Nethergarde Keep"), "Nethergarde Keep", "another realm is kept as it is")
    eq(Core.realmName("NethergardeKeep"), "NethergardeKeep")
end)

it("puts back a character 1.7.3 keyed by its own last name instead of a realm", function()
    -- WoW Forever's UnitFullName answers with the last name, which 1.7.3 took for a realm.
    local db = Core.newDB()
    db.realm = "Darkwhisp"
    db.characters["Shivan Darkwhisp-RP"] = { name = "Shivan Darkwhisp", realm = "RP", source = "own",
        guild = G, updated = 5,
        professions = { Mining = { rank = 10, max = 75, learned = 1, updated = 5, recipes = recipes(1) } } }
    db.characters["Shivan Darkwhisp-Darkwhisp"] = { name = "Shivan Darkwhisp", realm = "Darkwhisp",
        source = "own", guild = G, updated = 9, attunements = { ony = true },
        professions = { Mining = { rank = 32, max = 75, learned = 1, updated = 9, recipes = recipes(2) } } }
    -- A guildmate on 1.7.3 shares theirs the same way.
    db.characters["Kael Stormsong-Stormsong"] = { name = "Kael Stormsong", realm = "Stormsong",
        source = "guild", guild = G, updated = 9, professions = {} }
    -- A guildmate whose realm really is the only word of their name can't be mistaken for one.
    db.characters["Mira-Mira"] = { name = "Mira", realm = "Mira", source = "guild", guild = G,
        updated = 9, professions = {} }
    Core.migrate(db)
    eq(db.realm, nil, "the realm read wrongly is forgotten")
    local keys = {}
    for key in pairs(db.characters) do keys[#keys + 1] = key end
    table.sort(keys)
    eq(table.concat(keys, ","), "Mira-Mira,Shivan Darkwhisp-RP", "put back, the guildmate's dropped")
    local shivan = db.characters["Shivan Darkwhisp-RP"]
    eq(shivan.professions.Mining.rank, 32, "with everything both entries held")
    eq(shivan.professions.Mining.recipes["spell:1"], true)
    eq(shivan.professions.Mining.recipes["spell:2"], true)
    eq(shivan.attunements.ony, true)
    -- And it isn't taken back from a guildmate still on 1.7.3.
    eq(Core.receive(db, G, { name = "Kael Stormsong", realm = "Stormsong", updated = 9,
        professions = {} }, 9), false, "refused")
end)

it("drops a guildmate's copy of your character under its first name alone", function()
    local db = Core.newDB()
    db.characters["Shivan Darkwhisp-RP"] = { name = "Shivan Darkwhisp", realm = "RP", source = "own",
        guild = G, updated = 9, professions = {} }
    -- A guildmate still holding 1.0.2's data goes on sharing "Shivan": the same character.
    db.characters["Shivan-RP"] = { name = "Shivan", realm = "RP", source = "guild", guild = G,
        updated = 5, professions = { Mining = { rank = 10, max = 75, recipes = {} } } }
    -- Someone else of that name on another realm is nobody's business of ours.
    db.characters["Shivan-PvP"] = { name = "Shivan", realm = "PvP", source = "guild", guild = G,
        updated = 5, professions = {} }
    eq(Core.oldFirstName(db, "Shivan", "RP"), true)
    eq(Core.oldFirstName(db, "Shivan", "PvP"), false, "not on another realm")
    eq(Core.oldFirstName(db, "Shivan Darkwhisp", "RP"), false, "nor the character itself")
    eq(Core.dropOldFirstNames(db), 1, "one dropped")
    eq(db.characters["Shivan-RP"], nil, "the old copy of yours is gone")
    eq(db.characters["Shivan-PvP"] ~= nil, true, "the other realm's stays")
    -- And it isn't taken back when that guildmate shares it again.
    eq(Core.receive(db, G, { name = "Shivan", realm = "RP", updated = 9, professions = {} }, 9), false)
    eq(db.characters["Shivan-RP"], nil)
end)

it("keys a WoW Forever character by its two names and its rule set, hyphen and all", function()
    -- The game names the server and its rule set; the rule set is the realm, one of PVP, RP,
    -- RP-PVP, Normal and Hardcore. A character is "<first> <last>", so the only hyphen in the key
    -- is the one between the name and the realm.
    for _, set in ipairs({ "PVP", "PvP", "RP", "RP-PVP", "Normal", "Hardcore" }) do
        eq(Core.realmName("CAMWOW EU4 Realm 10 " .. set), set, "rule set " .. set)
    end
    local db = Core.newDB()
    eq(Core.realm(db, "CAMWOW EU4 Realm 10 RP-PVP"), "RP-PVP", "the realm remembered")
    local shivan = Core.character(db, "Shivan Darkwhisp", "RP-PVP", "WARRIOR", "own")
    shivan.guild, shivan.updated = G, 100
    -- The key holds together everywhere it is taken apart again: the guild summary, a character
    -- sent to the guild, and the export.
    eq(Core.digest(db, G), "Shivan Darkwhisp-RP-PVP=2s", "the summary")
    eq(Core.parseDigest(Core.digest(db, G))["Shivan Darkwhisp-RP-PVP"], 100, "read back")
    local sent = Core.decodeCharacter(Core.encodeCharacter(shivan))
    eq(sent.name .. "|" .. sent.realm, "Shivan Darkwhisp|RP-PVP", "sent to the guild and read back")
    local theirs = Core.newDB()
    Core.receive(theirs, G, sent, 100)
    eq(theirs.characters["Shivan Darkwhisp-RP-PVP"] ~= nil, true, "kept under the one key")
    eq(Core.exportData(db).characters[1].realm, "RP-PVP", "exported as its rule set")
    -- And a stray copy saved without a realm folds into it, not beside it.
    db.characters["Shivan Darkwhisp-"] = { name = "Shivan Darkwhisp", realm = "", source = "own",
        updated = 200, professions = {} }
    Core.migrate(db)
    local keys = {}
    for key in pairs(db.characters) do keys[#keys + 1] = key end
    eq(table.concat(keys, ","), "Shivan Darkwhisp-RP-PVP", "one entry of it")
end)

it("keeps the realm the game named, and goes by it when the game won't say", function()
    local db = Core.newDB()
    eq(Core.realm(db, ""), nil, "no realm, and none named yet")
    eq(Core.realm(db, "CAMWOW EU4 Realm 10 RP"), "RP", "the game's answer, as its rule set")
    eq(db.realm, "RP", "kept in the saved data")
    eq(Core.realm(db, ""), "RP", "a login where the client hasn't it ready")
    eq(Core.realm(db, nil), "RP", "nor has the function")
    eq(Core.realm(db, "Test Realm"), "Test Realm", "and it moves with the character")
end)

it("folds in a character saved without a realm, and forgets a guildmate's", function()
    local db = Core.newDB()
    db.realm = "RP"
    db.characters["Shivan Bank-RP"] = { name = "Shivan Bank", realm = "RP", source = "own", updated = 5,
        attunements = { ony = false }, professions = { Skinning = { rank = 3, max = 75, learned = 1,
            updated = 5, recipes = recipes(1) } } }
    -- The same character, saved again at a login the client hadn't named the realm at (1.7.1).
    db.characters["Shivan Bank-"] = { name = "Shivan Bank", realm = "", source = "own", updated = 9,
        attunements = { ony = true }, professions = { Skinning = { rank = 49, max = 75, learned = 1,
            updated = 9, recipes = recipes(2) } } }
    db.characters["Kael-"] = { name = "Kael", realm = "", source = "guild", guild = G, updated = 9,
        professions = {} }
    Core.migrate(db)
    local keys = {}
    for key in pairs(db.characters) do keys[#keys + 1] = key end
    table.sort(keys)
    eq(table.concat(keys, ","), "Shivan Bank-RP", "one entry of it, on the realm now known")
    local bank = db.characters["Shivan Bank-RP"]
    eq(bank.source, "own")
    eq(bank.professions.Skinning.rank, 49, "the higher skill")
    eq(bank.professions.Skinning.recipes["spell:1"], true, "what each copy knew")
    eq(bank.professions.Skinning.recipes["spell:2"], true)
    eq(bank.attunements.ony, true, "attuned, as the copy that looked saw it")
end)

it("renames one saved without a realm when the character has no other entry", function()
    local db = Core.newDB()
    db.realm = "RP"
    db.characters["Shivan Bank-"] = { name = "Shivan Bank", realm = "", source = "own", updated = 9,
        professions = {} }
    Core.migrate(db)
    eq(db.characters["Shivan Bank-"], nil, "the realmless entry is gone")
    eq(db.characters["Shivan Bank-RP"].realm, "RP")
end)

it("leaves one of the account's own where it is while no realm has ever been named", function()
    local db = Core.newDB()
    db.characters["Luna-"] = { name = "Luna", realm = "", source = "own", updated = 9,
        professions = { Mining = { rank = 32, max = 75, recipes = {} } } }
    db.characters["Kael-"] = { name = "Kael", realm = "", source = "guild", guild = G, updated = 9,
        professions = {} }
    eq(Core.mergeRealmless(db), 1, "only the guildmate's goes")
    eq(db.characters["Luna-"] ~= nil, true, "all that character has, kept until a realm is named")
    db.realm = "RP"
    eq(Core.mergeRealmless(db), 1, "folded in once it is")
    eq(db.characters["Luna-RP"].professions.Mining.rank, 32)
end)

it("a character without a realm is neither shared nor exported, and one isn't taken from the guild", function()
    local db = Core.newDB()
    local nameless = { name = "Shivan Bank", realm = "", source = "own", guild = G, updated = 9,
        professions = {} }
    db.characters["Shivan Bank-"] = nameless
    eq(Core.shareable(nameless, G), false, "not shared with the guild")
    eq(Core.digest(db, G), "", "not in the summary either")
    eq(#Core.exportData(db).characters, 0, "not in the export")
    eq(Core.receive(db, G, { name = "Kael", realm = "", updated = 9, professions = {} }, 9), false,
        "and one from a guildmate still on 1.7.1 isn't kept")
    eq(db.characters["Kael-"], nil)
end)

it("saves this character under its full name on WoW Forever, renaming 1.0.2's entry", function()
    _G.UnitClass = function() return "Warrior", "WARRIOR" end
    _G.UnitName = function() return "Shivan", "Darkwhisp" end
    _G.GetRealmName = function() return "CAMWOW EU4 Realm 10 RP" end
    _G.IsTradeSkillLinked = nil
    local game = { Core = Core, db = Core.newDB() }
    game.db.characters["Shivan-CAMWOW EU4 Realm 10 RP"] = { name = "Shivan", realm = "CAMWOW EU4 Realm 10 RP",
        source = "own", updated = 7, professions = { Mining = { rank = 32, max = 75, recipes = {} } } }
    assert(loadfile("GuildAssistantProfessions/Scan.lua"))("GuildAssistantProfessions", game)
    Core.migrate(game.db)
    local shivan = game.Scan.current()
    eq(shivan.name, "Shivan Darkwhisp")
    eq(shivan.realm, "RP")
    eq(game.db.characters["Shivan Darkwhisp-RP"], shivan)
    eq(game.db.characters["Shivan-RP"], nil, "the first-name entry is gone")
    eq(shivan.professions.Mining.rank, 32, "with what it had")
    eq(game.Scan.current(), shivan, "the same entry next time")
end)

it("reads the realm from the guild when the client names none and the character is new", function()
    -- A guild is one realm's, so a guildmate's character says which realm this character is on.
    -- Without that, a character the addon has never saved -- a new alt, or every character of a
    -- fresh install -- can't be keyed at all on a client that names no realm, so nothing of it is
    -- recorded, exported or shared.
    local db = Core.newDB()
    db.characters["Kael Stone-RP"] = { name = "Kael Stone", realm = "RP", source = "guild",
        guild = G, updated = 9, professions = {} }
    db.characters["Mira Vale-RP"] = { name = "Mira Vale", realm = "RP", source = "guild",
        guild = G, updated = 9, professions = {} }
    eq(Core.guildRealm(db, G), "RP", "the realm the guild is on")
    eq(Core.realmOf(db, "", "Zilloa Flintridge", G), "RP", "so a character with no entry is keyed by it")
    eq(Core.realmOf(db, "", "Zilloa Flintridge", nil), nil, "outside a guild there is nothing to go by")
    eq(Core.guildRealm(db, "Other Guild"), nil, "a guild with nothing saved says nothing")
    eq(Core.guildRealm(db, nil), nil)
    -- What the client says, and this character's own entry, still come first.
    eq(Core.realmOf(db, "CAMWOW EU4 Realm 10 PvP", "Zilloa Flintridge", G), "PvP", "the client first")
end)

it("doesn't let one stray entry decide which realm the guild is on", function()
    -- A guildmate's character left by an older version can sit on another realm; the realm most of
    -- the guild is on is the one to believe.
    local db = Core.newDB()
    db.characters["Kael Stone-RP"] = { name = "Kael Stone", realm = "RP", source = "guild",
        guild = G, updated = 9, professions = {} }
    db.characters["Mira Vale-RP"] = { name = "Mira Vale", realm = "RP", source = "guild",
        guild = G, updated = 9, professions = {} }
    db.characters["Odd One-PvP"] = { name = "Odd One", realm = "PvP", source = "guild",
        guild = G, updated = 9, professions = {} }
    eq(Core.guildRealm(db, G), "RP")
end)

it("puts a copy saved without a realm back once the realm is known, that character's only", function()
    -- 1.7.3 keyed a character by its own last name on WoW Forever, and put the ones it took back
    -- aside without a realm ("Zilloa Flintridge-"). On a client that names no realm the character
    -- had nothing else to say where it belongs, so it stayed there -- neither shared nor exported.
    local db = Core.newDB()
    db.characters["Zilloa Flintridge-"] = { name = "Zilloa Flintridge", realm = "", source = "own",
        guild = G, updated = 9, attunements = { ony = true },
        professions = { Tailoring = { rank = 32, max = 75, recipes = recipes(1) } } }
    db.characters["Dat Otus-"] = { name = "Dat Otus", realm = "", source = "own",
        guild = "Other Guild", updated = 9, professions = {} }
    eq(Core.mergeRealmless(db), 0, "nothing to fold either into yet")
    eq(Core.placeRealmless(db, "Zilloa Flintridge", "RP"), true, "put on the realm now known")
    eq(db.characters["Zilloa Flintridge-"], nil)
    local zilloa = db.characters["Zilloa Flintridge-RP"]
    eq(zilloa.professions.Tailoring.rank, 32, "with what it had")
    eq(zilloa.attunements.ony, true)
    eq(Core.shareable(zilloa, G), true, "and it is shared again")
    -- The account's other character waits for its own login: it may be on a realm of its own.
    assert(db.characters["Dat Otus-"] ~= nil, "another character of the account is left where it is")
    eq(db.characters["Dat Otus-RP"], nil)
    eq(Core.placeRealmless(db, "Nobody At All", "RP"), false, "nothing saved without a realm")
end)

it("folds a copy saved without a realm into the entry already on that realm", function()
    local db = Core.newDB()
    db.characters["Zilloa Flintridge-RP"] = { name = "Zilloa Flintridge", realm = "RP",
        source = "own", guild = G, updated = 5,
        professions = { Tailoring = { rank = 10, max = 75, recipes = recipes(1) } } }
    db.characters["Zilloa Flintridge-"] = { name = "Zilloa Flintridge", realm = "", source = "own",
        guild = G, updated = 9,
        professions = { Tailoring = { rank = 32, max = 75, recipes = recipes(2) } } }
    eq(Core.placeRealmless(db, "Zilloa Flintridge", "RP"), true)
    eq(db.characters["Zilloa Flintridge-"], nil, "one entry of the character")
    local zilloa = db.characters["Zilloa Flintridge-RP"]
    eq(zilloa.professions.Tailoring.rank, 32, "the higher skill")
    eq(zilloa.professions.Tailoring.recipes["spell:1"], true, "what each copy knew")
    eq(zilloa.professions.Tailoring.recipes["spell:2"], true)
end)

-- Forgetting -----------------------------------------------------------------------------------

local DAY = 24 * 60 * 60

it("forgets guildmates not heard of for 90 days and links unchanged for 60, never the account's own", function()
    local db, now = Core.newDB(), 1000 * DAY
    Core.receive(db, G, guildmate("Kael", now - 89 * DAY, {}))
    Core.receive(db, G, guildmate("Mira", now - 10 * DAY, {}))
    db.characters["Mira-Test Realm"].updated = now - 91 * DAY -- not heard of since
    Core.character(db, "Sol", "Test Realm", nil, "link").updated = now - 61 * DAY
    Core.character(db, "Ash", "Test Realm", nil, "link").updated = now - 59 * DAY
    Core.character(db, "Nyx", "Test Realm", nil, "link") -- opened, nothing recorded
    Core.character(db, "Luna", "Test Realm", "MAGE").updated = now - 900 * DAY
    eq(Core.prune(db, now), 3, "removed")
    eq(db.characters["Kael-Test Realm"] ~= nil, true, "Kael heard of 89 days ago")
    eq(db.characters["Mira-Test Realm"], nil, "Mira gone")
    eq(db.characters["Sol-Test Realm"], nil, "an old link gone")
    eq(db.characters["Ash-Test Realm"] ~= nil, true, "a recent link kept")
    eq(db.characters["Nyx-Test Realm"], nil, "a link with nothing recorded gone")
    eq(db.characters["Luna-Test Realm"] ~= nil, true, "the account's own, however old")
end)

it("doesn't take back a character too old to keep, from a guildmate who still has it", function()
    local db, now = Core.newDB(), 1000 * DAY
    eq(Core.receive(db, G, guildmate("Kael", now - 91 * DAY, {}), now), false, "refused")
    eq(db.characters["Kael-Test Realm"], nil, "not kept")
    eq(Core.receive(db, G, guildmate("Kael", now - 89 * DAY, {}), now), true, "recent enough")
end)

it("keeps a guild's most recent 1000 characters", function()
    local db, now = Core.newDB(), 1000 * DAY
    for i = 1, Core.MAX_GUILD + 5 do Core.receive(db, G, guildmate("P" .. i, now - i, {})) end
    Core.receive(db, "Other Guild", guildmate("Q", now - 50 * DAY, {}))
    eq(Core.prune(db, now), 5, "the oldest five")
    eq(db.characters["P" .. Core.MAX_GUILD .. "-Test Realm"] ~= nil, true, "the 1000th kept")
    eq(db.characters["P" .. (Core.MAX_GUILD + 1) .. "-Test Realm"], nil, "the 1001st gone")
    eq(db.characters["Q-Test Realm"] ~= nil, true, "another guild counted apart")
end)

it("restamps this player's character at login when it's older than 30 days", function()
    local luna, now = { updated = 1000 * DAY - 29 * DAY }, 1000 * DAY
    eq(Core.heartbeat(luna, now), false, "recent enough")
    luna.updated = now - 31 * DAY
    eq(Core.heartbeat(luna, now), true, "restamped")
    eq(luna.updated, now)
    eq(Core.heartbeat({}, now), false, "nothing recorded yet: nothing to share")
end)

it("gives up a message whose pieces stopped coming, and keeps two unfinished per sender", function()
    local clock = 0
    local assembler = Core.newAssembler(function() return clock end)
    local function first(id) return Core.pieces("C", id, ("x"):rep(500))[1] end
    assembler.add("Kael", first("a"))
    clock = 30
    local slow = Core.pieces("C", "s", ("y"):rep(500))
    assembler.add("Mira", slow[1])
    clock = 61
    assembler.add("Mira", slow[2]) -- Mira's next piece; Kael's stopped 61 seconds ago
    eq(assembler.open.Kael, nil, "Kael's given up")
    clock = 100
    eq((assembler.add("Mira", slow[3])), "C", "Mira's finished: a piece every 30 seconds is still coming")
    for i = 1, 50 do assembler.add("Spam", first("z" .. i)) end
    eq(assembler.open.Spam, 2, "a sender's unfinished ones are capped")
    local pieces = Core.pieces("C", "z50", ("x"):rep(500))
    assembler.add("Spam", pieces[2])
    eq((assembler.add("Spam", pieces[3])), "C", "the newest still completes")
end)

-- Who wants a recipe ---------------------------------------------------------------------------

-- A character with a profession at `rank`, knowing `recipes`.
local function crafter(db, name, source, rank, recipes)
    local character = Core.character(db, name, "Test Realm", "WARRIOR", source)
    Core.setProfessions(character, { { name = "Blacksmithing", rank = rank, max = 300 } }, 100)
    for _, id in ipairs(recipes or {}) do
        Core.addRecipes(character, "Blacksmithing", rank, 300, { { kind = "spell", id = id } }, 100)
    end
    return character
end

it("tells who knows a recipe found in the world from who could learn it", function()
    local db = Core.newDB()
    crafter(db, "Luna", "own", 300, { 9972 })
    crafter(db, "Dir", "guild", 265)
    crafter(db, "Svajone", "guild", 300, { 9972 })
    crafter(db, "Ana", "guild", 100) -- not enough skill for the plans
    crafter(db, "Kael", "link", 300) -- someone's profession link: their own addon shares them
    Core.character(db, "Bob", "Test Realm", "MAGE", "guild") -- no Blacksmithing at all
    local interest = Core.recipeInterest(db, { profession = "Blacksmithing", skill = 250, key = "spell:9972" })
    -- Your own characters first, then by name.
    eq(Core.recipeNames(interest.know, "Test Realm"), "Luna, Svajone")
    eq(Core.recipeNames(interest.canUse, "Test Realm"), "Dir")
    -- A recipe this addon couldn't place isn't anyone's: nothing is said of it (no key).
    local unplaced = Core.recipeInterest(db, { profession = "Blacksmithing", skill = 250 })
    eq(Core.recipeNames(unplaced.know, "Test Realm"), nil, "nobody knows a recipe with no key")
    eq(Core.recipeNames(unplaced.canUse, "Test Realm"), "Luna, Dir, Svajone")
end)

it("only lists who has the specialization the plans require", function()
    local db = Core.newDB()
    crafter(db, "Luna", "own", 300, { 9787 }) -- a Weaponsmith
    crafter(db, "Dir", "guild", 300, { 17039 }) -- a Master Swordsmith, not a Weaponsmith
    crafter(db, "Ana", "guild", 300) -- nothing recorded either way
    local interest = Core.recipeInterest(db, { profession = "Blacksmithing", skill = 250,
        key = "spell:9972", specialization = "spell:9787" })
    eq(Core.recipeNames(interest.canUse, "Test Realm"), "Luna")
end)

it("names at most eight, counts the rest and says another realm", function()
    local db = Core.newDB()
    for i = 1, 10 do crafter(db, ("Smith%02d"):format(i), "guild", 300) end
    Core.setProfessions(Core.character(db, "Dir", "Other Realm", "WARRIOR", "guild"),
        { { name = "Blacksmithing", rank = 300, max = 300 } }, 100)
    local interest = Core.recipeInterest(db, { profession = "Blacksmithing", skill = 1, key = "spell:9972" })
    eq(#interest.canUse, 11)
    eq(Core.recipeNames(interest.canUse, "Test Realm"),
        "Dir (Other Realm), Smith01, Smith02, Smith03, Smith04, Smith05, Smith06, Smith07 and 3 more")
end)

-- Who is in the guild ----------------------------------------------------------------------------

it("reads the guild's roster into names keyed like the characters, realm or not", function()
    local roster, why = Core.readRoster(3, { "Shivan Darkwhisp", "Cassian Sanctiel-RP", "Mira Vale-Other" },
        "Shivan Darkwhisp")
    eq(why, nil)
    eq(roster["Shivan Darkwhisp"], true)
    eq(roster["Cassian Sanctiel"], true, "the realm after a dash isn't the name")
    eq(roster["Mira Vale"], true)
    eq(roster["Zya Milfred"], nil)
end)

it("doesn't take a roster for the whole guild when it can't be", function()
    -- A client listing only who is online names fewer than it counts: everyone offline would go.
    local roster, why = Core.readRoster(3, { "Shivan Darkwhisp", "Mira Vale" }, "Shivan Darkwhisp")
    eq(roster, nil); eq(why, "the client named 2 of its 3 members")
    roster, why = Core.readRoster(3, { "Shivan Darkwhisp", nil, "Mira Vale" }, "Shivan Darkwhisp")
    eq(roster, nil); eq(why, "the client named 1 of its 3 members")
    -- Names in another format (the first name alone): nobody would match, so nobody is forgotten.
    roster, why = Core.readRoster(2, { "Shivan", "Mira" }, "Shivan Darkwhisp")
    eq(roster, nil); eq(why, 'it doesn\'t name you "Shivan Darkwhisp"')
    roster, why = Core.readRoster(0, {}, "Shivan Darkwhisp")
    eq(roster, nil); eq(why, "the client counts no members")
    eq((Core.readRoster(nil, {}, "Shivan Darkwhisp")), nil, "no count at all")
end)

it("forgets the guild's characters the roster doesn't name, own ones too, and nobody else", function()
    local function entry(name, realm, guild, source)
        return { name = name, realm = realm, guild = guild, source = source, updated = 1, professions = {} }
    end
    local db = Core.newDB()
    db.characters = {
        ["Shivan Darkwhisp-RP"] = entry("Shivan Darkwhisp", "RP", "Relic Hunters", "own"),
        ["Zya Milfred-RP"] = entry("Zya Milfred", "RP", "Relic Hunters", "guild"), -- renamed
        ["Old Alt-RP"] = entry("Old Alt", "RP", "Relic Hunters", "own"), -- left, or renamed
        ["Mira Vale-RP"] = entry("Mira Vale", "RP", "Relic Hunters", "guild"),
        ["Bank Alt-RP"] = entry("Bank Alt", "RP", "Other Guild", "own"), -- another guild's
        ["Pvp Alt-PvP"] = entry("Pvp Alt", "PvP", "Relic Hunters", "own"), -- a namesake guild elsewhere
        ["Link Smith-RP"] = entry("Link Smith", "RP", nil, "link"),
        ["Lone Wolf-RP"] = entry("Lone Wolf", "RP", nil, "own"), -- in no guild
    }
    local roster = Core.readRoster(2, { "Shivan Darkwhisp", "Mira Vale-RP" }, "Shivan Darkwhisp")
    local gone = Core.forgetLeavers(db, "Relic Hunters", "RP", roster)
    eq(table.concat(gone, ", "), "Old Alt, Zya Milfred")
    eq(db.characters["Zya Milfred-RP"], nil)
    eq(db.characters["Old Alt-RP"], nil)
    for _, kept in ipairs({ "Shivan Darkwhisp-RP", "Mira Vale-RP", "Bank Alt-RP", "Pvp Alt-PvP",
        "Link Smith-RP", "Lone Wolf-RP" }) do
        eq(db.characters[kept] ~= nil, true, kept)
    end
    eq(#Core.forgetLeavers(db, "Relic Hunters", "RP", roster), 0, "nothing more the second time")
end)

print(("%d passed, %d failed"):format(passed, failed))
if failed > 0 then error(failed .. " failed") end
