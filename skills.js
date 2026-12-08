// Res Utility: the res skills it tracks. One entry per skill; a new res skill is one more entry.
// Loaded in a page it sets `resSkills`; under node it is the export.
//
//   cast      skill ids whose `cast` event counts as a cast (ids from api.guildwars2.com; the second
//             id of a pair is the WvW split)
//   buffName  when set, a hit is this buff landing on a downed squad mate, matched by the batch's
//             skill name (so the buff id needn't be known); otherwise a hit is a downed squad mate
//             going `up` soon after the cast
//   hitMs     how long after the cast starts a hit may come (the cast event is the cast's start)
//   saveMs    how long a hit ally must then stay up to count as saved
//   graceMs   buff skills: how long after the buff ends the ally must still be up
//   icon      the skill icon shown beside its heading, bundled from the GW2 render service
(function (root) {
  "use strict";

  const RES_SKILLS = [
    {key: "iol", name: "Illusion of Life", prof: "Mesmer", cast: [10244, 25541],
      icon: "icons/iol.png", buffName: "Illusion of Life", hitMs: 1500, saveMs: 5000, graceMs: 1000},
    {key: "banner", name: "Battle Standard", prof: "Warrior", cast: [14419, 14569], icon: "icons/banner.png",
      hitMs: 2500, saveMs: 5000},
    // Nature's Renewal: the spirit's revive, cast by the spirit (credited to its ranger).
    {key: "spirit", name: "Spirit of Nature", prof: "Ranger", cast: [12601], icon: "icons/spirit.png",
      hitMs: 2500, saveMs: 5000},
  ];

  if (typeof module === "object" && module.exports) module.exports = RES_SKILLS;
  else root.resSkills = RES_SKILLS;
})(this);
