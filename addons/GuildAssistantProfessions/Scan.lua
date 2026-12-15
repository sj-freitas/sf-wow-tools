-- GuildAssistant Professions: reading the game. At login (and when skills change) the character's
-- professions and skill are read; recipes can only be read while a profession's window is open, so
-- they are recorded each time one opens: the character's own, and someone else's opened from a
-- profession link (recorded under their name, as "link"). Two APIs: Classic Era's (skill list, trade skill and craft
-- windows) and the modern one WoW Forever's client has (GetProfessions, C_TradeSkillUI).

local _, ns = ...
local Core = ns.Core
local Scan = {}
ns.Scan = Scan

-- The skill list's headers for professions (localized by the game; English when it has none).
local PROFESSION_HEADERS = {
    [TRADE_SKILLS or "Professions"] = true,
    [SECONDARY_SKILLS or "Secondary Skills"] = true,
    ["Professions"] = true,
    ["Secondary Skills"] = true,
}

--- Now, by the server's clock when the client has it: when a character was last updated is
--- compared between players (guild sharing keeps the newer), so not by each one's own clock.
function ns.now()
    return (GetServerTime and GetServerTime()) or time()
end

function Scan.say(text, ...)
    print("|cff7c5cffGuildAssistant Professions|r: " .. text:format(...))
end

--- What each of the client's realm functions answers, for the saved data's `client` record and
--- /ga-prof status. WoW Forever's GetRealmName has been seen empty for a whole session (build
--- 16001), which is why there is more than one here, and why what they said is worth keeping.
function Scan.realms()
    local answers = {}
    local function ask(name, fn)
        local ok, value = pcall(fn)
        answers[name] = ok and type(value) == "string" and value or nil
    end
    ask("GetRealmName", function() return GetRealmName and GetRealmName() end)
    ask("GetNormalizedRealmName", function() return GetNormalizedRealmName and GetNormalizedRealmName() end)
    ask("UnitFullName", function() return UnitFullName and select(2, UnitFullName("player")) end)
    ask("GetAutoCompleteRealms", function()
        return GetAutoCompleteRealms and (GetAutoCompleteRealms() or {})[1]
    end)
    return answers
end

-- The ones above that really do answer with a realm, in the order to believe them. The others are
-- asked and kept for the record only, never believed: WoW Forever's UnitFullName answers with the
-- character's last name ("Darkwhisp"), as UnitName does, and a name taken for a realm keys the
-- character where no one else is (1.7.3). GetAutoCompleteRealms is a list of realms to type at,
-- not this character's.
local REALM_ORDER = { "GetRealmName", "GetNormalizedRealmName" }

--- What the game says this realm is, from whichever of its functions answers; "" when none does,
--- and Core.realm then goes by the realm last named (kept in the saved data).
function Scan.realmName()
    local answers = Scan.realms()
    for _, name in ipairs(REALM_ORDER) do
        if answers[name] and answers[name] ~= "" then return answers[name] end
    end
    return ""
end

--- The guild this character is in, nil outside one. Only characters of the same guild are shared
--- (Core.shareable), and the realm a character is keyed by falls back to the guild's
--- (Core.guildRealm), so this is asked in one place and what it answered is kept
--- (Scan.guildAnswers, /ga-prof status): a client that won't say shares nothing, which is worth
--- seeing rather than guessing at. An empty name is no guild.
function Scan.guild()
    local ok, name = pcall(function()
        return IsInGuild and IsInGuild() and GetGuildInfo and GetGuildInfo("player") or nil
    end)
    if not ok or type(name) ~= "string" or name == "" then return nil end
    return name
end

--- What the client's guild functions answer, for the saved data's `client` record and
--- /ga-prof status.
function Scan.guildAnswers()
    local answers = {}
    local function ask(name, fn)
        local ok, value = pcall(fn)
        answers[name] = ok and value ~= nil and tostring(value) or nil
    end
    ask("IsInGuild", function() return IsInGuild and IsInGuild() end)
    ask("GetGuildInfo", function() return GetGuildInfo and GetGuildInfo("player") end)
    return answers
end

--- Asks the server for the guild's roster: the client holds it only as fresh as the last time
--- something asked, and says it has it with GUILD_ROSTER_UPDATE.
function Scan.requestRoster()
    pcall(function()
        if C_GuildInfo and C_GuildInfo.GuildRoster then
            C_GuildInfo.GuildRoster()
        elseif GuildRoster then
            GuildRoster()
        end
    end)
end

--- The guild's roster (Core.readRoster: a set of names, nil when it can't be taken for the whole
--- guild), and what the client answered, for the saved data's `client` record and /ga-prof status:
--- how many members it counts and how many it named, the name it gives this player (the format
--- every guildmate is matched by) and why the roster wasn't used. Never relied on unseen: WoW
--- Forever answers other name and realm functions in its own way (README, "What it saves").
function Scan.roster()
    local first, last = UnitName("player")
    local own = Core.playerName(first, last)
    local answers = {}
    local ok, roster = pcall(function()
        local total = GetNumGuildMembers and GetNumGuildMembers() or nil
        answers.total = type(total) == "number" and total or nil
        local names, named = {}, 0
        for i = 1, answers.total or 0 do
            local found, name = pcall(GetGuildRosterInfo, i)
            if found and type(name) == "string" and name ~= "" then
                names[i], named = name, named + 1
                local bare = name:match("^([^-]+)") or name
                if bare == own then
                    answers.you = name
                elseif not answers.you and (bare == first or bare:sub(1, #first + 1) == first .. " ") then
                    answers.you = name -- not the name the addon keys by: kept to see what it is
                end
            end
        end
        answers.named = named
        local roster, why = Core.readRoster(answers.total, names, own)
        answers.why = why
        return roster
    end)
    if not ok then
        answers.why = "reading it failed: " .. tostring(roster)
        return nil, answers
    end
    return roster, answers
end

--- This character's saved entry (with its guild: only characters of the same guild are shared),
--- under the full name. One saved under the first name alone (1.0.2 and earlier) is renamed.
--- nil while the game hasn't named the realm and none is remembered (Core.realm): nothing is
--- saved, rather than a second entry of this character keyed without one. Whatever asked comes
--- back for it -- the login reads again a few seconds later (Main.lua), a window when it opens.
function Scan.current()
    local _, class = UnitClass("player")
    local first, last = UnitName("player")
    local name = Core.playerName(first, last)
    local guild = Scan.guild()
    local realm = Core.realmOf(ns.db, Scan.realmName(), name, guild)
    if not realm or realm == "" then return nil end
    -- A copy of this character saved without a realm, left waiting while nothing said which realm
    -- that is (Core.mergeRealmless): it belongs to this one, on this realm.
    Core.placeRealmless(ns.db, name, realm)
    local old = ns.db.characters[first .. "-" .. realm]
    if name ~= first and old then
        ns.db.characters[first .. "-" .. realm] = nil
        if not ns.db.characters[name .. "-" .. realm] then
            old.name = name
            ns.db.characters[name .. "-" .. realm] = old
        end
    end
    local character = Core.character(ns.db, name, realm, class, "own")
    if guild then character.guild = guild end
    return character
end

--- The saved entry of someone whose profession link is open ("Name" or "Name-Realm"). A link
--- carries the full name ("Shivan Nightpath" in WoW Forever), so a link to one's own profession
--- (full name, or the first name followed by any last name) is this character, not someone else.
local function linked(fullName)
    local name, realm = fullName:match("^([^-]+)-(.+)$")
    name = name or fullName
    -- The link's realm, or this character's; nothing is saved while neither is known (Scan.current).
    local first, last = UnitName("player")
    -- The link's realm, or the one this character is on; nothing is saved while neither is known.
    local here = Core.realmOf(ns.db, Scan.realmName(), Core.playerName(first, last), Scan.guild())
    realm = realm and Core.realmName(realm) or here
    if not realm or realm == "" then return nil end
    local own = Core.isOwnName(name, first, last) or name:sub(1, #first + 1) == first .. " "
    if realm == here and own then
        if name ~= Core.playerName(first, last) then
            ns.db.characters[name .. "-" .. realm] = nil -- recorded as someone else's before
        end
        return Scan.current()
    end
    return Core.character(ns.db, name, realm, nil, "link")
end

--- Which of the game functions the scan can use this client has, kept in the saved data so a
--- client that reads nothing can be told apart from one that has no recipes yet.
function Scan.client()
    local found = {}
    for _, name in ipairs({ "GetNumSkillLines", "GetProfessions", "GetProfessionInfo",
        "GetNumTradeSkills", "GetNumCrafts", "IsPlayerSpell" }) do
        if _G[name] then found[#found + 1] = name end
    end
    for _, name in ipairs({ "GetAllRecipeIDs", "GetRecipeInfo", "GetBaseProfessionInfo",
        "GetTradeSkillLine", "IsTradeSkillLinked" }) do
        if C_TradeSkillUI and C_TradeSkillUI[name] then found[#found + 1] = "C_TradeSkillUI." .. name end
    end
    return found
end

-- Classic Era: the skill list, professions under their headers (all headers opened first).
local function skillListProfessions()
    if ExpandSkillHeader then ExpandSkillHeader(0) end
    local skills, inProfessions = {}, false
    for i = 1, GetNumSkillLines() do
        local name, isHeader, _, rank, _, _, max = GetSkillLineInfo(i)
        if isHeader then
            inProfessions = PROFESSION_HEADERS[name] == true
        elseif inProfessions and name then
            skills[#skills + 1] = { name = name, rank = rank, max = max }
        end
    end
    return skills
end

-- Modern: GetProfessions gives the spellbook's profession slots (primary, secondary), some empty.
local function spellbookProfessions()
    local skills = {}
    for _, index in pairs({ GetProfessions() }) do
        local name, _, rank, max = GetProfessionInfo(index)
        if name then skills[#skills + 1] = { name = name, rank = rank, max = max } end
    end
    return skills
end

--- The character's professions and their skill. Returns whether anything changed.
function Scan.skills()
    local skills
    if GetNumSkillLines and GetSkillLineInfo then
        skills = skillListProfessions()
    elseif GetProfessions and GetProfessionInfo then
        skills = spellbookProfessions()
    else
        return false
    end
    local character = Scan.current()
    if not character then return false end
    local changed, dropped = Core.setProfessions(character, skills, ns.now())
    for _, name in ipairs(dropped) do
        Scan.say("%s was unlearned: dropped from what is saved. Type /ga-prof save to write it to the file (it reloads the screen).", name)
    end
    return changed
end

--- Whether this client tells which recipes a character knows without their windows open: WoW
--- Forever's does (its window lists recipes by spell, as Recipes.lua does, and IsPlayerSpell answers
--- for a recipe's spell with the window closed: tried against what the window recorded).
function Scan.knowsWithoutWindow()
    return ns.Recipes ~= nil and IsPlayerSpell ~= nil and C_TradeSkillUI ~= nil
        and C_TradeSkillUI.GetAllRecipeIDs ~= nil
end

--- Whether this character has any profession recorded. What the scan after login waits for: the
--- game answers with none until it has them ready, and a character whose professions were never
--- read keeps none of them.
function Scan.hasProfessions()
    local character = Scan.current()
    return character ~= nil and next(character.professions) ~= nil
end

--- Records the recipes this character knows of each of its professions, no window needed: each
--- recipe the game's tables have of it (Recipes.lua), asked of the game (IsPlayerSpell). Only ever
--- added, as a window's are (one the tables lack still comes from its window). Quietly: it happens
--- at every login (/ga-prof status shows what is recorded). Returns whether anything was new.
function Scan.knownRecipes()
    if not Scan.knowsWithoutWindow() then return false end
    local character = Scan.current()
    if not character then return false end
    local changed = false
    local specializations = ns.Recipes.specializations or {}
    for name in pairs(character.professions) do
        local ids = ns.Recipes.professions[name]
        if ids then
            -- Its specializations too (Weaponsmith): spells the character knows, as recipes are.
            ids = ids .. "," .. (specializations[name] or "")
            local recipes = Core.knownRecipes(ids, function(id) return IsPlayerSpell(id) == true end)
            if #recipes > 0 and Core.addRecipes(character, name, nil, nil, recipes, ns.now()) > 0 then
                changed = true
            end
        end
    end
    return changed
end

local announced = {}
local lastWindow -- the modern window last read: { name, list }

-- Records the window's recipes for `character`: replacing the profession's (`replace`, for a
-- window that lists them all) or adding to them. Returns whether anything changed.
local function record(character, professionName, rank, max, recipes, replace)
    if not character or not professionName or professionName == "UNKNOWN" or #recipes == 0 then
        return false
    end
    local changed
    if replace then
        changed = Core.setRecipes(character, professionName, rank, max, recipes, ns.now())
    else
        changed = Core.addRecipes(character, professionName, rank, max, recipes, ns.now()) > 0
    end
    local key = character.name .. "-" .. character.realm .. ":" .. professionName
    if changed and not announced[key] then
        announced[key] = true
        local count = 0
        for key in pairs(character.professions[professionName].recipes) do
            if not Core.isSpecialization(key) then count = count + 1 end
        end
        local whose = character.source == "link" and (" of %s (from their link)"):format(character.name) or ""
        Scan.say("recorded %s%s: %d recipes. Type /ga-prof save to write it to the file (it reloads the screen).",
            professionName, whose, count)
    end
    return changed
end

-- Modern: whose the open window is: this character's, someone's linked one, or nil for a guild's
-- or an NPC's list.
local function modernOwner()
    local ui = C_TradeSkillUI
    for _, other in ipairs({ "IsTradeSkillGuild", "IsNPCCrafting" }) do
        if ui[other] and ui[other]() then return nil end
    end
    if ui.IsTradeSkillLinked then
        local isLinked, playerName = ui.IsTradeSkillLinked()
        if isLinked then return playerName and playerName ~= "" and linked(playerName) or nil end
    end
    return Scan.current()
end

-- Modern: the open window's profession and skill.
local function modernTradeSkill()
    local ui = C_TradeSkillUI
    if ui.GetBaseProfessionInfo then
        local info = ui.GetBaseProfessionInfo()
        if info and info.professionName and info.professionName ~= "" then
            return info.professionName, info.skillLevel, info.maxSkillLevel
        end
    end
    if ui.GetTradeSkillLine then
        local _, name, rank, max = ui.GetTradeSkillLine()
        return name, rank, max
    end
    return nil
end

-- Modern: the learned recipes of the open window; a recipe's id is its spell.
local function modernRecipes()
    local ui = C_TradeSkillUI
    local recipes = {}
    for _, id in ipairs(ui.GetAllRecipeIDs() or {}) do
        local info = ui.GetRecipeInfo and ui.GetRecipeInfo(id)
        if not info or info.learned then recipes[#recipes + 1] = { kind = "spell", id = id } end
    end
    return recipes
end

--- The open trade skill window's recipes (all categories opened first). Returns whether anything
--- changed.
function Scan.tradeSkills()
    if C_TradeSkillUI and C_TradeSkillUI.GetAllRecipeIDs then
        local character = modernOwner()
        if not character then return false end
        local name, rank, max = modernTradeSkill()
        local recipes = modernRecipes()
        -- Switching windows, the profession changes before its recipe list does: the previous
        -- profession's list under the new name isn't this profession's (Main also waits for the
        -- window to settle).
        local ids = {}
        for i, recipe in ipairs(recipes) do ids[i] = recipe.id end
        table.sort(ids)
        local list = table.concat(ids, ",")
        if lastWindow and lastWindow.list == list and lastWindow.name ~= name then return false end
        if name then lastWindow = { name = name, list = list } end
        return record(character, name, rank, max, recipes, true)
    end
    if not GetNumTradeSkills then return false end
    if ExpandTradeSkillSubClass then ExpandTradeSkillSubClass(0) end
    local name, rank, max = GetTradeSkillLine()
    local recipes = {}
    for i = 1, GetNumTradeSkills() do
        local _, kind = GetTradeSkillInfo(i)
        if kind ~= "header" and kind ~= "subheader" then
            local recipe = Core.recipeFromLink(GetTradeSkillRecipeLink and GetTradeSkillRecipeLink(i))
                or Core.recipeFromLink(GetTradeSkillItemLink and GetTradeSkillItemLink(i))
            if recipe then recipes[#recipes + 1] = recipe end
        end
    end
    return record(Scan.current(), name, rank, max, recipes)
end

--- The open craft window's recipes (Enchanting in Classic; Beast Training has no skill line).
--- Returns whether any were new.
function Scan.crafts()
    if not (GetNumCrafts and GetCraftDisplaySkillLine) then return false end
    local name, rank, max = GetCraftDisplaySkillLine()
    if not name then return false end
    local recipes = {}
    for i = 1, GetNumCrafts() do
        local _, _, kind = GetCraftInfo(i)
        if kind ~= "header" then
            local recipe = Core.recipeFromLink(GetCraftRecipeLink and GetCraftRecipeLink(i))
                or Core.recipeFromLink(GetCraftItemLink and GetCraftItemLink(i))
            if recipe then recipes[#recipes + 1] = recipe end
        end
    end
    return record(Scan.current(), name, rank, max, recipes)
end
