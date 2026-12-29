const test = require("node:test");
const assert = require("node:assert");
const Tally = require("./tally.js");

const AG = {
  1: {kind: "squad", name: "Me", account: ":Me.1", me: true},
  2: {kind: "squad", name: "Ann", account: ":Ann.2"},
  3: {kind: "squad", name: "Bo", account: ":Bo.3"},
  4: {kind: "squad", name: "Cy", account: ":Cy.4"},
  20: {kind: "player", team: 5, prof: 2, spec: "Berserker"},
  21: {kind: "player", team: 9, prof: 2, spec: "Berserker"},
  30: {kind: "npc", name: "Spirit of Nature", species: 1, master: 3},
};
const SKILLS = {999: "Illusion of Life", 10244: "Illusion of Life", 14419: "Battle Standard", 12601: "Nature's Renewal"};
let seq = 0;
const ev = o => Object.assign({seq: ++seq}, o);
const cast = (t, src, skill) => ev({t, type: "cast", src, dst: 0, skill});
const st = (t, src, state) => ev({t, type: "state", src, dst: 0, state});
const buff = (t, src, dst, skill, duration) => ev({t, type: "buff", src, dst, skill, duration});
const buffEnd = (t, src, dst, skill) => ev({t, type: "buff_end", src, dst, skill});
const tick = t => ev({t, type: "strike", src: 20, dst: 21, skill: 1, value: 1});
const batch = (events, missed = 0) => ({events, agents: AG, skills: SKILLS, missed});
const member = (account, name, o = {}) => Object.assign({name, account, group: 1, me: false, here: true, state: "up"}, o);

function run(events, local = 0) {
  const t = Tally.create();
  t.push(batch(events), local);
  return t;
}
const group = (v, key) => v.groups.find(g => g.key === key);
const rowOf = (v, key, account) => { const g = group(v, key); return g && g.rows.find(r => r.account === account); };
const nums = r => r && [r.cast, r.hit, r.saved];

test("banner_hit_and_saved", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), st(2000, 2, "up"), tick(7100)]);
  const r = rowOf(t.view(0, "session"), "banner", ":Bo.3");
  assert.deepStrictEqual([r.cast, r.hit, r.saved, r.perCast, r.name, r.me], [1, 1, 1, "1.0", "Bo", false]);
  assert.deepStrictEqual([r.casts[0].hit, r.casts[0].saved], [["Ann"], ["Ann"]]);
  assert.strictEqual(group(t.view(0, "session"), "banner").name, "Battle Standard");
});

test("redown_inside_save_window", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), st(2000, 2, "up"), st(4000, 2, "down"), tick(7100)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 1, 0]);
});

test("standup_after_hit_window_not_credited", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), st(1000 + 2501, 2, "up"), tick(9000)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("down_after_cast_not_hit", () => {
  const t = run([cast(1000, 3, 14419), st(1500, 2, "down"), st(2000, 2, "up"), tick(9000)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("dead_to_up_never_credited", () => {
  const t = run([st(0, 2, "dead"), cast(1000, 3, 14419), st(1500, 2, "up"), tick(9000)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("pet_cast_credited_to_master", () => {
  const t = run([st(0, 2, "down"), cast(1000, 30, 12601), st(1800, 2, "up"), tick(9000)]);
  const r = rowOf(t.view(0, "session"), "spirit", ":Bo.3");
  assert.deepStrictEqual([r.name, ...nums(r)], ["Bo", 1, 1, 1]);
});

test("non_squad_ignored", () => {
  let t = run([cast(1000, 20, 14419), tick(9000)]);
  assert.deepStrictEqual(t.view(0, "session").groups, []);
  t = run([st(0, 21, "down"), cast(1000, 3, 14419), st(1500, 21, "up"), tick(9000)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("seeded_down_from_squad_feed", () => {
  const t = Tally.create();
  t.push(batch([tick(500)]), 0);
  t.squad({members: [member(":Me.1", "Me", {me: true}), member(":Ann.2", "Ann", {state: "down"}), member(":Bo.3", "Bo")],
    commander: null, fight: {active: true}}, 0);
  t.push(batch([cast(1000, 3, 14419), st(1500, 2, "up"), tick(9000)]), 0);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 1, 1]);
});

test("sorted_and_me", () => {
  const t = run([
    st(0, 2, "down"), st(0, 4, "down"), cast(1000, 3, 14419), st(1500, 2, "up"), st(1500, 4, "up"),
    st(9000, 2, "down"), cast(10000, 1, 14419), st(10500, 2, "up"), tick(20000)]);
  const rows = group(t.view(0, "session"), "banner").rows;
  assert.deepStrictEqual(rows.map(r => [r.name, r.perCast, r.me]), [["Bo", "2.0", false], ["Me", "1.0", true]]);
});

test("empty_view", () => {
  assert.deepStrictEqual(Tally.create().view(0, "session").groups, []);
});

test("pending_save_resolves_by_clock", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), st(2000, 2, "up")], 100);
  assert.deepStrictEqual(nums(rowOf(t.view(100, "session"), "banner", ":Bo.3")), [1, 1, 0]);
  assert.deepStrictEqual(nums(rowOf(t.view(100 + 5001, "session"), "banner", ":Bo.3")), [1, 1, 1]);
});

// Illusion of Life: buff 999 is named "Illusion of Life" in the batch's skills.
test("iol_hit_by_buff_src", () => {
  const t = run([st(0, 2, "down"), cast(1000, 1, 10244), buff(1100, 1, 2, 999, 5000), buffEnd(6100, 0, 2, 999), tick(7200)]);
  const r = rowOf(t.view(0, "session"), "iol", ":Me.1");
  assert.deepStrictEqual([r.me, ...nums(r)], [true, 1, 1, 1]);
  assert.deepStrictEqual(r.casts[0].saved, ["Ann"]);
});

test("iol_down_after_buff_end", () => {
  const t = run([st(0, 2, "down"), cast(1000, 1, 10244), buff(1100, 1, 2, 999, 5000), buffEnd(6100, 0, 2, 999),
    st(6500, 2, "down"), tick(7200)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "iol", ":Me.1")), [1, 1, 0]);
});

test("iol_missing_buff_end_falls_back", () => {
  const t = run([st(0, 2, "down"), cast(1000, 1, 10244), buff(1100, 1, 2, 999, 5000), tick(7050)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "iol", ":Me.1")), [1, 1, 0], "not before 1100+5000+1000");
  t.push(batch([tick(7200)]), 0);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "iol", ":Me.1")), [1, 1, 1]);
});

test("iol_beats_banner", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), cast(1000, 1, 10244), buff(1100, 1, 2, 999, 5000),
    st(1100, 2, "up"), buffEnd(6100, 0, 2, 999), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual(nums(rowOf(v, "iol", ":Me.1")), [1, 1, 1]);
  assert.deepStrictEqual(nums(rowOf(v, "banner", ":Bo.3")), [1, 0, 0]);
});

test("banner_credit_moves_to_iol", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), cast(1000, 1, 10244), st(1100, 2, "up"),
    buff(1200, 1, 2, 999, 5000), buffEnd(6200, 0, 2, 999), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual(nums(rowOf(v, "iol", ":Me.1")), [1, 1, 1]);
  assert.deepStrictEqual(nums(rowOf(v, "banner", ":Bo.3")), [1, 0, 0]);
});

test("iol_buff_from_unknown_src_goes_to_latest_iol_cast", () => {
  const t = run([st(0, 2, "down"), cast(1000, 1, 10244), buff(1100, 20, 2, 999, 5000), buffEnd(6100, 0, 2, 999), tick(9000)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "iol", ":Me.1")), [1, 1, 1]);
});

test("iol_buff_without_cast_not_credited", () => {
  const t = run([st(0, 2, "down"), buff(1100, 1, 2, 999, 5000), tick(9000)]);
  assert.deepStrictEqual(t.view(0, "session").groups, []);
});

test("overlap_most_recent_wins", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), cast(1500, 4, 14419), st(2000, 2, "up"), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual(nums(rowOf(v, "banner", ":Cy.4")), [1, 1, 1]);
  assert.deepStrictEqual(nums(rowOf(v, "banner", ":Bo.3")), [1, 0, 0]);
});

test("one_ally_counted_once_per_cast", () => {
  const t = run([st(0, 2, "down"), cast(1000, 3, 14419), st(1200, 2, "up"), st(1400, 2, "down"), st(1600, 2, "up"), tick(9000)]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 1, 0]);
});

// Fight and session boundaries.
const SQ = active => ({members: [member(":Me.1", "Me", {me: true}), member(":Bo.3", "Bo")], commander: null, fight: {active}});

test("fight_resets_on_fight_start", () => {
  const t = Tally.create();
  t.squad(SQ(false), 0);
  t.push(batch([cast(1000, 3, 14419)]), 0);
  t.push(batch([tick(50000)]), 1000);
  t.squad(SQ(true), 1000);
  t.push(batch([cast(51000, 3, 14419), tick(52000)]), 3000);
  assert.deepStrictEqual(nums(rowOf(t.view(3000, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
  assert.strictEqual(rowOf(t.view(3000, "fight"), "banner", ":Bo.3").casts[0].at_ms, 1000);
  assert.deepStrictEqual(nums(rowOf(t.view(3000, "session"), "banner", ":Bo.3")), [2, 0, 0]);
});

test("no_fight_yet_shows_nothing", () => {
  const t = run([cast(1000, 3, 14419)]);
  assert.deepStrictEqual(t.view(0, "fight").groups, []);
});

test("closed_across_fight_start", () => {
  const t = Tally.create();
  t.squad(SQ(false), 0);
  t.push(batch([cast(1000, 3, 14419), cast(40000, 3, 14419), tick(50000)]), 0);
  // Reopened: the fight feed comes before the stale squad feed.
  t.fight({live: "fight", fight: {duration_ms: 20000}}, 0);
  t.squad(SQ(true), 0);
  const r = rowOf(t.view(0, "fight"), "banner", ":Bo.3");
  assert.deepStrictEqual([r.cast, r.casts[0].at_ms], [1, 10000]);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [2, 0, 0]);
});

test("fight_feed_spots_a_new_fight_while_state_was_stale", () => {
  const t = Tally.create();
  t.push(batch([tick(10000)]), 0);
  t.fight({live: "fight", fight: {duration_ms: 0}}, 0);          // fight 1 starts at 10000
  t.push(batch([cast(20000, 3, 14419), cast(90000, 3, 14419), tick(100000)]), 60000);
  // Closed through fight 1's end and fight 2's start; reopened 20 s into fight 2.
  t.fight({live: "fight", fight: {duration_ms: 20000}}, 60000);
  assert.deepStrictEqual(nums(rowOf(t.view(60000, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("last_fight_stays_after_it_ends", () => {
  const t = Tally.create();
  t.push(batch([tick(10000)]), 0);
  t.fight({live: "fight", fight: {duration_ms: 0}}, 0);
  t.push(batch([cast(12000, 3, 14419), tick(30000)]), 0);
  t.fight({live: "last", fight: {duration_ms: 20000}}, 0);
  t.squad(SQ(false), 0);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("seq_restart_clears", () => {
  const t = Tally.create();
  t.push({events: [{seq: 100, t: 1000, type: "cast", src: 3, dst: 0, skill: 14419}], agents: AG, skills: SKILLS, missed: 0}, 0);
  t.push({events: [{seq: 1, t: 50, type: "cast", src: 4, dst: 0, skill: 14419}], agents: AG, skills: SKILLS, missed: 0}, 0);
  const v = t.view(0, "session");
  assert.strictEqual(rowOf(v, "banner", ":Bo.3"), undefined);
  assert.deepStrictEqual(nums(rowOf(v, "banner", ":Cy.4")), [1, 0, 0]);
});

test("reset_keeps_down_state", () => {
  const t = run([st(0, 2, "down"), cast(500, 3, 14419)]);
  t.reset();
  assert.deepStrictEqual(t.view(0, "session").groups, []);
  t.push(batch([cast(1000, 3, 14419), st(1500, 2, "up"), tick(9000)]), 0);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 1, 1]);
});

test("missed_batch_still_counts", () => {
  const t = Tally.create();
  t.push(batch([st(0, 2, "down"), cast(1000, 3, 14419), st(1500, 2, "up"), tick(9000)], 12), 0);
  assert.deepStrictEqual(nums(rowOf(t.view(0, "session"), "banner", ":Bo.3")), [1, 1, 1]);
});

// Final-review findings. These use a real-looking page clock (Date.now() ≈ 1.8e12) against core
// event times, and deliver feeds in the host's order.
const NOW = 1.8e12;

test("opened_after_a_fight_shows_it", () => {
  const t = Tally.create();
  t.push(batch([tick(800000)]), NOW);
  // The window is closed: only combat arrives. The fight runs core 805000..825000.
  t.push(batch([st(810000, 2, "down"), cast(811000, 3, 14419), st(812000, 2, "up"), tick(830000)]), NOW + 30000);
  t.push(batch([cast(840000, 3, 14419), tick(840500)]), NOW + 40500);
  // Opened after the fight: the fight feed (then a stale squad feed).
  t.fight({live: "last", state: "last", live_fight: "F1", past: null, fight: {duration_ms: 20000},
    fights: [{id: "F1", end: NOW + 25000, duration_ms: 20000}]}, NOW + 41000);
  t.squad({members: [member(":Bo.3", "Bo"), member(":Ann.2", "Ann")], fight: {active: false}}, NOW + 41000);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 41000, "fight"), "banner", ":Bo.3")), [1, 1, 1], "the cast after the fight is not in it");
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 41000, "session"), "banner", ":Bo.3")), [2, 1, 1]);
});

test("closed_through_two_fights_shows_the_last", () => {
  const t = Tally.create();
  t.push(batch([tick(800000)]), NOW);
  t.fight({live: "fight", state: "fight", past: null, fight: {duration_ms: 0}}, NOW);   // fight 1, seen open
  t.push(batch([cast(811000, 3, 14419), tick(830000)]), NOW + 30000);
  // Closed. Fight 1 ends; fight 2 runs core 900000..950000 with one cast.
  t.push(batch([cast(911000, 3, 14419), tick(960000)]), NOW + 160000);
  t.fight({live: "last", state: "last", live_fight: "F2", past: null, fight: {duration_ms: 50000},
    fights: [{id: "F2", end: NOW + 150000, duration_ms: 50000}, {id: "F1", end: NOW + 40000, duration_ms: 40000}]}, NOW + 161000);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 161000, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("mid_fight_load_before_first_batch", () => {
  const t = Tally.create();
  t.fight({live: "fight", state: "fight", past: null, fight: {duration_ms: 30000}}, NOW);
  t.squad({members: [member(":Me.1", "Me", {me: true}), member(":Ann.2", "Ann", {state: "down"}), member(":Bo.3", "Bo")],
    fight: {active: true}}, NOW);
  t.push(batch([cast(812000, 3, 14419), st(813000, 2, "up"), tick(819000)]), NOW + 3000);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 3000, "session"), "banner", ":Bo.3")), [1, 1, 1]);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 3000, "fight"), "banner", ":Bo.3")), [1, 1, 1]);
});

test("two_iols_one_credit", () => {
  const t = run([st(0, 2, "down"), cast(1000, 1, 10244), cast(1000, 4, 10244), buff(1100, 1, 2, 999, 5000),
    buff(1100, 4, 2, 999, 5000), st(1100, 2, "up"), buffEnd(6100, 0, 2, 999), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual([nums(rowOf(v, "iol", ":Me.1")), nums(rowOf(v, "iol", ":Cy.4"))], [[1, 1, 1], [1, 0, 0]], "the first buff wins");
});

test("second_iol_after_standup_not_double_counted", () => {
  const t = run([st(0, 2, "down"), cast(1000, 1, 10244), cast(1050, 4, 10244), buff(1100, 1, 2, 999, 5000),
    st(1120, 2, "up"), buff(1200, 4, 2, 999, 5000), buffEnd(6200, 0, 2, 999), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual([nums(rowOf(v, "iol", ":Me.1")), nums(rowOf(v, "iol", ":Cy.4"))], [[1, 1, 1], [1, 0, 0]]);
});

test("fight_picker_doesnt_move_live_fight", () => {
  const t = Tally.create();
  t.push(batch([tick(10000)]), 0);
  t.fight({live: "fight", state: "fight", past: null, fight: {duration_ms: 0}}, 0);
  t.push(batch([cast(30000, 3, 14419), tick(70000)]), 0);
  // The player looks back at an older 10 s fight in the hub: `fight` is that fight's.
  t.fight({live: "fight", state: "last", past: "20261207120000", fight: {duration_ms: 10000}}, 0);
  t.fight({live: "fight", state: "last", past: "20261207120000", fight: {duration_ms: 10000}}, 6000);
  t.fight({live: "fight", state: "fight", past: null, fight: {duration_ms: 66000}}, 6000);
  assert.deepStrictEqual(nums(rowOf(t.view(6000, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
});

test("stale_squad_snapshot_keeps_combat_down", () => {
  const t = Tally.create();
  t.push(batch([tick(500)]), 0);
  t.squad({members: [member(":Ann.2", "Ann")], fight: {active: true}}, 0);
  t.push(batch([st(1000, 2, "down")]), 100);
  t.squad({members: [member(":Ann.2", "Ann")], fight: {active: true}}, 150);   // written before the down
  t.push(batch([cast(1500, 3, 14419), st(2000, 2, "up"), tick(9000)]), 600);
  assert.deepStrictEqual(nums(rowOf(t.view(600, "session"), "banner", ":Bo.3")), [1, 1, 1]);
});

test("settled_hits_not_rescanned", () => {
  const time = hitsBefore => {
    const t = Tally.create(), evs = [];
    let tt = 0;
    for (let i = 0; i < hitsBefore; i++) { evs.push(st(tt, 2, "down"), cast(tt + 100, 3, 14419), st(tt + 200, 2, "up")); tt += 6000; }
    evs.push(tick(tt));
    t.push(batch(evs), 0);
    const strikes = [];
    for (let i = 1; i <= 20000; i++) strikes.push(tick(tt + i));
    const s = process.hrtime.bigint();
    t.push(batch(strikes), 0);
    return Number(process.hrtime.bigint() - s) / 1e6;
  };
  time(10);
  const few = time(10), many = time(3000);
  assert.ok(many < few * 4 + 10, `20k events: ${many.toFixed(1)} ms with 3000 old hits vs ${few.toFixed(1)} ms with 10`);
});

const hitBy = (t, src) => ev({t, type: "strike", src, dst: 20, skill: 1, value: 1});

test("opened_after_unsaved_fight_ends_at_last_squad_strike", () => {
  const t = Tally.create();
  // Fight core 10000..60000 (squad strikes); not in the saved fights list. Enemies keep fighting each other after.
  t.push(batch([hitBy(10000, 1), st(20000, 2, "down"), cast(21000, 3, 14419), st(22000, 2, "up"), hitBy(60000, 4),
    cast(80000, 3, 14419), tick(85000)]), NOW);
  t.fight({live: "last", state: "last", live_fight: null, past: null, fight: {duration_ms: 50000}, fights: []}, NOW + 1000);
  t.squad({members: [], fight: {active: false}}, NOW + 1000);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 1000, "fight"), "banner", ":Bo.3")), [1, 1, 1]);
});

test("squad_feed_first_then_fight_feed_places_the_earlier_start", () => {
  const t = Tally.create();
  t.squad({members: [member(":Ann.2", "Ann", {state: "down"})], fight: {active: true}}, NOW);
  t.fight({live: "fight", state: "fight", past: null, fight: {duration_ms: 30000}}, NOW);
  t.push(batch([cast(812000, 3, 14419), st(813000, 2, "up"), tick(819000)]), NOW + 3000);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 3000, "fight"), "banner", ":Bo.3")), [1, 1, 1]);
});

test("late_fight_feed_does_not_flip_a_live_fight", () => {
  const t = Tally.create();
  t.push(batch([tick(10000)]), NOW);
  t.squad(SQ(false), NOW);
  t.squad(SQ(true), NOW + 1000);
  assert.strictEqual(t.fighting(NOW + 1000), true);
  // The plain fight feed is 3 s behind: it still says the last fight.
  t.fight({t: NOW - 1500, live: "last", fight: {duration_ms: 20000}}, NOW + 1500);
  t.push(batch([cast(12000, 3, 14419)]), NOW + 2000);
  t.fight({t: NOW + 900, live: "last", fight: {duration_ms: 20000}}, NOW + 3900);
  assert.strictEqual(t.fighting(NOW + 3900), true, "a late 'last' does not end the live fight");
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 3900, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
});

// In WvW the squad flag goes off after 5 s without an enemy hit while the fight goes on recording.
test("a_lull_neither_restarts_the_fight_nor_flips_it", () => {
  const t = Tally.create();
  const at = ms => NOW + ms;
  t.push(batch([tick(0)]), at(0));
  t.squad(SQ(false), at(0));
  t.squad(SQ(true), at(1000));
  t.push(batch([st(2000, 2, "down"), heal(2500, 1, 2, 5000), cast(3000, 3, 14419)]), at(3000));
  let flips = 0, was = true;
  for (let ms = 4000; ms < 60000; ms += 500) {
    const fighting = ms < 10000 || ms >= 30000;
    t.push(batch([tick(ms)]), at(ms));
    t.squad(SQ(fighting), at(ms));
    for (const late of [0, 200]) {
      if (late) t.fight({t: at(ms - 3000), live: "fight", past: null, fight: {duration_ms: ms - 3000 - 1000}}, at(ms));
      if (t.fighting(at(ms)) !== was) { was = !was; flips++; }
      const v = t.view(at(ms), "fight");
      assert.strictEqual(downedOf(v, ":Me.1").healing, 5000, `kept at ${ms}`);
      assert.deepStrictEqual(nums(rowOf(v, "banner", ":Bo.3")), [1, 0, 0], `kept at ${ms}`);
    }
  }
  assert.strictEqual(flips, 2, "once when the lull has lasted, once when fighting resumes");
});

test("a_short_lull_keeps_others_hidden_and_the_end_shows_them", () => {
  const t = Tally.create();
  t.push(batch([tick(0)]), NOW);
  t.squad(SQ(true), NOW);
  t.fight({t: NOW, live: "fight", past: null, fight: {duration_ms: 0}}, NOW + 3000);
  t.squad(SQ(false), NOW + 10000);
  assert.strictEqual(t.fighting(NOW + 15000), true);
  t.fight({t: NOW + 13000, live: "last", past: null, fight: {duration_ms: 13000}, fights: []}, NOW + 16000);
  assert.strictEqual(t.fighting(NOW + 16000), false, "the fight ended");
});

// The Fights window's picker. Fight A runs core 10000..30000, B 50000..70000, C from 90000 on.
function threeFights() {
  const t = Tally.create();
  t.push(batch([tick(5000), cast(12000, 3, 14419), st(20000, 2, "down"), heal(21000, 1, 2, 111), st(22000, 2, "up"),
    st(35000, 2, "down"), heal(36000, 1, 2, 222), st(37000, 2, "up"), cast(40000, 3, 14419),
    cast(55000, 4, 14419), st(60000, 2, "down"), heal(61000, 1, 2, 3000), st(62000, 2, "up"), tick(80000)]), NOW + 80000);
  t.squad(SQ(false), NOW + 80000);
  return t;
}
const FIGHTS = [{id: 2, end: NOW + 70000, duration_ms: 20000}, {id: 1, end: NOW + 30000, duration_ms: 20000},
  {id: 0, end: NOW - 100000, duration_ms: 20000}];
const picked = (past, live = "last") => ({t: NOW + 80000, live, state: "last", live_fight: live === "last" ? 2 : null, past,
  fight: {duration_ms: 20000}, fights: FIGHTS});
const seenIn = v => [v.groups.flatMap(g => g.rows.map(r => r.account)), v.downed.filter(r => r.healing != null).map(r => r.healing)];

test("fight_view_follows_the_fight_picker", () => {
  const t = threeFights(), now = NOW + 83000;
  t.fight(picked(null), now);
  assert.deepStrictEqual(seenIn(t.view(now, "fight")), [[":Cy.4"], [3000]]);
  t.fight(picked(1), now);
  const v = t.view(now, "fight");
  assert.deepStrictEqual(seenIn(v), [[":Bo.3"], [333]], "its casts, and revives up to the next fight");
  assert.strictEqual(v.groups[0].rows[0].cast, 1, "not the cast after it ended");
  assert.strictEqual(v.past, true);
  assert.strictEqual(t.view(now, "session").past, false, "Session ignores the picker");
  t.fight(picked(null), now);
  assert.deepStrictEqual(seenIn(t.view(now, "fight")), [[":Cy.4"], [3000]], "Live again");
});

test("a_picked_fight_stops_at_the_running_one", () => {
  const t = threeFights();
  t.squad(SQ(true), NOW + 90000);
  t.push(batch([st(91000, 2, "down"), heal(92000, 1, 2, 9999)]), NOW + 92000);
  t.fight(Object.assign(picked(2, "fight"), {t: NOW + 91000}), NOW + 94000);
  assert.deepStrictEqual(seenIn(t.view(NOW + 94000, "fight")), [[":Cy.4"], [3000]]);
  t.fight({t: NOW + 92000, live: "fight", past: null, fights: FIGHTS, fight: {duration_ms: 2000}}, NOW + 95000);
  assert.deepStrictEqual(seenIn(t.view(NOW + 95000, "fight")), [[], [9999]]);
});

test("a_picked_fight_from_before_the_counts_is_missing", () => {
  const t = threeFights(), now = NOW + 83000;
  t.fight(picked(0), now);
  let v = t.view(now, "fight");
  assert.deepStrictEqual([seenIn(v), v.missing], [[[], []], true]);
  t.fight(picked(77), now);
  assert.strictEqual(t.view(now, "fight").missing, true, "not in the list");
});

// Downed healing: heals that land on a squad mate while they are down.
const heal = (t, src, dst, value) => ev({t, type: "heal", src, dst, skill: 5, value, barrier: 0});
// A copy relayed by `sender`, who saw `dst` downed or not.
const rheal = (t, sender, src, dst, value, downed = true) => ev({t, type: "heal", src, dst, skill: 5, value, barrier: 0, relayed: true, sender, downed});
const downedOf = (v, account) => v.downed.find(r => r.account === account);

test("downed healing counts heals on a downed squad mate", () => {
  const t = run([st(0, 2, "down"), heal(500, 1, 2, 500), st(1000, 2, "up"), tick(2000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual(v.downed.map(r => [r.account, r.me, r.healing, r.name]), [[":Me.1", true, 500, "Me"]]);
});

test("heal on an up player is not downed healing", () => {
  const t = run([heal(100, 1, 2, 300), st(200, 2, "down"), st(300, 2, "up"), heal(400, 1, 2, 300), tick(2000)]);
  assert.deepStrictEqual(t.view(0, "session").downed, []);
});

test("pet heals count for the owner", () => {
  const t = run([st(0, 2, "down"), rheal(500, 3, 30, 2, 700), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Bo.3").healing, 700);
});

test("unknown healer shows null", () => {
  const t = run([st(0, 2, "down"), cast(100, 2, 14419), st(200, 3, "down"), heal(300, 1, 3, 400), tick(2000)]);
  const v = t.view(0, "session");
  assert.strictEqual(downedOf(v, ":Ann.2").healing, null);
  assert.strictEqual(downedOf(v, ":Me.1").healing, 400);
  assert.deepStrictEqual(v.downed.map(r => r.account), [":Me.1", ":Ann.2"], "known first, unknown last");
  // Someone unknown who did nothing res-related gets no row.
  assert.strictEqual(downedOf(v, ":Cy.4"), undefined);
});

test("heal_full from the live feed makes a healer known", () => {
  const t = Tally.create();
  t.push(batch([tick(0)]), 0);
  t.fight({live: "fight", fight: {duration_ms: 0}, players: [{account: ":Cy.4", heal_full: true}]}, 0);
  // Cy shares but hasn't healed a downed squad mate: known, so no "—" row for her banner.
  t.push(batch([cast(300, 4, 14419), tick(2000)]), 0);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Cy.4"), undefined);
});

test("reset clears downed healing", () => {
  const t = run([st(0, 2, "down"), heal(500, 1, 2, 500), tick(2000)]);
  t.reset();
  assert.deepStrictEqual(t.view(0, "session").downed, []);
});

// Hand res: Resurrect (1066) pulses; one counts when the ally stands up during the attempt.
const castAt = (t, src, dst, skill) => ev({t, type: "cast", src, dst, skill});
const handOf = (v, account) => (v.hand.find(r => r.account === account) || {}).count || 0;

test("hand res counts when the ally stands up during the cast", () => {
  const t = run([st(0, 2, "down"), castAt(1000, 1, 2, 1066), castAt(1750, 1, 2, 1066), castAt(2500, 1, 2, 1066), st(3000, 2, "up"), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual(v.hand.map(r => [r.account, r.me, r.count, r.name]), [[":Me.1", true, 1, "Me"]]);
});

test("a hand res closed by another cast does not count", () => {
  const t = run([st(0, 2, "down"), castAt(1000, 1, 2, 1066), castAt(1500, 1, 0, 5), st(2000, 2, "up"), tick(9000)]);
  assert.strictEqual(handOf(t.view(0, "session"), ":Me.1"), 0);
});

test("hand res from dead counts", () => {
  const t = run([st(0, 2, "down"), st(500, 2, "dead"), castAt(1000, 1, 2, 1066), st(1600, 2, "up"), tick(9000)]);
  assert.strictEqual(handOf(t.view(0, "session"), ":Me.1"), 1);
});

test("two revivers on one ally both count", () => {
  const t = run([st(0, 2, "down"), castAt(1000, 1, 2, 1066), castAt(1100, 3, 2, 1066), st(1600, 2, "up"), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual([handOf(v, ":Me.1"), handOf(v, ":Bo.3")], [1, 1]);
});

test("reviving someone else is not credited for this ally", () => {
  const t = run([st(0, 2, "down"), st(0, 4, "down"), castAt(1000, 1, 4, 1066), st(1600, 2, "up"), tick(9000)]);
  assert.strictEqual(handOf(t.view(0, "session"), ":Me.1"), 0);
});

test("no dst: credited to the latest open attempt", () => {
  const t = run([st(0, 2, "down"), castAt(1000, 1, 0, 1066), castAt(1200, 3, 0, 1066), st(1600, 2, "up"), tick(9000)]);
  const v = t.view(0, "session");
  assert.deepStrictEqual([handOf(v, ":Me.1"), handOf(v, ":Bo.3")], [0, 1]);
});

test("attempt expires after HAND_MS", () => {
  const t = run([st(0, 2, "down"), castAt(1000, 1, 2, 1066), st(1000 + 3001, 2, "up"), tick(9000)]);
  assert.strictEqual(handOf(t.view(0, "session"), ":Me.1"), 0);
});

test("standing up without being down is not a hand res", () => {
  const t = run([castAt(1000, 1, 2, 1066), st(1500, 2, "up"), tick(9000)]);
  assert.deepStrictEqual(t.view(0, "session").hand, []);
});

test("reset clears hand res", () => {
  const t = run([st(0, 2, "down"), castAt(1000, 1, 2, 1066), st(1600, 2, "up"), tick(9000)]);
  t.reset();
  assert.deepStrictEqual(t.view(0, "session").hand, []);
});

test("a sharer's heal on you counts once, not per copy", () => {
  // Ann shares: your game reports her heal on you, and she relays it too.
  const t = run([st(0, 1, "down"), heal(500, 2, 1, 1000), rheal(500, 2, 2, 1, 1000), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Ann.2").healing, 1000);
});

test("your heal on a downed sharer counts once", () => {
  const t = run([st(0, 2, "down"), heal(500, 1, 2, 1000), rheal(500, 2, 1, 2, 1000), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Me.1").healing, 1000);
});

test("a heal between two sharers counts once", () => {
  const t = run([st(0, 3, "down"), rheal(500, 2, 2, 3, 1000), rheal(500, 3, 2, 3, 1000), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Ann.2").healing, 1000);
});

test("healing a sharer doesn't make a non-sharer known", () => {
  // Cy doesn't share; Bo does, and relays Cy's heal on him.
  const t = run([cast(100, 4, 14419), st(200, 3, "down"), rheal(300, 3, 4, 3, 800), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Cy.4").healing, null);
});

test("a relayed heal goes by the sender's downed flag", () => {
  // The copy lands after Bo went down here, but Ann healed him while he was up; then one that
  // was on a downed Bo arrives after he stood up here.
  const t = run([rheal(100, 2, 2, 3, 600, false), st(50, 3, "down"), st(150, 3, "up"), rheal(200, 2, 2, 3, 400, true), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Ann.2").healing, 400);
});

test("a relayed copy with no sender is never counted", () => {
  // From an AxiDPS too old to say who sent it: can't tell copies apart.
  const t = run([st(0, 2, "down"), ev({t: 500, type: "heal", src: 3, dst: 2, skill: 5, value: 900, barrier: 0, relayed: true}), cast(600, 3, 14419), tick(2000)]);
  assert.strictEqual(downedOf(t.view(0, "session"), ":Bo.3").healing, null);
});

test("fight view keeps revives and downed heals after the fight ends", () => {
  const t = Tally.create();
  t.push(batch([tick(0)]), 0);
  t.squad({members: [member(":Me.1", "Me", {me: true}), member(":Ann.2", "Ann")], commander: null, fight: {active: true}}, 0);
  t.push(batch([tick(1000)]), 1000);
  t.squad({members: [member(":Me.1", "Me", {me: true}), member(":Ann.2", "Ann")], commander: null, fight: {active: false}}, 2000);
  t.push(batch([st(2500, 2, "down"), heal(2600, 1, 2, 500), castAt(3000, 1, 2, 1066), st(3500, 2, "up"), tick(4000)]), 4000);
  const v = t.view(4000, "fight");
  assert.strictEqual(downedOf(v, ":Me.1").healing, 500);
  assert.strictEqual(handOf(v, ":Me.1"), 1);
});

// The fight's length stands still while no one trades blows (from a real session, 2026-12-28).
test("a_standing_length_does_not_restart_the_fight", () => {
  const t = Tally.create();
  t.push(batch([tick(0)]), NOW);
  t.squad(SQ(true), NOW);
  t.push(batch([cast(1000, 3, 14419)]), NOW + 1000);
  for (let ms = 0; ms <= 60000; ms += 500)
    t.fight({t: NOW + ms, live: "fight", past: null, fight: {duration_ms: Math.min(ms, 5000)}}, NOW + ms + 3000);
  assert.deepStrictEqual(nums(rowOf(t.view(NOW + 63000, "fight"), "banner", ":Bo.3")), [1, 0, 0]);
  // The next fight's length starts again.
  t.fight({t: NOW + 61000, live: "fight", past: null, fight: {duration_ms: 500}}, NOW + 64000);
  assert.strictEqual(rowOf(t.view(NOW + 64000, "fight"), "banner", ":Bo.3"), undefined);
});

test("saved_fights_survive_a_reload", () => {
  const now = NOW + 83000, a = threeFights();
  a.fight(picked(null), now);
  const saved = JSON.parse(JSON.stringify(a.store(now)));
  assert.strictEqual(a.store(now), null, "nothing new to save");
  // The plugin updates: a fresh page, with the game carrying on.
  const b = Tally.create();
  b.load(saved);
  b.push(batch([tick(90000)]), NOW + 90000);
  for (const id of [1, 2]) {
    a.fight(picked(id), now); b.fight(picked(id), NOW + 90000);
    const was = a.view(now, "fight");
    assert.ok(was.groups.length && was.downed.length);
    assert.deepStrictEqual(b.view(NOW + 90000, "fight"), was, "fight " + id);
  }
  b.fight(picked(0), NOW + 90000);
  assert.strictEqual(b.view(NOW + 90000, "fight").missing, true);
  assert.strictEqual(b.store(NOW + 90000) === null || b.store(NOW + 90000) === null, true);
});

test("reset_keeps_the_saved_fights", () => {
  const t = threeFights(), now = NOW + 83000;
  t.fight(picked(1), now);
  t.store(now);
  const was = t.view(now, "fight");
  t.reset();
  assert.deepStrictEqual(t.view(now, "fight"), was);
});

test("the_store_stays_small_and_drops_the_oldest", () => {
  const t = Tally.create(), ag = {...AG}, ev1 = [], fights = [];
  for (let i = 0; i < 45; i++) ag[100 + i] = {kind: "squad", name: `Pläyer Number ${i}`, account: `:Somebody Long.${1000 + i}`};
  for (let f = 0; f < 30; f++) {
    const base = 10000 + f * 60000;
    ev1.push(st(base, 2, "down"));
    for (let i = 0; i < 45; i++) ev1.push(rheal(base + 100 + i, 100 + i, 100 + i, 2, 1000 + i * 37 + f));
    ev1.push(st(base + 5000, 2, "up"));
    fights.unshift({id: 100 + f, end: NOW + base + 20000, duration_ms: 20000});
  }
  t.push({events: [tick(0), ...ev1, tick(2000000)], agents: ag, skills: SKILLS, missed: 0}, NOW + 2000000);
  t.fight({t: NOW + 2000000, live: "last", live_fight: 129, past: null, fights, fight: {duration_ms: 20000}}, NOW + 2000000);
  const o = t.store(NOW + 2000000), size = Buffer.byteLength(JSON.stringify(o));
  assert.ok(size <= 13000, `${size} bytes`);
  assert.ok(o.f.length >= 8, `${o.f.length} fights kept`);
  assert.deepStrictEqual(o.f.map(f => f[0]), fights.slice(0, o.f.length).map(f => f.id));
});

test("a_damaged_store_is_ignored", () => {
  for (const bad of [null, 5, {}, {v: 1, s: [], f: [[1]]}, {v: 1, s: [], f: 3}, {v: 1, s: [], f: [null]}]) {
    const t = Tally.create();
    t.load(bad);
    assert.deepStrictEqual(t.view(0, "fight").groups, []);
  }
});
