/* A record of what the page draws, for every class the fixtures hold.
 *
 * The hand-written tests each pin one rule on one made-up class. Between them
 * they say nothing about the other forty, and a change to a shared piece —
 * packing, the axis, the palette, a bell schedule — moves boxes in classes no
 * test names. This renders all of them and writes down where every box landed,
 * so the next run can say exactly which ones moved.
 *
 * It is not a replacement for the hand-written tests. Those say why a thing is
 * right. This only says it has not changed, which is a different and cheaper
 * kind of true.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { load } from "./harness.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/* The generator is in the loop on purpose. A bell schedule, a day plan or a
   subject prefix is as able to move a box as the renderer is, and a record of
   the renderer alone would miss all three. */
function dataOf(html) {
  const found = /<script id="data" type="application\/json">([\s\S]*?)<\/script>/
                  .exec(html);
  if (!found) throw new Error("the page carries no data");
  return JSON.parse(found[1]);
}

function built(args) {
  const dir = mkdtempSync(join(tmpdir(), "render-"));
  try {
    const out = join(dir, "page.html");
    execFileSync("python3", [join(root, "tt.py"), ...args, "-o", out],
                 { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
    return dataOf(readFileSync(out, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/* The frozen copy, and the year it is a copy of. */
export function buildPage() {
  return built(["--cache", join(root, "tests", "fixtures"), "--year", "2026"]);
}

/* The same page, from this week's answers rather than the frozen copy, and for
   the year the calendar is in.

   Given a directory, it builds from what is already in it. That is how the
   daily check runs: the school's server does not answer a GitHub runner, so
   the answers are fetched for it and handed over, and only the generator and
   the renderer are the checkout's own.

   Given nothing, it fetches, into a directory of its own that is thrown away
   after. A check that can read a cache somebody else filled is a check that
   can pass on yesterday's answer. */
/* The data a page already built carries, which is how the daily check reads the
   one that is live. */
export function readPage(file) {
  return dataOf(readFileSync(file, "utf8"));
}

export function buildLivePage(cache) {
  if (cache) return built(["--cache", cache]);
  const mine = mkdtempSync(join(tmpdir(), "live-"));
  try {
    return built(["--cache", mine, "--refresh"]);
  } finally {
    rmSync(mine, { recursive: true, force: true });
  }
}

/* Rounded, because a record that changes on a fraction of a pixel records the
   fraction rather than the layout. */
const px = (style, field) => {
  const found = new RegExp(field + ":\\s*([-\\d.]+)px").exec(style || "");
  return found ? Math.round(Number(found[1])) : null;
};
/* left and width are written as calc(), which carries the lane arithmetic. */
const pct = (style, field) => {
  const found = new RegExp(field + ":\\s*calc\\(([-\\d.]+)%").exec(style || "");
  return found ? Math.round(Number(found[1]) * 10) / 10 : null;
};

const text = (html) => html.replace(/<[^>]*>/g, " ")
                           .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
                           .replace(/&gt;/g, ">").replace(/&quot;/g, '"')
                           .replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

/* One line per box. A line rather than an object so a moved box reads as one
   changed line in a diff, which is the whole point of keeping the file. */
function timelineBoxes(html) {
  const out = [];
  /* Columns first, so a box carries the day it is in. The day heading is the
     school's own word for it, which is what a reader would look for. */
  const heads = [...html.matchAll(/<div class="cell">([^<]*)<\/div>/g)]
                  .map(m => text(m[1]));
  const columns = html.split('<div class="tlcol">').slice(1);
  columns.forEach((column, i) => {
    const day = heads[i] || String(i);
    for (const box of column.matchAll(
           /<div class="(ev[^"]*)"([^>]*)>([\s\S]*?)<\/div>\s*(?=<div class="ev|<\/div>|$)/g)) {
      const attrs = box[2], style = (/style="([^"]*)"/.exec(attrs) || [])[1];
      const subject = (/data-subject="([^"]*)"/.exec(attrs) || [])[1] || "";
      out.push([day, box[1], subject,
                "t" + px(style, "top"), "h" + px(style, "height"),
                "l" + pct(style, "left"), "w" + pct(style, "width"),
                text(box[3])].join(" | "));
    }
  });
  /* The axis and the cut bands say where the ruler is, which is what makes the
     tops above mean anything. */
  for (const tick of html.matchAll(/<div class="(t hour|t)" style="top:(\d+)px">([^<]*)</g)) {
    out.push(["axis", tick[1], "t" + tick[2], tick[3]].join(" | "));
  }
  /* The tear across the clock strip. Its own wavy path is not recorded — it is
     the same shape every time — but where it is and how tall it is are. */
  for (const cut of html.matchAll(
         /<svg class="tlbreak"[^>]*style="top:(\d+)px;height:(\d+)px"[^>]*>\s*<title>([^<]*)</g)) {
    out.push(["cut", "t" + cut[1], "h" + cut[2], text(cut[3])].join(" | "));
  }
  const height = /class="tlbody" style="height:(\d+)px/.exec(html);
  if (height) out.push("body | h" + height[1]);
  return out;
}

/* The other view. No coordinates to record — a table has none — so the record
   is which cell holds what, which is the whole of what the grid decides. */
function gridCells(html) {
  const out = [];
  const rows = html.split("<tr>").slice(1);
  rows.forEach((row, i) => {
    const cells = [...row.matchAll(/<(td|th)([^>]*)>([\s\S]*?)<\/\1>/g)]
                    .map(cell => text(cell[3])).filter(cell => cell !== "");
    if (cells.length) out.push("r" + i + " | " + cells.join(" | "));
  });
  return out;
}

/* What the record is for is the week itself: the bells, the breaks, the double
   lessons, the splits — the reading of each school's own plan, which is where
   the work went and where a regression would be silent.
 *
 * So it is the full view, with nothing switched off and nothing added. The
 * controls a reader works with — hiding a subject, adding an event, changing a
 * colour — have tests of their own that say why each is right. Recording them
 * here as well would only make the file move whenever a control changes, which
 * is the noise that stops anybody reading the diff.
 *
 * English throughout: the record is read by whoever is looking at the diff,
 * not by a reader of the page. */
const SCENARIOS = [
  /* Everything the class has, all groups at once, side by side in lanes. */
  { name: "full", setUp: "" },
  /* And one week per set of picks. Which lessons a study group keeps is the
     school's own splitting, not a control — the same plan read one child's
     way. The first option of every division, so it is the same every run.

     Through choiceKey, because two divisions can offer the same group list —
     a division split into one picker per subject does — and filing both under
     that list would leave one of them unanswered. */
  { name: "groups", setUp: `
      var picks = {};
      (currentClass().v || []).forEach(function (division) {
        picks[choiceKey(division)] = division.groups[0];
      });
      myOwn().studyGroups = picks;` },
];

/* Every class of every school, under every scenario. */
export function capture(data) {
  const run = load(data);
  const json = (expression) => JSON.parse(run(`JSON.stringify(${expression})`));
  const out = {};
  for (const school of data.schools) {
    const rows = {};
    for (const cls of school.c) {
      for (const scenario of SCENARIOS) {
        run(`state = defaults(); state.lang = "en"; applyStrings();
             state.school = ${JSON.stringify(school.n)};
             state.class = ${JSON.stringify(cls.n)};
             ${scenario.setUp}
             render();`);
        const html = json(`document.getElementById("grid").innerHTML`);
        /* Which view drew it is a decision per class, not per school: a school
           with times still has classes the plan gives none, and those fall
           back to the grid. Reading it off the markup keeps the record
           honest about which of the two ran. */
        rows[cls.n + " · " + scenario.name] =
          html.includes('class="tl"') ? timelineBoxes(html)
          : html.includes("<table") ? gridCells(html)
          : ["empty | " + text(html)];
      }
    }
    out[school.n] = { school: school.l, classes: rows };
  }
  return out;
}

export const goldenDir = join(root, "tests", "golden");
export const goldenFile = (number) => join(goldenDir, number + ".json");
