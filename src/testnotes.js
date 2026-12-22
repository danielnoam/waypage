// What a pull request's description says to test, for a test build's sheet
// (Settings › About › Test builds). From ReTube's TestNotes. Looks, in
// order, for a section titled like "What to test"; a line with "To try:"
// or "On a phone:" and what is under it; a section titled like "Not
// tested". With none of them it's the description's first section, and
// `listed` is false.
//
// Numbered steps with their expected results as task list items
// ("- [ ] It stops") come as `steps`, which the sheet shows with a
// checkbox each; anything else is only `text`, so a description written
// another way loses nothing. The result is text, never HTML: anyone can
// write a pull request's description.
//
// window.Waypage.testNotes.parse(body) →
//   { text, listed, intro, steps: [{ title, actions, expected }] }
// `actions` and `expected` keep their **bold** marks.
(function () {
  "use strict";
  const C = window.Waypage;
  const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
  const TO_TEST = /\b(what|how|things) to (test|check|try)\b|^to (test|try)\b|\btry (it )?(on|in|with) the test build\b|\btest plan\b|\bmanual test/i;
  const NOT_TESTED = /\b(not|never) (yet )?(tested|checked|verified)\b|\buntested\b/i;
  const TO_TRY = /\b(to (try|test)( it| this)?( (on|in|with) [^:]{1,40})?|on a (phone|device)):/i;
  const STEP = /^\d+[.)]\s+(.+)$/;
  const BULLET = /^(\s*)[-*+]\s+(\[[ xX]\]\s+)?/;

  const blank = (l) => !l.trim();
  const indentOf = (l) => l.length - l.trimStart().length;
  const base = (lines) => Math.min(...lines.filter((l) => !blank(l)).map(indentOf), 99);

  // A line without its links, code and emphasis marks; **bold** stays.
  const inline = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/__|`/g, "")
    .replace(/(^|[^\w*])\*([^*\s][^*]*)\*(?![\w*])/g, "$1$2");
  // Markdown as plain text: bullets as dots, no marks.
  function plain(lines) {
    const b = base(lines);
    return lines.map((l) => {
      const s = l.slice(Math.min(b, indentOf(l))), h = HEADING.exec(s);
      return inline((h ? h[2] : s).replace(BULLET, "$1• ")).replace(/\*\*/g, "").trimEnd();
    }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  // Without HTML comments, and up to the signature Claude Code ends with.
  function linesOf(body) {
    const out = [];
    for (const l of String(body || "").replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
      if (/Generated (with|by) \[Claude Code\]/.test(l)) break;
      if (!/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l) && !/^\s*https:\/\/claude\.ai\/code\/\S+\s*$/.test(l)) out.push(l);
    }
    return out;
  }
  // What is under the first heading that matches, to the next of its level.
  function section(lines, title) {
    for (let i = 0; i < lines.length; i++) {
      const h = HEADING.exec(lines[i]);
      if (!h || !title.test(h[2])) continue;
      let end = i + 1;
      for (; end < lines.length; end++) { const n = HEADING.exec(lines[end]); if (n && n[1].length <= h[1].length) break; }
      const found = lines.slice(i + 1, end);
      if (plain(found)) return found;
    }
    return null;
  }
  // "To try on the test build: ..." inside another section: the rest of
  // the line and what is indented under it.
  function toTry(lines) {
    for (let i = 0; i < lines.length; i++) {
      const m = TO_TRY.exec(lines[i]);
      if (!m) continue;
      const found = [lines[i].slice(m.index + m[0].length).replace(/^[*_\s]+/, "")];
      const bullet = BULLET.test(lines[i]), at = indentOf(lines[i]);
      for (let j = i + 1; j < lines.length; j++) {
        if (HEADING.test(lines[j]) || (bullet && !blank(lines[j]) && indentOf(lines[j]) <= at)) break;
        found.push(lines[j]);
      }
      if (plain(found)) return found;
    }
    return null;
  }
  function opening(lines) {
    const found = [];
    for (const l of lines) {
      if (!HEADING.test(l)) found.push(l);
      else if (plain(found)) break;
    }
    return found;
  }

  // The numbered steps, with what stands before them in `before`. null
  // when none has an expected result, or something here has no place.
  function stepsOf(lines, before) {
    const b = base(lines), steps = [];
    let items = null, checks = false, afterBlank = false;
    for (const l of lines) {
      if (blank(l)) { afterBlank = true; if (!steps.length) before.push(l); continue; }
      const deep = indentOf(l) > b, s = l.trim();
      const step = !deep && STEP.exec(s), bullet = BULLET.exec(s), last = steps[steps.length - 1];
      if (HEADING.test(l)) return null;
      if (step) { steps.push({ title: plain([step[1]]), actions: [], expected: [] }); items = null; }
      else if (!last) before.push(l);
      else if (!deep) return null;
      else if (bullet) {
        items = bullet[2] ? last.expected : last.actions;
        if (bullet[2]) checks = true;
        items.push(inline(s.slice(bullet[0].length)));
      } else if (items && !afterBlank) items[items.length - 1] += " " + inline(s);
      else { items = last.actions; items.push(inline(s)); }
      afterBlank = false;
    }
    return checks ? steps : null;
  }

  function parse(body) {
    const lines = linesOf(body);
    const found = section(lines, TO_TEST) || toTry(lines) || section(lines, NOT_TESTED);
    const before = [];
    const steps = found ? stepsOf(found, before) : null;
    return { text: plain(found || opening(lines)), listed: !!found, intro: steps ? plain(before) : "", steps: steps || [] };
  }

  C.testNotes = { parse };
})();
