-- Raidsort: everything that doesn't touch the game. Reads a pasted raid setup, matches it to the
-- people in the raid, and works out which groups they go to and what to do to get them there.
-- Kept apart from the game API so it can be tested outside WoW (addons/dev/Raidsort).

local _, ns = ...
local Core = {}
ns.Core = Core

Core.MAX_GROUPS = 8
Core.GROUP_SIZE = 5

-- Raid target icons, by name and by the number SetRaidTarget takes.
Core.MARKS = {
    STAR = 1, CIRCLE = 2, DIAMOND = 3, TRIANGLE = 4,
    MOON = 5, SQUARE = 6, CROSS = 7, SKULL = 8,
}

-- Group roles (the raid frames' tank, healer and damage icons), as a setup names them and as the
-- game's UnitSetRole takes them.
Core.ROLES = { tank = "TANK", healer = "HEALER", dps = "DAMAGER" }
Core.ROLE_NAMES = "tank, healer or dps"

-- Pally Power blessings, as a setup names them and as PallyPower stores them
-- (PallyPowerValues.lua: the same 1-6 on WoW Forever and Classic Era).
Core.BLESSINGS = {
    wisdom = 1, might = 2, kings = 3, salvation = 4, light = 5, sanctuary = 6,
}
Core.BLESSING_NAMES = "wisdom, might, kings, salvation, light or sanctuary"

--- The number SetRaidTarget takes for a raid marker written in a setup ("diamond", "DIAMOND"),
--- or nil when it names none of the eight.
function Core.markNumber(name)
    if type(name) ~= "string" then return nil end
    return Core.MARKS[name:upper()]
end

--- A message's `marks` as the addon keeps them: `{ { name = "Baelin Ashleaf", mark = 3 }, … }`,
--- the mob's name and the number SetRaidTarget takes. Nil `value` is no marks at all (most
--- messages). Gives back the list, or nil and what is wrong with it.
function Core.readMarks(value, title)
    if value == nil then return nil, nil end
    local usage = 'marks = { { name = "Baelin Ashleaf", mark = "diamond" } }'
    local where = title and ("messages: " .. title) or "marks"
    if type(value) ~= "table" then
        return nil, ("%s: marks must be a list: %s."):format(where, usage)
    end
    local list, seen = {}, {}
    for _, mark in ipairs(value) do
        if type(mark) ~= "table" then
            return nil, ("%s: each mark is %s."):format(where, usage)
        end
        for k in pairs(mark) do
            if k ~= "name" and k ~= "mark" then
                return nil, ("%s: a mark has no setting %q (name or mark)."):format(where, tostring(k))
            end
        end
        if type(mark.name) ~= "string" or not mark.name:find("%S") then
            return nil, ("%s: a mark has no name: %s."):format(where, usage)
        end
        local number = Core.markNumber(mark.mark)
        if not number then
            return nil, ("%s: %s has no raid marker: %s."):format(where, mark.name, usage)
        end
        local name = mark.name:match("^%s*(.-)%s*$")
        -- The same mob twice: the first marker it was given stands.
        if not seen[name:lower()] then
            seen[name:lower()] = true
            list[#list + 1] = { name = name, mark = number }
        end
    end
    if #list == 0 then return nil, nil end
    return list, nil
end

--- What to put a raid marker on, out of the units the client can see right now. `marks` is a
--- message's (`Core.readMarks`), `seen` the units looked at: `{ { unit, name, mark } }`, `mark`
--- being the marker already on it (nil for none). Gives `{ actions, missing }`: the units to mark
--- and which number, one unit per marker, and the names nothing in sight answers to.
---
--- A mob that already carries the marker it should is left alone, so pressing a boss's button
--- twice doesn't flicker the icons.
function Core.markPlan(marks, seen)
    local actions, missing, done = {}, {}, {}
    for _, mark in ipairs(marks or {}) do
        local found
        for _, unit in ipairs(seen or {}) do
            if not done[unit.unit] and type(unit.name) == "string"
                and unit.name:lower() == mark.name:lower() then
                found = unit
                break
            end
        end
        if not found then
            missing[#missing + 1] = mark.name
        else
            done[found.unit] = true
            if found.mark ~= mark.mark then
                actions[#actions + 1] = { unit = found.unit, mark = mark.mark, name = mark.name }
            end
        end
    end
    return { actions = actions, missing = missing }
end

--- The number PallyPower stores for a blessing written in a setup ("Might", "might"), or nil.
function Core.blessing(value)
    if type(value) ~= "string" then return nil end
    return Core.BLESSINGS[value:lower()]
end

-- The classes a blessing can be set for. Which column each one is in is PallyPower's own
-- (`PallyPower.ClassToID`, read when the config is sent): these are only the names a setup may use.
Core.CLASSES = {
    WARRIOR = true, ROGUE = true, PRIEST = true, DRUID = true, PALADIN = true,
    HUNTER = true, MAGE = true, WARLOCK = true, SHAMAN = true,
}

-- Raid warnings: the most a chat message holds (bytes), and the most messages a setup shows as
-- buttons (the rest are posted with /ga-rs post <number>).
Core.MAX_CHAT = 255
Core.MAX_MESSAGE_BUTTONS = 12

-- What a player entry can say besides its name.
local FLAGS = { "leader", "assist", "masterLooter", "mainTank", "mainAssist" }
local ENTRY_KEYS = { name = true, mark = true, role = true }
for _, flag in ipairs(FLAGS) do ENTRY_KEYS[flag] = true end

-- Setup-wide keys: one player for leader and master looter, lists for the rest.
local SINGLE_KEYS = { leader = "leader", masterLooter = "masterLooter" }
local LIST_KEYS = { assists = "assist", mainTanks = "mainTank", mainAssists = "mainAssist" }
-- Setup-wide lists of who plays which group role.
local ROLE_LISTS = { tanks = "tank", healers = "healer", dps = "dps" }

-- Text pasted from documents and chat often has curly quotes, which Lua doesn't read.
local QUOTES = {
    ["\226\128\156"] = '"', ["\226\128\157"] = '"',
    ["\226\128\152"] = "'", ["\226\128\153"] = "'",
}

local function compile(source)
    -- Run with an empty environment: the text can only build a table, not call anything.
    if setfenv then
        local chunk, err = loadstring(source, "=setup")
        if chunk then setfenv(chunk, {}) end
        return chunk, err
    end
    return load(source, "=setup", "t", {})
end

local function cleanError(err)
    return (tostring(err):gsub("^setup:%d+: ", ""))
end

--- A name as compared: lower case, without spaces, dashes, apostrophes or underscores.
function Core.key(name)
    return (name:lower():gsub("[%s%-'_]", ""))
end

--- The first word of a name, lower case ("dark" for "Dark Shivan" and "Dark-Realm").
function Core.firstWord(name)
    return name:lower():match("^[^%s%-]+") or name:lower()
end

local function markOf(value)
    if type(value) == "number" and value >= 1 and value <= 8 and value == math.floor(value) then
        return value
    end
    if type(value) == "string" then return Core.MARKS[value:upper()] end
    return nil
end

--- Reads a pasted setup. Returns the setup, or nil and what is wrong with it.
---
--- The text is a Lua table of up to 8 groups of up to 5 players. A player is a name, or a table
--- with the name and what they do in the raid:
---   { { "Dark Shivan", { name = "Wwolf Test", assist = true, mark = "skull" } }, { "Some Name" } }
--- Flags: leader, assist, masterLooter, mainTank, mainAssist (true/false); mark: a raid target
--- ("skull", "cross", … or 1-8); role: the group role ("tank", "healer" or "dps"). The same can be
--- said for the whole setup instead:
---   leader = "Name", masterLooter = "Name", assists = { … }, mainTanks = { … }, mainAssists = { … },
---   tanks = { … }, healers = { … }, dps = { … }
--- and `event = "Name"` names it (Guild Assistant's "Export for addon" writes exactly this format).
--- `blessings` is a Pally Power config by paladin, sent to their PallyPower (see below and Pally.lua).
--- `startsAt` and `invitesAt` (Unix seconds, from the same export) are when the raid starts and
--- when invites start: Auto-Invite invites from one until the other.
--- `messages` are texts to post as raid warnings (the event's assignments, from the same export):
---   messages = { { title = "Buffs", lines = { "Dark Shivan casts Prayer of Fortitude" } } }
function Core.read(text)
    for from, to in pairs(QUOTES) do text = text:gsub(from, to) end
    if not text:find("%S") then return nil, "Paste a raid setup first." end

    local chunk, err = compile("return " .. text)
    if not chunk then return nil, "That isn't a Lua table: " .. cleanError(err) end
    local ok, value = pcall(chunk)
    if not ok then return nil, "That isn't a Lua table: " .. cleanError(value) end
    if type(value) ~= "table" then return nil, "The setup must be a table: { { ... }, { ... } }." end

    -- `event`: the event's name, from Guild Assistant's export (shown, nothing else).
    local setup = { groups = {}, members = {}, event = type(value.event) == "string" and value.event or nil }
    -- `startsAt`, `invitesAt`: Unix seconds (Auto-Invite).
    for _, key in ipairs({ "startsAt", "invitesAt" }) do
        local at = value[key]
        if at ~= nil then
            if type(at) ~= "number" or at ~= math.floor(at) or at < 0 then
                return nil, key .. " must be a time (Unix seconds)."
            end
            setup[key] = at
        end
    end
    if setup.startsAt and setup.invitesAt and setup.invitesAt >= setup.startsAt then
        return nil, "invitesAt must be before startsAt."
    end
    local byKey = {}

    local function add(group, raw)
        local entry = type(raw) == "string" and { name = raw } or raw
        if type(entry) ~= "table" then
            return ("Group %d: a player is a name or a table, not %s."):format(group, type(raw))
        end
        if entry.name == nil and type(entry[1]) == "string" then entry.name = entry[1] end
        local name = entry.name
        if type(name) ~= "string" or not name:find("%S") then
            return ("Group %d: a player has no name."):format(group)
        end
        name = name:match("^%s*(.-)%s*$")
        for k in pairs(entry) do
            if k ~= 1 and not ENTRY_KEYS[k] then
                return ("%s: unknown setting %q."):format(name, tostring(k))
            end
        end
        local key = Core.key(name)
        if byKey[key] then return ("%s is in the setup twice."):format(name) end
        local member = { name = name, key = key, first = Core.firstWord(name), group = group }
        for _, flag in ipairs(FLAGS) do
            local v = entry[flag]
            if v ~= nil and type(v) ~= "boolean" then
                return ("%s: %s must be true or false."):format(name, flag)
            end
            member[flag] = v == true
        end
        if entry.role ~= nil then
            member.role = type(entry.role) == "string" and Core.ROLES[entry.role:lower()] or nil
            if not member.role then
                return ("%s: %q isn't a role (%s)."):format(name, tostring(entry.role), Core.ROLE_NAMES)
            end
        end
        if entry.mark ~= nil then
            member.mark = markOf(entry.mark)
            if not member.mark then
                return ("%s: %q isn't a raid mark (skull, cross, square, moon, triangle, diamond, circle, star or 1-8).")
                    :format(name, tostring(entry.mark))
            end
        end
        byKey[key] = member
        setup.members[#setup.members + 1] = member
        table.insert(setup.groups[group], member)
        return nil
    end

    local groups = 0
    for k in pairs(value) do
        if type(k) == "number" then
            if k < 1 or k > Core.MAX_GROUPS or k ~= math.floor(k) then
                return nil, ("A raid has at most %d groups."):format(Core.MAX_GROUPS)
            end
            groups = math.max(groups, k)
        elseif k == "event" then
            if type(value.event) ~= "string" then return nil, "event must be the event's name." end
        elseif k == "startsAt" or k == "invitesAt" then
            -- Checked above.
        elseif k == "blessings" then
            -- Checked below, once the groups are read: its names have to be in one.
        elseif k == "messages" then
            -- Checked below.
        elseif not SINGLE_KEYS[k] and not LIST_KEYS[k] and not ROLE_LISTS[k] then
            return nil, ("Unknown setting %q."):format(tostring(k))
        end
    end
    for g = 1, Core.MAX_GROUPS do
        setup.groups[g] = {}
        local group = value[g]
        if group ~= nil then
            if type(group) ~= "table" then return nil, ("Group %d must be a table of players."):format(g) end
            if group.name ~= nil then
                return nil, ('Group %d: put each player in its own braces: { { name = "%s", ... } }.')
                    :format(g, tostring(group.name))
            end
            local count = 0
            for _ in pairs(group) do count = count + 1 end
            if count > Core.GROUP_SIZE then
                return nil, ("Group %d has %d players; a group holds %d."):format(g, count, Core.GROUP_SIZE)
            end
            for i = 1, count do
                if group[i] == nil then return nil, ("Group %d has a gap in it."):format(g) end
                local problem = add(g, group[i])
                if problem then return nil, problem end
            end
        end
    end
    if #setup.members == 0 then return nil, "The setup has no players." end

    local function find(name, setting)
        if type(name) ~= "string" then return nil, ("%s must be a player's name."):format(setting) end
        local member = byKey[Core.key(name)]
        if not member then return nil, ("%s: %s isn't in any group."):format(setting, name) end
        return member
    end
    for setting, flag in pairs(SINGLE_KEYS) do
        if value[setting] ~= nil then
            local member, problem = find(value[setting], setting)
            if not member then return nil, problem end
            member[flag] = true
        end
    end
    for setting, flag in pairs(LIST_KEYS) do
        local list = value[setting]
        if list ~= nil then
            if type(list) ~= "table" then return nil, ("%s must be a list of names."):format(setting) end
            for _, name in ipairs(list) do
                local member, problem = find(name, setting)
                if not member then return nil, problem end
                member[flag] = true
            end
        end
    end
    -- In a fixed order, so a player in two lists is told about the same way each time.
    for _, setting in ipairs({ "tanks", "healers", "dps" }) do
        local list = value[setting]
        if list ~= nil then
            if type(list) ~= "table" then return nil, ("%s must be a list of names."):format(setting) end
            local role = Core.ROLES[ROLE_LISTS[setting]]
            for _, name in ipairs(list) do
                local member, problem = find(name, setting)
                if not member then return nil, problem end
                if member.role and member.role ~= role then
                    return nil, ("%s has two roles: %s and %s."):format(member.name,
                        Core.roleName(member.role), ROLE_LISTS[setting])
                end
                member.role = role
            end
        end
    end

    -- `blessings`: a Pally Power config, by paladin (Pally.lua sends it to their PallyPower):
    --   blessings = {
    --     ["Dark Shivan"] = { classes = { WARRIOR = "might" }, players = { ["Tearyn"] = "salvation" } },
    --   }
    -- `classes` is the blessing each class gets; `players` overrides it for one player. Every name
    -- has to be in a group. Blessings are kept as PallyPower's numbers, classes as their names
    -- (PallyPower owns which column a class is).
    if value.blessings ~= nil then
        if type(value.blessings) ~= "table" then
            return nil, 'blessings must be a table of paladins: blessings = { ["Name"] = { classes = { … } } }.'
        end
        local configs = {}
        for pally, config in pairs(value.blessings) do
            if type(pally) ~= "string" then
                return nil, 'blessings: each paladin is a name: blessings = { ["Name"] = { … } }.'
            end
            local member, problem = find(pally, "blessings")
            if not member then return nil, problem end
            if type(config) ~= "table" then
                return nil, ("blessings: %s must be a table of classes and players."):format(pally)
            end
            for k in pairs(config) do
                if k ~= "classes" and k ~= "players" then
                    return nil, ("blessings: %s: unknown setting %q (classes or players)."):format(pally, tostring(k))
                end
                if type(config[k]) ~= "table" then
                    return nil, ("blessings: %s: %s must be a table."):format(pally, k)
                end
            end
            local entry = { member = member, name = member.name, classes = {}, players = {} }
            for class, blessing in pairs(config.classes or {}) do
                local id = type(class) == "string" and Core.CLASSES[class:upper()] and class:upper()
                if not id then
                    return nil, ("blessings: %s: %q isn't a class."):format(pally, tostring(class))
                end
                local gift = Core.blessing(blessing)
                if not gift then
                    return nil, ("blessings: %s: %q isn't a blessing (%s)."):format(pally, tostring(blessing), Core.BLESSING_NAMES)
                end
                entry.classes[id] = gift
            end
            for name, blessing in pairs(config.players or {}) do
                if type(name) ~= "string" then
                    return nil, ("blessings: %s: each player is a name."):format(pally)
                end
                local target, trouble = find(name, "blessings: " .. pally)
                if not target then return nil, trouble end
                local gift = Core.blessing(blessing)
                if not gift then
                    return nil, ("blessings: %s: %q isn't a blessing (%s)."):format(pally, tostring(blessing), Core.BLESSING_NAMES)
                end
                entry.players[#entry.players + 1] = { member = target, name = target.name, blessing = gift }
            end
            -- By name, so the same setup always sends and reports in the same order.
            table.sort(entry.players, function(a, b) return a.name < b.name end)
            configs[#configs + 1] = entry
        end
        table.sort(configs, function(a, b) return a.name < b.name end)
        if #configs > 0 then setup.blessings = configs end
    end

    -- `messages`: what /ga-rs offers to post as raid warnings, each a title, its lines and, where
    -- the fight's map puts markers on bosses, the `marks` to place when it is posted. Text
    -- only, about anyone (a name in them needn't be in a group). Lines with nothing are dropped,
    -- and so is a message left with none.
    if value.messages ~= nil then
        local usage = 'messages = { { title = "Buffs", lines = { "..." } } }'
        if type(value.messages) ~= "table" then
            return nil, "messages must be a list: " .. usage .. "."
        end
        local list = {}
        for i, message in ipairs(value.messages) do
            if type(message) ~= "table" then
                return nil, ("messages: message %d must be a table: %s."):format(i, usage)
            end
            for k in pairs(message) do
                if k ~= "title" and k ~= "lines" and k ~= "marks" then
                    return nil, ("messages: message %d: unknown setting %q (title, lines or marks)."):format(i, tostring(k))
                end
            end
            if type(message.title) ~= "string" or not message.title:find("%S") then
                return nil, ("messages: message %d has no title."):format(i)
            end
            local title = message.title:match("^%s*(.-)%s*$")
            if type(message.lines) ~= "table" then
                return nil, ("messages: %s: lines must be a list of text."):format(title)
            end
            local lines = {}
            for _, line in ipairs(message.lines) do
                if type(line) ~= "string" then
                    return nil, ("messages: %s: each line is text."):format(title)
                end
                if line:find("%S") then lines[#lines + 1] = line end
            end
            local marks, markError = Core.readMarks(message.marks, title)
            if markError then return nil, markError end
            if #lines > 0 then
                list[#list + 1] = { title = title, lines = lines, marks = marks }
            end
        end
        if #list > 0 then setup.messages = list end
    end

    for _, flag in ipairs({ "leader", "masterLooter" }) do
        local count = 0
        for _, member in ipairs(setup.members) do
            if member[flag] then count = count + 1 end
        end
        if count > 1 then return nil, ("Only one player can be %s."):format(flag) end
    end
    return setup
end

--- Auto-Invite's next step at `now` (Unix seconds), with `missing` people of the setup not in the
--- group: "started" (the raid started: stop), "everyone" (all in: stop), "wait" (invites haven't
--- started yet) or "invite".
function Core.autoInviteStep(setup, now, missing)
    if setup.startsAt and now >= setup.startsAt then return "started" end
    if missing == 0 then return "everyone" end
    if setup.invitesAt and now < setup.invitesAt then return "wait" end
    return "invite"
end

--- Whether a whisper asks for an invite: "inv", in any case, spaces around it ignored.
function Core.isInviteWhisper(text)
    return type(text) == "string" and text:lower():match("^%s*(.-)%s*$") == "inv"
end

--- Who in the setup a whisper's `sender` is, or nil: as `Core.match` pairs the raid with the
--- setup (the same name, else the same first word when only one player in the setup has it),
--- with any realm after a dash ("Name-Realm") left out.
function Core.whisperer(setup, sender)
    local name = sender:match("^%s*([^-]+)") or sender
    return Core.match(setup, { { name = name } })[1]
end

--- How many groups and players a setup has, for showing it.
function Core.describe(setup)
    local groups = 0
    for g = 1, Core.MAX_GROUPS do
        if #setup.groups[g] > 0 then groups = groups + 1 end
    end
    local text = ("%d group%s, %d player%s"):format(groups, groups == 1 and "" or "s",
        #setup.members, #setup.members == 1 and "" or "s")
    if setup.blessings then
        text = text .. (", blessings for %d paladin%s"):format(#setup.blessings,
            #setup.blessings == 1 and "" or "s")
    end
    if setup.messages then
        text = text .. (", %d message%s"):format(#setup.messages, #setup.messages == 1 and "" or "s")
    end
    if setup.event and setup.event:find("%S") then text = setup.event .. ": " .. text end
    return text
end

--- A text as the chat sends it: on one line, without "|" (the chat's escape character, which
--- would get it refused), in pieces of at most Core.MAX_CHAT bytes, cut between words where it
--- can and never inside a letter. An empty list for a text with nothing in it.
function Core.chatLines(text)
    text = text:gsub("[\r\n]+", " "):gsub("|", "/"):match("^%s*(.-)%s*$")
    local pieces = {}
    while #text > Core.MAX_CHAT do
        -- The last space that leaves a piece short enough, else a hard cut.
        local cut = Core.MAX_CHAT
        local space = text:sub(1, Core.MAX_CHAT + 1):match(".*()%s")
        if space and space > 1 then cut = space - 1 end
        -- Not in the middle of a letter: a UTF-8 continuation byte is 128-191.
        while cut > 1 and (text:byte(cut + 1) or 0) >= 128 and (text:byte(cut + 1) or 0) < 192 do
            cut = cut - 1
        end
        pieces[#pieces + 1] = text:sub(1, cut):match("^(.-)%s*$")
        text = text:sub(cut + 1):match("^%s*(.-)$")
    end
    if text ~= "" then pieces[#pieces + 1] = text end
    return pieces
end

--- A message's title as its button shows it: at most `max` letters, "..." when cut.
function Core.shortTitle(title, max)
    local letters = {}
    for letter in title:gmatch("[\1-\127\194-\244][\128-\191]*") do letters[#letters + 1] = letter end
    if #letters <= max then return title end
    return table.concat(letters, "", 1, max - 3) .. "..."
end

--- Pairs the people in the raid (`roster`, each with a `name`) with the setup's players: same
--- name ignoring case, spaces and dashes; failing that, the same first word when that is unique
--- on both sides (a name shown with a realm, "Name-Realm", still matches "Name").
--- Returns member by roster position.
function Core.match(setup, roster)
    local matched, used = {}, {}
    local byKey = {}
    for _, member in ipairs(setup.members) do byKey[member.key] = member end
    for i, person in ipairs(roster) do
        local member = byKey[Core.key(person.name)]
        if member and not used[member] then
            matched[i], used[member] = member, true
        end
    end

    local members, people = {}, {}
    for _, member in ipairs(setup.members) do
        if not used[member] then
            local list = members[member.first] or {}
            list[#list + 1] = member
            members[member.first] = list
        end
    end
    for i, person in ipairs(roster) do
        if not matched[i] then
            local first = Core.firstWord(person.name)
            local list = people[first] or {}
            list[#list + 1] = i
            people[first] = list
        end
    end
    for first, list in pairs(people) do
        local candidates = members[first]
        if #list == 1 and candidates and #candidates == 1 then
            matched[list[1]] = candidates[1]
        end
    end
    return matched
end

--- Where everyone in the raid should be. The setup's players go to their group; people who aren't
--- in the setup stay where they are if there is room, otherwise fill the free places from the
--- last group back. Returns { desired = group by roster position, missing = setup players not in
--- the raid, extras = names of people not in the setup }.
function Core.plan(setup, roster, matched)
    local desired, room, extras = {}, {}, {}
    for g = 1, Core.MAX_GROUPS do room[g] = Core.GROUP_SIZE end
    local present = {}
    for i in ipairs(roster) do
        local member = matched[i]
        if member then
            desired[i] = member.group
            room[member.group] = room[member.group] - 1
            present[member] = true
        end
    end
    local waiting = {}
    for i, person in ipairs(roster) do
        if not matched[i] then
            extras[#extras + 1] = person.name
            if room[person.group] and room[person.group] > 0 then
                desired[i] = person.group
                room[person.group] = room[person.group] - 1
            else
                waiting[#waiting + 1] = i
            end
        end
    end
    for _, i in ipairs(waiting) do
        for g = Core.MAX_GROUPS, 1, -1 do
            if room[g] > 0 then
                desired[i] = g
                room[g] = room[g] - 1
                break
            end
        end
    end
    local missing = {}
    for _, member in ipairs(setup.members) do
        if not present[member] then missing[#missing + 1] = member.name end
    end
    return { desired = desired, missing = missing, extras = extras }
end

--- The moves that put everyone where `desired` says, given where they are now (`roster`, each
--- with a `group`): { op = "move", i = position, group = g } into a group with room, or
--- { op = "swap", i = position, j = position } with someone in a full group who doesn't belong
--- there. Worked out one after the other on a copy, as the game will apply them.
function Core.moves(roster, desired)
    local at, count = {}, {}
    for g = 1, Core.MAX_GROUPS do count[g] = 0 end
    for i, person in ipairs(roster) do
        at[i] = person.group
        count[person.group] = count[person.group] + 1
    end
    local moves = {}
    for i in ipairs(roster) do
        local target = desired[i]
        if target and at[i] ~= target then
            if count[target] < Core.GROUP_SIZE then
                moves[#moves + 1] = { op = "move", i = i, group = target }
                count[at[i]] = count[at[i]] - 1
                count[target] = count[target] + 1
                at[i] = target
            else
                -- Someone in the full group who should be elsewhere; best, where i is now.
                local other
                for j in ipairs(roster) do
                    if at[j] == target and desired[j] ~= target then
                        if desired[j] == at[i] then other = j break end
                        other = other or j
                    end
                end
                if other then
                    moves[#moves + 1] = { op = "swap", i = i, j = other }
                    at[i], at[other] = target, at[i]
                end
            end
        end
    end
    return moves
end

--- What to change about raid roles (assist, group roles, marks, master looter, leader) to match
--- the setup. `roster` entries say what each person has now (rank 2 leader, 1 assist, role, mark,
--- isMe); `me` what the one sorting may do (leader, assist), and `lootMaster` who is master looter
--- now (nil when it isn't master loot). Returns the actions, the leader change last (it takes away
--- the right to do the rest), and what couldn't be done. Main tanks and main assists aren't among
--- them: the game sets those only on a click (`Core.assignments`).
function Core.roleActions(roster, matched, me, lootMaster)
    local actions, skipped = {}, {}
    local canManage = me.leader or me.assist
    local newLeader
    for i, person in ipairs(roster) do
        local member = matched[i]
        if member then
            if member.assist and (person.rank or 0) < 1 then
                if me.leader then
                    actions[#actions + 1] = { op = "assist", i = i }
                else
                    skipped[#skipped + 1] = "assist for " .. person.name
                end
            end
            if member.role and person.role ~= member.role then
                if canManage then
                    actions[#actions + 1] = { op = "role", i = i, role = member.role }
                else
                    skipped[#skipped + 1] = "role for " .. person.name
                end
            end
            if member.mark and person.mark ~= member.mark then
                actions[#actions + 1] = { op = "mark", i = i, mark = member.mark }
            end
            if member.masterLooter and not (lootMaster and Core.key(lootMaster) == Core.key(person.name)) then
                if me.leader then
                    actions[#actions + 1] = { op = "masterLooter", i = i }
                else
                    skipped[#skipped + 1] = "master looter " .. person.name
                end
            end
            if member.leader and (person.rank or 0) < 2 then newLeader = i end
        end
    end
    if newLeader then
        if me.leader then
            actions[#actions + 1] = { op = "leader", i = newLeader }
        else
            skipped[#skipped + 1] = "leader " .. roster[newLeader].name
        end
    end
    return actions, skipped
end

--- A group role as a setup writes it ("tank" for "TANK").
function Core.roleName(role)
    for name, value in pairs(Core.ROLES) do
        if value == role then return name end
    end
    return tostring(role)
end

-- The game's names for main tank and main assist (GetPartyAssignment, /maintank, /mainassist).
local ASSIGNMENTS = { { flag = "mainTank", name = "MAINTANK" }, { flag = "mainAssist", name = "MAINASSIST" } }

--- The main tanks and main assists of the setup that are in the raid without it yet, in raid
--- order: { i = index in the roster, assignment = "MAINTANK" or "MAINASSIST" }.
function Core.assignments(roster, matched)
    local list = {}
    for i, person in ipairs(roster) do
        local member = matched[i]
        if member then
            for _, a in ipairs(ASSIGNMENTS) do
                if member[a.flag] and not person[a.flag] then
                    list[#list + 1] = { i = i, assignment = a.name }
                end
            end
        end
    end
    return list
end

--- The macro that sets `list` (from Core.assignments), a line each: `commands` are the game's slash
--- commands for them ({ MAINTANK = "/maintank", MAINASSIST = "/mainassist" }), and each line names
--- the player by their raid unit ("/maintank raid3"), which can't be mistaken. Nil for nothing.
function Core.assignmentMacro(roster, list, commands)
    local lines = {}
    for _, item in ipairs(list) do
        lines[#lines + 1] = ("%s %s"):format(commands[item.assignment], roster[item.i].unit)
    end
    if #lines == 0 then return nil end
    return table.concat(lines, "\n")
end
