const test = require("node:test");
const assert = require("node:assert");
const S = require("./skills.js");

test("skills_list", () => {
  assert.deepStrictEqual(S.map(s => s.key), ["iol", "banner", "spirit"]);
  assert.deepStrictEqual(S.find(s => s.key === "iol").cast, [10244, 25541]);
  assert.deepStrictEqual(S.find(s => s.key === "banner").cast, [14419, 14569]);
  assert.deepStrictEqual(S.find(s => s.key === "spirit").cast, [12601]);
  assert.strictEqual(S.find(s => s.key === "iol").buffName, "Illusion of Life");
  for (const s of S) assert.ok(s.hitMs > 0 && s.saveMs > 0 && s.name && s.prof);
  const ids = S.flatMap(s => s.cast);
  assert.strictEqual(new Set(ids).size, ids.length, "no id in two skills");
});

test("manifest", () => {
  const m = require("./axidps-plugin.json");
  assert.deepStrictEqual([m.id, m.version, m.permissions], ["darkharasho.res-utility", "0.4.0", ["combat", "squad", "fight"]]);
  assert.strictEqual(m.network, undefined, "no network: text only");
  const w = m.windows[0];
  assert.deepStrictEqual([w.id, w.entry, w.open, w.place, w.description],
    ["board", "window.html", false, "beside-meter", "res skills cast and saved, downed healing and hand res"]);
  assert.deepStrictEqual(w.settings, [{key: "show", type: "choice", label: "Show", options: ["Fight", "Session"], default: "Fight"}]);
});

test("each_skill_has_a_bundled_icon", () => {
  const fs = require("fs"), path = require("path");
  assert.deepStrictEqual(S.map(s => s.icon), ["icons/iol.png", "icons/banner.png", "icons/spirit.png"]);
  for (const s of S) assert.ok(fs.statSync(path.join(__dirname, s.icon)).size > 0, s.icon);
  const wf = fs.readFileSync(path.join(__dirname, ".github/workflows/release.yml"), "utf8");
  assert.ok(/zip [^\n]*\bicons\b/.test(wf), "the release zip carries icons/");
});
