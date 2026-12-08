// Res Utility: who cast res skills, how many downed squad mates each cast reached (Hit) and how
// many of those stayed up (Saved), counted from the combat feed (pure, tested with node).
// Loaded in a page it sets `resTally`; under node it is the export.
//
// The feed has no positions, so a hit is matched to a cast by time alone: a downed squad mate who
// stands up within the skill's hit window after a cast is credited to the most recent such cast.
// Only `down` -> `up` counts; no skill raises from full dead.
(function (root) {
  "use strict";

  const DEFAULT_SKILLS = typeof module === "object" && module.exports ? require("./skills.js") : root.resSkills;

  // `local` arguments are the page's own clock (Date.now()); combat times are core's (`t`).
  function create(skills = DEFAULT_SKILLS) {
    const skillOf = new Map();          // cast id -> skill entry
    for (const s of skills) for (const id of s.cast) skillOf.set(id, s);
    const maxHit = Math.max(0, ...skills.map(s => s.hitMs));

    let casts = [];                     // {skill, account, t, hits: Map(ally account -> hit)}, oldest first
    let hits = [];                      // every hit: {ally, cast, t, until, saved: null|true|false}
    const downSince = new Map();        // squad account -> t they went down
    const members = new Map();          // account -> {name, me} from the squad feed
    const agentNames = new Map();       // account -> name from combat agents
    let meAccount = null;
    let lastT = 0, localAt = 0, seen = false, sessionStart = null, fightStart = null;

    const coreNow = local => lastT + Math.max(0, local - localAt);

    // The squad account an agent counts for: itself, or the squad master of a pet, minion or clone.
    function accountOf(agents, id, petsToo) {
      const a = agents && agents[id];
      if (!a) return null;
      if (a.kind === "squad" && a.account) return a.account;
      if (petsToo && a.master != null) {
        const m = agents[a.master];
        if (m && m.kind === "squad" && m.account) return m.account;
      }
      return null;
    }

    function learn(agents) {
      for (const id in agents || {}) {
        const a = agents[id];
        if (!a || a.kind !== "squad" || !a.account) continue;
        if (a.name) agentNames.set(a.account, a.name);
        if (a.me) meAccount = a.account;
      }
    }

    function addHit(c, ally, t, until) {
      const h = {ally, cast: c, t, until, saved: null};
      c.hits.set(ally, h);
      hits.push(h);
      return h;
    }

    // A squad mate went down or died: any of their hits still waiting fails.
    function fell(ally, t) {
      for (const h of hits) if (h.ally === ally && h.saved === null && h.t <= t) h.saved = false;
    }
    // Time passed `t`: hits whose ally stayed up long enough are saved.
    function settle(t) {
      for (const h of hits) if (h.saved === null && h.until <= t) h.saved = true;
    }

    function standUp(ally, t) {
      const since = downSince.get(ally);
      downSince.delete(ally);
      if (since == null) return;
      let best = null;
      for (let i = casts.length - 1; i >= 0; i--) {
        const c = casts[i];
        if (t - c.t > maxHit) break;
        if (c.skill.buffName || c.t > t || c.t < since || t - c.t > c.skill.hitMs || c.hits.has(ally)) continue;
        best = c;
        break;
      }
      if (best) addHit(best, ally, t, t + best.skill.saveMs);
    }

    function event(e, agents) {
      if (e.type === "cast") {
        const s = skillOf.get(e.skill);
        const account = s && accountOf(agents, e.src, true);
        if (account) casts.push({skill: s, account, t: e.t, hits: new Map()});
      } else if (e.type === "state") {
        const ally = accountOf(agents, e.src, false);
        if (!ally) return;
        if (e.state === "down") { fell(ally, e.t); downSince.set(ally, e.t); }
        else if (e.state === "dead") { fell(ally, e.t); downSince.delete(ally); }
        else if (e.state === "up") standUp(ally, e.t);
      }
    }

    function push(batch, local) {
      if (!batch || !Array.isArray(batch.events)) return;
      learn(batch.agents);
      const events = batch.events.filter(e => e && typeof e.t === "number").sort((a, b) => a.t - b.t);
      for (const e of events) {
        if (sessionStart == null) sessionStart = e.t;
        settle(e.t);
        event(e, batch.agents || {});
        if (e.t > lastT || !seen) { lastT = e.t; seen = true; }
      }
      if (events.length) localAt = local;
    }

    function squad(feed, local) {
      if (!feed || !Array.isArray(feed.members)) return;
      const now = coreNow(local);
      members.clear();
      for (const m of feed.members) {
        if (!m || !m.account) continue;
        members.set(m.account, {name: m.name, me: !!m.me});
        if (m.me) meAccount = m.account;
        if (m.state === "down") { if (!downSince.has(m.account)) downSince.set(m.account, now); }
        else downSince.delete(m.account);
      }
    }

    function fight(feed, local) {}

    function reset() {
      casts = []; hits = []; sessionStart = null;
    }

    const nameOf = account => (members.get(account) || {}).name || agentNames.get(account) || account;

    function view(local, mode) {
      const now = coreNow(local);
      const start = mode === "fight" ? fightStart : sessionStart;
      const groups = [];
      if (start == null) return {groups};
      const savedNow = h => h.saved === true || (h.saved === null && h.until <= now);
      for (const s of skills) {
        const rows = new Map();
        for (const c of casts) {
          if (c.skill !== s || c.t < start) continue;
          let r = rows.get(c.account);
          if (!r) {
            r = {account: c.account, name: nameOf(c.account), me: c.account === meAccount, cast: 0, hit: 0, saved: 0, perCast: "", casts: []};
            rows.set(c.account, r);
          }
          const hit = [...c.hits.values()], saved = hit.filter(savedNow);
          r.cast++; r.hit += hit.length; r.saved += saved.length;
          r.casts.push({at_ms: c.t - start, hit: hit.map(h => nameOf(h.ally)), saved: saved.map(h => nameOf(h.ally))});
        }
        if (!rows.size) continue;
        const list = [...rows.values()];
        for (const r of list) r.perCast = (r.saved / r.cast).toFixed(1);
        list.sort((a, b) => b.saved / b.cast - a.saved / a.cast || b.saved - a.saved || a.name.localeCompare(b.name));
        groups.push({key: s.key, name: s.name, rows: list});
      }
      return {groups};
    }

    return {push, squad, fight, reset, view};
  }

  const api = {create};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.resTally = api;
})(this);
