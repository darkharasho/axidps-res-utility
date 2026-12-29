// Writes dev/preview.html: the real window with a stand-in SDK and a sample fight, for checking the
// look and taking store screenshots outside the game. `node dev/preview.js`, then open the file.
"use strict";
const fs = require("fs"), path = require("path");
const dir = path.join(__dirname, "..");

const THEME = `<style>:root{--bg:#1b1f27;--bar:#232833;--raise:#2a303b;--line:#3a4150;--text:#d8dde6;--title:#fff;--dim:#8b93a3;` +
  `--accent:#e0a040;--bad:#e05a5a;--good:#6cc070;--rs:3px;--bw:1px;--rh:24px}` +
  `body{background:var(--bg);color:var(--text);font:13px sans-serif;margin:0;display:inline-block}` +
  `#tb{background:var(--bar);color:var(--title);font-weight:600;padding:5px 8px}</style><div id="tb">Res Utility</div>`;

// A squad of eight. Two mesmers on Illusion of Life, two warriors on Battle Standard, a druid on
// Spirit of Nature. Times are core ms; the fight starts at 1000.
function feed() {
  const names = ["Rin", "Jo", "Kael", "Mira", "Tov", "Ash", "Bex", "Cal"];
  const ag = {}, members = [];
  names.forEach((n, i) => {
    ag[i + 1] = {kind: "squad", name: n, account: ":" + n + "." + (i + 1), me: i === 0};
    members.push({account: ":" + n + "." + (i + 1), name: n, me: i === 0, group: 1, here: true, state: "up"});
  });
  ag[40] = {kind: "npc", name: "Spirit of Nature", master: 7};
  const ev = []; let seq = 0, t = 1000;
  const e = (dt, o) => { t += dt; ev.push(Object.assign({seq: ++seq, t, dst: 0}, o)); };
  const down = (who, dt = 300) => e(dt, {type: "state", src: who, state: "down"});
  const up = (who, dt = 300) => e(dt, {type: "state", src: who, state: "up"});
  const cast = (who, skill, dt = 400) => e(dt, {type: "cast", src: who, skill});
  const iol = (from, to, dt = 200) => e(dt, {type: "buff", src: from, dst: to, skill: 10346, duration: 3000});
  const strike = dt => e(dt, {type: "strike", src: 1, dst: 99, skill: 1, value: 900});
  const gap = () => strike(7000);
  const heal = (from, to, value, relayed, dt = 300) => e(dt, Object.assign({type: "heal", src: from, dst: to, skill: 5, value, barrier: 0}, relayed ? {relayed: true, sender: from, downed: true} : {}));
  const pulse = (who, to, dt = 750) => e(dt, {type: "cast", src: who, dst: to, skill: 1066});
  // Rin: three banners, five stand-ups, four of them stay up.
  down(4); down(5); down(6); cast(1, 14419); up(4, 900); up(5, 300); up(6, 300); gap();
  down(3); down(8); cast(1, 14419); up(3, 1200); up(8, 200); down(8, 2000); gap();
  cast(1, 14419); gap();
  // Kael: two banners, one stand-up.
  down(2); cast(3, 14419); up(2, 1500); gap(); cast(3, 14419); gap();
  // Jo: two IoLs over four downs, all saved. Cal: one IoL, one hit, lost.
  down(4); down(5); down(6); cast(2, 10244); iol(2, 4); iol(2, 5); iol(2, 6); up(4, 800); up(5, 100); up(6, 100); gap();
  down(7); cast(2, 10244); iol(2, 7); up(7, 900); gap();
  down(3); cast(8, 10244); iol(8, 3); down(3, 1200); gap();
  // Bex: Spirit of Nature twice, two stand-ups.
  down(1); down(5); cast(40, 12601); up(1, 1200); up(5, 200); gap(); cast(40, 12601); gap();
  // Downed healing: Rin (you) and Jo (sharing over the relay) heal a downed Ash; Tov revives him by hand.
  down(6); heal(1, 6, 3200); heal(2, 6, 5400, true); pulse(5, 6); heal(1, 6, 2100); pulse(5, 6); pulse(5, 6); up(6, 300); gap();
  // Rin revives Cal from dead, and Tov picks up Mira.
  down(8); e(500, {type: "state", src: 8, state: "dead"}); pulse(1, 8); pulse(1, 8); pulse(1, 8); up(8, 400); gap();
  down(4); heal(2, 4, 1800, true); pulse(5, 4); pulse(5, 4); up(4, 300); gap();
  return {members, batch: {agents: ag, skills: {10346: "Illusion of Life"}, missed: 0, events: ev}};
}

const sdk = `<script>
const H = {};
let SETTINGS = {show: "Fight"};
window.axidps = {on(t, f) { (H[t] = H[t] || []).push(f); },
  ready(f) { setTimeout(() => { f({plugin: "darkharasho.res-utility", window: "board", api: 1, permissions: []}); run(); }, 0); },
  events: ["combat", "squad", "fight"], esc: s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]),
  fmt: n => n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e4 ? (n / 1e3).toFixed(1) + "k" : n.toLocaleString("en-US"),
  clock: ms => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); },
  settings: {get: () => SETTINGS, set(o) { SETTINGS = o; }}, window: {setStatus() {}}};
const emit = (t, v) => (H[t] || []).forEach(f => f(v));
function run() {
  const F = (${feed.toString()})();
  emit("settings", SETTINGS);
  emit("squad", {members: F.members, fight: {active: false}});
  emit("combat", {agents: F.batch.agents, skills: {}, missed: 0, events: [{seq: 0, t: 900, type: "strike", src: 1, dst: 99, skill: 1, value: 1}]});
  emit("squad", {members: F.members, fight: {active: true}});
  emit("combat", F.batch);
  emit("squad", {members: F.members, fight: {active: false}});
  // The fight has ended: everyone shows.
  emit("fight", {live: "last", state: "last", past: null, live_fight: null, fights: [], players: [], fight: {duration_ms: 1000}});
  if (location.search.includes("open")) document.querySelector('[data-row="banner|:Rin.1"]').dispatchEvent(new MouseEvent("mousedown", {bubbles: true, button: 0}));
}
</script>`;

const html = fs.readFileSync(path.join(dir, "window.html"), "utf8")
  .replace(`<script src="/_sdk/axidps.js"></script>`, sdk + THEME)
  .replace(`src="skills.js"`, `src="../skills.js"`).replace(`src="tally.js"`, `src="../tally.js"`)
  .replace(`<meta charset="utf-8">`, `<meta charset="utf-8"><base href="../">`)
  .replace(`src="../skills.js"`, `src="skills.js"`).replace(`src="../tally.js"`, `src="tally.js"`);
fs.writeFileSync(path.join(__dirname, "preview.html"), html);
console.log("wrote dev/preview.html");
