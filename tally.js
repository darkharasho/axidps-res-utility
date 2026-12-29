// Res Utility: who cast res skills, how many downed squad mates each cast reached (Hit) and how
// many of those stayed up (Saved), counted from the combat feed (pure, tested with node).
// Loaded in a page it sets `resTally`; under node it is the export.
//
// The feed has no positions, so a hit is matched to a cast by time alone: a downed squad mate who
// stands up within the skill's hit window after a cast is credited to the most recent such cast.
// Only `down` -> `up` counts; no skill raises from full dead.
(function (root) {
  "use strict";

  // A buff landing this soon after a stand-up explains it, and takes it from a timing-only cast.
  const MOVE_MS = 250;

  // A fight feed placing the fight's start this much later than the one known is a new fight (the
  // window was closed across a fight's end and the next one's start).
  const NEW_FIGHT_MS = 5000;

  // A squad feed's state for a squad mate is ignored this soon after a combat `state` event for
  // them: the two come from different files, and a snapshot written just before a down can arrive
  // after it.
  const STATE_TRUST_MS = 3000;
  // A fight feed placing the running fight's start this much earlier than known corrects it.
  const EARLIER_MS = 1000;
  // Other players' rows show once the squad has been out of the fighting this long (or the fight has
  // ended): a shorter lull would only flash them in and out.
  const CALM_MS = 10000;

  // Hand res: Resurrect, cast in pulses of about 0.75 s while the player holds the revive. An
  // attempt stays open this long after its latest pulse, or until its caster casts anything else.
  const RESURRECT = 1066;
  const HAND_MS = 3000;

  const DEFAULT_SKILLS = typeof module === "object" && module.exports ? require("./skills.js") : root.resSkills;

  // `local` arguments are the page's own clock (Date.now()); combat times are core's (`t`).
  function create(skills = DEFAULT_SKILLS) {
    const skillOf = new Map();          // cast id -> skill entry
    for (const s of skills) for (const id of s.cast) skillOf.set(id, s);
    const buffSkillOf = new Map();      // buff name -> skill entry
    for (const s of skills) if (s.buffName) buffSkillOf.set(s.buffName, s);
    const maxHit = Math.max(0, ...skills.map(s => s.hitMs));

    let casts = [];                     // {skill, account, t, hits: Map(ally account -> hit)}, oldest first
    let pending = [];                   // hits not yet saved or failed: {ally, cast, t, until, saved: null}
    const downSince = new Map();        // squad account -> t they went down (-Infinity: before anything seen)
    const stateAt = new Map();          // squad account -> t of their last combat `state` event
    const lastUp = new Map();           // squad account -> {t, since, hit} of their last stand-up
    const iolOn = new Map();            // squad account -> their latest buff-skill hit
    const members = new Map();          // account -> {name, me} from the squad feed
    const agentNames = new Map();       // account -> name from combat agents
    let meAccount = null;
    let lastT = 0, localAt = 0, seen = false, sessionStart = null;
    // The fight Fight view shows, in core time: from fightStart to fightEnd (null: still going).
    // Placed from page-clock times; before the first combat batch there is no core time to place
    // them in, so they wait in pendingStart/pendingEnd.
    let fightStart = null, fightEnd = null, pendingStart = null, pendingEnd = null;
    let lastSeq = 0;
    // Whether that fight is still being recorded. The fight feed says so, 3 s late; until it has
    // caught up with a fight the squad feed saw start (at startedAt), it is taken as running.
    let recording = false, startedAt = null;
    // The squad feed's fight flag (null: not seen yet) and when it last changed. It is live, but
    // means trading blows right now: in WvW it goes off in every lull of a fight still recording.
    // So it can start a fight, never end one.
    let squadLive = null, squadAt = -Infinity;
    // The older fight picked in the Fights window, on the page clock: {id, start, end, next}
    // (next: when the saved fight after it started, or null), start null if it isn't listed.
    let past = null;
    let lastSquadStrike = null;         // t of the last strike between the squad and someone outside it
    // Downed healing: heals that landed on a squad mate while they were down, by healer account.
    // Only healers whose heals all reach us count: you, squad mates sharing over the relay, and
    // anyone the live feed marks heal_full. Anyone else's would be just what they gave you.
    // Every sharer relays the heals it gives and receives, so a heal can arrive once locally and
    // once per sharer it involves: only the healer's own copy counts (your game's for you).
    let downHeals = [];                 // {account, t, value}, oldest first
    const sharers = new Set();          // accounts seen relaying their own heals
    const healFull = new Set();         // accounts the live feed marks heal_full
    // Hand res: open attempts by caster account, and the credited revives.
    const attempts = new Map();         // caster account -> {target: ally account or null, t}
    let handRes = [];                   // {account, t}, oldest first
    const outSince = new Map();         // squad account -> t they went down or died

    const coreNow = local => lastT + Math.max(0, local - localAt);
    const toCore = local => lastT + (local - localAt);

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
      pending.push(h);
      return h;
    }

    // A squad mate went down or died: any of their hits still waiting fails.
    function fell(ally, t) {
      let any = false;
      for (const h of pending) if (h.ally === ally && h.t <= t) { h.saved = false; any = true; }
      if (any) pending = pending.filter(h => h.saved === null);
    }
    // Time passed `t`: hits whose ally stayed up long enough are saved.
    function settle(t) {
      let any = false;
      for (const h of pending) if (h.until <= t) { h.saved = true; any = true; }
      if (any) pending = pending.filter(h => h.saved === null);
    }

    // The most recent cast `ok` accepts within its skill's hit window before `t`, not yet holding `ally`.
    function latestCast(ally, t, since, ok) {
      for (let i = casts.length - 1; i >= 0; i--) {
        const c = casts[i];
        if (t - c.t > maxHit) break;
        if (c.t > t || c.t < since || t - c.t > c.skill.hitMs || c.hits.has(ally) || !ok(c)) continue;
        return c;
      }
      return null;
    }

    // A squad mate who was down or dead stood up: whoever was reviving them by hand gets one.
    // Attempts naming them all count; with no target known, the latest open one does.
    function handUp(ally, t) {
      const since = outSince.get(ally);
      outSince.delete(ally);
      if (since == null) return;
      const open = [...attempts].filter(([, a]) => t - a.t <= HAND_MS && a.t >= since && a.t <= t);
      let credit = open.filter(([, a]) => a.target === ally);
      if (!credit.length) {
        const blind = open.filter(([, a]) => a.target == null).sort((x, y) => y[1].t - x[1].t);
        credit = blind.slice(0, 1);
      }
      for (const [account] of credit) { handRes.push({account, t}); attempts.delete(account); }
    }

    function standUp(ally, t) {
      const since = downSince.get(ally);
      downSince.delete(ally);
      if (since == null) return;
      lastUp.set(ally, {t, since});
      // Already explained by an Illusion of Life on them.
      const iol = iolOn.get(ally);
      if (iol && iol.saved === null && iol.t <= t && t <= iol.until) return;
      const c = latestCast(ally, t, since, c => !c.skill.buffName);
      if (c) lastUp.get(ally).hit = addHit(c, ally, t, t + c.skill.saveMs);
    }

    // A buff skill's buff landed on a squad mate who is down (or stood up just now).
    function buffed(e, s, ally, srcAccount) {
      let since = downSince.get(ally);
      const up = lastUp.get(ally);
      if (since == null && up && e.t - up.t <= MOVE_MS) since = up.since;
      if (since == null) return;
      // The first buff on this down wins; a second caster's buff on the same down earns nothing.
      const prev = iolOn.get(ally);
      if (prev && prev.saved === null && prev.t >= since && prev.cast.hits.get(ally) === prev) return;
      const mine = c => c.skill === s;
      const c = (srcAccount && latestCast(ally, e.t, since, c => mine(c) && c.account === srcAccount))
        || latestCast(ally, e.t, since, mine);
      if (!c) return;
      // A stand-up just credited to a timing-only skill is this buff's: move it.
      if (since !== downSince.get(ally) && up.hit && up.hit.saved === null) {
        up.hit.cast.hits.delete(ally);
        pending = pending.filter(h => h !== up.hit);
        up.hit = null;
      }
      const dur = typeof e.duration === "number" ? e.duration : s.saveMs;
      iolOn.set(ally, addHit(c, ally, e.t, e.t + dur + (s.graceMs || 0)));
    }

    function buffEnded(e, s, ally) {
      const h = iolOn.get(ally);
      if (h && h.cast.skill === s && h.saved === null && h.t <= e.t) h.until = e.t + (s.graceMs || 0);
    }

    function event(e, agents, names) {
      if (e.type === "buff" || e.type === "buff_end") {
        const s = buffSkillOf.get(names[e.skill]);
        const ally = s && accountOf(agents, e.dst, false);
        if (!ally) return;
        if (e.type === "buff") buffed(e, s, ally, accountOf(agents, e.src, true));
        else buffEnded(e, s, ally);
      } else if (e.type === "cast") {
        const caster = accountOf(agents, e.src, false);
        if (caster) {
          if (e.skill === RESURRECT) attempts.set(caster, {target: accountOf(agents, e.dst, false), t: e.t});
          else attempts.delete(caster);
        }
        const s = skillOf.get(e.skill);
        const account = s && accountOf(agents, e.src, true);
        if (account) casts.push({skill: s, account, t: e.t, hits: new Map()});
      } else if (e.type === "heal") {
        const healer = accountOf(agents, e.src, true);
        const ally = accountOf(agents, e.dst, false);
        if (!healer || !ally || !(typeof e.value === "number" && e.value > 0)) return;
        let downed;
        if (e.relayed) {
          // The healer's own copy: sent by them, or by the owner of the pet that healed. Its
          // `downed` is how they saw the target; the copy itself can land here late.
          const src = agents[e.src];
          if (e.sender == null || !(e.sender === e.src || (src && src.master === e.sender))) return;
          sharers.add(healer);
          downed = typeof e.downed === "boolean" ? e.downed : downSince.has(ally);
        } else {
          if (healer !== meAccount) return;
          downed = downSince.has(ally);
        }
        if (downed) downHeals.push({account: healer, t: e.t, value: e.value});
      } else if (e.type === "strike") {
        const a = accountOf(agents, e.src, true), b = accountOf(agents, e.dst, true);
        if ((a == null) !== (b == null)) lastSquadStrike = e.t;
      } else if (e.type === "state") {
        const ally = accountOf(agents, e.src, false);
        if (!ally) return;
        stateAt.set(ally, e.t);
        if (e.state === "down") { fell(ally, e.t); downSince.set(ally, e.t); if (!outSince.has(ally)) outSince.set(ally, e.t); }
        else if (e.state === "dead") { fell(ally, e.t); downSince.delete(ally); if (!outSince.has(ally)) outSince.set(ally, e.t); }
        else if (e.state === "up") { handUp(ally, e.t); standUp(ally, e.t); }
      }
    }

    function push(batch, local) {
      if (!batch || !Array.isArray(batch.events)) return;
      // Core restarted (its event numbers start again at 1): everything known is stale.
      const first = batch.events.find(e => e && typeof e.seq === "number");
      if (first && first.seq <= lastSeq) restart();
      for (const e of batch.events) if (e && typeof e.seq === "number" && e.seq > lastSeq) lastSeq = e.seq;
      learn(batch.agents);
      const events = batch.events.filter(e => e && typeof e.t === "number").sort((a, b) => a.t - b.t);
      for (const e of events) {
        if (sessionStart == null) sessionStart = e.t;
        settle(e.t);
        event(e, batch.agents || {}, batch.skills || {});
        if (e.t > lastT || !seen) { lastT = e.t; seen = true; }
      }
      if (events.length) localAt = local;
      if (seen && pendingStart != null) {
        fightStart = toCore(pendingStart);
        fightEnd = pendingEnd == null ? null : toCore(pendingEnd);
        pendingStart = pendingEnd = null;
      }
    }

    function squad(feed, local) {
      if (!feed || !Array.isArray(feed.members)) return;
      const now = coreNow(local);
      members.clear();
      for (const m of feed.members) {
        if (!m || !m.account) continue;
        members.set(m.account, {name: m.name, me: !!m.me});
        if (m.me) meAccount = m.account;
        const at = stateAt.get(m.account);
        if (seen && at != null && now - at < STATE_TRUST_MS) continue;
        // Down since some time before now: casts still on their way to us may predate it.
        if (m.state === "down") { if (!downSince.has(m.account)) downSince.set(m.account, -Infinity); }
        else downSince.delete(m.account);
        if (m.state === "down" || m.state === "dead") { if (!outSince.has(m.account)) outSince.set(m.account, -Infinity); }
        else outSince.delete(m.account);
      }
      if (feed.fight) squadFight(!!feed.fight.active, local);
    }

    // Fight view's fight, from page-clock times (endLocal null: still going).
    function place(startLocal, endLocal) {
      if (!seen) { pendingStart = startLocal; pendingEnd = endLocal; return; }
      fightStart = toCore(startLocal);
      fightEnd = endLocal == null ? null : toCore(endLocal);
    }
    function endNow(local) {
      if (!seen) { if (pendingStart != null) pendingEnd = local; return; }
      if (fightStart != null && fightEnd == null) fightEnd = toCore(local);
    }
    // The known fight's start on the page clock, or null.
    function knownStartLocal() {
      if (!seen) return pendingStart;
      return fightStart == null ? null : localAt + (fightStart - lastT);
    }
    // Whether a fight starting at startLocal is a different one from the fight known.
    function differs(startLocal) {
      const known = knownStartLocal();
      return known == null || Math.abs(startLocal - known) > NEW_FIGHT_MS;
    }

    // The squad feed's fight flag, seen live while the window is open.
    function squadFight(active, local) {
      if (active === squadLive) return;
      squadLive = active;
      squadAt = local;
      if (active && !recording) { place(local, null); recording = true; startedAt = local; }
    }

    // Page-clock span of a fight in the feed's saved list, or null.
    const spanOf = f => f && typeof f.end === "number" && typeof f.duration_ms === "number"
      ? {start: f.end - f.duration_ms, end: f.end} : null;

    function pick(feed) {
      if (feed.past == null) { past = null; return; }
      const list = Array.isArray(feed.fights) ? feed.fights : [];
      const span = spanOf(list.find(f => f && f.id === feed.past));
      if (!span) { if (!past || past.id !== feed.past) past = {id: feed.past, start: null}; return; }
      const later = list.map(spanOf).filter(f => f && f.start >= span.end).map(f => f.start);
      past = {id: feed.past, start: span.start, end: span.end, next: later.length ? Math.min(...later) : null};
    }

    // The fight feed. It reaches only an open window, and comes first when one opens, so it places
    // a fight the window missed: a running one from its length so far, an ended one from the
    // saved fights list. While the player looks back at an older fight (`past`), its `fight` is
    // that fight's, so it doesn't place the live one.
    function fight(feed, local) {
      if (!feed || typeof feed !== "object") return;
      pick(feed);
      if (Array.isArray(feed.players) && feed.past == null)
        for (const p of feed.players) if (p && p.account && p.heal_full) healFull.add(p.account);
      // It arrives late, so its times count from when it was written.
      const written = typeof feed.t === "number" ? Math.min(feed.t, local) : local;
      const live = feed.live || feed.state;
      if (live === "fight") {
        const was = recording;
        recording = true; startedAt = null;
        if (feed.past != null) return;
        const ms = feed.fight && typeof feed.fight.duration_ms === "number" ? Math.max(0, feed.fight.duration_ms) : 0;
        const startLocal = written - ms;
        const known = knownStartLocal();
        // A later start is a new fight; a clearly earlier one is this fight placed better than
        // the squad feed's "it started now".
        if (!was || known == null || startLocal > known + NEW_FIGHT_MS || startLocal < known - EARLIER_MS) place(startLocal, null);
        return;
      }
      // Written before the squad feed saw this fight start: about the one before it.
      if (recording && startedAt != null && written < startedAt) return;
      const span = live === "last" && feed.live_fight != null && Array.isArray(feed.fights)
        && spanOf(feed.fights.find(f => f && f.id === feed.live_fight));
      if (span) {
        if (differs(span.start) || (seen ? fightEnd == null : pendingEnd == null)) place(span.start, span.end);
      } else if (recording) {
        endNow(written);
      } else if (live === "last" && feed.past == null && seen && lastSquadStrike != null && feed.fight
          && typeof feed.fight.duration_ms === "number") {
        // An ended fight missed while closed and not in the saved list: it ended when the squad
        // stopped trading blows.
        const start = lastSquadStrike - feed.fight.duration_ms;
        if (fightStart == null || fightEnd == null || Math.abs(start - fightStart) > NEW_FIGHT_MS) {
          fightStart = start; fightEnd = lastSquadStrike;
        }
      }
      recording = false; startedAt = null;
    }

    function reset() {
      casts = []; pending = []; sessionStart = null; downHeals = []; handRes = [];
    }

    function restart() {
      reset();
      downSince.clear(); stateAt.clear(); lastUp.clear(); iolOn.clear(); sharers.clear(); healFull.clear(); attempts.clear(); outSince.clear();
      fightStart = fightEnd = pendingStart = pendingEnd = null;
      recording = false; startedAt = null; lastSeq = 0; lastT = 0; seen = false; lastSquadStrike = null;
      squadLive = null; squadAt = -Infinity;
    }

    const nameOf = account => (members.get(account) || {}).name || agentNames.get(account) || account;

    function view(local, mode) {
      const now = coreNow(local);
      let start = sessionStart, end = null, until = null;   // until: where the revives after a fight stop counting
      const looking = mode === "fight" && past != null;
      if (looking) {
        start = seen && past.start != null ? toCore(past.start) : null;
        // From before AxiDPS started, or before Reset: nothing was kept.
        if (start != null && (sessionStart == null || toCore(past.end) < sessionStart)) start = null;
        if (start != null) {
          end = toCore(past.end);
          const next = [past.next == null ? null : toCore(past.next), fightStart].filter(t => t != null && t >= end);
          until = next.length ? Math.min(...next) : null;
        }
      } else if (mode === "fight") { start = fightStart; end = fightEnd; }
      const groups = [];
      if (start == null) return {groups, downed: [], hand: [], past: looking, missing: looking};
      // Downed healing and hand res run on past the fight's end until the next fight: squads pick
      // up their dead once the fighting stops.
      const inView = t => t >= start && (until == null || t < until);
      const savedNow = h => h.saved === true || (h.saved === null && h.until <= now);
      for (const s of skills) {
        const rows = new Map();
        for (const c of casts) {
          if (c.skill !== s || c.t < start || (end != null && c.t > end)) continue;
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
        groups.push({key: s.key, name: s.name, icon: s.icon || "", rows: list});
      }
      const counts = new Map();
      for (const h of handRes) if (inView(h.t)) counts.set(h.account, (counts.get(h.account) || 0) + 1);
      const hand = [...counts].map(([account, count]) => ({account, name: nameOf(account), me: account === meAccount, count}))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
      return {groups, downed: downedRows(inView, groups, hand), hand, past: looking, missing: false};
    }

    const knownHealer = account => account === meAccount || sharers.has(account) || healFull.has(account);

    // Downed healing rows: known healers with some, largest first; then, as unknown (null),
    // players already in the window (res casters, hand res) whose heals don't all reach us.
    function downedRows(inView, groups, hand) {
      const sum = new Map();
      for (const h of downHeals) if (inView(h.t) && knownHealer(h.account)) sum.set(h.account, (sum.get(h.account) || 0) + h.value);
      const row = (account, healing) => ({account, name: nameOf(account), me: account === meAccount, healing});
      const known = [...sum].map(([a, v]) => row(a, v))
        .sort((a, b) => b.healing - a.healing || a.name.localeCompare(b.name));
      const present = new Set([...groups.flatMap(g => g.rows.map(r => r.account)), ...hand.map(r => r.account)]);
      const unknown = [...present].filter(a => !knownHealer(a)).map(a => row(a, null))
        .sort((a, b) => a.name.localeCompare(b.name));
      return known.concat(unknown);
    }

    // Whether a fight is going on. Other players' rows wait until it ends (AxiDPS tenets: no one
    // else's cooldowns during a fight, and a cast list would give them away) or goes quiet.
    const fighting = local => squadLive === null ? recording
      : squadLive || (recording && local - squadAt < CALM_MS);

    return {push, squad, fight, reset, view, fighting};
  }

  const api = {create};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.resTally = api;
})(this);
