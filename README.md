# Res Utility

An [AxiDPS](https://github.com/darkharasho/axidps) plugin for players who carry a squad res skill.
It shows everyone in your squad who cast **Illusion of Life**, **Battle Standard** or **Spirit of
Nature**, how many downed squad mates each cast reached, and how many of them stayed up. You can
see whether your casts land and how you compare with the others carrying the same skill. Squad
mates don't need AxiDPS.

## What it shows

One window, **Res Utility**, grouped by skill under its icon, one row per squad mate who cast it:

| Column | Meaning |
| --- | --- |
| **Cast** | How many times they cast it. |
| **Hit** | Downed squad mates the casts reached. |
| **Saved** | Of those, how many stayed up (see below). |
| **Saved/cast** | Saved divided by Cast. Rows are sorted by it. |

Your own row reads **You** and is highlighted. During a fight only your own row shows; everyone
else's rows and casts appear when the fight ends. Res skills have long recharges, so a live list
of who cast when would amount to their cooldowns, which the [AxiDPS
tenets](https://github.com/darkharasho/axidps/blob/main/docs/tenets.md) keep out of a fight. Click a row to list its casts: when each one went
out, who it hit and who it saved. Click again to fold it. Players who cast none of the three
aren't listed.

### Settings

In the plugin's cog in the hub:
- **Show:** **Fight** (the current or last fight) or **Session** (since AxiDPS started, or since
  you last reset). In Session view, **Reset** under the table clears the totals after you confirm.

The window keeps counting while it is closed, so Session totals are there when you open it.

## How a hit and a save are decided

The combat feed has no positions, so a cast is matched to the squad mates it helped by timing:

- **Illusion of Life:** a hit is its buff landing on a downed squad mate, credited to whoever the
  buff came from. Saved means they are still up 1 s after the buff ends.
- **Battle Standard** and **Spirit of Nature** (its Nature's Renewal, credited to the ranger): a
  hit is a downed squad mate standing up within 2.5 s of the cast starting. Saved means they stay
  up for 5 s.

Each stand-up counts for at most one cast. Illusion of Life's buff wins when it explains the
stand-up; otherwise the most recent res cast in the window gets it. Each squad mate counts once
per cast.

### Limitations

- **Timing, not distance.** A manual revive, or a squad mate rallying off a kill, inside a Battle
  Standard or Spirit of Nature window is credited to that cast. The windows are kept short to limit
  this.
- **Downed only.** No skill raises from full dead, so a squad mate getting up from dead (revived by
  hand, or at a waypoint) is never credited.
- **What AxiDPS sees.** Casts and stand-ups come from the game's combat events around you. Squad
  mates out of your range aren't seen, and if AxiDPS falls behind for a moment the events it
  skipped aren't counted.

## Why it needs `combat`, `squad` and `fight`

- `combat` (shown as "Reads combat events involving your squad (hits, heals, boons, casts)"): the
  casts, buffs and downed/up changes it counts. It never includes positions.
- `squad` (basic): who is in your squad, their names, and who is downed right now, so a window
  opened mid-fight knows who is down.
- `fight` (basic): when the current or last fight started and ended, so **Fight** view is right
  even if the window was closed during it.

Nothing goes over the network. The plugin stores nothing but its settings.

## License

MIT. The skill icons in `icons/` are ArenaNet's, from the Guild Wars 2 render service; Guild Wars 2 and its
assets are © ArenaNet.
