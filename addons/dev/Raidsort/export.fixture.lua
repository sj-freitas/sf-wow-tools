-- Molten Core, Tue 20 Oct 2026, 20:00 (Guild Assistant)
{
  event = "Molten Core",
  startsAt = 1792519200, -- the event's start (Unix time)
  invitesAt = 1792518300, -- when invites start
  { "Dark Shivan", "Wwolf Test", "Tearyn" }, -- Group 1
  {},                                        -- Group 2
  { "Some \"Quoted\" Name" },                -- Group 3
  leader = "Dark Shivan",
  masterLooter = "Some \"Quoted\" Name",
  assists = { "Wwolf Test" },
  tanks = { "Wwolf Test" },
  healers = { "Tearyn" },
  dps = { "Dark Shivan", "Some \"Quoted\" Name" },
  mainTanks = { "Wwolf Test" },
  blessings = {
    ["Dark Shivan"] = { classes = { WARRIOR = "might", MAGE = "wisdom" }, players = { ["Tearyn"] = "salvation" } },
  },
  messages = {
    {
      title = "Totems",
      lines = {
        "[Totems] {square} Windfury Totem: Tearyn / Grace of Air Totem - raid: Dark Shivan",
      },
    },
    {
      title = "Ragnaros: Tanks",
      lines = {
        "[Ragnaros] Tank {skull}: Wwolf Test, On The Bench",
      },
      marks = {
        { name = "Ragnaros", mark = "skull" },
      },
    },
  },
}
