/* The page's own logic, run outside a browser. See harness.mjs for what a
   browser provides and what is stubbed in its place. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { load } from "./harness.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const run = load();
const json = (expression) => JSON.parse(run(`JSON.stringify(${expression})`));

test("a saved event is read into a day, a span, a color and two lines", () => {
  const parsed = json(`readEvents([{day: "Mon", startTime: "17:15", endTime: "18:15",
                                    backgroundColor: "#F6F2C1", textColor: "",
                                    label: "Dance training", note: "Studio 2 · Maret"}])`);
  assert.equal(parsed.errors.length, 0);
  /* The id is the event's own and is not in what was handed in, so it is
     checked for shape and then set aside. */
  const read = parsed.events[0];
  assert.equal(read.id, "", "an event given no id is read without one");
  delete read.id;
  assert.deepEqual(read, { day: 0, a: 1035, z: 1095, fg: null,
                           bg: "#F6F2C1", label: "Dance training",
                           note: "Studio 2 · Maret", mine: true });
  // One that carries an id keeps it, because the calendar names it by that.
  assert.equal(json(`readEvents([{id: "abc123", day: "Mon", startTime: "17:15",
                                  endTime: "18:15", label: "x"}]).events[0].id`),
               "abc123");
  // The second line is the reader's to leave out.
  const bare = json(`readEvents([{day: "Mon", startTime: "17:15", endTime: "18:15",
                                  backgroundColor: "#F6F2C1", label: "Dance"}])`);
  assert.equal(bare.events[0].note, "");
});

test("every weekday key lands on the right day", () => {
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((key, i) => {
    const parsed = json(`readEvents([{day: ${JSON.stringify(key)},
                                      startTime: "9:00", endTime: "10:00", backgroundColor: "#ff0000"}])`);
    assert.equal(parsed.errors.length, 0, key);
    assert.equal(parsed.events[0].day, i, key);
  });
});

test("an event that cannot be drawn is reported, not dropped in silence", () => {
  const bad = [{ day: "Xxx", startTime: "9:00", endTime: "10:00" },
               { day: "Mon", startTime: "25:00", endTime: "26:00" },
               { day: "Mon", startTime: "18:00", endTime: "17:00" },
               { day: "Mon", startTime: "9:00", endTime: "9:00" },
               { day: "Mon", startTime: "9:00", endTime: "10:00", backgroundColor: "notacolor" }];
  for (const ev of bad) {
    const parsed = json(`readEvents([${JSON.stringify(ev)}])`);
    assert.equal(parsed.events.length, 0, JSON.stringify(ev));
    assert.equal(parsed.errors.length, 1, JSON.stringify(ev));
  }
});

test("a saved event of the wrong shape is dropped on the way in", () => {
  /* readEvents complains about what the table could have produced; oneEvent
     throws out what could only come from a hand-edited file or a link. */
  for (const raw of [null, "Mon 9:00", 42, [], { day: "Mon" },
                     { day: "Mon", startTime: "9:00" }]) {
    assert.equal(json(`oneEvent(${JSON.stringify(raw)})`), null, JSON.stringify(raw));
  }
  assert.deepEqual(json(`oneEvent({day: "Fri", startTime: "9:0", endTime: "10:00"})`), null);
  const kept = json(`oneEvent({day: "Fri", startTime: "9:00", endTime: "10:00",
                               backgroundColor: "nonsense", textColor: "#123",
                               label: 7})`);
  /* An event with no id of its own is given one here, once, and keeps it. */
  assert.match(kept.id, /^[a-z0-9]{8}$/, "no id was given: " + kept.id);
  delete kept.id;
  assert.deepEqual(kept,
    { day: "Fri", startTime: "09:00", endTime: "10:00", backgroundColor: "#DDDDDD",
      textColor: "#123", label: "", note: "" });
});

test("an event keeps the name it was given, and refuses a silly one", () => {
  /* The whole point of the id: it survives the reader editing the event, and
     every edit around it. A hand-edited file or an old link can carry anything
     in that field, and "undefined" is a string like any other — which is how a
     first attempt at this gave every event the same name. */
  const id = (raw) => json(`oneEvent(Object.assign(
      {day: "Fri", startTime: "9:00", endTime: "10:00"}, ${raw})).id`);
  assert.equal(id(`{id: "kept0001"}`), "kept0001");
  for (const silly of [`{}`, `{id: undefined}`, `{id: null}`, `{id: 7}`,
                       `{id: ""}`, `{id: "has spaces"}`, `{id: "UPPER"}`,
                       `{id: "x".repeat(40)}`, `{id: {}}`]) {
    assert.match(id(silly), /^[a-z0-9]{8}$/, silly);
  }
  // Two events made at once do not share a name.
  assert.notEqual(json(`newEventId()`), json(`newEventId()`));
});

test("only something that is plainly a color can be stored as one", () => {
  assert.deepEqual(json(`onlyColors({a: "#fff", b: "#AABBCC", c: "#12345678"})`),
                   { a: "#fff", b: "#AABBCC", c: "#12345678" });
  // A share link is not a way to write markup into the page.
  assert.deepEqual(json(`onlyColors({a: 'x"><img src=x onerror=alert(1)>', b: "red", c: 5})`), {});
  // Nor by hiding a real color inside something longer: the whole value has
  // to be the color, not merely contain one.
  assert.deepEqual(json(`onlyColors({a: '#fff"><img src=x onerror=alert(1)>',
                                      b: 'url(#abc)', c: '#1234567', d: '#12'})`), {});
  // Stray spaces around one are just typing, and come off.
  assert.deepEqual(json(`onlyColors({a: "  #fff  "})`), { a: "#fff" });
});

test("the counter is told the school's own name, never the reader's", () => {
  // What a parent types is exactly what must not go out.
  run(`state.classes = {};
       myOwn().studentName = "Mari Maasikas";
       myOwn().schoolName = "Mari's school";
       myOwn().className = "Mari's class";
       state.showStudentName = true;
       window.goatcounter = { count: (label) => { globalThis.sent = label; } };
       globalThis.sent = null;
       countVisit();`);
  const sent = json(`sent`);
  const heading = json(`displayTitle(currentSchool(), currentClass())`);

  assert.ok(sent, "the visit was counted");
  assert.match(heading, /Mari Maasikas/);          // on screen, as asked
  assert.doesNotMatch(JSON.stringify(sent), /Mari/); // and nowhere in the beacon
  assert.equal(sent.referrer, "");

  // Enough to tell one class from another, since the counter keeps one title
  // per path and would otherwise show them all as one row.
  assert.match(sent.path, /^\/t\/[^/]+\/[^/]+$/);
  assert.ok(sent.title.includes(json(`currentSchool().l`)));

  // Same row whichever language the reader is in, or the label would flip.
  const inEnglish = run(`state.lang = "en"; globalThis.sent = null;
                         countVisit(); JSON.stringify(sent)`);
  const inEstonian = run(`state.lang = "et"; globalThis.sent = null;
                          countVisit(); JSON.stringify(sent)`);
  assert.equal(inEnglish, inEstonian);
  // English is the fixed one, even when the interface is not.
  assert.match(JSON.parse(inEstonian).title, /class /);
  assert.doesNotMatch(JSON.parse(inEstonian).title, /klass/);
});

test("one address however it was reached", () => {
  run(`window.goatcounter = { count: (o) => { globalThis.sent = o; } };`);
  const seen = new Set();
  for (const path of ["/t/", "/t", "/t/index.html", "/t/index.html/"]) {
    run(`location.pathname = ${JSON.stringify(path)}; countVisit();`);
    seen.add(json(`sent.path`));
  }
  run(`location.pathname = "/t/";`);
  assert.equal(seen.size, 1, [...seen].join(" vs "));
});

test("a build with no counter in it counts nothing", () => {
  run(`window.goatcounter = { count: () => { globalThis.sent = "sent"; } };
       globalThis.sent = null;
       const real = document.getElementById;
       document.getElementById = (id) => (id === "gc" ? null : real(id));
       try { countVisit(); } finally { document.getElementById = real; }`);
  assert.equal(json(`sent`), null);
});

test("nothing reaches the page as markup, in either view", () => {
  /* esc() sits at more than fifty call sites and was only ever tested on its
     own, so it could be deleted from any one of them unnoticed. This drives
     every channel that carries text — the school's own data, what the reader
     typed, and what a link can bring — through both renderers and looks at the
     result. state.subjects is written to directly on purpose: normalise and
     onlyColors keep it clean in real use, and esc() is what stands behind
     them if they ever stop. */
  const bad = 'x"><img src=x onerror=alert(1)>';
  const q = JSON.stringify(bad);
  for (const [school, klass] of [["68", "8"], ["99", "3.a"]]) {
    run(`state.school = ${JSON.stringify(school)}; state.class = ${JSON.stringify(klass)};
         state.subjectColorStyle = "custom";
         state.subjects = {Matemaatika: ${q}, Kunst: ${q}};
         state.classes = {};
         myOwn().studentName = ${q};
         myOwn().schoolName = ${q};
         myOwn().className = ${q};
         /* One long, one short: a short box draws its time and label together
            through a different line than a tall one. */
         myOwn().events = [
           {day: "Mon", startTime: "09:00", endTime: "10:00", backgroundColor: "#ff0000", textColor: "", label: ${q}},
           {day: "Mon", startTime: "11:00", endTime: "11:10", backgroundColor: "#0000ff", textColor: "", label: ${q}}];
         state.showStudentName = true; state.showSchool = true; state.showClass = true;
         printing = false; render(); renderLegend(currentClass().e);`);
    for (const id of ["grid", "foot", "subtitle", "legend"]) {
      const html = json(`(document.getElementById(${JSON.stringify(id)}).innerHTML || "")`);
      assert.doesNotMatch(html, /<img/, `${id} in school ${school} took markup`);
    }
    /* document.title is not markup — a browser shows it as text — so it is
       deliberately not escaped and not checked here. */
  }
  run(`state.school = "68"; state.class = "8"; state.subjects = {};
       state.classes = {}; state.showStudentName = false;
       state.subjectColorStyle = "custom"; render();`);
});

test("the school's own words are text too, everywhere they are shown", () => {
 for (const which of [0, 1]) {
  /* Day names, period labels, division and group names, the school's name and
     the line it prints under its timetable — all typed into aSc by someone at
     the school, all rendered into places the lesson boxes never reach. Made
     hostile for one pass and put back, so the ordinary fixture stays readable. */
  const bad = '<img src=x id=school>';
  const kept = json(`(() => {
    const s = DATA.schools[${which}], c = s.c[0];
    globalThis.saved = JSON.stringify([s.l, s.t, s.v, s.d, s.p, c.v, c.h, c.n]);
    /* The class name is school-typed too — one real class is called "Silva "
       — and it is put into option values and the picker key. */
    c.n = ${JSON.stringify(bad)} + "-cls";
    s.l = s.t = s.v = ${JSON.stringify(bad)};
    s.d = [{ i: 0, n: ${JSON.stringify(bad)} }];
    s.p = s.p.map(p => Object.assign({}, p, { l: ${JSON.stringify(bad)} }));
    s.ts = true; s.p[0].s = ${JSON.stringify(bad)}; s.p[0].e = ${JSON.stringify(bad)};
    c.v = [{ id: ${JSON.stringify(bad)}, groups: [${JSON.stringify(bad)}],
             l: ${JSON.stringify(bad)}, sj: [${JSON.stringify(bad)}] }];
    c.h["0"].b = [{ a: 1, n: ${JSON.stringify(bad)}, s: "10.20", e: "10.30",
                    m: 620, x: 630 }];
    state.school = s.n; state.class = c.n; printing = false;
    renderSchools(); renderClasses(); renderDivisions(); render();
    return ["grid", "divisions", "school", "klass", "subtitle", "foot"]
      .map(id => document.getElementById(id).innerHTML || "").join("|||");
  })()`);
  assert.doesNotMatch(kept, /<img/, "the school's own text reached the page as markup");
  assert.match(kept, /&lt;img/, "and it is there, escaped");
  run(`(() => {
    const s = DATA.schools[${which}], saved = JSON.parse(globalThis.saved);
    [s.l, s.t, s.v, s.d, s.p, s.c[0].v, s.c[0].h, s.c[0].n] = saved;
    state.class = s.c[0].n;
    s.ts = false;
    renderSchools(); renderClasses(); renderDivisions(); render();
  })()`);
 }
 run(`state.school = "68"; state.class = "8"; renderClasses(); renderDivisions(); render();`);
});

test("the fallback grid escapes everything it draws", () => {
  /* Two of the four real schools have no times and get this view, and none of
     it had ever been executed by a test — every esc() in it could be deleted
     unnoticed. Drive it with markup in each thing it renders. */
  const bad = 'x"><img src=x onerror=alert(1)>';
  run(`state.school = "99"; state.class = "3.a";
       state.subjectColorStyle = "custom"; state.subjects = {Matemaatika: ${JSON.stringify(bad)}};
       state.classes = {};
       myOwn().events = [{day: "Mon", startTime: "09:00", endTime: "10:00",
                          backgroundColor: "#ff0000", textColor: "", label: ${JSON.stringify(bad)}}];
       myOwn().studentName = ${JSON.stringify(bad)};
       state.showStudentName = true; printing = false; render();`);
  const html = json(`document.getElementById("grid").innerHTML`);
  assert.ok(html.includes("<table"), "the grid view really did render");
  assert.doesNotMatch(html, /<img/, "markup reached the page unescaped");
  assert.match(html, /&lt;img|&amp;lt;img/, "the payload is there, escaped");
  run(`state.school = "68"; state.class = "8"; state.subjects = {};
       state.classes = {}; state.showStudentName = false;
       state.subjectColorStyle = "custom"; render();`);
});

test("a link is read back exactly as it was written", () => {
  /* shareUrl and readUrl were never called by any test: renaming the fragment
     key in one of them broke every shared link with the suite still green. */
  run(`state.lang = "et"; state.showRoom = false;
       state.classes = {}; myOwn().studentName = "Mari";`);
  const link = json(`shareUrl()`);
  assert.match(link, /#s=/);
  const readBack = json(`(() => {
      // With the "#", as a browser has it: readUrl slices it off.
      location.hash = "#" + (shareUrl().split("#")[1] || "");
      return readUrl();
    })()`);
  assert.equal(readBack.lang, "et");
  assert.equal(readBack.showRoom, false);
  assert.deepEqual(readBack.classes, json(`({[classKey()]: {studentName: "Mari"}})`));
  run(`state.lang = "en"; state.showRoom = true; state.classes = {}; location.hash = "";`);
});

test("a link carries this class and no other", () => {
  run(`state.classes = {};
       for (const [key, name] of [["68/8", "Mari"], ["68/7", "Jaan"], ["99/3.a", "Liis"]]) {
         state.classes[key] = Object.assign(classDefaults(), {studentName: name});
       }
       state.school = "68"; state.class = "8";`);
  const carried = json(`JSON.parse(unb64url(shareUrl().split("#s=")[1])).classes`);
  assert.deepEqual(carried, { "68/8": { studentName: "Mari" } });
  // Emptied fields leave nothing behind at all.
  run(`state.classes = {}; myOwn().studentName = "   "; tidy();`);
  assert.equal(json(`("classes" in changedFromDefaults())`), false);
  run(`state.classes = {};`);
});

test("a hostile color in a link is dropped before it is stored", () => {
  /* Through the real ingestion path, not by calling the filter directly: the
     filter was tested and the call to it was not, so removing the call left
     markup sitting in localStorage with the suite green. */
  const hostile = JSON.stringify({ subjects: {
    Matemaatika: { style: "custom", backgroundColor: 'x"><img src=x>' },
    Bioloogia: { style: 'x"><img src=x>' },
    Kunst: { style: "school", backgroundColor: "#abc" } } });
  const merged = json(`applyShared(JSON.parse(${JSON.stringify(hostile)}), defaults())`);
  assert.deepEqual(merged.subjects, { Matemaatika: { style: "custom" },
                                      Kunst: { style: "school", backgroundColor: "#abc" } });
});

test("a link adds to the other classes rather than replacing them", () => {
  const link = JSON.stringify({ classes: { "68/8": { studentName: "Mari" } } });
  const merged = json(`applyShared(JSON.parse(${JSON.stringify(link)}),
      Object.assign(defaults(),
        {classes: {"68/7": Object.assign(classDefaults(), {studentName: "Jaan"})}}))`);
  assert.equal(merged.classes["68/7"].studentName, "Jaan");
  assert.equal(merged.classes["68/8"].studentName, "Mari");
});

test("a big link is compressed, a small one is left alone", () => {
  /* Not compression for its own sake: past about 2 kB there is no QR code that
     will hold the link, and a family that recolors a lot of subjects gets
     there. Small links gain nothing and are left plain, because gzip's header
     would make them longer. */
  const small = json(`packSettings(JSON.stringify({lang: "et"}))`);
  assert.match(small, /^s=/);
  assert.equal(json(`unpackSettings(${JSON.stringify(small)})`), '{"lang":"et"}');

  const heavy = JSON.stringify({ subjects: Object.fromEntries(
    Array.from({ length: 70 }, (_, i) =>
      ["Subject number " + i, { style: "custom", backgroundColor: "#0000" + (i % 90 + 10) }])) });
  const packed = json(`packSettings(${JSON.stringify(heavy)})`);
  assert.match(packed, /^z=/);
  assert.ok(packed.length < heavy.length / 3, `only got down to ${packed.length}`);
  assert.equal(json(`unpackSettings(${JSON.stringify(packed)})`), heavy);
});

test("a link written by the page is read back by the page", () => {
  // Both forms, through the real functions rather than the codec on its own.
  for (const name of ["Eva", "Eva".repeat(400)]) {
    run(`state.classes = {}; myOwn().studentName = ${JSON.stringify(name)};`);
    const link = json(`shareUrl()`);
    run(`location.hash = "#" + link.split("#")[1];`.replace("link", JSON.stringify(link)));
    assert.equal(json(`readUrl().classes[classKey()].studentName`), name,
                 `${name.length}-character name did not survive`);
  }
  run(`state.classes = {}; location.hash = "";`);
});

test("a fragment that is not ours is ignored, not thrown", () => {
  for (const hash of ["", "#", "#anchor", "#s=!!!!", "#z=notgzip", "#z=", "#s="]) {
    run(`location.hash = ${JSON.stringify(hash)};`);
    assert.equal(json(`readUrl()`), null, hash);
  }
  run(`location.hash = "";`);
});

test("the address the link uses survives a round trip through base64", () => {
  // The "url" in b64url: + / = have no business in a fragment.
  const encoded = json(`b64url("~~~\u00fc\u00e4>>>???")`);
  assert.doesNotMatch(encoded, /[+/=]/);
  assert.equal(json(`unb64url(${JSON.stringify(encoded)})`), "~~~üä>>>???");
});

test("a short color is still readable text on top of it", () => {
  // #000 is black; before it was understood, the label came out black on black.
  assert.equal(json(`readable("#000")`), "#FFFFFF");
  assert.equal(json(`readable("#fff")`), json(`readable("#ffffff")`));
  assert.equal(json(`readable("#000f")`), json(`readable("#000000")`));
  assert.equal(json(`readable("#000000ff")`), json(`readable("#000000")`));
  assert.equal(json(`readable("nonsense")`), "#14171A");
});

test("looking at a class does not add an empty note about it to the link", () => {
  run(`state.classes = {}; mine(); mine().studentName; mine().events;`);
  assert.deepEqual(json(`state.classes`), {});
  // Choosing something does record it, under this class and no other.
  run(`myOwn().studyGroups["Alfa/Beeta"] = "Alfa";`);
  assert.deepEqual(json(`Object.keys(state.classes)`), [json(`classKey()`)]);
  run(`state.classes = {};`);
});

test("settings of the wrong shape fall back to their defaults", () => {
  const got = json(`normalise({lang: "zz", showRoom: "yes", classes: [1, 2],
                               teacherNameStyle: "LOUD", subjectNameStyle: "short",
                               subjectColorStyle: "rainbow", showGroup: false})`);
  assert.equal(got.lang, "en");
  assert.equal(got.showRoom, true, "a string is not a checkbox");
  assert.deepEqual(got.classes, {}, "an array is not a map of classes");
  assert.equal(got.teacherNameStyle, "full", "a nonsense style falls back");
  assert.equal(got.subjectColorStyle, "custom", "an unknown style is not a style");
  assert.equal(got.subjectNameStyle, "short", "a valid value is kept");
  assert.equal(got.showGroup, false, "and so is a valid false");
});

test("a link survives the round trip, accents and all", () => {
  const original = '{"who":{"68/8":"Ere Õunapuu"},"lang":"et"}';
  assert.equal(run(`unb64url(b64url(${JSON.stringify(original)}))`), original);
});

test("overlapping boxes divide the column between them", () => {
  const packed = json(`pack([{a: 0, z: 60}, {a: 30, z: 90}, {a: 120, z: 180}])`);
  assert.deepEqual(packed.map(x => [x._lane, x._lanes]), [[0, 2], [1, 2], [0, 1]]);
});

test("a box that touches the one before it still gets the full width", () => {
  /* Ending exactly where the next begins is not an overlap. With a preceding
     overlap in the same cluster, treating it as one drew a box that clashes
     with nothing at half width. */
  const packed = json(`pack([{a: 0, z: 60}, {a: 30, z: 90}, {a: 90, z: 150}])`);
  assert.deepEqual(packed.map(x => [x._lane, x._lanes]), [[0, 2], [1, 2], [0, 1]]);
});

test("a whole-class lesson is mine because it says so, not by falling through", () => {
  /* The guard and the loop's own fallthrough give the same answer for an empty
     group list, so the test that named the guard did not exercise it. Give it
     a division whose groups it is not in, and only the guard can save it. */
  assert.equal(run(`visible({g: []}, {"A/B": "A"}, [{id: "d1", groups: ["A", "B"]}])`),
               true);
});

test("a lesson is mine when every division it belongs to matches a pick", () => {
  /* Keyed by the choice as the reader sees it — "A/B" — not by aSc's own
     division id, which means nothing to anyone reading the saved settings. */
  const divisions = `[{id: "d1", groups: ["A", "B"]}, {id: "d2", groups: ["X", "Y"]}]`;
  assert.equal(run(`visible({g: []}, {"A/B": "A"}, ${divisions})`), true,
               "a whole-class lesson is always mine");
  assert.equal(run(`visible({g: ["A"]}, {"A/B": "A"}, ${divisions})`), true);
  assert.equal(run(`visible({g: ["B"]}, {"A/B": "A"}, ${divisions})`), false);
  assert.equal(run(`visible({g: ["B"]}, {}, ${divisions})`), true,
               "with nothing picked, everything shows");
});

test("two pickers over one set of groups are answered apart", () => {
  /* A division the build split per subject offers the same codes twice, so
     neither the group list nor the groups on a lesson say which picker it
     answers to. The subject does, and the second half carries a key of its
     own. See split_by_subject in tt.py. */
  const divisions = `[{id: "d/E", groups: ["I A", "I B"], sj: ["Eesti keel"]},
                      {id: "d/I", groups: ["I A", "I B"], sj: ["Inglise keel"],
                       k: "Inglise keel: I A/I B"}]`;
  const picks = `{"I A/I B": "II", "Inglise keel: I A/I B": "I B"}`;
  assert.equal(run(`choiceKey({groups: ["I A", "I B"]})`), "I A/I B",
               "a division with no key of its own is filed under its groups");
  assert.equal(run(`choiceKey({groups: ["I A", "I B"], k: "x"})`), "x");
  // Estonian answers to the first pick, English to the second, and neither
  // pick reaches across.
  const shown = (subject, group) =>
    run(`visible({s: ${JSON.stringify(subject)}, g: [${JSON.stringify(group)}]},
                 ${picks}, ${divisions})`);
  assert.equal(shown("Eesti keel", "I A"), false, "not the Estonian pick");
  assert.equal(shown("Inglise keel", "I A"), false, "not the English pick");
  assert.equal(shown("Inglise keel", "I B"), true, "the English pick");
});

test("a division carrying several subjects still filters all of them", () => {
  /* The subject check must not narrow an ordinary division. Its subject list
     is built from the very lessons its groups carry, so every one of them is
     in it. */
  const divisions = `[{id: "d1", groups: ["HK1", "PK"],
                       sj: ["Hispaania keel", "Prantsuse keel"]}]`;
  const picks = `{"HK1/PK": "HK1"}`;
  assert.equal(run(`visible({s: "Hispaania keel", g: ["HK1"]}, ${picks}, ${divisions})`), true);
  assert.equal(run(`visible({s: "Prantsuse keel", g: ["PK"]}, ${picks}, ${divisions})`), false);
});

test("a link written before a school was split still finds its class", () => {
  /* ProTERA and the gümnaasium came out of one timetable and one entry in the
     dropdown. Every link shared before the split names the old entry, and the
     class is the half of it that still means something. */
  /* SCHOOLS is the array the page was loaded with, so the stand-in goes into
     it rather than over it, and the real one goes back at the end. */
  run(`globalThis.wasSchools = SCHOOLS.slice();
       SCHOOLS.length = 0;
       SCHOOLS.push(
         {n: "68", tt: "68", l: "ProTERA", b: true, sj: {},
          c: [{n: "8", e: [], v: [], h: {}, m: 0}]},
         {n: "68G", tt: "68", l: "TERA gümnaasium", b: true, sj: {},
          c: [{n: "G1K", e: [], v: [], h: {}, m: 0}]});`);
  run(`state.school = "68"; state.class = "G1K";`);
  assert.equal(json(`currentSchool().l`), "TERA gümnaasium",
               "the class did not carry the reader across");
  assert.equal(json(`currentClass().n`), "G1K");
  // A class the named school does hold is left exactly where it is.
  run(`state.school = "68"; state.class = "8";`);
  assert.equal(json(`currentSchool().l`), "ProTERA");
  // And a name nothing holds falls back rather than throwing.
  run(`state.school = "68"; state.class = "nope";`);
  assert.equal(json(`currentSchool().l`), "ProTERA");
  assert.equal(json(`currentClass().n`), "8");

  // Filed under the timetable, so the split renames nothing already saved.
  run(`state.school = "68G"; state.class = "G1K";`);
  assert.equal(json(`classKey()`), "68/G1K");
  run(`state.school = "68"; state.class = "8";`);
  assert.equal(json(`classKey()`), "68/8");

  run(`SCHOOLS.length = 0; SCHOOLS.push.apply(SCHOOLS, wasSchools);
       state.school = SCHOOLS[0].n; state.class = SCHOOLS[0].c[0].n;`);
});

test("an hour the school fills takes only the lessons it covers", () => {
  /* A concert is not a day off. TäheTERA's runs 9.15 to 10.15 and the school
     counts it as the first two lessons, which for most classes is one paired
     block and for the first years two singles — so the rule is overlap and not
     a count. */
  const instead = `[{d: "2026-12-16", a: 555, z: 615, n: "Jõulukontsert"}]`;
  const args = (a, z) => `icsRepeat(2, icsDay("2026-08-27"), icsDay("2026-12-18"),
                                    [], ${instead}, ${a}, ${z})`;
  const paired = json(args(540, 620));       // 9.00-10.20, one block of two
  assert.deepEqual(paired.skip.map(d => d.slice(0, 10)), ["2026-12-16"]);
  const early = json(args(540, 585));        // 9.00-9.45, a single
  assert.deepEqual(early.skip.map(d => d.slice(0, 10)), ["2026-12-16"]);
  const later = json(args(645, 690));        // 10.45-11.30, after it ends
  assert.deepEqual(later.skip, [], "a lesson after the hour was cancelled too");
  // Two reasons to skip a week do not skip it twice.
  const both = json(`icsRepeat(2, icsDay("2026-08-27"), icsDay("2026-12-18"),
                               ["2026-12-16"], ${instead}, 540, 620)`);
  assert.equal(both.skip.length, 1, "the same day was excluded twice");
});

const BS = String.fromCharCode(92);   // one backslash, unambiguously
const CRLF = "\r\n";

test("an event keeps its calendar name through every edit around it", () => {
  /* The reason the id exists, driven through the file the reader downloads and
     not through a name rebuilt here — an earlier version of this test built the
     identifier itself, so it went on passing with the old positional naming
     still in place and proved nothing. */
  const names = (ics, label) => ics.split("BEGIN:VEVENT")
    .filter(b => b.includes("SUMMARY:" + label))
    .map(b => b.match(/UID:(.*)/)[1].trim());
  run(`myOwn().events = [
         {id: "aaaa1111", day: "Mon", startTime: "16:00", endTime: "17:00",
          backgroundColor: "#DDDDDD", textColor: "", label: "Ujumine", note: ""},
         {id: "bbbb2222", day: "Mon", startTime: "18:00", endTime: "19:00",
          backgroundColor: "#DDDDDD", textColor: "", label: "Trenn", note: ""}];`);
  const before = json(`icsFile(true)`);
  assert.ok(before.includes("SUMMARY:Trenn"), "no events reached the file");
  const trenn = names(before, "Trenn");
  assert.equal(trenn.length, 1);

  /* The reader tidies up: the row above goes, and this one is renamed. Under
     the old naming both of those moved it. */
  run(`myOwn().events.shift();
       myOwn().events[0].label = "Trenn (uus)";
       myOwn().events[0].startTime = "18:30";`);
  const after = json(`icsFile(true)`);
  assert.deepEqual(names(after, "Trenn (uus)"), trenn,
                   "the event was renamed by an edit to its neighbour");
  assert.equal(names(after, "SUMMARY:Ujumine").length, 0);
  run(`myOwn().events = [];`);
});

test("the file is named after the school, the class and the child", () => {
  /* Google offers the filename when it makes a calendar, so this is what a
     household with two children reads to tell one from the other. */
  run(`myOwn().studentName = "Eva";`);
  assert.equal(json(`icsFileName()`), "Timetable-A-school-8-Eva-2026-08-24.ics");
  assert.equal(json(`icsCalendarName()`), "Timetable A school · 8 · Eva");
  // No name given is no part, not a gap in the middle of the name.
  run(`myOwn().studentName = "";`);
  assert.equal(json(`icsFileName()`), "Timetable-A-school-8-2026-08-24.ics");
  run(`myOwn().studentName = "   ";`);
  assert.equal(json(`icsFileName()`), "Timetable-A-school-8-2026-08-24.ics",
               "a name of nothing but spaces is no name");
  /* Estonian letters are folded rather than dropped: icsSafe on its own turns
     "gümnaasium" into "g-mnaasium", which is nobody's school. The calendar's
     own name keeps them, because a person reads that one. */
  assert.equal(json(`plainName("TERA gümnaasium Jüri Öösel Šašlõkk")`),
               "TERA gumnaasium Juri Oosel Saslokk");
  run(`myOwn().studentName = "Jüri";`);
  assert.match(json(`icsFileName()`), /-Juri-/);
  assert.match(json(`icsCalendarName()`), /Jüri/);
  run(`myOwn().studentName = "";`);
});

test("a reminder is set only where there is room for one", () => {
  /* The pause before the event has to be at least as long as the warning.
     A reminder that rings during a lesson is one the reader never sees. */
  const busy = `[{day: 0, a: 540, z: 870}]`;        // school until 14.30
  const room = (start, lead) => json(`alarmIsUseful(0, ${start}, ${lead}, ${busy})`);
  assert.equal(room(960, 30), true, "16.00, an hour and a half after school");
  assert.equal(room(900, 30), true, "15.00, exactly half an hour after");
  assert.equal(room(885, 30), false, "14.45, a quarter of an hour after");
  assert.equal(room(885, 15), true, "the same event with a shorter warning");
  // Another day is another day: Monday's lessons say nothing about Tuesday.
  assert.equal(json(`alarmIsUseful(1, 885, 30, ${busy})`), true);
  // Nothing before it at all: the pause runs back to the start of the day.
  assert.equal(json(`alarmIsUseful(0, 540, 120, [])`), true);
  assert.equal(json(`alarmIsUseful(0, 60, 120, [])`), false, "an hour past midnight");
  // Something still running when the event opens leaves no pause whatever.
  assert.equal(json(`alarmIsUseful(0, 900, 5, [{day: 0, a: 840, z: 960}])`), false);
  /* The pause is measured from what ends last, not from what ends first. An
     earlier gap in the day is not room before this event. */
  const two = `[{day: 0, a: 540, z: 600}, {day: 0, a: 940, z: 955}]`;
  assert.equal(json(`alarmIsUseful(0, 960, 30, ${two})`), false,
               "a wide gap earlier in the day is not a pause before this");
});

test("a reminder dodges the reader's other events too", () => {
  /* "No point if there is only a small break between events" — the events are
     the reader's own as much as the school's. */
  run(`myOwn().events = [
         {id: "eeee1111", day: "Mon", startTime: "16:00", endTime: "17:00",
          backgroundColor: "#DDDDDD", textColor: "", label: "Ujumine", note: ""},
         {id: "ffff2222", day: "Mon", startTime: "17:15", endTime: "18:00",
          backgroundColor: "#DDDDDD", textColor: "", label: "Trenn", note: ""}];`);
  const rings = (label, lead) => json(`(function () {
      var ics = icsFile(true, ${lead});
      var block = ics.split("BEGIN:VEVENT").filter(function (b) {
        return b.indexOf("SUMMARY:${label}") >= 0; })[0] || "";
      return block.indexOf("BEGIN:VALARM") >= 0;
    })()`);
  assert.equal(rings("Ujumine", 30), true, "an afternoon clear of everything");

  /* And the school's own lessons count as much as the reader's events. The
     class here is taught until 12.10, so an event at 12.25 has a quarter of an
     hour of pause and no more — driven through the file, because the rule is
     only worth anything if the lessons actually reach it. */
  run(`myOwn().events = myOwn().events.concat([
         {id: "gggg3333", day: "Mon", startTime: "12:25", endTime: "13:00",
          backgroundColor: "#DDDDDD", textColor: "", label: "Kohe", note: ""}]);`);
  assert.equal(rings("Kohe", 30), false, "a quarter of an hour after school");
  assert.equal(rings("Kohe", 15), true, "and the same event warned of sooner");

  assert.equal(rings("Trenn", 30), false,
               "a quarter of an hour after the event before it");
  assert.equal(rings("Trenn", 15), true, "and the same event warned of sooner");
  // Nothing at all when the reader has not asked for reminders.
  assert.equal(rings("Ujumine", 0), false);
  run(`myOwn().events = [];`);
});

test("the school's own lessons never ring", () => {
  /* Thirty notifications a week is a phone with notifications turned off. */
  run(`myOwn().events = [];`);
  const ics = json(`icsFile(true, 30)`);
  assert.ok(ics.includes("SUMMARY:Matemaatika"), "no lessons in the file");
  assert.ok(!ics.includes("BEGIN:VALARM"), "a lesson was given a reminder");
});

test("the calendar leaves out what the reader does not want in it", () => {
  run(`myOwn().events = [
         {id: "cccc3333", day: "Mon", startTime: "16:00", endTime: "17:00",
          backgroundColor: "#DDDDDD", textColor: "", label: "Ujumine", note: ""}];`);
  assert.ok(json(`icsFile(true)`).includes("SUMMARY:Ujumine"));
  assert.ok(!json(`icsFile(false)`).includes("SUMMARY:Ujumine"),
            "an event was exported after the reader said not to");
  // And the school's own hours are in it either way.
  assert.ok(json(`icsFile(false)`).includes("SUMMARY:Jõulukontsert"));
  run(`myOwn().events = [];`);
});

test("a lesson repeats weekly and stops at the end of the term", () => {
  /* The whole of the calendar export in one shape: when the first sitting is,
     when the last one is, and which weeks it skips. */
  const term = `{a: "2026-08-27", z: "2026-12-18",
                 x: ["2026-09-21", "2026-10-26", "2026-10-27", "2026-10-28",
                     "2026-10-29", "2026-10-30"]}`;
  // Monday. The term opens on a Thursday, so the first Monday is the 31st.
  const mon = json(`icsRepeat(0, icsDay("2026-08-27"), icsDay("2026-12-18"),
                              ${term}.x)`);
  assert.equal(json(`stampLocal(icsDay("${mon.first.slice(0,10)}"), 540)`),
               "20260831T090000", "the first Monday of the term");
  // Only the Mondays are skipped, and only the ones inside the term.
  assert.deepEqual(mon.skip.map(d => d.slice(0, 10)),
                   ["2026-09-21", "2026-10-26"]);
  // Friday: its last sitting is the term's own last day.
  const fri = json(`icsRepeat(4, icsDay("2026-08-27"), icsDay("2026-12-18"),
                              ${term}.x)`);
  assert.equal(fri.last.slice(0, 10), "2026-12-18");
  assert.deepEqual(fri.skip.map(d => d.slice(0, 10)), ["2026-10-30"],
                   "the Friday of the break week, and nothing else");
});

test("a lesson that never sits inside the term is not an event", () => {
  /* A one-day term on a Wednesday holds no Monday at all, and an event with
     no occurrence is a line in the file that no calendar can draw. */
  assert.equal(json(`icsRepeat(0, icsDay("2026-09-02"), icsDay("2026-09-02"), [])`),
               null);
});

test("a recurrence stops at a UTC instant, and the clocks change inside a term", () => {
  /* Estonia is +3 in September and +2 in December, and the autumn term crosses
     the change. A recurrence may only stop in UTC, so this is the one place
     the page has to know the offset — get it wrong and every lesson after
     October is an hour out. */
  assert.equal(json(`stampUtc(icsDay("2026-09-14"), 540)`), "20260914T060000Z",
               "September is summer time, +3");
  assert.equal(json(`stampUtc(icsDay("2026-12-14"), 540)`), "20261214T070000Z",
               "December is not, +2");
  // The clocks go back on the last Sunday of October, the day before the break.
  assert.equal(json(`lastSunday(2026, 10)`), 25);
  assert.equal(json(`summerTime(icsDay("2026-10-23"))`), true);
  assert.equal(json(`summerTime(icsDay("2026-10-27"))`), false);
});

test("the file escapes what the format reserves and folds by octets", () => {
  /* A subject can carry a comma and a room a semicolon, and both mean
     something else in a calendar file. */
  const esc = (input) => json(`icsText(${JSON.stringify(input)})`);
  assert.equal(esc("Kunst; ja, joonistamine"),
               "Kunst" + BS + "; ja" + BS + ", joonistamine");
  assert.equal(esc("kaks\nrida"), "kaks" + BS + "nrida");
  assert.equal(esc("pool" + BS + "pool"), "pool" + BS + BS + "pool");

  /* Folding counts octets, not letters. Estonian names are two octets each, so
     a line folded by length can break inside a letter and arrive as two
     broken ones. */
  const long = json(`icsFold("SUMMARY:" + "\u00fc".repeat(60))`);
  assert.ok(long.includes(CRLF + " "), "a long line was not folded at all");
  assert.equal(long.split(CRLF + " ").join(""),
               "SUMMARY:" + "\u00fc".repeat(60),
               "unfolding does not give back what went in");
  for (const line of long.split(CRLF + " ")) {
    assert.ok(new TextEncoder().encode(line).length <= 75,
              "a folded line is still too long: " + line);
  }
  // A line that fits is left exactly as it is.
  assert.equal(json(`icsFold("SUMMARY:Kunst")`), "SUMMARY:Kunst");
});

test("the same lesson keeps one name however the file is built again", () => {
  /* Why a second import corrects the week instead of drawing it twice. The
     name is the school's own id for the placed lesson, so it survives the
     lesson moving to another hour — which is the change most likely to happen
     mid-year. */
  const school = `{n: "103", tt: "103"}`, cls = `{n: "5.l"}`;
  const monday = `{i: "*117", d: 0, s: "Matemaatika", p: 7}`;
  const moved = `{i: "*117", d: 0, s: "Matemaatika", p: 3}`;
  assert.equal(json(`icsUid(${school}, ${cls}, ${monday})`),
               "117-0-103-5-l@little.tools");
  assert.equal(json(`icsUid(${school}, ${cls}, ${moved})`),
               json(`icsUid(${school}, ${cls}, ${monday})`),
               "an hour is not an identity");
  // A different day of the same card is a different event.
  assert.notEqual(json(`icsUid(${school}, ${cls}, {i: "*117", d: 2})`),
                  json(`icsUid(${school}, ${cls}, ${monday})`));
  // And so is the same card in another class: one aSc lesson serves several,
  // and a parent with two children may put both in one calendar.
  assert.notEqual(json(`icsUid(${school}, {n: "5.t"}, ${monday})`),
                  json(`icsUid(${school}, ${cls}, ${monday})`));
  /* Named after the timetable, not after the entry in the picker. Offering one
     timetable as two schools must not rename a reader's whole calendar. */
  assert.equal(json(`icsUid({n: "68G", tt: "68"}, {n: "G1K"}, ${monday})`),
               json(`icsUid({n: "68", tt: "68"}, {n: "G1K"}, ${monday})`));
});

test("minutes read back as the clock", () => {
  assert.equal(run(`hhmm(540)`), "9.00");
  assert.equal(run(`hhmm(1095)`), "18.15");
});

test("markup characters in school data cannot escape their attribute", () => {
  assert.equal(run(`esc('<b>"x"</b>')`), "&lt;b&gt;&quot;x&quot;&lt;/b&gt;");
  assert.equal(run(`esc("it's \\u0060quoted\\u0060")`), "it&#39;s &#96;quoted&#96;");
  assert.equal(run(`esc("A & B")`), "A &amp; B");
});

test("text is black or white, whichever can be read on the color", () => {
  assert.equal(run(`readable("#FFFFFF")`), "#14171A");
  assert.equal(run(`readable("#000000")`), "#FFFFFF");
  assert.equal(run(`readable("#83EC9B")`), "#14171A", "a light green takes dark text");
  assert.equal(run(`readable("#12345")`), "#14171A", "and nonsense does not throw");
});

test("boxes that merely touch do not fight for the column", () => {
  // 9-10 then 10-11 is not an overlap; giving them separate lanes would halve both.
  const packed = json(`pack([{a: 540, z: 600}, {a: 600, z: 660}])`);
  assert.deepEqual(packed.map(x => x._lanes), [1, 1]);
});

test("a lane is reused once it is free", () => {
  const packed = json(`pack([{a: 0, z: 60}, {a: 0, z: 120}, {a: 60, z: 90}])`);
  assert.equal(Math.max(...packed.map(x => x._lanes)), 2,
               "three boxes, but only two are ever concurrent");
});

test("the clock reads the way the timetable prints it", () => {
  assert.equal(run(`hhmm(570)`), "9.30");
  assert.equal(run(`hhmm(600)`), "10.00");
  assert.equal(run(`hhmm(0)`), "0.00");
});

test("a minute out of range is rejected, not rounded", () => {
  for (const ev of [{ day: "Mon", startTime: "9:99", endTime: "10:00" },
                    { day: "Mon", startTime: "9:00", endTime: "10:99" }]) {
    assert.equal(json(`readEvents([${JSON.stringify(ev)}])`).errors.length, 1,
                 JSON.stringify(ev));
  }
});

test("an event with no name is still an event", () => {
  /* Unlike the old typed lines, a row with an empty name is a perfectly good
     block of time — someone marking out a gap does not have to name it. */
  const parsed = json(`readEvents([{day: "Mon", startTime: "9:00", endTime: "10:00",
                                    backgroundColor: "#DDDDDD", label: ""}])`);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.events.length, 1);
});

test("a settings bag reaches normalise with its colors filtered", () => {
  const got = json(`normalise({subjects: {A: {backgroundColor: "#fff"},
                                          B: {backgroundColor: 'x"><img src=x>'},
                                          C: {style: "school"},
                                          D: {style: "nonsense"},
                                          E: "not an object"}})`);
  assert.deepEqual(got.subjects, { A: { backgroundColor: "#fff" }, C: { style: "school" } });
});

test("a subject can differ from what every other subject is doing", () => {
  /* The gap the per-subject entry exists to close: the school's own colors
     throughout, with one subject pulled out. */
  run(`state.subjectColorStyle = "school";
       state.subjects = {Matemaatika: {style: "custom", backgroundColor: "#123456"}};`);
  assert.equal(json(`colorFor("Matemaatika").bg`), "#123456");
  assert.equal(json(`styleFor("Ajalugu")`), "school");
  // And the radios mean every subject, so they clear the exception.
  run(`(() => { state.subjectColorStyle = "palette";
       for (const e of Object.values(state.subjects)) delete e.style;
       tidySubjects(); })()`);
  assert.equal(json(`styleFor("Matemaatika")`), "palette");
  assert.deepEqual(json(`state.subjects`), { Matemaatika: { backgroundColor: "#123456" } },
                   "the color survives so switching back restores it");
  run(`state.subjects = {}; state.subjectColorStyle = "custom";`);
});

test("a color the reader picks is the color the box gets", () => {
  /* A row pinned to one of the other two answers kept that pin when a color
     was picked, so the color was stored and never drawn: the radio said "own
     colour" and the box stayed the school's. Picking a color is asking for
     that color, whatever the row said before. */
  for (const pinned of ["school", "palette"]) {
    run(`state.subjectColorStyle = "custom";
         state.subjects = {Matemaatika: {style: ${JSON.stringify(pinned)}}};
         setColor("Matemaatika", "#123456");`);
    assert.equal(json(`colorFor("Matemaatika").bg`), "#123456", pinned);
  }
  /* And the pin goes, because "custom" is what every subject is already
     doing. An entry that says what the switch says is an entry saying
     nothing. */
  assert.deepEqual(json(`state.subjects.Matemaatika`), { backgroundColor: "#123456" });
  run(`state.subjects = {}; state.subjectColorStyle = "custom";`);
});

test("the README describes the settings that actually exist", () => {
  /* The shape is what a reader sees in the Advanced box, so the documented
     version has to be the real one — a renamed field with the old name still
     written down is worse than no documentation. */
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const block = /## The settings, as they are stored[\s\S]*?```json\n([\s\S]*?)```/
                  .exec(readme);
  assert.ok(block, "the settings section has gone");
  const shown = JSON.parse(block[1]);
  assert.deepEqual(Object.keys(shown).sort(), json(`Object.keys(defaults())`).sort());
  /* The written form leaves empty fields out, so the example shows a subset —
     but never a field that does not exist. */
  const real = json(`Object.keys(classDefaults())`);
  for (const key of Object.keys(shown.classes["68/8"])) {
    assert.ok(real.includes(key), `no such per-class setting: ${key}`);
  }
  // And it survives being read back in as settings.
  const back = json(`normalise(${JSON.stringify(shown)})`);
  assert.equal(back.subjectColorStyle, shown.subjectColorStyle);
  assert.deepEqual(back.subjects, shown.subjects);
  assert.equal(back.classes["68/8"].studentName, "Eva");
  assert.equal(back.classes["68/8"].events.length, 1);
  assert.deepEqual(back.classes["68/8"].studyGroups,
                   { "Alfa/Beeta/Gamma": "Beeta", "8.1/8.2/8.3/8.4": "8.1" });
});

test("nothing empty is written down", () => {
  /* In memory every field is there so no reader has to check; on the way out
     the empty ones go, because a file full of "" and {} is harder to read. */
  const written = json(`slim(Object.assign(defaults(), {
    classes: {"68/8": Object.assign(classDefaults(), {studentName: "Eva"})},
    subjects: {Ajalugu: {style: "custom", backgroundColor: "#123456", textColor: ""}}
  }))`);
  assert.deepEqual(Object.keys(written.classes["68/8"]), ["studentName"]);
  assert.deepEqual(written.subjects.Ajalugu,
                   { style: "custom", backgroundColor: "#123456" });
  assert.ok(!("classes" in json(`slim({classes: {}})`)));
  // false and 0 are values, not emptiness.
  assert.deepEqual(json(`slim({showRoom: false, n: 0})`), { showRoom: false, n: 0 });
  // And it survives being read back.
  const back = json(`normalise(${JSON.stringify(written)})`);
  assert.equal(back.classes["68/8"].schoolName, "", "the default is put back");
  assert.deepEqual(back.classes["68/8"].studyGroups, {});
});

test("a class is offered under its label and filed under its name", () => {
  /* A school that names its classes after their teacher carries a label saying
     the year as well. The reader picks the label, but everything the page files
     under a class — the link, their own settings, the visit count — has to keep
     using the name, or a label added later loses all of it. */
  const own = load();
  const pick = (expression) =>
    JSON.parse(own(`JSON.stringify(${expression})`));
  own(`currentSchool().c[0].d = "1. Maarja"; renderClasses();`);
  const html = pick(`document.getElementById("klass").innerHTML`);
  const first = html.split("</option>")[0];
  assert.match(first, />1\. Maarja$/, "the picker did not show the label");
  assert.match(first, new RegExp('value="' + pick(`currentSchool().c[0].n`) + '"'),
               "the picker did not carry the name");
  // And the key the settings are filed under is the name, label or no label.
  assert.doesNotMatch(pick(`classKey()`), /1\. Maarja/);
});

test("a sheet the reader types is held inside the paper edge", () => {
  /* The number is typed, not picked, so it is the one setting a reader can put
     nonsense into. Nought millimetres would leave the fitter nothing to fit
     into, and a sheet wider than the paper edge leaves would print off the page
     — which cost a second sheet of paper before this held it in.

     The paper edge caps the sheet without ever shrinking one that already fits:
     that is the whole difference between the two settings. */
  assert.equal(json(`defaults().printSheet`), "a4", "a sheet is cut by default");
  assert.equal(json(`normalise({printSheet: "ipad11a16"}).printSheet`), "ipad11a16");
  assert.equal(json(`normalise({printSheet: "nosuchthing"}).printSheet`), "a4");

  // At the narrowest edge, the A4 page less 5mm at each end.
  const at = (margin, extra) => json(
    `JSON.stringify(normalise({printMargin: ${margin}, ${extra}}))`);
  assert.equal(JSON.parse(at(5, `printWidth: 287`)).printWidth, 287);
  assert.equal(JSON.parse(at(5, `printHeight: 200`)).printHeight, 200);
  // Past it, brought back to the largest that fits rather than refused.
  assert.equal(JSON.parse(at(5, `printWidth: 400`)).printWidth, 287);
  assert.equal(JSON.parse(at(5, `printHeight: 999`)).printHeight, 200);
  // A wider edge leaves less paper, so the same number is held to less.
  assert.equal(JSON.parse(at(14, `printWidth: 287`)).printWidth, 269);
  assert.equal(JSON.parse(at(14, `printHeight: 200`)).printHeight, 182);
  // And too small to hold a week comes up to the smallest that can. A week
  // fits in 60mm of height at about eight point, so the floor is 50.
  assert.equal(JSON.parse(at(5, `printWidth: 4`)).printWidth, 50);
  assert.equal(JSON.parse(at(5, `printHeight: -5`)).printHeight, 50);
  // An emptied box keeps the size that was in force.
  assert.equal(JSON.parse(at(5, `printWidth: null`)).printWidth, 210);
});

test("every sheet on offer fits the paper at the widest edge", () => {
  /* A named sheet is a real object's size, so it is never trimmed to fit — a
     line drawn short of an iPad would cut a sheet that does not go where the
     iPad goes. Which means a sheet that cannot fit must not be offered at all,
     and this is where a new one that cannot gets caught. */
  const own = load();
  const widest = JSON.parse(own(`JSON.stringify(Math.max(...MARGINS))`));
  const room = [297 - 2 * widest, 210 - 2 * widest];
  const sizes = JSON.parse(own(`JSON.stringify(SHEET_MM)`));
  assert.ok(Object.keys(sizes).length, "no named sheets to check");
  for (const [name, [w, h]] of Object.entries(sizes)) {
    assert.ok(w <= room[0], `${name} is ${w}mm wide, the paper leaves ${room[0]}`);
    assert.ok(h <= room[1], `${name} is ${h}mm tall, the paper leaves ${room[1]}`);
  }
});

test("only a sheet smaller than the page is cut out of it", () => {
  /* The A4 setting is the page itself, so there is nothing to cut and no line
     to draw. Anything else is a box on that page. */
  const own = load();
  const cut = (sheet) => {
    own(`state.printSheet = ${JSON.stringify(sheet)};`);
    return JSON.parse(own(`JSON.stringify(cutSheet())`));
  };
  assert.equal(cut("a4"), null, "A4 is the page, not a sheet cut out of it");
  assert.deepEqual(cut("ipad11a16"), [248.6, 179.5]);
  // Their own size is whatever the two boxes say.
  own(`state.printWidth = 200; state.printHeight = 120;`);
  assert.deepEqual(cut("custom"), [200, 120]);
});

test("the picker offers every sheet the settings accept", () => {
  /* The list and the values normalise takes are one list, so a sheet cannot be
     offered that a saved link would then refuse. */
  const own = load();
  own(`renderSheets();`);
  const html = own(`document.getElementById("printSheet").innerHTML`);
  const values = [...html.matchAll(/value="([^"]*)"/g)].map(m => m[1]);
  assert.deepEqual(values, JSON.parse(own(`JSON.stringify(SHEETS)`)));
  assert.equal(values.length, 3);
  // Whether the two millimetre boxes are dimmed is a real class on a real
  // element, which the stub does not keep. A browser test checks that.
});

test("the type can be asked for smaller than the page draws it", () => {
  /* The steps under a hundred are what a small sheet needs. A name the box
     cannot fit is cut with an ellipsis, and on a 100 by 60 card twelve of the
     thirty-three names were cut at 90% against six at 70%. Fifty is the floor:
     six point is small print rather than a smudge, and on a card that size it is
     the step that fits a room number beside the name. */
  const sizes = json(`SIZES`).map(Number);
  assert.ok(Math.min(...sizes) <= 70, "the type cannot be asked for smaller");
  assert.equal(Math.min(...sizes), 50, "the floor moved");
  assert.equal(Math.max(...sizes), 150);
  // Ordered, so the picker reads as a scale rather than a bag of numbers.
  assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b));
  // And every one of them is a size the settings will take back.
  for (const size of json(`SIZES`)) {
    assert.equal(json(`normalise({nameSize: ${JSON.stringify(size)}}).nameSize`),
                 size, size);
  }
});

test("a sheet smaller than the page is copied to fill it", () => {
  /* Somebody who asks for a card a third the size of the paper wants more than
     one card, and the rest of the sheet would go in the bin. So the page is
     filled, and the paper is turned when turning it fits more. */
  const own = load();
  const tiles = (w, h, margin) => JSON.parse(own(
    `state.printSheet = "custom"; state.printWidth = ${w};
     state.printHeight = ${h}; state.printMargin = ${margin || 5};
     JSON.stringify(tiling())`));

  // 100 by 60 gets six across a landscape page and eight down a portrait one.
  assert.deepEqual(tiles(100, 60), {portrait: true, cols: 2, rows: 4, count: 8});
  // And neither way round always wins.
  assert.deepEqual(tiles(90, 50), {portrait: false, cols: 3, rows: 4, count: 12});
  assert.deepEqual(tiles(105, 74), {portrait: false, cols: 2, rows: 2, count: 4});
  // A wider paper edge leaves less to fill, and can turn the sheet back.
  assert.equal(tiles(100, 60, 14).count, 6);
  assert.equal(tiles(100, 60, 14).portrait, false);
  // A sheet that fills the page on its own is drawn once, as it always was.
  assert.deepEqual(tiles(287, 200), {portrait: false, cols: 1, rows: 1, count: 1});
  // A4 itself is not a sheet cut out of anything.
  own(`state.printSheet = "a4";`);
  assert.equal(JSON.parse(own(`JSON.stringify(tiling())`)).count, 1);
});

test("the printer is never asked for paper it does not hold", () => {
  /* Every sheet is drawn on an A4 page. The rule the browser prints by says so
     whatever sheet is chosen, which is what keeps a home printer out of the
     argument — no custom paper size, and nothing to scale. The page can be
     turned to fit more copies on it, but it is still A4 either way round. */
  const own = load();
  const rule = () => own(`document.getElementById("pagerule").textContent`);
  for (const sheet of ["a4", "ipad11a16", "custom"]) {
    own(`state.printSheet = ${JSON.stringify(sheet)}; applyPageMargin();`);
    assert.match(rule(), /size: A4 (landscape|portrait)/, sheet);
  }
  // Turned only to fit more, and named rather than measured.
  own(`state.printSheet = "custom"; state.printWidth = 100;
       state.printHeight = 60; applyPageMargin();`);
  assert.match(rule(), /size: A4 portrait/, "the page did not turn to fit more");
  own(`state.printSheet = "a4"; applyPageMargin();`);
  assert.match(rule(), /size: A4 landscape/, "a whole page turned for nothing");
});

test("a group is offered by its teacher and filed under its code", () => {
  /* A reader knows who teaches them, not that the school calls them "HK1". So
     the option says the teacher — but the value has to stay the code, because
     that is what the pick is stored under and what a shared link carries. */
  const own = load();
  own(`currentClass().v[0].w = [[["Tamm Mari", ""]], [["Kask Kati", ""]]];
       renderDivisions();`);
  const html = own(`document.getElementById("divisions").innerHTML`);
  assert.match(html, />A \(Mari Tamm\)</, "the option did not name the teacher");
  assert.match(html, /value="A"/, "the option did not carry the code");

  // The name goes the way round the reader asked for, as in a lesson box.
  own(`state.teacherNameOrder = "last"; renderDivisions();`);
  assert.match(own(`document.getElementById("divisions").innerHTML`),
               />A \(Tamm Mari\)</, "the picker ignored the name order");
});

test("a group with no teacher to name is offered by its code alone", () => {
  /* Past a few names the list stops being a hint, and the generator sends
     nothing rather than a class register. The option is then the bare code. */
  const own = load();
  own(`currentClass().v[0].w = 0; renderDivisions();`);
  assert.match(own(`document.getElementById("divisions").innerHTML`),
               />A</, "the bare code went missing");
  assert.equal(own(`String(document.getElementById("divisions").innerHTML
                           .indexOf("("))`), "-1", "something was said anyway");
});

test("a group taught by two says which of them takes what", () => {
  const own = load();
  own(`currentClass().v[0].w = [[["Tamm Mari", "Mat"], ["Kask Kati", "Kun"]], []];
       renderDivisions();`);
  assert.match(own(`document.getElementById("divisions").innerHTML`),
               />A \(Mat: Mari Tamm, Kun: Kati Kask\)</);
});

test("a pick left over from a renamed group hides nothing", () => {
  /* Renaming a study group renames the key its pick is filed under, because the
     key is the list of groups in the division. A pick under the old key matches
     no division, and the reader is shown every group until they pick again.
     There is nothing to migrate it to: TäheTERA's old "HK" was a placeholder
     covering half of each group that replaced it. Showing everything is the only
     safe answer — an empty timetable would look like a school with no lessons. */
  const own = load();
  const shown = (expression) => JSON.parse(own(`JSON.stringify(${expression})`));
  const groupsDrawn = () => shown(`currentClass().e
      .filter(e => visible(e, mine().studyGroups, currentClass().v))
      .map(e => e.g.join("/"))`);

  own(`myOwn().studyGroups = {"HK/HK1/PK/SK": "HK"};`);
  assert.ok(groupsDrawn().includes("A"), "a group lesson went missing");

  // A pick that does match a division still rules the other groups out.
  own(`myOwn().studyGroups = {"A/B": "B"};`);
  assert.ok(!groupsDrawn().includes("A"), "the pick stopped filtering");
});

test("a class with no label of its own is called by its name", () => {
  assert.equal(json(`classLabel({n: "8"})`), "8");
  assert.equal(json(`classLabel({n: "8", d: ""})`), "8");
  assert.equal(json(`classLabel(null)`), "");
});

test("the two swatches in a legend row set different things", () => {
  /* Both are input[type=color] in the same row, and a handler bound by that
     alone caught the text one as well — picking a text color rewrote the
     background. They are told apart by class, and this is why. */
  run(`state.subjects = {}; state.subjectColorStyle = "custom";
       renderLegend(currentClass().e);`);
  const html = json(`document.getElementById("legend").innerHTML`);
  const swatches = (html.match(/type="color"/g) || []).length;
  const named = (html.match(/class="bgpick"|class="fgpick"/g) || []).length;
  assert.ok(swatches > 0, "the legend drew no swatches");
  assert.equal(named, swatches, "a color input in the legend with no class on it");

  // And each writes only its own field.
  run(`setColor("Ajalugu", "#123456");`);
  assert.deepEqual(json(`state.subjects.Ajalugu`), { backgroundColor: "#123456" });
  run(`setTextColor("Ajalugu", "#ff00ff");`);
  assert.deepEqual(json(`state.subjects.Ajalugu`),
                   { backgroundColor: "#123456", textColor: "#ff00ff" });
  run(`setTextColor("Ajalugu", "");`);
  assert.deepEqual(json(`state.subjects.Ajalugu`), { backgroundColor: "#123456" });
  run(`state.subjects = {};`);
});

test("every column has a heading and every heading a column", () => {
  /* The headings are markup in tt.py and the cells are built here, so the two
     can drift apart without either file looking wrong on its own. This reads
     the real headings and counts the cells the renderer actually produces. */
  const source = readFileSync(join(root, "tt.py"), "utf8");
  const heads = (id) => {
    const table = new RegExp("<tbody id=\"" + id + "\"", "");
    const upto = source.slice(0, source.search(table));
    const thead = upto.slice(upto.lastIndexOf("<thead>"));
    return (thead.match(/<th\b/g) || []).length;
  };

  run(`state.classes = {};
       myOwn().events = [{day: "Mon", startTime: "09:00", endTime: "10:00",
                          backgroundColor: "#DDDDDD", textColor: "", label: "x"}];
       renderEvents(); renderLegend(currentClass().e);`);

  for (const [id, what] of [["evrows", "my own events"], ["legend", "subjects"]]) {
    /* One row's worth: the stub keeps innerHTML as a string, so this counts
       from the markup rather than walking a DOM that is not there. */
    const cells = json(`document.getElementById(${JSON.stringify(id)})`
                       + `.innerHTML.split("<tr")[1].match(/<td\\b/g).length`);
    assert.equal(cells, heads(id), `${what}: ${cells} cells under ${heads(id)} headings`);
  }
  run(`state.classes = {};`);
});

test("changing a color redraws the sample beside it", () => {
  /* Neither table may be re-rendered while it is in use — the events table
     leaves itself alone while focus is inside it, the legend is skipped by
     paint() so an open color panel survives — so the sample has to be redrawn
     on its own. It was not, and sat showing the color before last. */
  const cell = `(() => {
    const host = {innerHTML: ""};
    globalThis.host = host;
    return {dataset: {i: "0"},
            querySelector: (s) => (s === ".sample" ? host : null)};
  })()`;

  run(`state.classes = {};
       myOwn().events = [{day: "Mon", startTime: "09:00", endTime: "10:00",
                          backgroundColor: "#DDDDDD", textColor: "", label: "x"}];
       globalThis.tr = ${cell};`);

  run(`rowChanged(tr, (ev) => { ev.backgroundColor = "#102030"; });`);
  assert.match(json(`host.innerHTML`), /#102030/, "the background did not reach the sample");

  run(`rowChanged(tr, (ev) => { ev.textColor = "#00ff00"; });`);
  const withText = json(`host.innerHTML`);
  assert.match(withText, /#00ff00/, "the text color did not reach the sample");

  run(`rowChanged(tr, (ev) => { ev.label = "Trenn"; ev.startTime = "07:30"; });`);
  const now = json(`host.innerHTML`);
  assert.match(now, /Trenn/, "the label did not reach the sample");
  assert.match(now, /7\.30/, "the time did not reach the sample");
  run(`state.classes = {};`);
});

test("a box looks the same however its text color was arrived at", () => {
  /* Choosing a text color is a choice about text. It used to draw a heavier
     border as well, so the same event changed shape depending on whether its
     color was picked or worked out. */
  const chosen = json(`sampleBox("#DDDDDD", "#333333", "9.00–9.45", "x", "")`);
  const worked = json(`sampleBox("#DDDDDD", readable("#DDDDDD"), "9.00–9.45", "x", "")`);
  const shape = (html) => html.replace(/color:#[0-9a-f]{3,8}/gi, "color:X");
  assert.equal(shape(chosen), shape(worked),
               "the two differ by more than the text color");
  assert.doesNotMatch(chosen, /border|outlined/);
});

test("a subject can be given a name of the reader's own", () => {
  /* The school's word for a subject is not always the word a family uses. The
     override wins over both the full name and the abbreviation, and an empty
     one means "use the school's". */
  run(`state.subjects = {}; state.subjectNameStyle = "full";`);
  assert.equal(json(`subjectLabel("Matemaatika", false)`), "Matemaatika");
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Mat", "the school's short form");

  run(`setSubjectLabel("Matemaatika", "Maths");`);
  assert.equal(json(`subjectLabel("Matemaatika", false)`), "Maths");
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Maths",
               "a name of your own is never abbreviated");
  assert.deepEqual(json(`state.subjects.Matemaatika`), { label: "Maths" });

  // A merged box renames each of its parts.
  assert.equal(json(`subjectName({s: "Matemaatika", S: ["Matemaatika", "Kunst"]}, false)`),
               "Maths + Kunst");

  run(`setSubjectLabel("Matemaatika", "   ");`);
  assert.deepEqual(json(`state.subjects`), {}, "an empty name leaves nothing behind");
});

test("a subject can be given a short name of the reader's own", () => {
  /* Two overrides, not one, because one word cannot be both: a reader who
     writes "Maths" for a wall chart wants "Ma" on a card. Writing either leaves
     the other alone. */
  run(`state = defaults(); state.subjects = {};`);
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Mat",
               "the school's abbreviation to begin with");

  run(`setSubjectShort("Matemaatika", "Ma");`);
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Ma");
  assert.equal(json(`subjectLabel("Matemaatika", false)`), "Matemaatika",
               "the long name was left alone");
  assert.deepEqual(json(`state.subjects.Matemaatika`), { short: "Ma" });

  run(`setSubjectLabel("Matemaatika", "Maths");`);
  assert.equal(json(`subjectLabel("Matemaatika", false)`), "Maths");
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Ma",
               "the short one still wins where the short one is wanted");

  /* A long name of your own with no short one still stands in for the short
     one. You wrote it as short as you wanted it, and the school's abbreviation
     of a word the school does not use is a name from neither. */
  run(`setSubjectShort("Matemaatika", "  ");`);
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Maths");
  assert.deepEqual(json(`state.subjects.Matemaatika`), { label: "Maths" });

  // And it survives a round trip through the settings.
  assert.deepEqual(json(`normalise({subjects: {Kunst: {short: "Ku"}}}).subjects`),
                   { Kunst: { short: "Ku" } });
  assert.deepEqual(json(`normalise({subjects: {Kunst: {short: "   "}}}).subjects`),
                   {}, "an empty one is nothing at all");
  run(`state = defaults(); state.subjects = {};`);
});

test("a break is renamed and recolored like a subject", () => {
  /* Breaks are drawn on the timetable, so they are the reader's to change too.
     They carry no groups and no room, but everything else is the same. */
  run(`state.subjects = {};`);
  assert.equal(json(`breakLabel("Vaba aeg")`), "Vaba aeg");
  // A school that writes a break as a list gets only the part before the comma.
  assert.equal(json(`breakLabel("Söömine, tiimitund, vaba aeg")`), "Söömine");
  run(`setSubjectLabel("Vaba aeg", "Free time");`);
  assert.equal(json(`breakLabel("Vaba aeg")`), "Free time");
  run(`setColor("Vaba aeg", "#123456");`);
  assert.equal(json(`colorFor("Vaba aeg").bg`), "#123456");
  run(`state.subjects = {}; state.subjectColorStyle = "custom";`);
});

test("a break keeps its hatch when it takes a color", () => {
  /* The stripes say "not a lesson". They are translucent now, so a color can
     sit under them, and the sample in the table wears the same class. */
  const hatched = json(`sampleBox("#123456", "#fff", "9.00–9.45", "Free time", "", "brk")`);
  const plain = json(`sampleBox("#123456", "#fff", "9.00–9.45", "Maths", "", "")`);
  assert.match(hatched, /class="ev brk"/);
  assert.doesNotMatch(plain, /brk/);
  // The color is named on its own, or the shorthand wipes the stripes out.
  assert.match(hatched, /background-color:#123456/);
  assert.doesNotMatch(hatched, /background:#/);
});

test("Cmd+P prepares the sheet, the same as the button does", () => {
  /* The print stylesheet applies either way. What did not happen on Cmd+P was
     the page switching into print mode, so the sheet went out with no QR code,
     no scaling, and the footer the screen uses. */
  const fire = (name) => run(
    `(window.__on[${JSON.stringify(name)}] || []).forEach(function (f) { f(); })`);

  assert.equal(json(`printing`), false);
  fire("beforeprint");
  assert.equal(json(`printing`), true, "the page did not enter print mode");
  fire("afterprint");
  assert.equal(json(`printing`), false, "the page stayed in print mode");

  // Firing it twice is not two renders, and it does not strand the page.
  fire("beforeprint");
  fire("beforeprint");
  assert.equal(json(`printing`), true);
  fire("afterprint");
  fire("afterprint");
  assert.equal(json(`printing`), false);
  assert.ok(json(`typeof enterPrint === "function" && typeof leavePrint === "function"`),
            "the button and the event share one path");
});

test("a link too long for a code leaves the corner empty", () => {
  /* It used to print the address as text instead. An address too long for a
     code is far too long for anybody to type, so that filled the corner with
     characters nobody would ever read. */
  run(`printing = true; qrSvg = function () { return ""; };
       renderFooter(DATA.schools[0]);`);
  const html = json(`document.getElementById("foot").innerHTML`);
  run(`printing = false;`);
  assert.ok(!html.includes("qrbox"), "no box with nothing in it");
  assert.ok(!html.includes("#s=") && !html.includes("#z="), "no address in the corner");
});

test("a subject shows the school's word for it, without the school's prefix", () => {
  run(`state.school = "68"; state.subjects = {};`);
  // Three strings, and they are not the same string.
  assert.equal(json(`subjectLabel("Gümn Matemaatika", false)`), "Matemaatika");
  assert.equal(json(`subjectLabel("Gümn Matemaatika", true)`), "Matem");
  // The twin taught in the grades below keeps its own abbreviation. This is
  // why the prefix comes off the name shown and not off the identity.
  assert.equal(json(`subjectLabel("Matemaatika", true)`), "Mat");
  assert.notEqual(json(`colorFor("Gümn Matemaatika").bg`),
                  json(`colorFor("Matemaatika").bg`));
  // A name of the reader's own beats both, and is keyed by the identity.
  run(`state.subjects = { "Gümn Matemaatika": { label: "Matsu" } };`);
  assert.equal(json(`subjectLabel("Gümn Matemaatika", false)`), "Matsu");
  assert.equal(json(`subjectLabel("Gümn Matemaatika", true)`), "Matsu");
  run(`state.subjects = {};`);
  // A subject with no prefix is untouched.
  assert.equal(json(`subjectLabel("Kunst", false)`), "Kunst");
});

test("the feedback panel sends exactly what it shows", () => {
  /* The one thing on this page that carries the reader's own words on
     purpose. What they are shown before pressing Send has to be what goes. */
  run(`state = defaults(); state.school = "68"; state.class = "8";
       myOwn().studentName = "Eva";
       document.getElementById("sayText").value = "Puder is hidden";
       document.getElementById("sayWithSettings").checked = true;
       refreshFeedbackPreview();`);
  const shown = json(`document.getElementById("sayShown").textContent`);
  assert.equal(shown, json(`JSON.stringify(feedbackPayload(), null, 2)`));
  assert.equal(json(`document.getElementById("sayPreview").hidden`), false);
  const body = JSON.parse(shown);
  assert.equal(body.kind, "feedback");
  assert.equal(body.text, "Puder is hidden");
  assert.equal(body.school, "68");
  /* Not scrubbed. They asked for their settings to go and can read every
     character of what goes, this name among them. */
  assert.equal(body.settings.classes["68/8"].studentName, "Eva");

  // Unchecked, the settings are not in it at all.
  run(`document.getElementById("sayWithSettings").checked = false;
       refreshFeedbackPreview();`);
  assert.equal(json(`document.getElementById("sayPreview").hidden`), true);
  assert.ok(!("settings" in JSON.parse(json(`JSON.stringify(feedbackPayload())`))),
            "the settings went without being asked for");
});

test("feedback with nothing written is not sent", async () => {
  run(`DATA.report = "/report"; window.__posted = null;
       document.getElementById("sayText").value = "   ";
       document.getElementById("sayMsg").textContent = "";`);
  await run(`sendFeedback()`);
  assert.equal(json(`window.__posted`), null);
  assert.equal(json(`document.getElementById("sayMsg").textContent`),
               json(`t("say.empty")`));
});

test("a very long message is cut before it leaves", () => {
  run(`document.getElementById("sayText").value = "x".repeat(5000);
       document.getElementById("sayWithSettings").checked = false;`);
  assert.equal(json(`feedbackPayload().text.length`), 2000);
});

test("a reader who wants an answer can leave a way back", () => {
  run(`state = defaults(); state.school = "68"; state.class = "8";
       document.getElementById("sayText").value = "Thursday lunch is wrong";
       document.getElementById("sayWithSettings").checked = false;
       document.getElementById("sayWho").value = "  Mari Tamm  ";`);
  // Trimmed, but not checked against any shape of an address. A name is
  // enough, and a mistyped address must not lose the message.
  assert.equal(json(`feedbackPayload().who`), "Mari Tamm");
  run(`document.getElementById("sayWho").value = "not@an@address";`);
  assert.equal(json(`feedbackPayload().who`), "not@an@address");
  // Empty, and the field is left out altogether rather than sent blank.
  for (const value of ["", "   "]) {
    run(`document.getElementById("sayWho").value = ${JSON.stringify(value)};`);
    assert.ok(!("who" in JSON.parse(json(`JSON.stringify(feedbackPayload())`))),
              `an empty contact was sent as ${JSON.stringify(value)}`);
  }
  // Long enough to be a paste rather than a contact, so it is cut.
  run(`document.getElementById("sayWho").value = "y".repeat(5000);`);
  assert.equal(json(`feedbackPayload().who.length`), 200);
  run(`document.getElementById("sayWho").value = "";`);
});

test("the contact is never kept anywhere the settings go", async () => {
  /* slim(state) is the shared link, the printed QR code and the browser
     store, all three. An address typed to get one answer must not ride into
     any of them. */
  run(`state = defaults(); state.school = "68"; state.class = "8";
       DATA.report = "/report"; window.__posted = null;
       document.getElementById("sayText").value = "Thursday lunch is wrong";
       document.getElementById("sayWho").value = "mari@example.test";
       document.getElementById("sayWithSettings").checked = true;`);
  await run(`sendFeedback()`);
  const posted = JSON.parse(json(`window.__posted.body`));
  assert.equal(posted.who, "mari@example.test");
  assert.ok(!JSON.stringify(posted.settings).includes("mari@example.test"),
            "the contact reached the settings");
  assert.ok(!JSON.stringify(JSON.parse(json(`JSON.stringify(slim(state))`)))
              .includes("mari@example.test"),
            "the contact reached slim(state)");
  // The message is cleared on the way out, the contact is not: a reader who
  // writes twice in one sitting should not type their address twice.
  assert.equal(json(`document.getElementById("sayText").value`), "");
  assert.equal(json(`document.getElementById("sayWho").value`),
               "mari@example.test");
  run(`document.getElementById("sayWho").value = "";`);
});

test("a fault report carries the shape of the settings, not the words", () => {
  /* The whole reason a report is allowed to carry the settings at all. Every
     one of these strings is something a reader typed. */
  const typed = ["Eva", "Dance training", "Eva's school", "Eva's class",
                 "Maths with Mrs Tamm"];
  run(`DATA.report = "/report";
       state = defaults();
       state.school = "68"; state.class = "8"; state.showTeacher = false;
       state.subjects = { Matemaatika: { label: "Maths with Mrs Tamm",
                                         backgroundColor: "#ff0000" } };
       state.classes = { "68/8": {
         studentName: "Eva", schoolName: "Eva's school", className: "Eva's class",
         events: [{ day: "Mon", startTime: "17:15", endTime: "18:15",
                    label: "Dance training", backgroundColor: "#00ff00" }] } };
       reportsSent = 0; reportsSeen.clear();
       report("error", new Error("boom"));`);
  const posted = json(`window.__posted`);
  assert.equal(posted.url, "/report");
  for (const word of typed) {
    assert.ok(!posted.body.includes(word), "the report carries " + word);
  }
  const sent = JSON.parse(posted.body);
  // The shape is what a fault has to be read against, so it must survive.
  assert.equal(sent.message, "boom");
  assert.equal(sent.settings.showTeacher, false);
  assert.equal(sent.settings.class, "8");
  assert.equal(sent.settings.subjects.Matemaatika.backgroundColor, "#ff0000");
  assert.equal(sent.settings.classes["68/8"].events.length, 1);
  assert.equal(sent.settings.classes["68/8"].events[0].startTime, "17:15");
  // A typed word leaves its length behind, and nothing else. The same length,
  // so the report weighs what the real one weighs.
  assert.equal(sent.settings.classes["68/8"].studentName, "XXX");
  assert.equal(sent.settings.classes["68/8"].events[0].label, "X".repeat(14));
  assert.equal(sent.settings.subjects.Matemaatika.label, "X".repeat(19));
  // The address holds the settings, so the address is not in the report.
  assert.ok(!("href" in sent), "no address");
  assert.equal(sent.path, "/t/");
});

test("a fault report never carries the address's own tail", () => {
  /* A browser names the file the fault was in, and for an error in this page
     that file is this page — fragment and all, which is where every setting
     lives. One real report arrived with 269 characters of a reader's settings
     in it. */
  run(`DATA.report = "/report"; reportsSent = 0; reportsSeen.clear();
       report("error", new Error("boom"),
              "https://little.tools/timetable#z=H4sIAAAAsettings");`);
  const sent = JSON.parse(json(`window.__posted`).body);
  assert.equal(sent.where, "https://little.tools/timetable");
  assert.ok(!JSON.stringify(sent).includes("H4sIA"), "the fragment went along");

  // A query string is the same kind of tail.
  run(`reportsSent = 0; reportsSeen.clear();
       report("error", new Error("boom2"), "https://little.tools/t?k=v#frag");`);
  assert.equal(JSON.parse(json(`window.__posted`).body).where, "https://little.tools/t");
});

test("a wallet extension's error is not this page's fault", () => {
  /* window.ethereum comes from something the reader installed. It is logged,
     because it did happen, and it does not wake anybody. */
  run(`DATA.report = "/report"; reportsSent = 0; reportsSeen.clear();
       report("error", new Error("undefined is not an object (evaluating " +
              "'window.ethereum.selectedAddress = undefined')"),
              "https://little.tools/timetable");`);
  const sent = JSON.parse(json(`window.__posted`).body);
  assert.equal(sent.opaque, 1, "an extension's error would have raised an alarm");

  // A real fault in this page's own code still does.
  run(`reportsSent = 0; reportsSeen.clear();
       report("error", new Error("cannot read properties of null"),
              "https://little.tools/timetable");`);
  assert.ok(!("opaque" in JSON.parse(json(`window.__posted`).body)),
            "a real fault was written off");
});

test("the browser's own bridge is not this page's fault either", () => {
  /* Word for word what Brave on an iPhone sent, and it raised the page-broke
     alarm. __gCrWeb is how Chromium on iOS reaches into the page; its script
     is evaluated here, so the browser blames this address for it. Nothing on
     this page can make that bridge exist. */
  run(`DATA.report = "/report"; reportsSent = 0; reportsSeen.clear();
       window.__posted = null;
       report("error", new Error("Can't find variable: __gCrWeb"),
              "https://little.tools/timetable:1:9");`);
  const sent = JSON.parse(json(`window.__posted`).body);
  assert.equal(sent.opaque, 1, "the browser's own bridge would raise an alarm");
  // Still logged: it did happen, and the line is the only way to see it.
  assert.equal(sent.message, "Can't find variable: __gCrWeb");
});

test("a script the browser hides the address of is not this page's fault", () => {
  /* Word for word what Safari 27 on a Mac sent, and it raised the page-broke
     alarm. webkit-masked-url is how Safari hides the address of a script it
     did not load from the page — an extension's content script, or a user
     script. This page's own code is inlined in the document, so every frame
     of ours names the document. */
  /* Wrapped, because run() evaluates in the page's own scope: a top-level
     `var mine` here shadowed the page's own mine() and broke twelve later
     tests. Nothing this test needs belongs in that scope. */
  run(`DATA.report = "/report"; reportsSent = 0; reportsSeen.clear();
       window.__posted = null;
       (function () {
         var hidden = new Error("undefined is not an object (evaluating 'e.useCache')");
         hidden.stack = "he@webkit-masked-url://hidden/:18:81058";
         report("rejection", hidden, "");
       })();`);
  const sent = JSON.parse(json(`window.__posted`).body);
  assert.equal(sent.opaque, 1, "an extension's fault would raise an alarm");
  // Still logged: it did happen, and the line is the only way to see it.
  assert.equal(sent.message,
               "undefined is not an object (evaluating 'e.useCache')");
  assert.ok(!("masked" in sent), "the check left a field behind in the report");

  /* Our own code, in a stack that also names a hidden frame, still alarms. An
     extension that monkey-patches something we call must not buy silence for
     a fault of ours underneath it. */
  run(`reportsSent = 0; reportsSeen.clear(); window.__posted = null;
       (function () {
         var both = new Error("boxBody is not a function");
         both.stack = ["he@webkit-masked-url://hidden/:18:81058",
                       "renderTimeline@https://example.test/t/:900:12"]
                      .join(String.fromCharCode(10));
         report("error", both, "");
       })();`);
  const ours = JSON.parse(json(`window.__posted`).body);
  assert.ok(!ours.opaque, "a fault of ours was written off as an extension's");
});

test("an error the browser will not describe is logged, not alarmed on", () => {
  /* A script from another origin gives "Script error." and nothing else. It
     came from the counter's script, and it is not something to be woken for. */
  run(`DATA.report = "/report"; reportsSent = 0; reportsSeen.clear();
       window.__posted = null; report("error", "Script error.", "");`);
  const opaque = JSON.parse(json(`window.__posted`).body);
  assert.equal(opaque.opaque, 1);
  assert.equal(opaque.where, "");

  // One that says where it happened is a real one, and is not marked.
  run(`reportsSent = 0; reportsSeen.clear(); window.__posted = null;
       report("error", new Error("boom"), "https://little.tools/timetable/:12:3");`);
  const real = JSON.parse(json(`window.__posted`).body);
  assert.ok(!("opaque" in real), "a readable error was written off as opaque");
  assert.equal(real.where, "https://little.tools/timetable/:12:3");
});

test("one fault is reported once, and a storm has a ceiling", () => {
  run(`DATA.report = "/report"; reportsSent = 0; reportsSeen.clear();
       window.__posted = null;
       report("error", new Error("same"));`);
  assert.ok(json(`window.__posted`), "the first one goes");
  run(`window.__posted = null; report("error", new Error("same"));`);
  assert.equal(json(`window.__posted`), null, "the second one does not");
  run(`window.__posted = null;
       for (let i = 0; i < 20; i++) report("error", new Error("n" + i));`);
  assert.equal(json(`reportsSent`), 5, "the cap holds");
});

test("with no endpoint the page reports nothing", () => {
  run(`DATA.report = ""; reportsSent = 0; reportsSeen.clear();
       window.__posted = null; report("error", new Error("quiet"));`);
  assert.equal(json(`window.__posted`), null);
  run(`DATA.report = "/report";`);
});

test("the address bar holds the link the Share button copies", () => {
  /* The panel tells the reader to copy the address instead of pressing the
     button. That is only true while the two strings are the same one. */
  run(`state.school = "68"; state.class = "8"; state.showTeacher = false;
       state.classes = { "68/8": { studentName: "Eva" } }; save();`);
  const address = json(`window.__address`);
  const shared = json(`shareUrl()`);
  assert.equal(address, shared);
  assert.ok(address.includes("#"), "the settings are in it");
  // And a page with nothing changed keeps a clean address.
  run(`state = defaults(); save();`);
  assert.equal(json(`window.__address`), "https://example.test/t/");
});

test("how long a lesson lasts is spelled out, and an exact hour drops the minutes", () => {
  run(`state = defaults(); state.lang = "en"; applyStrings();`);
  assert.equal(json(`durationText(45)`), "45 min");
  assert.equal(json(`durationText(60)`), "1 hour", "an exact hour kept its 0 min");
  assert.equal(json(`durationText(80)`), "1 hour 20 min");
  assert.equal(json(`durationText(120)`), "2 hours", "one and many read alike");
  assert.equal(json(`durationText(135)`), "2 hours 15 min");
  // Estonian counts one differently from many, so this cannot be an added s.
  run(`state.lang = "et"; applyStrings();`);
  assert.equal(json(`durationText(60)`), "1 tund");
  assert.equal(json(`durationText(120)`), "2 tundi");

  // On by default, and the switch takes it away without touching the clock.
  run(`state = defaults(); state.lang = "en"; applyStrings();`);
  assert.equal(json(`state.showDuration`), true);
  assert.equal(json(`clockText(540, 620)`), "9.00–10.20 (1 hour 20 min)");
  run(`state.showDuration = false;`);
  assert.equal(json(`clockText(540, 620)`), "9.00–10.20");

});

test("each end of the clock can go on its own", () => {
  /* A card the size of a bus ticket has room for one end, and which one is the
     reader's to say. The end kept alone keeps its dash: a bare "10.20" reads as
     a start, and a sheet that says only when lessons stop gives a reader nothing
     to read it against. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.showDuration = false;`);
  assert.equal(json(`state.showStart`), true, "both ends to begin with");
  assert.equal(json(`state.showEnd`), true);
  assert.equal(json(`clockText(540, 620)`), "9.00–10.20");

  run(`state.showEnd = false;`);
  assert.equal(json(`clockText(540, 620)`), "9.00");
  run(`state.showStart = false; state.showEnd = true;`);
  assert.equal(json(`clockText(540, 620)`), "–10.20", "which end is this?");

  /* Both gone, and the duration is all that is left. It loses the brackets it
     has nothing to sit beside. */
  run(`state.showEnd = false;`);
  assert.equal(json(`clockText(540, 620)`), "");
  run(`state.showDuration = true;`);
  assert.equal(json(`clockText(540, 620)`), "1 hour 20 min");
  run(`state.showStart = true;`);
  assert.equal(json(`clockText(540, 620)`), "9.00 (1 hour 20 min)");

  /* The fallback grid has no minutes to count with — a school lands there
     because it published none — so its clock is cut off the string the
     generator wrote. */
  run(`state = defaults();`);
  assert.equal(json(`slotClock("9.00–9.45")`), "9.00–9.45");
  run(`state.showEnd = false;`);
  assert.equal(json(`slotClock("9.00–9.45")`), "9.00");
  run(`state.showStart = false; state.showEnd = true;`);
  assert.equal(json(`slotClock("9.00–9.45")`), "–9.45");
  run(`state.showEnd = false;`);
  assert.equal(json(`slotClock("9.00–9.45")`), "");
  /* Anything not shaped like two ends goes through whole rather than cut in a
     guessed-at place. */
  run(`state = defaults(); state.showEnd = false;`);
  assert.equal(json(`slotClock("period 3")`), "period 3");
  run(`state = defaults();`);
});

test("a box says nothing where a part was switched off", () => {
  /* An empty part is left out rather than drawn empty. A reader who switched
     the clock off gets the name where the clock was, not a blank line above
     it — and a blank line in a box this size is the line the name needed. */
  run(`state = defaults(); state.lang = "en"; applyStrings();`);
  const body = (height, parts) =>
    json(`boxBody(${height}, ${JSON.stringify(parts)})`);

  const full = body(60, [{ role: "time", text: "9.00–9.45" },
                         { role: "name", text: "Matemaatika" },
                         { role: "detail", text: "204 · Mari Kask" }]);
  assert.deepEqual(full.lines, ["time", "name", "detail"]);
  assert.equal(full.packed, false);
  assert.match(full.html, /<div class="when">9\.00–9\.45<\/div>/);
  assert.match(full.html, /<div class="what">Matemaatika<\/div>/);
  assert.match(full.html, /<div class="who2">204 · Mari Kask<\/div>/);

  const noClock = body(60, [{ role: "time", text: "" },
                            { role: "name", text: "Matemaatika" },
                            { role: "detail", text: "204" }]);
  assert.deepEqual(noClock.lines, ["name", "detail"]);
  assert.ok(!noClock.html.includes("when"), "an empty clock kept its line");

  /* Nothing left at all is an empty box, not a box of empty divs. */
  assert.equal(body(60, [{ role: "name", text: "" }]).html, "");

  /* The quiet line is what a short box gives up first. Three tight lines come
     to 36, and 46 is where all three fit. */
  const short = body(40, [{ role: "time", text: "9.00" },
                          { role: "name", text: "Matemaatika" },
                          { role: "detail", text: "204" }]);
  assert.deepEqual(short.lines, ["time", "name"]);
});

test("everything the reader left on can share one line", () => {
  /* On a 100 by 60 card a box is one line tall. Stacked, everything under the
     first line falls off the bottom and is not drawn at all, so a reader asking
     for the room got a box with no space to say it. Packed, the same parts fit
     on the line the box has.

     Which parts those are is not this setting's business. It packs whatever the
     checkboxes above left standing. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.boxLayout = "packed";`);
  const parts = [{ role: "time", text: "9.00" },
                 { role: "name", text: "Mat" },
                 { role: "detail", text: "204" }];
  const packed = json(`boxBody(60, ${JSON.stringify(parts)})`);
  assert.equal(packed.packed, true);
  assert.deepEqual(packed.lines, ["time", "name", "detail"]);
  assert.equal(packed.html,
               '<div class="what oneline"><span class="clock">9.00</span> Mat' +
               ' <span class="who3">204</span></div>');

  /* Packed keeps the quiet line at any height, which is the whole point: it
     costs no height there. Stacked, the same 20-pixel box drops it. */
  assert.deepEqual(json(`boxBody(20, ${JSON.stringify(parts)})`).lines,
                   ["time", "name", "detail"]);
  /* And a box too short for two lines packs itself whatever was asked for.
     There is no second line there to stack anything on — but it still gives up
     the quiet line, which is what it has always done at that height. */
  run(`state.boxLayout = "stacked";`);
  const forced = json(`boxBody(20, ${JSON.stringify(parts)})`);
  assert.equal(forced.packed, true, "stacked in a box with one line");
  assert.deepEqual(forced.lines, ["time", "name"]);

  /* Packed with the clock switched off is the name and the room, and no gap
     where the clock was. */
  run(`state.boxLayout = "packed";`);
  const two = json(`boxBody(60, [{"role":"name","text":"Mat"},
                                 {"role":"detail","text":"204"}])`);
  assert.equal(two.html,
               '<div class="what oneline">Mat <span class="who3">204</span></div>');
  run(`state = defaults();`);
});

test("a packed line is measured as one line, not three", () => {
  /* Stacked, three lines cost the sum of the three. Packed they cost the
     largest of them, and that is the room a packed box has that the same box
     stacked does not. */
  run(`state = defaults(); state.nameSize = "150"; state.timeSize = "150";
       state.detailSize = "150";`);
  const room = (packed) =>
    json(`growRoom(40, "", ["time", "name", "detail"], ${packed})`);
  assert.ok(room(true) > room(false),
            `packed ${room(true)} should beat stacked ${room(false)}`);
  assert.equal(room(true), 1, "one line of 150% type fits a 40-pixel box");
  assert.ok(room(false) < 1, "three do not");
  run(`state = defaults();`);
});

test("the clock down the side is the reader's to switch off", () => {
  /* It is the scale every box is positioned against, so it is on. Off is for a
     card: the strip costs a fixed slice of the width whatever the sheet, and a
     reader who asked for the start time inside each box has already said where
     they want the clock. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";`);
  assert.equal(json(`state.showAxis`), true);
  const draw = () => run(`renderTimeline(currentSchool(), currentClass(),
                            currentClass().e, readEvents(myOwn().events).events, 0)`);
  const on = draw();
  assert.match(on, /<div class="tlaxis">/, "no clock strip to switch off");
  assert.ok(!/class="tl noaxis"/.test(on));

  run(`state.showAxis = false;`);
  const off = draw();
  assert.match(off, /class="tl noaxis"/, "the stylesheet was never told");
  /* The strip is still written. The axis cuts are drawn on it, and it is the
     stylesheet that takes its width away, so what matters is that the switch
     reaches the class and not that the markup went. */
  assert.match(off, /<div class="tlaxis">/);

  /* And the stylesheet zeroes the one variable every part of the strip is sized
     from, so the days take the width back. */
  const css = readFileSync(join(root, "tt.py"), "utf8");
  assert.match(css, /\.tl\.noaxis \{ --gut: 0px; \}/);
  assert.match(css, /\.tl\.noaxis \.tlaxis, \.tl\.noaxis \.tlhead \.gut \{ display: none; \}/);
  run(`state = defaults();`);
});

test("a narrow sheet does not overrule the clock the reader asked for", () => {
  /* Any sheet under 170mm hid the clock inside every box, on screen as well as
     on paper. The reason was sound while it was the only answer available: the
     strip down the side already says when a lesson is, and a copy of it in a
     59-pixel box costs the subject its name. It was still the page reversing
     the reader, and it left the three clock checkboxes doing nothing on the one
     sheet they were added for. */
  const css = readFileSync(join(root, "tt.py"), "utf8");
  const rule = /body\.tight[^{]*\.(when|clock)[^{]*\{[^}]*display:\s*none/;
  assert.ok(!rule.test(css),
            "a narrow sheet hides a clock the reader switched on");
  /* The half-hour labels are a different matter. They are the page's own scale
     rather than the reader's choice, and on a small sheet they ran into each
     other and read as a grey smear. */
  assert.match(css, /body\.tight \.tlaxis \.t:not\(\.hour\) \{ display: none; \}/);
});

test("a gap long enough to plan around is drawn, and belongs to the reader", () => {
  /* Fifteen minutes is where a hole stops being a corridor. The point is
     logistics: how long until the next thing. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";`);
  assert.equal(json(`state.showGaps`), true);

  const draw = () => run(`renderTimeline(currentSchool(), currentClass(),
                                         currentClass().e, readEvents(myOwn().events).events, 0)`);
  /* The harness day has nothing loose in it: the school's own break fills the
     one space between its lessons, and a school that names a break has said
     what that time is for. */
  assert.ok(!draw().includes('class="ev gap"'), "a filled space became a break");

  /* Ten minutes is where a hole starts being worth drawing. It was fifteen
     while a box that short could not hold a line of type. The harness day runs
     to 12.10, its longest lesson and all, so an event says where the next
     thing is and the hole between them is exact. */
  run(`myOwn().events = [{day: "Mon", startTime: "12:19", endTime: "13:00",
                          label: "Nine", backgroundColor: "#00ff00"}];`);
  assert.ok(!draw().includes('class="ev gap"'), "nine minutes is still a corridor");
  run(`myOwn().events = [{day: "Mon", startTime: "12:20", endTime: "13:00",
                          label: "Ten", backgroundColor: "#00ff00"}];`);
  assert.match(draw(), /Break . 10 min/, "ten minutes was not drawn");
  assert.equal(json(`GAP_AT_LEAST`), 10);
  run(`myOwn().events = [];`);

  // An event in the evening leaves hours of it, and that is worth saying.
  run(`myOwn().events = [{day: "Mon", startTime: "17:15", endTime: "18:15",
                          label: "Dance", backgroundColor: "#00ff00"}];`);
  const html = draw();
  const band = html.split('class="ev gap"')[1] || "";
  assert.ok(band, "no gap before an evening event");
  assert.match(band, /Break . 5 hours/, "wrong length: " + band.slice(0, 120));

  // It is listed with the other breaks, so it can be renamed and recolored.
  run(`renderLegend(currentClass().e.filter(function (e) { return !e.c; }))`);
  const rows = json(`document.getElementById("legend").innerHTML`);
  assert.ok(rows.includes('data-subject="gap"'), "the gap is not in the table");
  run(`state.subjects = { gap: { label: "Waiting", backgroundColor: "#ffe0b2" } };`);
  assert.match(draw(), /Waiting . 5 hours/, "a name of the reader's own was ignored");
  assert.ok(draw().includes("#ffe0b2"), "a color of the reader's own was ignored");

  /* "How long it lasts" is one checkbox and it governs every box, this one
     included. It was the single place the switch read as dead: a day full of
     gaps still carrying "· 5 hours" while every lesson around them had dropped
     theirs. Cleared, the box is the word alone — which is all a reader asked to
     be told — and the tooltip keeps the figure. */
  const gapWhat = () => {
    const box = draw().split('class="ev gap"')[1] || "";
    return (/<div class="what">([^<]*)</.exec(box) || [])[1];
  };
  run(`state.subjects = {};`);
  assert.match(gapWhat(), /^Break · 5 hours/);
  run(`state.showDuration = false;`);
  assert.equal(gapWhat(), "Break", "the gap kept a duration nobody asked for");
  assert.match(draw().split('class="ev gap"')[1], /title="Break 5 hours 5 min"/,
               "the tooltip lost the figure");

  // And the switch removes it.
  run(`state = defaults(); state.showGaps = false;`);
  assert.ok(!draw().includes('class="ev gap"'));
  run(`state = defaults(); myOwn().events = [];`);
});

test("a band the class splits is drawn for whoever answered for it", () => {
  /* ProTERA's eighth year eats in two sittings on a Friday, and the timetable
     cannot say which is whose: everybody has Praktikum at that hour, and only
     whether it is inside the schoolhouse or outside decides. Those going out
     eat first, because they have the walk. So the page asks a question of its
     own, and this is the answer being applied to the bands. */
  const divisions = [{ groups: ["Väljaspool koolimaja", "Koolimajas"],
                       l: "Praktikum", sj: [], w: 0 }];
  const KEY = "Väljaspool koolimaja/Koolimajas";
  const outside = { n: "Söömine (praktikum väljas)", g: ["Väljaspool koolimaja"] };
  const inside = { n: "Söömine (praktikum koolis)", g: ["Koolimajas"] };
  /* A band can belong to more than one group: the ride to Liikumisõpetus is
     the lesson's own two, and a reader in either of them is on that bus. */
  const both = { n: "Buss", g: ["8.j", "8.r"] };
  const whole = { n: "Söömine" };
  const drawn = (band, pick) => json(
    `bandIsMine(${JSON.stringify(band)}, ` +
    `${JSON.stringify(pick ? { [KEY]: pick } : {})}, ` +
    `${JSON.stringify(divisions)})`);

  /* Unanswered, both are drawn. Before a reader picks, every group's lessons
     are on the screen and their sittings belong there with them. */
  assert.equal(drawn(outside, ""), true);
  assert.equal(drawn(inside, ""), true);

  // Answered, theirs and not the other.
  assert.equal(drawn(outside, "Väljaspool koolimaja"), true);
  assert.equal(drawn(inside, "Väljaspool koolimaja"), false);
  assert.equal(drawn(outside, "Koolimajas"), false);
  assert.equal(drawn(inside, "Koolimajas"), true);

  // A band carrying no group is the whole class's, whatever was answered.
  assert.equal(drawn(whole, "Koolimajas"), true);
  assert.equal(drawn(whole, ""), true);

  /* And a band of several groups belongs to a reader in any of them. */
  const pairKey = "8.j/8.r";
  const pair = [{ groups: ["8.j", "8.r"], l: "Liikumisõpetus", sj: [], w: 0 }];
  const rides = (pick) => json(
    `bandIsMine(${JSON.stringify(both)}, ` +
    `${JSON.stringify(pick ? { [pairKey]: pick } : {})}, ` +
    `${JSON.stringify(pair)})`);
  assert.equal(rides(""), true);
  assert.equal(rides("8.j"), true);
  assert.equal(rides("8.r"), true);

  /* An answer to some other question leaves it alone. The reader has said
     nothing about this one. */
  assert.equal(json(`bandIsMine(${JSON.stringify(outside)},
                     {"Alfa/Beeta": "Alfa"},
                     ${JSON.stringify(divisions)})`), true);
});

test("the day keeps the sitting the reader answered for, and drops the note", () => {
  /* The rule above, reaching the boxes. The harness class is made up, so the
     question and its two sittings are put on it here the way the generator puts
     them on ProTERA's eighth year: a division no lesson carries, and two bands
     under one name that differ by their group and their note. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       window.__bands = currentClass().h["0"].b;
       window.__divs = currentClass().v;
       currentClass().v = currentClass().v.concat([
         {groups: ["Väljaspool koolimaja", "Koolimajas"], l: "Praktikum",
          sj: [], w: 0}]);
       currentClass().h["0"].b = [
         {a: 1, n: "Söömine", s: "11.50", e: "12.10", m: 710, x: 730,
          g: ["Väljaspool koolimaja"], q: "praktikum väljas", f: "Vaba aeg"},
         {a: 1, n: "Söömine", s: "12.10", e: "12.50", m: 730, x: 770,
          g: ["Koolimajas"], q: "praktikum koolis", f: "Vaba aeg"}];`);
  const KEY = "Väljaspool koolimaja/Koolimajas";
  const restore = () => run(`currentClass().h["0"].b = window.__bands;
       currentClass().v = window.__divs;
       state = defaults();`);
  try {
    const monday = () => {
      const html = run(`renderTimeline(currentSchool(), currentClass(),
                          currentClass().e, readEvents(myOwn().events).events, 0)`);
      const col = html.split('<div class="tlcol">')[1] || "";
      /* Every band keyed to the meal, by what its box says. Keyed rather than
         matched on the word, because the point below is that a reader can
         rename it. */
      return col.split('data-subject="Söömine"').slice(1)
                .map(part => (/class="what[^"]*">([^<]*)</.exec(part) || [])[1]);
    };

    /* Unanswered, both are drawn, and the note is what tells them apart. Two
       bands one above the other called the same thing say nothing. */
    assert.deepEqual(monday(), ["Söömine (praktikum väljas)",
                                "Söömine (praktikum koolis)"]);

    /* Answered, theirs is the only one there — so the note has nothing left to
       tell it apart from, and the box says what it says on every other day. */
    run(`myOwn().studyGroups[${JSON.stringify(KEY)}] = "Väljaspool koolimaja";`);
    assert.deepEqual(monday(), ["Söömine"]);
    run(`myOwn().studyGroups[${JSON.stringify(KEY)}] = "Koolimajas";`);
    assert.deepEqual(monday(), ["Söömine"]);

    /* And the other sitting leaves the stretch it stood in, under the name the
       plan gave it. Dropped outright the hour read as a hole and the day drew a
       worked-out "Paus · 20 min" over minutes every other day calls Vaba aeg. */
    const all = () => {
      const html = run(`renderTimeline(currentSchool(), currentClass(),
                          currentClass().e, readEvents(myOwn().events).events, 0)`);
      const col = html.split('<div class="tlcol">')[1] || "";
      return (col.match(/class="ev brk[^]*?class="what[^"]*">([^<]*)</g) || [])
               .map(m => /class="what[^"]*">([^<]*)</.exec(m)[1]);
    };
    assert.deepEqual(all(), ["Vaba aeg", "Söömine"]);

    /* And no hole was made. Answering the question must not add a worked-out
       Paus to the day: the minutes are spoken for either way, and the day has
       whatever holes it had before anybody answered anything. */
    const holes = () => {
      const html = run(`renderTimeline(currentSchool(), currentClass(),
                          currentClass().e, readEvents(myOwn().events).events, 0)`);
      const col = html.split('<div class="tlcol">')[1] || "";
      return (col.match(/class="ev gap"/g) || []).length;
    };
    const answered = holes();
    run(`myOwn().studyGroups = {};`);
    assert.equal(holes(), answered,
                 "answering the question left a hole the day drew as a Paus");
    run(`myOwn().studyGroups[${JSON.stringify(KEY)}] = "Koolimajas";`);

    /* One name for all of them, so the subject table has one row and a reader
       who renames or recolors it does it once for the week. */
    run(`state.subjects = { "Söömine": { label: "Lõunasöök" } };`);
    assert.deepEqual(monday(), ["Lõunasöök"]);
    run(`state.subjects = {}; myOwn().studyGroups = {};`);
    assert.deepEqual(monday(), ["Söömine (praktikum väljas)",
                                "Söömine (praktikum koolis)"]);

    /* And no lesson moves. No lesson carries these groups, so `visible` skips
       the division for every one of them — which is what lets a question with
       nothing behind it be asked at all. */
    const lessons = () => {
      const html = run(`renderTimeline(currentSchool(), currentClass(),
                          currentClass().e.filter(e => visible(e, myPicks(),
                            currentClass().v)),
                          readEvents(myOwn().events).events, 0)`);
      return (html.match(/class="ev(?! brk)(?! gap)/g) || []).length;
    };
    const open = lessons();
    run(`myOwn().studyGroups[${JSON.stringify(KEY)}] = "Koolimajas";`);
    assert.equal(lessons(), open, "answering the question moved a lesson");
  } finally {
    /* Put the made-up class back whatever happened above. The harness is
       shared, and a failure here left the injected bands behind and took five
       later tests down with it. */
    restore();
  }
});

test("a lesson that waits to be asked for is drawn for nobody else", () => {
  /* ProTERA's Friday Praktikum is one lesson the school runs twice: aSc has the
     one in the schoolhouse, and the Päevakava has the other in another building
     from 12.30. Drawn side by side the two are half a column each, and a day
     showing both alternatives has no room left to say which is which — so until
     the reader answers, the day keeps the one aSc published. */
  const divisions = [{ groups: ["Väljaspool koolimaja", "Koolimajas"],
                       l: "Praktikum", sj: [], w: 0 }];
  const KEY = "Väljaspool koolimaja/Koolimajas";
  const moved = { s: "Praktikum", g: ["Väljaspool koolimaja"], A: 1, D: 1 };
  const kept = { s: "Praktikum", g: ["Koolimajas"] };
  const shown = (entry, pick) => json(
    `visible(${JSON.stringify(entry)}, ` +
    `${JSON.stringify(pick ? { [KEY]: pick } : {})}, ` +
    `${JSON.stringify(divisions)})`);

  // Unanswered: the published one, and not the one that waits.
  assert.equal(shown(kept, ""), true);
  assert.equal(shown(moved, ""), false);
  // Answered: theirs, and only theirs.
  assert.equal(shown(moved, "Väljaspool koolimaja"), true);
  assert.equal(shown(kept, "Väljaspool koolimaja"), false);
  assert.equal(shown(moved, "Koolimajas"), false);
  assert.equal(shown(kept, "Koolimajas"), true);
  /* Answering some other question is not an answer to this one. The shortcut
     for "nothing picked yet" is what this used to fall through. */
  assert.equal(json(`visible(${JSON.stringify(moved)}, {"Alfa/Beeta": "Alfa"},
                     ${JSON.stringify(divisions)})`), false);
});

test("a band too short to be what it is named is a corridor", () => {
  /* What is left of the Proaeg hour after a sitting is still Proaeg, until the
     leavings are five minutes — which is not an hour of anything. ProTERA's
     Friday makes one: eat until 12.10, bus at 12.15. Ten minutes is where the
     page already draws the line between a corridor and time you can plan
     around, so the short piece goes to the box that says exactly that. */
  const of = (a, z, extra) => json(
    `shortIsACorridor(${JSON.stringify(Object.assign(
       { a: a, z: z, brk: "Proaeg" }, extra))})`);

  assert.deepEqual(of(730, 735), { a: 730, z: 735, gap: "gap" });
  assert.equal(json(`GAP_AT_LEAST`), 10);

  /* Ten is not under ten. A band the school really does write that short keeps
     its name — TäheTERA has one between its second and third lessons. */
  assert.equal(of(730, 740).brk, "Proaeg");
  assert.equal(of(730, 770).brk, "Proaeg");

  /* A bus is not a leftover, and neither is anything that is not a band. */
  assert.equal(of(735, 738, { ride: true }).brk, "Proaeg");
  assert.deepEqual(json(`shortIsACorridor({a: 730, z: 735, gap: "gap"})`),
                   { a: 730, z: 735, gap: "gap" });
});

test("a break gives way to what the same plan puts inside it", () => {
  /* A reader whose Praktikum is out of the schoolhouse eats at 11.50, takes the
     12.15 bus and is gone at 12.30. The rest of the Proaeg hour is not theirs —
     it is only on the day because the other group's sitting fell back to it —
     and left whole it would run under both the bus and the lesson. */
  const band = (a, z, extra) => Object.assign({ a: a, z: z, brk: "Proaeg" }, extra);
  const ride = { a: 735, z: 750, brk: "Buss praktikumi", ride: true };
  const lesson = (a, z, groups, fromPlan) =>
    ({ a: a, z: z, lesson: { s: "Praktikum", g: groups, D: fromPlan ? 1 : 0 } });
  const cut = (items, answered) => json(
    `trimBands(${JSON.stringify(items)}, new Set(${JSON.stringify(answered)}))`)
      .filter(x => x.brk && !x.ride)
      .map(x => [x.a, x.z]);

  /* Answered: the hour comes out in the pieces the bus and the lesson leave. */
  assert.deepEqual(
    cut([band(730, 770), ride, lesson(750, 840, ["Väljaspool koolimaja"], true)],
        ["Väljaspool koolimaja"]),
    [[730, 735]]);

  /* Unanswered: nothing is trimmed. Both groups' Fridays are on the screen and
     the page draws alternatives side by side, so trimming would take one
     group's meal away because the other group's lesson runs across it. */
  assert.deepEqual(
    cut([band(730, 770), lesson(750, 840, ["Väljaspool koolimaja"], true)], []),
    [[730, 770]]);

  /* And a lesson whose hours are aSc's own never trims a band. TäheTERA has a
     two-hour Loovloodus with the school's lunch band inside it; that
     disagreement is the school's and not ours to settle by deleting one. */
  assert.deepEqual(
    cut([band(730, 770), lesson(750, 840, ["Väljaspool koolimaja"], false)],
        ["Väljaspool koolimaja"]),
    [[730, 770]]);
});

test("a hole in the middle of the day is called lunch where the school says so", () => {
  /* Some schools leave lunch to arithmetic: it is whatever the lessons leave,
     and at TäheTERA that is a different hour for each language group. The
     school says which holes count, and the page says what they are. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       currentSchool().lg = { n: "Lõuna", a: 720, z: 780, m: 30 };`);
  assert.equal(json(`gapKind(755, 805)`), "lunch", "a 50-minute midday hole");
  assert.equal(json(`gapKind(725, 740)`), "gap", "15 minutes is not a meal");
  assert.equal(json(`gapKind(600, 660)`), "gap", "an hour in the morning is not lunch");
  assert.equal(json(`gapKind(790, 850)`), "gap", "an hour in the afternoon is not lunch");
  assert.equal(json(`breakName("lunch")`), "Lõuna");

  // A school that never says goes on saying gap, whatever the hour.
  run(`delete currentSchool().lg;`);
  assert.equal(json(`gapKind(755, 805)`), "gap");
  assert.equal(json(`breakName("lunch")`), json(`t("gap")`));
});

test("a lunch the page works out is drawn as the meal it is", () => {
  /* On the days a school publishes its lunch band the same meal was drawn as
     a hatched band, and on the days it does not it came out as a dashed
     corridor. One meal, two looks, and two rows in the table. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       currentSchool().lg = { n: "Break, and more", a: 600, z: 780, m: 30 };
       myOwn().events = [{day: "Mon", startTime: "13:00", endTime: "14:00",
                          label: "Dance", backgroundColor: "#00ff00"}];`);
  const draw = () => run(`renderTimeline(currentSchool(), currentClass(),
                                         currentClass().e, readEvents(myOwn().events).events, 0)`);
  const html = draw();
  // The class already has a published band of that name, so it is that band.
  assert.ok(!html.includes('class="ev gap" data-subject="Break, and more"'),
            "the meal was drawn as a corridor");
  assert.equal(html.split('data-subject="Break, and more"').length - 1, 2,
               "the worked-out meal is not filed with the published one");

  // And one row in the table, not two.
  run(`renderLegend(currentClass().e.filter(function (e) { return !e.c; }))`);
  const rows = json(`document.getElementById("legend").innerHTML`);
  assert.equal(rows.split('data-subject="Break, and more"').length - 1, 1);
  assert.ok(!rows.includes('data-subject="lunch"'), "a second row for the same meal");

  // A school whose lunch is never published keeps a row of its own.
  run(`currentSchool().lg = { n: "Lounas", a: 600, z: 780, m: 30 };`);
  assert.equal(json(`lunchKey()`), "lunch");
  run(`delete currentSchool().lg; state = defaults(); myOwn().events = [];`);
});

test("the page loads with a link in the address without falling over", () => {
  /* Everything above runs the file with a bare address, so the code that reads
     a link is skipped and a fault in it goes unseen. Two have: a constant read
     before its own line, each time on this path, and each time silent because
     something swallowed it. Loading the file with a link in the address is one
     line and closes that off. */
  const withLink = load(undefined, "#s=" + Buffer.from(
    JSON.stringify({ showRoom: false, class: "8" })).toString("base64url"));
  const ask = (expression) => JSON.parse(withLink(`JSON.stringify(${expression})`));
  assert.equal(ask("state.showRoom"), false, "the link was not read");
  assert.equal(ask("state.class"), "8");
  assert.equal(ask("linkFault"), "", "a good link was called broken");
  assert.ok(ask(`document.getElementById("grid").innerHTML.length`) > 0,
            "the page drew nothing");

  // And with one it cannot read, it still comes up, and says so.
  const broken = load(undefined, "#z=this-is-not-gzip");
  const said = (expression) => JSON.parse(broken(`JSON.stringify(${expression})`));
  assert.ok(said("linkFault"), "an unreadable link said nothing");
  assert.ok(said(`document.getElementById("grid").innerHTML.length`) > 0,
            "an unreadable link took the page down");
  assert.equal(said(`document.getElementById("linkwarn").hidden`), false,
               "the reader was not told");
  assert.ok(said(`document.getElementById("linkwarn").textContent`).length > 20);
});

test("a link we wrote and cannot read says so, and one we did not stays quiet", () => {
  /* A link cut short on its way through a chat window drew the timetable as
     the page opens and said nothing, so the reader believed that was what was
     shared. An anchor somebody appended is a different thing and is not worth
     a word. */
  const fault = (hash) => json(
    `(function () { location.hash = ${JSON.stringify(hash)};
                    linkFault = ""; readUrl(); return linkFault; })()`);

  // Ours, and readable: nothing to say.
  const good = json(`(function () {
    state = defaults(); state.showRoom = false;
    return "#" + packSettings(JSON.stringify(slim(changedFromDefaults())));
  })()`);
  assert.equal(fault(good), "", "a good link was called broken");

  // Ours, and cut short. Both ways of writing one.
  assert.ok(fault(good.slice(0, good.length - 8)), "a truncated link said nothing");
  assert.ok(fault("#z=this-is-not-gzip"), "unreadable gzip said nothing");
  assert.ok(fault("#s=))))not base64(((("), "unreadable text said nothing");
  assert.ok(fault("#s=" + json(`packSettings("[1,2,3]")`).slice(2)) ||
            fault("#s=" + Buffer.from("[1,2,3]").toString("base64url")),
            "a link carrying the wrong shape said nothing");

  // Not ours: an anchor, or nothing at all.
  assert.equal(fault(""), "", "an empty fragment was called broken");
  assert.equal(fault("#somewhere"), "", "an anchor was called broken");
  assert.equal(fault("#z"), "", "a fragment that is not ours was called broken");
  run(`location.hash = ""; linkFault = ""; state = defaults();`);
});

test("a broken link is counted but never wakes anybody", () => {
  /* A handful a week is normal, and none of them is a fault in this page. A
     lot of them at once would say the links have grown too long for something
     to carry, which is worth being able to see. */
  const source = readFileSync(join(root, "page.js"), "utf8");
  assert.match(source, /if \(what === "link"\) body\.opaque = 1;/,
               "a cut-short link would ring the alarm");
  /* The other half of this — that the alarm's filter really does skip what is
     marked opaque — is in the site's repository, because the report endpoint
     and its alarms belong to the site rather than to any one tool. */
});

test("the fault reporter is armed before anything can break", () => {
  /* It used to be installed at the bottom of the file. A fault near the top
     then took the whole script down with it, including the line that would
     have installed this — so the page came up blank and nobody was told. The
     one page-breaking fault it exists for was the one it could not see. */
  const source = readFileSync(join(root, "page.js"), "utf8");
  const armed = source.indexOf('addEventListener("error"');
  assert.ok(armed > 0, "nothing listens for a fault");

  /* Everything below runs at load and any of it can throw. All of it has to
     come after the listener, or a fault in it is silent. */
  for (const later of ["let state = defaults()", "applyShared(shared, state)",
                       "function normalise", "renderLanguages()", "render()"]) {
    const at = source.indexOf(later);
    assert.ok(at > armed,
              `${later} is above the error listener, so a fault in it is silent`);
  }
  /* What comes first is only what the listener itself needs: the page's data,
     the storage key, and the reporter's own counters. Declarations, not work.
     Every call up there is a chance to fail while nothing is watching, so
     there are three, and all three are the browser's own. */
  const before = source.slice(0, armed)
    .replace(/\/\*[\s\S]*?\*\//g, "")          // block comments wrap without a *
    .replace(/\/\/.*/g, "");
  const allowed = ["JSON.parse", "document.getElementById", "Set",
                   "if", "typeof"];   // keywords, not calls
  for (const [, name] of before.matchAll(/([A-Za-z_$][\w$.]*)\s*\(/g)) {
    assert.ok(allowed.includes(name),
              `${name}() runs before anything is watching for a fault in it`);
  }

  // And the listener really is registered when the page loads.
  assert.ok(json(`Object.keys(window.__on)`).includes("error"));
  assert.ok(json(`Object.keys(window.__on)`).includes("unhandledrejection"));
});

test("what a browser stored is read back, and a fault reading it is reported", () => {
  /* Three things can go wrong and only one of them is ours. One blanket catch
     around all three is how a broken read went unnoticed while every
     returning reader quietly lost their settings. */
  const source = readFileSync(join(root, "page.js"), "utf8");
  const block = source.slice(source.indexOf("let state = defaults();"),
                             source.indexOf("function applyShared"));
  assert.match(block, /report\("settings"/,
               "a fault normalising stored settings is still swallowed");
  assert.ok((block.match(/catch/g) || []).length >= 3,
            "the three failures are still handled as one");
});

test("a teacher's name can be turned round, however many names there are", () => {
  /* A school writes a register family name first. Nobody says a name that way
     out loud. Only the first word moves: a person can have more than one given
     name, and the family name is the one at the front. */
  run(`state = defaults(); state.teacherNameOrder = "first";`);
  const turned = (text) => json(`teacherName(${JSON.stringify(text)})`);

  assert.equal(turned("Kask Mari"), "Mari Kask");
  assert.equal(turned("Kask Mari Liis"), "Mari Liis Kask", "a second given name moved");
  assert.equal(turned("MargeL"), "MargeL", "a one-word name was taken apart");
  assert.equal(turned(""), "");

  /* One entry can hold several people, and which separator a school uses is
     not consistent. Each name turns round on its own; the list comes back
     with the separators it went in with. */
  assert.equal(turned("Kask Mari / Tamm Jaan"), "Mari Kask / Jaan Tamm");
  assert.equal(turned("Kask Mari, Tamm Jaan"), "Mari Kask, Jaan Tamm");
  assert.equal(turned("Kask Mari; Tamm Jaan"), "Mari Kask; Jaan Tamm");
  assert.equal(turned("Kask Mari/Tamm Jaan"), "Mari Kask/Jaan Tamm",
               "a separator with no spaces lost them");
  assert.equal(turned("Kask Mari / Peedu / Tamm Jaan"),
               "Mari Kask / Peedu / Jaan Tamm");

  /* Turned round by default, and the register order is the reader's to put
     back. A school writes a name family-first to file it, not to say it. */
  assert.equal(json(`defaults().teacherNameOrder`), "first");
  assert.equal(json(`defaults().teacherNameStyle`), "full",
               "an abbreviation is how a school fits a name in a cell");
  run(`state.teacherNameOrder = "last";`);
  assert.equal(turned("Kask Mari / Tamm Jaan"), "Kask Mari / Tamm Jaan");
  run(`state = defaults();`);
});

test("the name order reaches the boxes and the tooltip", () => {
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       state.teacherNameStyle = "full"; state.teacherNameOrder = "last";`);
  const draw = () => run(`renderTimeline(currentSchool(), currentClass(),
                                         currentClass().e, [], 0)`);
  const before = draw();
  assert.match(before, /Mari Tamm/, "the harness teacher is not written as expected");

  run(`state.teacherNameOrder = "first";`);
  const after = draw();
  assert.match(after, /Tamm Mari/, "the box kept the register order");
  assert.match(after, /title="[^"]*Tamm Mari/, "the tooltip kept the register order");
  run(`state = defaults();`);
});

test("the address in the corner stays when the code goes", () => {
  /* The code is off until a reader asks for it. The address is where anybody
     gets a timetable of their own, so it is not part of that choice.
     (The code itself needs the real encoder, so a browser test draws that.) */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";`);
  assert.equal(json(`defaults().showQr`), false, "the code is off to begin with");

  const footer = () => {
    run(`printing = true; renderFooter(currentSchool()); printing = false;`);
    return json(`document.getElementById("foot").innerHTML`);
  };
  run(`state.showQr = true;`);
  assert.match(footer(), /class="brand"/, "no address on the printed sheet");
  run(`state.showQr = false;`);
  assert.match(footer(), /class="brand"/, "the address went with the code");

  // It rides in the settings like the rest.
  assert.equal(json(`normalise({showQr: true}).showQr`), true);
  assert.equal(json(`normalise({}).showQr`), false);
  run(`state = defaults();`);
});

test("the name and the clock are asked for larger than the rest", () => {
  /* The two things a reader is looking for. The line of room and teacher is
     there to be checked rather than read, and stays the size it was. */
  run(`state = defaults();`);
  assert.equal(json(`askedGrow("name")`), 1.5);
  assert.equal(json(`askedGrow("time")`), 1.25);
  assert.equal(json(`askedGrow("detail")`), 1);

  // And the reader's own choice is a percentage of the page's own size.
  run(`state.nameSize = "150";`);
  assert.equal(json(`askedGrow("name")`), 1.5);
  run(`state.nameSize = "90";`);
  assert.equal(json(`askedGrow("name")`), 0.9);
  run(`state = defaults();`);
});

test("a box gives back what it has no room for", () => {
  /* A box gives its content its own height less the border and the padding,
     and every line costs its size times its leading. The page's own sizes fit
     by construction, so the only question is how far towards the asked size a
     box can go. Nothing is ever drawn smaller than it was before the setting
     existed. */
  run(`state = defaults(); state.nameSize = "150";`);
  const room = (height, cls, lines) =>
    json(`growRoom(${height}, ${JSON.stringify(cls)}, ${JSON.stringify(lines)})`);

  // Plenty of height: all of it.
  assert.equal(room(200, "", ["time", "name", "detail"]), 1);
  // None at all: the page's own sizes, and never less.
  assert.equal(room(20, "", ["time", "name", "detail"]), 0);
  // In between: some of it, and never outside nought and one.
  run(`state.timeSize = "100"; state.detailSize = "100";`);
  const part = room(48, " snug", ["time", "name", "detail"]);
  assert.ok(part > 0 && part < 1, "expected part of the growth, got " + part);

  /* Asking for smaller always fits, whatever the box. */
  run(`state.nameSize = "90"; state.timeSize = "90"; state.detailSize = "90";`);
  assert.equal(room(20, "", ["time", "name", "detail"]), 1);

  // What a box carries is the asked size scaled by what it could take.
  run(`state = defaults(); state.nameSize = "150";`);
  const wide = json(`growStyle(200, "", ["time", "name", "detail"])`);
  assert.match(wide, /--grow-name:1\.5;/);
  assert.match(wide, /--grow-time:1\.25;/, "the clock is asked for larger too");
  assert.match(wide, /--grow-detail:1;/, "the quiet line was grown");
  const tight = json(`growStyle(20, "", ["time", "name", "detail"])`);
  assert.match(tight, /--grow-name:1;/, "a full box was still grown");
  run(`state = defaults();`);
});

test("the page's own sizes are what a box falls back to", () => {
  /* The floor is not a guess. It is the size each line has always been, which
     is why every box fits today. */
  assert.deepEqual(json(`baseSizes("")`), { time: 10, name: 12, detail: 10.5 });
  assert.deepEqual(json(`baseSizes(" tight")`),
                   { time: 10, name: 11, detail: 10.5 });
  /* And a break is not a lesson. It is set smaller at every one of its three
     heights, and measuring it as a lesson gave every break room it did not
     have. These are the numbers the stylesheet draws. */
  assert.equal(json(`baseSizes("brk").name`), 11, "a break at its full height");
  assert.equal(json(`baseSizes("brk tiny").name`), 10.5);
  assert.equal(json(`baseSizes("brk tiny squeeze").name`), 9);
  assert.equal(json(`baseSizes("brk tiny squeeze").time`), 8.5,
               "the clock is what a squeezed band keeps");
  assert.equal(json(`baseSizes("gap").name`), 9.5);

  /* The stylesheet says the same, and says it as a multiple of what the reader
     asked for rather than as a fixed number of pixels. A break drawn at a fixed
     size was the one box that ignored the setting: on a card small enough to
     need 60% type, the breaks came out the largest words on it. */
  const css = readFileSync(join(root, "tt.py"), "utf8");
  for (const [rule, px, role] of [[".ev.brk .what", "11px", "name"],
                                  [".ev.brk.tiny .what", "10.5px", "name"],
                                  [".ev.brk.squeeze .what", "9px", "name"],
                                  [".ev.brk.squeeze .clock", "8.5px", "time"],
                                  [".ev.gap .what", "9.5px", "name"]]) {
    const block = css.slice(css.indexOf(rule + " {"));
    const decl = block.slice(0, block.indexOf("}"));
    assert.match(decl, new RegExp("font-size:\\s*calc\\(" + px +
                                  "\\s*\\* var\\(--grow-" + role + "\\)\\)"),
                 rule + " draws a size the reader cannot change");
  }
});

test("a typeface is one of the three every machine has", () => {
  /* Nothing is fetched. A page that asks for a font from somewhere else is a
     page that does not open on a train. */
  run(`state = defaults();`);
  const stacks = json(`FACE_STACK`);
  assert.deepEqual(Object.keys(stacks).sort(), json(`FACES`).slice().sort());
  for (const [name, stack] of Object.entries(stacks)) {
    assert.ok(!/https?:|url\(|@import/.test(stack),
              `${name} reaches outside the page: ${stack}`);
  }

  /* And no "automatic" among them. It would resolve to the page's own font,
     which is the first of the three, so it would be a fourth entry that draws
     exactly like one of the other three — a choice that is not one. The page's
     own is simply the one selected. */
  assert.ok(!json(`FACES`).includes("auto"), "a choice that is not a choice");
  assert.equal(json(`defaults().nameFace`), "sans");
  assert.ok(!json(`SIZES`).includes("auto"), "the same for the size");
  assert.ok(json(`SIZES`).includes(json(`defaults().nameSize`)),
            "the size the page chooses is not on the list it offers");
  assert.ok(json(`SIZES`).includes(json(`defaults().timeSize`)));

  // A face this page does not know is refused rather than written out.
  assert.equal(json(`normalise({nameFace: "Comic Sans"}).nameFace`), "sans");
  assert.equal(json(`normalise({nameSize: "900"}).nameSize`), "150");
  assert.equal(json(`normalise({nameFace: "serif"}).nameFace`), "serif");
  /* A link written before this list lost its "automatic" still opens, and on
     the same typeface it drew then. */
  assert.equal(json(`normalise({nameFace: "auto"}).nameFace`), "sans");
  assert.equal(json(`normalise({nameSize: "auto"}).nameSize`), "150");
});

test("the tear is drawn the width of the strip it tears", () => {
  /* The strip's width lives in the stylesheet and the tear is drawn in the
     page's own script. A tear narrower than the strip leaves a sliver of it
     standing; a wider one spills into the first day. */
  const css = readFileSync(join(root, "tt.py"), "utf8");
  /* The strip shrinks with the sheet, so the stylesheet says a floor and a
     full-size width. The tear is drawn to the full-size one and stretched with
     the strip by the viewBox, so that is the number the script has to match. */
  const said = /--gut:[^;]*?calc\((\d+)px \* var\(--sheetscale/.exec(css);
  assert.ok(said, "the stylesheet no longer says how wide the strip is");
  assert.equal(json(`GUTTER`), Number(said[1]),
               "the strip and the tear across it are different widths");

  // And the strip is really there to be torn.
  assert.match(css, /\.tlbody \{[^}]*var\(--panel\) 0 var\(--gut\)/s,
               "the clock has no strip, so a tear in it says nothing");
});

test("the link on its own keeps other classes but not this one's leftovers", () => {
  /* What the person who sent it sees. Every display setting is the link's, and
     one it does not carry goes back to what the page opens with rather than to
     whatever this browser had. The class it is about is the link's too, name
     and events and all — mixing one child's after-school events into another
     child's week is not a merge. Every other class is left alone. */
  run(`state = defaults(); state.school = "68"; state.class = "8";
       state.showRoom = false; state.showGroup = false;
       state.classes = {
         "68/8": { studentName: "Mine", studyGroups: {}, schoolName: "",
                   className: "", events: [] },
         "68/7": { studentName: "Sibling", studyGroups: {}, schoolName: "",
                   className: "", events: [] } };`);
  const sent = { class: "8", showRoom: true,
                 classes: { "68/8": { studentName: "Theirs" } } };
  const theirs = json(`linkOnly(${JSON.stringify(sent)}, state)`);

  assert.equal(theirs.showRoom, true, "the link's setting was not taken");
  assert.equal(theirs.showGroup, true, "a setting the link is silent on kept mine");
  assert.equal(theirs.classes["68/8"].studentName, "Theirs",
               "the class the link is about is not the link's");
  assert.equal(theirs.classes["68/7"].studentName, "Sibling",
               "a link for one child threw away a sibling's setup");

  // Merge is the other answer: the link's where it speaks, mine where it does not.
  const merged = json(`applyShared(${JSON.stringify(sent)}, state)`);
  assert.equal(merged.showRoom, true);
  assert.equal(merged.showGroup, false, "merge did not keep mine");
  run(`state = defaults();`);
});

test("only what the link names counts as a disagreement", () => {
  /* Storage keeps every setting, including the ones that were the page's own
     answer on the day they were saved. So the moment a default moves, no
     stored copy can match a link again — and a reader opening their own
     bookmark a month later would be asked about a setting neither they nor the
     sender ever chose. Only what the link says is compared. */
  const asks = (mine, sent) => json(`(function () {
    state = defaults();
    ${mine}
    var theirs = linkOnly(${JSON.stringify(sent)}, state);
    return linkDisagrees(${JSON.stringify(sent)}, state, theirs);
  })()`);

  /* The class the harness carries. It has to be a real one: the per-class bag
     is filed under the class on screen, and asking for one that is not there
     files it somewhere else. */
  const here = `state.school = "68"; state.class = "8";`;

  // Quiet: the link says nothing this browser does not already say.
  assert.equal(asks(here + `state.nameSize = "115";`, { class: "8" }), false,
               "a default that moved since was called a disagreement");
  assert.equal(asks(here, { class: "8" }), false, "the same link asked again");
  /* Both sides holding the same value is nothing to choose between, and why
     either of them holds it never comes into it. One may have chosen it and
     the other inherited it from a default that has since moved; the value is
     the same either way, so there is no question to ask. */
  assert.equal(asks(here + `state.nameSize = "125";`,
                    { class: "8", nameSize: "125" }), false,
               "the same value on both sides was called a disagreement");
  assert.equal(asks(here + `state.nameSize = "115";`,
                    { class: "8", nameSize: "115" }), false,
               "a value that used to be a default, agreed on by both");
  // Different values are a real difference, whatever put them there.
  assert.equal(asks(here + `state.nameSize = "115";`,
                    { class: "8", nameSize: "150" }), true,
               "the reader would have seen their type change size in silence");
  assert.equal(asks(here + `state.subjects = {Ajalugu: {label: "X"}};`,
                    { class: "8" }), false,
               "a colour of my own the link never mentions");
  assert.equal(asks(here + `myOwn().studentName = "Karen";
                            myOwn().events = [{day: "Mon", startTime: "16:00",
                              endTime: "17:00", label: "K",
                              backgroundColor: "#DDDDDD"}];`,
                    { class: "8", classes: { "68/8": { studentName: "Karen" } } }),
               false, "my own events, which the link never mentions");

  // Asked: the link and this browser both say something, and it is not the same.
  assert.equal(asks(here, { class: "7" }), true,
               "a link for another class went through in silence");
  assert.equal(asks(here + `state.subjects = {Matemaatika: {label: "MINE"}};`,
                    { class: "8", subjects: { Matemaatika: { label: "THEIRS" } } }),
               true, "two names for one subject");
  assert.equal(asks(here + `myOwn().studentName = "Karen";`,
                    { class: "8", classes: { "68/8": { studentName: "Kaarel" } } }),
               true, "two children in one class");
  assert.equal(asks(here, { class: "8", showRoom: false }), true,
               "a switch the link turns off and this browser has on");
  run(`state = defaults();`);
});

test("a link and a browser that disagree are put to the reader", () => {
  /* Two answers and no way to tell which was meant. The link's is shown, and
     nothing of the reader's is written down until they say. */
  const source = readFileSync(join(root, "page.js"), "utf8");
  const block = source.slice(source.indexOf("const shared = readUrl();"),
                             source.indexOf("----- the address bar carries"));
  assert.match(block, /clash = \{ mine: stash, theirs: theirs, merged: merged \}/,
               "the two answers are not kept for the reader to pick from");
  /* The save is inside the branch where there is nothing to ask, and only
     there: saving first is what would make "keep mine" impossible. */
  const asked = block.slice(block.indexOf("if (stash && linkDisagrees("));
  assert.ok(!asked.slice(0, asked.indexOf("} else {")).includes("localStorage.setItem"),
            "the reader's own settings were written over before they answered");
  assert.match(asked, /\} else \{[\s\S]*localStorage\.setItem/,
               "an agreeing link is no longer saved");

  // And the question is asked in the language the reader was reading in.
  assert.match(block, /lang: stash\.lang/,
               "the question would be asked in whatever the link says");
});

test("a link says which class it is about, and an old one still can", () => {
  /* Which class the page opens on comes out of the school's own timetable, and
     it moves when the school moves one. A link written without a class of its
     own then showed a different week than the one that was shared. */
  run(`state = defaults(); state.school = "68"; state.class = "8";
       myOwn().studentName = "Eva";`);
  const carried = json(`JSON.parse(unpackSettings(shareUrl().split("#")[1]))`);
  assert.equal(carried.class, "8", "the link does not say which class");
  assert.equal(carried.school, "68");

  // A page with nothing chosen still has a clean address: no week to promise.
  run(`state = defaults();`);
  assert.ok(!json(`shareUrl()`).includes("#"), "an untouched page grew a link");

  /* And a link written before that: no class, but one per-class bag, which
     names the class it is about. */
  const old = { teacherNameStyle: "full",
                classes: { "68/8": { studentName: "Eva" } } };
  run(`state = defaults(); state.school = "68"; state.class = "7";`);
  const back = json(`applyShared(${JSON.stringify(old)}, state)`);
  assert.equal(back.class, "8", "an old link showed the wrong class");
  assert.equal(back.school, "68");
  assert.equal(back.classes["68/8"].studentName, "Eva");

  // A link that does say which class is never second-guessed.
  const said = json(`applyShared(${JSON.stringify(
    { class: "7", classes: { "68/8": { studentName: "Eva" } } })}, state)`);
  assert.equal(said.class, "7", "a link that named a class was overruled");

  /* Nor is one naming a class this page does not carry: the school it came
     from is not this one, and switching to nothing draws nothing. */
  const elsewhere = json(`applyShared(${JSON.stringify(
    { classes: { "99/nope": { studentName: "Eva" } } })}, state)`);
  assert.equal(elsewhere.class, "7");
  assert.equal(elsewhere.school, "68");

  // Two classes is not one class, so there is nothing to infer.
  const both = json(`applyShared(${JSON.stringify(
    { classes: { "68/8": { studentName: "A" }, "68/9": { studentName: "B" } } })}, state)`);
  assert.equal(both.class, "7");
  run(`state = defaults();`);
});

test("a class key splits on the school, not on the class name", () => {
  /* A school number never holds a slash. A class name can. */
  assert.deepEqual(json(`splitClassKey("68/8")`), ["68", "8"]);
  assert.deepEqual(json(`splitClassKey("105/Maarja / Silva")`),
                   ["105", "Maarja / Silva"]);
  assert.deepEqual(json(`splitClassKey("nothing")`), ["nothing", ""]);
});

test("the settings box follows the settings", () => {
  /* It used to be filled once, when the panel was opened, and went stale under
     every control touched afterwards. Not only a stale display: Apply reads
     from this box, so pressing it put the older settings back — the button
     undid the change instead of keeping it. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       document.getElementById("advancedPanel").open = true;
       render();`);
  const shown = () => JSON.parse(json(`document.getElementById("settingsText").value`));
  assert.equal(shown().subjectColorStyle, json(`defaults().subjectColorStyle`));

  run(`state.subjectColorStyle = "palette"; render();`);
  assert.equal(shown().subjectColorStyle, "palette", "the box went stale");
  assert.deepEqual(shown(), json(`slim(state)`), "the box is not what is stored");

  // A closed panel is not written to: there is nothing there to read.
  const closed = json(`document.getElementById("settingsText").value`);
  run(`document.getElementById("advancedPanel").open = false;
       state.showRoom = false; render();`);
  assert.equal(json(`document.getElementById("settingsText").value`), closed,
               "a closed panel was rewritten");

  /* And not while somebody is typing into it. A reader pasting a backup is
     mid-edit, and the box is where the paste lands. */
  run(`document.getElementById("advancedPanel").open = true; render();
       document.activeElement = document.getElementById("settingsText");
       document.getElementById("settingsText").value = "half a paste";
       state.showGroup = false; render();`);
  assert.equal(json(`document.getElementById("settingsText").value`), "half a paste",
               "a paste in progress was overwritten");

  /* Opening the panel fills it whatever is in there, since a half-typed paste
     is not something the reader can be in the middle of before it is open.
     That is what the toggle listener does, in one line. */
  run(`refreshSettingsBox(true);`);
  assert.equal(shown().showGroup, false,
               "opening the panel showed the old state");
  assert.deepEqual(shown(), json(`slim(state)`));
  run(`document.activeElement = null; state = defaults();`);
});

test("pasted settings are taken, or refused with a reason", () => {
  /* The one place a whole state arrives at once, and the one place a bad value
     could take the page down with it. It is typed or pasted by whoever has the
     page open, so it is untrusted like a link is. */
  run(`state = defaults(); state.lang = "en"; applyStrings();`);
  const apply = (text) => json(`applySettingsText(${JSON.stringify(text)})`);

  assert.match(apply("{not json"), /JSON|json/i, "bad JSON said nothing useful");
  assert.equal(apply("[1, 2]"), json(`t("settings.notObject")`), "a list was taken");
  assert.equal(apply("null"), json(`t("settings.notObject")`), "null was taken");
  assert.equal(apply('"a string"'), json(`t("settings.notObject")`));
  // And the page is still standing after each of them.
  assert.equal(json(`state.school`), json(`DATA.initialSchool`));

  assert.equal(apply('{"showRoom": false}'), json(`t("settings.applied")`));
  assert.equal(json(`state.showRoom`), false);

  /* A school or a class this page does not carry — an older link, or another
     school's file — would otherwise leave it with nothing at all to draw. */
  apply('{"school": "no such school", "class": "no such class"}');
  assert.equal(json(`state.school`), json(`DATA.initialSchool`));
  assert.equal(json(`state.class`), json(`currentSchool().c[0].n`));
  assert.ok(json(`currentClass()`), "the page was left with nothing to draw");
  run(`state = defaults();`);
});

test("a reset keeps the reader where they are", () => {
  /* Clearing the colours is not a request to be sent to another class. This
     used to read `klass` off the state, which has no such key — the state
     calls it `class` — so a reset dropped the reader back to the class the
     page opens on. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       state.showRoom = false; state.subjects = { Matemaatika: { hide: true } };
       myOwn().studentName = "Eva";`);
  const shown = json(`resetSettings()`);

  assert.equal(json(`state.class`), "8", "the reset moved the reader");
  assert.equal(json(`state.school`), "68");
  assert.equal(json(`state.lang`), "en", "the reset changed the language");
  assert.equal(json(`state.showRoom`), true, "a display setting survived");
  assert.deepEqual(json(`state.subjects`), {}, "a hidden subject survived");
  assert.equal(json(`myOwn().studentName`), "", "the child's name survived");
  assert.ok(!("klass" in JSON.parse(shown)), "an undefined klass was written down");

  /* And the box beside the button shows what is now stored, not what was
     cleared — a press of Apply there would put all of it back otherwise. */
  assert.deepEqual(JSON.parse(shown), json(`slim(state)`));
  run(`state = defaults();`);
});

test("one control in an event row writes to one field of the event", () => {
  /* A table rather than a chain of branches, so a control added to the row
     with no field behind it shows up as a missing entry rather than as a
     control that quietly does nothing. */
  run(`state = defaults(); state.school = "68"; state.class = "8";
       myOwn().events = [{day: "Mon", startTime: "17:15", endTime: "18:15",
                          label: "Dance", backgroundColor: "#F6F2C1"}];`);
  assert.equal(json(`eventFieldFor("evstart")`), "startTime");
  assert.equal(json(`eventFieldFor("evend")`), "endTime");
  assert.equal(json(`eventFieldFor("evlabel")`), "label");
  assert.equal(json(`eventFieldFor("evday")`), "day");
  // Real markup carries more than one class on a control.
  assert.equal(json(`eventFieldFor("wide evlabel typed")`), "label");
  // And a control that writes to nothing says so rather than guessing.
  assert.equal(json(`eventFieldFor("bgpick")`), "");
  assert.equal(json(`eventFieldFor("")`), "");

  run(`editEvent(0, function (ev) { ev.label = "Karate"; })`);
  assert.equal(json(`myOwn().events[0].label`), "Karate");
  // A row number with no event behind it is a no-op, not a crash.
  assert.equal(json(`editEvent(9, function (ev) { ev.label = "x"; })`), null);
  assert.equal(json(`myOwn().events.length`), 1);
  run(`state = defaults(); myOwn().events = [];`);
});

test("a subject on the quiet list is not drawn until it is asked for", () => {
  /* A support lesson runs beside the lesson it supports rather than instead of
     it, so drawing it halves the column for every child who does not go to
     it. The generator names those subjects; nothing else about them differs. */
  run(`state = defaults();`);
  assert.equal(json(`hidden("Õpiabi")`), true, "it was drawn with nobody asking");
  assert.equal(json(`hidden("Matemaatika")`), false, "an ordinary subject went quiet");
  assert.deepEqual(json(`DATA.quiet`), ["Õpiabi"], "the page was not told which");
});

test("the answer that is kept is the one the page would not have given", () => {
  /* Storage carries the reader's choice and nothing else. For an ordinary
     subject that means "hide it"; for a quiet one it means "show it". The
     other way round, the entry is what the page does anyway and goes. */
  run(`state = defaults();`);

  run(`setSubjectShown("Õpiabi", true);`);
  assert.equal(json(`hidden("Õpiabi")`), false, "asking for it did nothing");
  assert.deepEqual(json(`state.subjects["Õpiabi"]`), { hide: false },
                   "the asking was not written down");

  run(`setSubjectShown("Õpiabi", false);`);
  assert.equal(json(`hidden("Õpiabi")`), true, "it stayed on");
  assert.equal(json(`state.subjects["Õpiabi"] === undefined`), true,
               "an entry saying what the page does anyway was kept");

  /* And through a link, which is the path that guards against a hand-edited
     file: a quiet subject asked for has to survive the round trip. */
  run(`setSubjectShown("Õpiabi", true);`);
  assert.deepEqual(json(`normalise(JSON.parse(JSON.stringify(slim(state)))).subjects`),
                   { "Õpiabi": { hide: false } });
  run(`state = defaults();`);
});

test("a subject the reader does not take can be switched off", () => {
  /* Not every subject in a timetable is every child's: a choir sits in the
     class's week and in nobody else's afternoon. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8"; render();`);
  const day = () => json(`document.getElementById("grid").innerHTML`);
  assert.ok(day().includes("Matemaatika"), "nothing to switch off");

  run(`setSubjectShown("Matemaatika", false);`);
  assert.ok(!day().includes(">Matemaatika<"), "the subject is still drawn");

  // Its row stays, unticked, or there is no way back.
  const rows = json(`document.getElementById("legend").innerHTML`);
  const row = rows.slice(rows.indexOf('data-subject="Matemaatika"'));
  assert.ok(row.includes("subjshow"), "no switch on the row");
  assert.ok(!row.slice(0, 200).includes("checked"), "the switch is still on");
  assert.ok(rows.includes('data-subject="Matemaatika"'), "the row went with it");

  /* It rides in the settings, so a shared link carries it — which means
     surviving the reader that guards against a hand-edited file. Written down
     and read straight back is what a shared link does. */
  assert.equal(json(`state.subjects["Matemaatika"].hide`), true);
  assert.deepEqual(json(`normalise(JSON.parse(JSON.stringify(slim(state)))).subjects`),
                   { Matemaatika: { hide: true } });
  /* Both answers survive the reader, because which of them says nothing
     depends on the subject. Anything that is not an answer does not. */
  assert.deepEqual(json(`onlySubjects({ A: { hide: false }, B: { hide: "yes" } })`),
                   { A: { hide: false } }, "the reader was not believed");
  run(`setSubjectShown("Matemaatika", true);`);
  assert.ok(day().includes("Matemaatika"), "switching it back on did nothing");
  assert.equal(json(`Object.keys(state.subjects)`).length, 0,
               "an entry that says nothing was kept");
  run(`state = defaults();`);
});

test("a sample looks like the thing it stands for", () => {
  /* Three kinds of row, three ways the day draws them. A sample that shows a
     hatched two-line box for something the day draws as a dashed one-liner is
     worth less than no sample. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8";
       renderLegend(currentClass().e.filter(function (e) { return !e.c; }));`);
  const row = (name) => {
    const html = json(`document.getElementById("legend").innerHTML`);
    const at = html.indexOf('data-subject="' + name + '"');
    return at < 0 ? "" : html.slice(at, at + 1400);
  };
  assert.match(row("gap"), /class="ev gap"/, "the gap sample is not drawn as a gap");
  assert.match(row("gap"), /Break . 45 min/, "the gap sample lost its length");
  assert.ok(!/class="ev gap"/.test(row("Matemaatika")), "a lesson drawn as a gap");
  assert.match(row("Break, and more"), /class="ev brk"/, "a break lost its hatch");
});

test("the hatch carries no transparency onto the paper", () => {
  /* A printer turned the translucent half of the hatch into solid black — on
     paper only, never in a PDF. So both stripes are mixed here and written
     out opaque, and nothing is left for a driver to composite. */
  const style = json(`hatch("#EDEFF2")`);
  assert.ok(!/rgba|transparent/i.test(style), "alpha went out to the printer");
  // The same two colors the translucent pair used to composite to.
  assert.match(style, /#f8f9fa/i);
  assert.match(style, /#f1f3f5/i);

  // Mixed against whatever color the band carries, not against one fixed grey.
  const dark = json(`hatch("#2e7d32")`);
  assert.ok(!/rgba/i.test(dark));
  assert.notEqual(dark, style, "a recolored band got the default hatch");

  // A band drawn in the day says so on the box, not in the stylesheet.
  run(`state = defaults(); state.school = "68"; state.class = "8";`);
  const html = run(`renderTimeline(currentSchool(), currentClass(),
                                   currentClass().e, [], 0)`);
  const band = html.split('class="ev brk')[1].slice(0, 400);
  assert.match(band, /repeating-linear-gradient/, "the band has no hatch of its own");
});

test("an hour where nothing happens is cut out of the axis", () => {
  /* An evening event otherwise pushes the whole afternoon off the screen, and
     the emptiness it pushes it with says nothing. So the empty stretch is
     drawn short and marked, and everything with something in it keeps the
     scale it had. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.school = "68"; state.class = "8"; myOwn().events = [];`);
  const draw = () => run(`renderTimeline(currentSchool(), currentClass(),
                                         currentClass().e, readEvents(myOwn().events).events, 0)`);
  const boxHeight = (html, name) => {
    const at = html.indexOf(">" + name + "<");
    const box = html.lastIndexOf("height:", at);
    return Number(/height:([\d.]+)px/.exec(html.slice(box))[1]);
  };
  const bodyHeight = (html) => Number(/class="tlbody" style="height:(\d+)px/.exec(html)[1]);

  const plain = draw();
  assert.ok(!plain.includes("tlbreak"), "a school day with no holes was cut");
  const lesson = boxHeight(plain, "Matemaatika");

  run(`myOwn().events = [{day: "Mon", startTime: "18:00", endTime: "19:00",
                          label: "Training", backgroundColor: "#00ff00"}];`);
  const late = draw();
  assert.equal(late.split('class="tlbreak"').length - 1, 1, "no cut for the empty evening");

  /* The clock strip is torn across, and the two edges left behind match the
     way the two halves of a torn sheet do. Drawn as two unrelated wiggles it
     reads as decoration rather than as one piece lifted out. */
  const edges = [...late.matchAll(/class="edge" d="M([^"]*)"/g)].map(m => m[1]);
  assert.equal(edges.length, 2, "a tear with one edge");
  const ys = (edge) => edge.split("L").map(p => Number(p.split(" ")[1]));
  const [top, bottom] = edges.map(ys);
  assert.equal(top.length, bottom.length);
  const drop = bottom[0] - top[0];
  assert.ok(drop > 0, "the second edge is not below the first");
  for (let i = 0; i < top.length; i++) {
    assert.ok(Math.abs((bottom[i] - top[i]) - drop) < 0.01,
              "the two edges of the tear do not match at point " + i);
  }
  // And the piece lifted out is filled with the page, so the strip is missing.
  assert.match(late, /class="gap" d="M/);

  /* The lesson is the same height it was, and the event is drawn to the same
     scale: eighty minutes and sixty minutes, at the same pixels per minute. */
  assert.equal(boxHeight(late, "Matemaatika"), lesson, "a lesson was squeezed");
  const perMinute = (px, minutes) => Math.round((px / minutes) * 10) / 10;
  assert.equal(perMinute(boxHeight(late, "Training"), 60),
               perMinute(lesson, 80), "the event lost its scale");

  /* And the cut is worth having: the empty stretch costs a fraction of what it
     would, so the sheet grows by far less than the hours added to it. */
  const grew = bodyHeight(late) - bodyHeight(plain);
  assert.ok(grew > 0 && grew < 200, "the evening cost " + grew + "px");
  run(`state = defaults(); myOwn().events = [];`);
});

test("a short break keeps its clock, on one line", () => {
  /* A twenty-minute band has room for one line. Stacked, the clock was simply
     dropped — and the times either side of a break are the one thing a reader
     cannot work out from the lessons around it. ProTERA's Amps is twenty
     minutes; a SädeTERA Tuesday lunch is twenty-five. */
  run(`state.school = "68"; state.class = "8"; state.subjects = {};`);
  const html = run(`renderTimeline(currentSchool(), currentClass(),
                                   currentClass().e, [], 0)`);
  const band = html.split('class="ev brk')[1] || "";
  assert.ok(band.includes("oneline"), "the band stacked its two lines");
  /* The harness band is ten minutes, the shortest anything is written in.
     There the padding is the difference between a line and a cut line. */
  assert.match(band, /^ tiny/, "a ten-minute band kept its padding");
  assert.ok(band.includes("Break"), "no name on the band");
  assert.ok(/10\.20.10\.30/.test(band), "no clock on the band: " + band.slice(0, 160));
});

test("the short name is a column of its own, beside the school's", () => {
  /* The school's abbreviation is what a card shows, so a reader deciding
     whether to replace it has to be able to see it. It sits read-only beside
     the field that replaces it, the same bargain the long name makes.

     The headings live in tt.py and the cells in page.js. A cell without a
     heading, or a heading without a cell, is silent drift, so the two are
     counted against each other and against the heading that spans the row. */
  run(`state = defaults(); state.lang = "en"; applyStrings();
       state.subjects = {}; state.school = "68"; state.class = "8";
       renderLegend(currentClass().e);`);
  const html = json(`document.getElementById("legend").innerHTML`);
  const rows = html.split("<tr").slice(1);

  const template = readFileSync(join(root, "tt.py"), "utf8");
  const table = template.slice(template.indexOf('<tbody id="legend">') - 900,
                               template.indexOf('<tbody id="legend">'));
  const heads = table.match(/<th data-i18n="col\w+"><\/th>/g) || [];
  assert.deepEqual(heads.map(h => /"col(\w+)"/.exec(h)[1]),
                   ["Show", "Subject", "Label", "Short", "ShortLabel",
                    "Background", "TextColor", "Sample"]);

  for (const row of rows) {
    if (row.includes("grouphead")) {
      assert.match(row, new RegExp('colspan="' + heads.length + '"'),
                   "the break heading no longer spans the row");
      continue;
    }
    assert.equal((row.match(/<td[ >]/g) || []).length, heads.length,
                 "a row with the wrong number of cells: " + row.slice(0, 60));
  }

  /* A lesson row carries the school's abbreviation and a field to replace it,
     with that abbreviation behind the field as its placeholder. */
  const maths = rows.find(r => r.includes('data-subject="Matemaatika"'));
  assert.ok(maths, "no maths row");
  assert.match(maths, /<td class="rowlabel">Mat<\/td>/);
  assert.match(maths, /class="subjshort" value="" placeholder="Mat"/);

  /* A break has no abbreviation of any kind — it is drawn under one name
     whatever the subject setting says — so those two cells stay empty rather
     than carry a field that does nothing. */
  const brk = rows.find(r => r.includes('data-subject="Break, and more"'));
  assert.ok(brk, "no break row");
  assert.ok(!brk.includes("subjshort"), "a break was offered a short name");
});

test("the breaks come last, under a heading of their own", () => {
  /* A gap is a different kind of thing from a lesson, so the two do not read
     as one list. The harness break is named with a comma, which is how a
     school writes a list of what the gap is for. */
  run(`state.subjects = {}; state.school = "68"; state.class = "8";
       renderLegend(currentClass().e);`);
  const html = json(`document.getElementById("legend").innerHTML`);
  const rows = html.split("<tr").slice(1);
  const subjectOf = (row) => (/data-subject="([^"]*)"/.exec(row) || [])[1];

  const heads = rows.filter(r => r.includes("grouphead"));
  assert.equal(heads.length, 1, "one heading, above the first break");

  const names = rows.map(subjectOf);
  const breakAt = names.indexOf("Break, and more");
  assert.ok(breakAt >= 0, "the break has a row");
  assert.ok(rows[breakAt - 1].includes("grouphead"), "the heading sits above it");
  /* The day runs the long break first and the snack after it. Sorted by name
     the snack would come first, which is not how anybody reads a day. */
  /* The gap the page works out for itself comes after the school's own, and
     is listed like them so it can be renamed and recolored. */
  assert.deepEqual(names.slice(breakAt), ["Break, and more", "Amps", "gap"]);
  // Everything before the heading is a lesson.
  for (const row of rows.slice(0, breakAt - 1)) {
    assert.ok(subjectOf(row), "a row with no subject before the heading");
  }
});

test("a new term's timetable is linked and named by its own number", () => {
  /* The school goes by one number all year, so nobody's settings move. EduPage
     has each term under a number of its own, and aSc hands its ids out afresh:
     named after the school, next term's calendar file would move last term's
     lessons instead of adding its own. */
  const school = { n: "68", tt: "68", src: "110" };
  assert.match(json(`sourceUrl(${JSON.stringify(school)})`), /num=110$/);
  assert.match(json(`icsUid(${JSON.stringify(school)}, { n: "7" }, { i: "*5", d: 0 })`), /-110-7@/);
  assert.match(json(`sourceUrl({ n: "68" })`), /num=68$/);
});
