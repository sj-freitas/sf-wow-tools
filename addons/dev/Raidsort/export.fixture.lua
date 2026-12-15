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
  blessings = {
    ["Dark Shivan"] = { classes = { WARRIOR = "might", MAGE = "wisdom" }, players = { ["Tearyn"] = "salvation" } },
  },
  messages = {
    {
      title = "Buffs",
      lines = {
        "Buffs: {moon} Tearyn buffs Fortitude, Spirit and Shadow Protection (groups 1-3) {diamond} Dark Shivan runs Devotion Aura (group 1)",
      },
    },
    {
      title = "Ragnaros: Tanks",
      lines = {
        "Ragnaros: Wwolf Test, On The Bench tanks {skull}",
      },
    },
  },
}
