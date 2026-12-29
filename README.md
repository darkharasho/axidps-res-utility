# Res Utility

An [AxiDPS](https://github.com/darkharasho/axidps) plugin for players who carry a squad res skill.
It shows everyone in your squad who cast **Illusion of Life**, **Battle Standard** or **Spirit of
Nature**, how many downed squad mates each cast reached, and how many of them stayed up. You can
see whether your casts land and how you compare with the others carrying the same skill. It also
shows who healed downed squad mates and who revived them by hand. Squad mates don't need AxiDPS.

## What it shows

One window, **Res Utility**, grouped by skill under its icon, one row per squad mate who cast it:

| Column | Meaning |
| --- | --- |
| **Cast** | How many times they cast it. |
| **Hit** | Downed squad mates the casts reached. |
| **Saved** | Of those, how many stayed up (see below). |
| **Saved/cast** | Saved divided by Cast. Rows are sorted by it. |

Your own row reads **You** and is highlighted. During a fight only your own row shows; everyone
else's rows and casts appear when the fight ends, or once your squad has been out of the fighting
for about 15 seconds. Res skills have long recharges, so a live list
of who cast when would amount to their cooldowns, which the [AxiDPS
tenets](https://github.com/darkharasho/axidps/blob/main/docs/tenets.md) keep out of a fight. Click a row to list its casts: when each one went
out, who it hit and who it saved. Click again to fold it. Players who cast none of the three
aren't listed.

Under the res skills, two more sections:

- **Downed healing:** healing and barrier each player put on downed squad mates, largest first.
  It shows live, fight or not. Only players whose heals all reach you are counted: you, and squad
  mates sharing their heals over the AxiDPS relay (AxiDPS 1.7.9 or later on your side). Anyone else
  already in the window shows **—** (their heals don't reach you, so a number would only be what
  they gave you).
- **Hand res:** how many times each player revived a downed or dead squad mate by hand. Like the
  res skills, only your own row shows during a fight; everyone else's appears when it ends.

In **Fight** view, Downed healing and Hand res keep counting after the fight ends, until the next
one starts, since squads pick up their dead once the fighting stops.

Pick an older fight in the **Fights** window and Fight view shows that fight's numbers, a few
seconds later. The last several fights' numbers are saved, so they survive a plugin update. Fights
the plugin wasn't running for have none. **Reset** clears the Session totals, not the saved fights.

A list longer than **Rows before scroll** scrolls with the mouse wheel. If your own row is further
down, it also shows under the list with your place.

### Settings

On the window's own page in the hub (AxiDPS 1.7.19 or later):
- **Rows before scroll:** how many players each list shows, as in the built-in windows. Auto follows
  their **Players per table**.
- **Compact rows**, **Width** and **Height**, also as in the built-in windows.

In the plugin's cog in the hub:
- **Show:** **Fight** (the current or last fight, or the one picked in the Fights window) or **Session** (since AxiDPS started, or since
  you last reset). In Session view, **Reset** under the table clears the totals after you confirm.

The window keeps counting while it is closed, so Session totals are there when you open it.

## How a hit and a save are decided

The combat feed has no positions, so a cast is matched to the squad mates it helped by timing:

- **Illusion of Life:** a hit is its buff landing on a downed squad mate, credited to whoever the
  buff came from. Saved means they are still up 1 s after the buff ends.
- **Battle Standard** and **Spirit of Nature** (its Nature's Renewal, credited to the ranger): a
  hit is a downed squad mate standing up within 2.5 s of the cast starting. Saved means they stay
  up for 5 s.

A **hand res** counts when a downed or dead squad mate stands up while someone is reviving them
(the game's Resurrect, which names who is being revived). Two players reviving the same squad
mate both get one. Stopping to cast anything else ends the attempt, and so does 3 s without a
Resurrect pulse. Someone who walks off a revive without casting can still get one if the squad
mate stands up within those 3 s.

Each stand-up counts for at most one res skill cast. Illusion of Life's buff wins when it explains the
stand-up; otherwise the most recent res cast in the window gets it. Each squad mate counts once
per cast.

### Limitations

- **Timing, not distance.** A manual revive, or a squad mate rallying off a kill, inside a Battle
  Standard or Spirit of Nature window is credited to that cast. The windows are kept short to limit
  this.
- **Downed only, for res skills.** No skill raises from full dead, so a squad mate getting up from
  dead is never credited to a res skill. Revived by hand, it counts under **Hand res**.
- **What AxiDPS sees.** Casts and stand-ups come from the game's combat events around you. Squad
  mates out of your range aren't seen, and if AxiDPS falls behind for a moment the events it
  skipped aren't counted.

## Why it needs `combat`, `squad` and `fight`

- `combat` (shown as "Reads combat events involving your squad (hits, heals, boons, casts)"): the
  casts, buffs, heals and downed/up changes it counts. It never includes positions.
- `squad` (basic): who is in your squad, their names, and who is downed right now, so a window
  opened mid-fight knows who is down.
- `fight` (basic): when the current or last fight started and ended, so **Fight** view is right
  even if the window was closed during it, and which players' heals are complete.

Nothing goes over the network. The plugin stores only its settings and the last
several fights' numbers (names, casts, downed healing and hand res), on your PC.

## License

MIT. The skill icons in `icons/` are ArenaNet's, from the Guild Wars 2 render service; Guild Wars 2 and its
assets are © ArenaNet.
