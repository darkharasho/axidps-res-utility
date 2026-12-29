// Runs the page's own script against a stand-in SDK that delivers events in the host's order:
// `ready` first (settings still {}), then `settings`, then feeds.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs"), path = require("path"), vm = require("vm");

function load(stored, extra = {}) {
  const html = fs.readFileSync(path.join(__dirname, "window.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const H = {};
  let settings = {}, readyFn = null, now = 0;
  const els = {};
  const el = id => els[id] || (els[id] = {id, innerHTML: "", textContent: "", hidden: false, listeners: {},
    // The scrolling lists in the page: new elements after each redraw, at the top.
    querySelectorAll() {
      if (this.drawn !== this.innerHTML) {
        this.drawn = this.innerHTML;
        this.lists = [...this.innerHTML.matchAll(/data-scroll="(\w+)"/g)].map(m => ({dataset: {scroll: m[1]}, scrollTop: 0}));
      }
      return this.lists;
    },
    addEventListener(t, f) { this.listeners[t] = f; }});
  const out = el("out");
  const axidps = Object.assign({
    on(t, f) { (H[t] = H[t] || []).push(f); },
    ready(f) { readyFn = f; },
    events: ["combat", "squad", "fight"],
    esc: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
    fmt: n => n >= 1000 ? (n / 1000).toFixed(1) + "k" : String(n),
    clock: ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`,
    settings: {get: () => JSON.parse(JSON.stringify(settings)), set(o) { settings = o; }},
    window: {setStatus() {}},
  }, extra.axidps || {});
  const ctx = {axidps, document: {getElementById: el}, console, setInterval() {}, setTimeout, clearTimeout,
    Date: {now: () => now}, JSON, Math, Number, String, Set, Map,
    resSkills: require("./skills.js"), resTally: require("./tally.js")};
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const s of scripts) vm.runInContext(s, ctx);
  const emit = (t, v) => (H[t] || []).forEach(f => f(v));
  return {
    out, emit, el, settings: () => settings, at(ms) { now = ms; },
    start() {
      readyFn({plugin: "darkharasho.res-utility", window: "board", api: 1, permissions: []});
      settings = JSON.parse(JSON.stringify(stored));
      emit("settings", axidps.settings.get());
    },
    press(dataset) {
      const f = out.listeners.mousedown;
      assert.ok(f, "acts on mousedown");
      f({button: 0, target: {closest: () => ({dataset})}});
    },
  };
}

const AG = {1: {kind: "squad", name: "Me", account: ":Me.1", me: true}, 2: {kind: "squad", name: "Ann", account: ":Ann.2"}};
const SQ = (active, extra = []) => ({members: [{account: ":Me.1", name: "Me", me: true, group: 1, here: true, state: "up"},
  {account: ":Ann.2", name: "Ann", me: false, group: 1, here: true, state: "up"}, ...extra], commander: null, fight: {active}});
// Me plants a Battle Standard that stands Ann up, and she stays up.
const BANNER_HIT = {agents: AG, skills: {}, missed: 0, events: [
  {seq: 1, t: 1000, type: "state", src: 2, dst: 0, state: "down"},
  {seq: 2, t: 2000, type: "cast", src: 1, dst: 0, skill: 14419},
  {seq: 3, t: 2500, type: "state", src: 2, dst: 0, state: "up"},
  {seq: 4, t: 9000, type: "strike", src: 1, dst: 9, skill: 1, value: 1}]};

// The fight feed once the fight has ended.
const ENDED = {live: "last", state: "last", past: null, live_fight: null, fights: [], players: [], fight: {duration_ms: 9000}};
const end = p => { p.emit("squad", SQ(false)); p.emit("fight", ENDED); };

function fought(stored = {}) {
  const p = load(stored);
  p.start();
  p.emit("squad", SQ(false));
  p.emit("combat", {agents: AG, skills: {}, missed: 0, events: [{seq: 0, t: 500, type: "strike", src: 1, dst: 9, skill: 1, value: 1}]});
  p.emit("squad", SQ(true));
  p.emit("combat", BANNER_HIT);
  return p;
}

test("empty_state", () => {
  const p = load({});
  p.start();
  assert.ok(p.out.innerHTML.includes("No res skills cast yet."), p.out.innerHTML);
});

test("renders_row_and_me", () => {
  const p = fought();
  const h = p.out.innerHTML;
  assert.ok(h.includes("Battle Standard"), h);
  assert.ok(/class="[^"]*\bme\b/.test(h), "your row is marked");
  assert.ok(h.includes(">You<"), "your row reads You");
  assert.ok(h.includes("Saved/cast"));
  assert.ok(/<span class="v">1<\/span><span class="v">1<\/span><span class="v">1<\/span><span class="v">1\.0<\/span>/.test(h), h);
});

test("escapes_names", () => {
  const p = load({});
  p.start();
  const bad = {1: {kind: "squad", name: "<b>x</b>", account: ":X.1"}};
  p.emit("squad", {members: [{account: ":X.1", name: "<b>x</b>", me: false, state: "up"}], fight: {active: false}});
  p.emit("combat", {agents: bad, skills: {}, missed: 0, events: [{seq: 1, t: 1, type: "cast", src: 1, dst: 0, skill: 14419}]});
  p.emit("settings", {show: "Session"});
  assert.ok(p.out.innerHTML.includes("&lt;b&gt;x"), p.out.innerHTML);
  assert.ok(!p.out.innerHTML.includes("<b>x"));
});

test("group_heading_shows_skill_icon", () => {
  const p = fought();
  assert.ok(/<div class="g"><img src="icons\/banner\.png" alt="">Battle Standard<\/div>/.test(p.out.innerHTML), p.out.innerHTML);
});

test("expand_shows_cast_list", () => {
  const p = fought();
  assert.ok(!p.out.innerHTML.includes("Hit: Ann"));
  p.press({row: "banner|:Me.1"});
  assert.ok(p.out.innerHTML.includes("Hit: Ann"), p.out.innerHTML);
  assert.ok(p.out.innerHTML.includes("Saved: Ann"));
  p.emit("combat", {agents: AG, skills: {}, missed: 0, events: [{seq: 9, t: 9500, type: "strike", src: 1, dst: 9, skill: 1, value: 1}]});
  assert.ok(p.out.innerHTML.includes("Hit: Ann"), "stays open across a redraw");
  p.press({row: "banner|:Me.1"});
  assert.ok(!p.out.innerHTML.includes("Hit: Ann"), "a second press closes it");
});

test("cast_with_no_hits_says_so", () => {
  const p = load({show: "Session"});
  p.start();
  p.emit("combat", {agents: AG, skills: {}, missed: 0, events: [{seq: 1, t: 1000, type: "cast", src: 1, dst: 0, skill: 14419}]});
  p.press({row: "banner|:Me.1"});
  assert.ok(p.out.innerHTML.includes("No one hit"), p.out.innerHTML);
});

test("session_reset_confirms", () => {
  const p = fought({show: "Session"});
  assert.ok(p.out.innerHTML.includes("Reset"));
  p.press({act: "reset"});
  assert.ok(p.out.innerHTML.includes("Reset session totals?"));
  assert.ok(p.out.innerHTML.includes("Battle Standard"), "nothing cleared yet");
  p.press({act: "cancel"});
  assert.ok(!p.out.innerHTML.includes("Reset session totals?"));
  assert.ok(p.out.innerHTML.includes("Battle Standard"));
  p.press({act: "reset"});
  p.press({act: "confirm"});
  assert.ok(!p.out.innerHTML.includes("Battle Standard"), p.out.innerHTML);
  assert.ok(p.out.innerHTML.includes("No res skills cast yet."), "nothing to hide, fight or not");
  assert.ok(!p.out.innerHTML.includes("Everyone else shows"), p.out.innerHTML);
});

test("a_fight_with_no_casts_says_so_without_the_note", () => {
  const p = load({});
  p.start();
  p.emit("squad", SQ(false));
  p.emit("combat", {agents: AG, skills: {}, missed: 0, events: [{seq: 0, t: 500, type: "strike", src: 1, dst: 9, skill: 1, value: 1}]});
  const before = p.out.innerHTML;
  p.emit("squad", SQ(true));
  assert.strictEqual(p.out.innerHTML, before, "fight start alone changes nothing");
  assert.ok(before.includes("No res skills cast yet."), before);
});

// Ann plants a Battle Standard too.
const ANN_CAST = {agents: AG, skills: {}, missed: 0, events: [{seq: 5, t: 9500, type: "cast", src: 2, dst: 0, skill: 14419}]};

test("others_wait_until_the_fight_ends", () => {
  const p = fought();
  p.emit("combat", ANN_CAST);
  let h = p.out.innerHTML;
  assert.ok(h.includes(">You<"), "your own row shows in the fight");
  assert.ok(!h.includes(">Ann<"), "others are hidden in the fight: " + h);
  assert.ok(h.includes("Everyone else shows when the fight ends."), h);
  end(p);
  h = p.out.innerHTML;
  assert.ok(h.includes(">Ann<"), "others show once it ends: " + h);
  assert.ok(!h.includes("Everyone else shows"), h);
});

test("session_view_hides_others_in_a_fight", () => {
  const p = fought({show: "Session"});
  p.emit("combat", ANN_CAST);
  assert.ok(!p.out.innerHTML.includes(">Ann<"), p.out.innerHTML);
  assert.ok(p.out.innerHTML.includes("Reset"), "reset still there");
});

test("only_others_cast_in_a_fight", () => {
  const p = load({});
  p.start();
  p.emit("squad", SQ(false));
  p.emit("combat", {agents: AG, skills: {}, missed: 0, events: [{seq: 0, t: 500, type: "strike", src: 1, dst: 9, skill: 1, value: 1}]});
  p.emit("squad", SQ(true));
  p.emit("combat", ANN_CAST);
  const h = p.out.innerHTML;
  assert.ok(!h.includes("Ann") && !h.includes("Battle Standard"), h);
  assert.ok(h.includes("Everyone else shows when the fight ends."), h);
});

test("fight_mode_has_no_reset", () => {
  const p = fought();
  assert.ok(!p.out.innerHTML.includes("Reset"));
});

test("needs_newer_axidps", () => {
  const p = load({}, {axidps: {events: ["fight"]}});
  p.start();
  assert.ok(p.out.innerHTML.includes("Needs a newer AxiDPS."), p.out.innerHTML);
});

// Ann (sharing over the relay) heals Me while Me is down, mid-fight.
const ANN_DOWN_HEAL = {agents: AG, skills: {}, missed: 0, events: [
  {seq: 10, t: 10000, type: "state", src: 1, dst: 0, state: "down"},
  {seq: 11, t: 10500, type: "heal", src: 2, dst: 1, skill: 5, value: 2400, barrier: 0, relayed: true, sender: 2, downed: true}]};
// Ann revives Me by hand mid-fight.
const ANN_HAND = {agents: AG, skills: {}, missed: 0, events: [
  {seq: 20, t: 20000, type: "state", src: 1, dst: 0, state: "down"},
  {seq: 21, t: 20500, type: "cast", src: 2, dst: 1, skill: 1066},
  {seq: 22, t: 21000, type: "state", src: 1, dst: 0, state: "up"}]};

test("downed_healing_shows_everyone_during_a_fight", () => {
  const p = fought();
  p.emit("combat", ANN_DOWN_HEAL);
  const h = p.out.innerHTML;
  assert.ok(h.includes("Downed healing"), h);
  assert.ok(h.includes(">Ann<") && h.includes(">2.4k<"), "Ann's downed healing shows live: " + h);
  assert.ok(!h.includes("Everyone else shows"), "nothing hidden: " + h);
});

test("hand_res_waits_for_the_fight_to_end", () => {
  const p = fought();
  p.emit("combat", ANN_HAND);
  let h = p.out.innerHTML;
  assert.ok(!h.includes("Hand res"), "Ann's hand res hidden in the fight: " + h);
  assert.ok(h.includes("Everyone else shows when the fight ends."), h);
  end(p);
  h = p.out.innerHTML;
  assert.ok(h.includes("Hand res") && h.includes(">Ann<"), h);
});

test("unknown_downed_healing_shows_a_dash", () => {
  const p = fought();
  p.emit("combat", ANN_CAST);
  end(p);
  const h = p.out.innerHTML;
  assert.ok(/Downed healing[\s\S]*>Ann<[\s\S]*>—</.test(h), h);
});

test("unknown_dash_rows_of_others_wait_for_the_fight_to_end", () => {
  const p = fought();
  p.emit("combat", ANN_CAST);
  assert.ok(!p.out.innerHTML.includes(">Ann<"), p.out.innerHTML);
});

test("a_picked_fight_shows_everyone_and_says_when_it_has_nothing", () => {
  const p = fought();
  p.emit("combat", ANN_CAST);
  assert.ok(!p.out.innerHTML.includes(">Ann<"), p.out.innerHTML);
  const feed = {live: "fight", state: "last", past: 1, live_fight: null, players: [], fight: {duration_ms: 1000}};
  // The page clock stays at 0, where the latest event (core 9500) is: fight 1 is core 8500..9500.
  p.emit("fight", {...feed, fights: [{id: 1, end: 0, duration_ms: 1000}]});
  assert.ok(p.out.innerHTML.includes(">Ann<") && !p.out.innerHTML.includes("Everyone else"), p.out.innerHTML);
  p.emit("fight", {...feed, past: 2, fights: [{id: 2, end: -60000, duration_ms: 1000}]});
  assert.ok(p.out.innerHTML.includes("No res numbers for this fight."), p.out.innerHTML);
});

// `n` squad mates each revive one ally by hand, and I do last (fewest): Hand res has n + 1 rows.
function crowd(n) {
  const p = load({show: "Session"}), ag = {...AG}, events = [];
  let seq = 0, t = 1000;
  const res = src => events.push({seq: ++seq, t: t += 1000, type: "state", src: 2, dst: 0, state: "down"},
    {seq: ++seq, t: t += 500, type: "cast", src, dst: 2, skill: 1066}, {seq: ++seq, t: t += 500, type: "state", src: 2, dst: 0, state: "up"});
  for (let i = 0; i < n; i++) { ag[10 + i] = {kind: "squad", name: "P" + i, account: `:P.${i}`}; res(10 + i); res(10 + i); }
  res(1);
  p.start();
  p.emit("squad", SQ(false));
  p.emit("combat", {agents: ag, skills: {}, missed: 0, events});
  return p;
}
const handRows = p => p.out.innerHTML.split("Hand res")[1].match(/class="r two( me)?"/g).length;

test("lists_scroll_past_rows_before_scroll", () => {
  const p = crowd(12);
  p.emit("look", {rows: 8});
  let h = p.out.innerHTML;
  assert.ok(h.includes('data-scroll="hand" style="--n:8"') && h.includes("8 of 13"), h);
  assert.strictEqual(handRows(p), 14, "everyone in the list, and your row under it");
  assert.ok(h.includes('You<span class="rk">#13</span>'), h);
  p.emit("look", {rows: 13});
  h = p.out.innerHTML;
  assert.strictEqual(handRows(p), 13);
  assert.ok(!h.includes('data-scroll="hand"') && !h.includes("#13") && !h.includes(" of 13"), h);
});

test("your_row_isnt_repeated_when_it_is_in_the_first_rows", () => {
  const p = fought();
  p.emit("combat", ANN_CAST);
  end(p);
  p.emit("look", {rows: 1});
  assert.ok(p.out.innerHTML.includes('data-scroll="banner"'), p.out.innerHTML);
  assert.strictEqual(p.out.innerHTML.split('data-row="banner|:Me.1"').length, 2);
});

test("a_list_keeps_its_scroll_across_a_redraw", () => {
  const p = crowd(12);
  const before = p.out.querySelectorAll().find(l => l.dataset.scroll === "hand");
  before.scrollTop = 40;
  p.press({act: "reset"});      // any redraw
  const after = p.out.querySelectorAll().find(l => l.dataset.scroll === "hand");
  assert.notStrictEqual(after, before);
  assert.strictEqual(after.scrollTop, 40);
});

test("fights_are_saved_beside_the_settings_and_come_back", () => {
  const feed = past => ({live: "last", state: "last", past, live_fight: 1, players: [], fight: {duration_ms: 9000}, fights: [{id: 1, end: 0, duration_ms: 9000}]});
  const p = fought({show: "Fight"});
  p.emit("combat", ANN_CAST);
  p.emit("squad", SQ(false));
  p.emit("fight", feed(null));
  const saved = p.settings();
  assert.strictEqual(saved.show, "Fight");
  assert.strictEqual(saved.fights.f.length, 1);
  const q = load(saved);
  q.start();
  q.emit("combat", {agents: AG, skills: {}, missed: 0, events: [{seq: 50, t: 99000, type: "strike", src: 1, dst: 9, skill: 1, value: 1}]});
  q.emit("fight", feed(1));
  assert.ok(q.out.innerHTML.includes("Battle Standard") && q.out.innerHTML.includes(">You<"), q.out.innerHTML);
});
