"use strict";
/* בונה אתרים עם AI – אפליקציית ווב. הכל רץ בדפדפן: הפרויקטים והמפתחות נשמרים רק במכשיר. */

// ---------- אחסון ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const settings = Object.assign({ provider: "groq", groqKey: "", claudeKey: "", netlifyToken: "" }, LS.get("sb.settings", {}));
let projects = LS.get("sb.projects", []);
const saveSettings = () => LS.set("sb.settings", settings);
function saveProjects() {
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  if (!LS.set("sb.projects", projects)) toast("אין מספיק מקום בזיכרון הדפדפן. מחק אתרים ישנים.");
}
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
const getProject = (id) => projects.find((p) => p.id === id);
function touch(p) { p.updatedAt = Date.now(); saveProjects(); }

// ---------- מצב מסך ----------
const ui = { view: "list", projectId: null, tab: "chat", busy: null, page: "index.html", draft: "", abort: null };
const $app = document.getElementById("app");

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
let toastTimer;
function toast(msg, ms = 3000) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function relTime(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "עכשיו";
  if (s < 3600) return `לפני ${Math.floor(s / 60)} דק׳`;
  if (s < 86400) return `לפני ${Math.floor(s / 3600)} שע׳`;
  return new Date(ts).toLocaleDateString("he-IL");
}
const currentKey = () => (settings.provider === "claude" ? settings.claudeKey : settings.groqKey);

// ---------- ציור המסכים ----------
function render() {
  if (ui.view === "editor" && getProject(ui.projectId)) renderEditor();
  else { ui.view = "list"; renderList(); }
}

function renderList() {
  const rows = projects.map((p) => `
    <div class="row" data-open="${p.id}">
      <div class="avatar">${esc((p.name || "?").slice(0, 1))}</div>
      <div class="meta">
        <div class="name">${esc(p.name)}</div>
        <div class="sub">${p.publishedURL ? '<span class="live">🌐 מפורסם</span>' : Object.keys(p.files).length ? "טיוטה" : "עדיין ריק"} · ${relTime(p.updatedAt)}</div>
      </div>
      <button class="del icon-btn" data-del="${p.id}" aria-label="מחק">🗑</button>
    </div>`).join("");

  $app.innerHTML = `
    <div class="top">
      <button class="icon-btn" data-act="settings" aria-label="הגדרות">⚙️</button>
      <h1>האתרים שלי</h1>
      <button class="icon-btn" data-act="new" aria-label="אתר חדש" style="font-size:26px;color:var(--accent)">＋</button>
    </div>
    <div class="scroll">
      ${projects.length ? `<div class="list">${rows}</div>` : `
      <div class="empty">
        <div class="big">✨</div>
        <h2>בונים אתר במשפט אחד</h2>
        <p>מתארים במילים מה רוצים, וה-AI בונה אתר מוכן.<br>אחר כך מבקשים שינויים ומפרסמים בלחיצה.</p>
        <button class="cta" data-act="new">＋ אתר חדש</button>
        ${currentKey() ? "" : '<button class="link-btn" data-act="settings">קודם כל: להוסיף מפתח AI בהגדרות</button>'}
        ${isStandalone() ? "" : '<p style="font-size:13px">טיפ: בספארי לחץ על <b>שיתוף ⬆︎</b> ← <b>הוסף למסך הבית</b>, ותקבל אייקון כמו אפליקציה.</p>'}
      </div>`}
    </div>`;
}

const IDEAS = [
  "אתר לחדר כושר שכונתי עם מחירון, מערכת שעות וטופס הרשמה",
  "דף נחיתה לצלם חתונות עם גלריה וכפתור וואטסאפ",
  "אתר למסעדה איטלקית עם תפריט, שעות פתיחה ומפה",
  "תיק עבודות אישי למעצב גרפי",
];

function renderEditor() {
  const p = getProject(ui.projectId);
  const hasFiles = Object.keys(p.files).length > 0;
  if (!hasFiles) ui.tab = "chat";

  const chatHTML = `
    <div class="scroll" id="chatScroll"><div class="chat">
      ${p.chat.length ? "" : `<div class="ideas">
        <h2>איזה אתר נבנה?</h2>
        <p>תאר במילים שלך: על מה האתר, למי הוא מיועד, מה צריך להיות בו ואיזה סגנון. או בחר רעיון:</p>
        ${IDEAS.map((i) => `<button class="idea" data-idea="${esc(i)}">${esc(i)}</button>`).join("")}
      </div>`}
      ${p.chat.map((m) => `<div class="msg ${m.role}">${linkify(esc(m.text))}</div>`).join("")}
    </div></div>`;

  const busyHTML = ui.busy ? `
    <div class="busy"><div class="box">
      <div class="spinner"></div>
      <div class="t" id="busyT">${esc(ui.busy.title)}</div>
      <div class="s" id="busyS">${esc(ui.busy.sub || "")}</div>
      <div class="c" id="busyC">${esc(ui.busy.count || "")}</div>
      ${ui.busy.kind === "ai" ? '<div class="s" style="font-size:12px;margin-top:6px">השאר את המסך פתוח עד שזה מסתיים</div><button class="stop" data-act="stop">עצור</button>' : ""}
    </div></div>` : "";

  $app.innerHTML = `
    <div class="top">
      <button class="icon-btn" data-act="back" aria-label="חזרה">→</button>
      <h1 data-act="rename">${esc(p.name)}</h1>
      <button class="icon-btn" data-act="undo" aria-label="בטל" ${ui.busy || !p.history.length ? "disabled" : ""}>↩︎</button>
      <button class="pill" data-act="publish" ${ui.busy || !hasFiles ? "disabled" : ""}>${p.publishedURL ? "עדכן" : "פרסם"}</button>
    </div>
    ${hasFiles ? `<div class="seg">
      <button class="${ui.tab === "chat" ? "on" : ""}" data-tab="chat">שיחה</button>
      <button class="${ui.tab === "preview" ? "on" : ""}" data-tab="preview">תצוגה</button>
    </div>` : ""}
    <div class="stage">
      ${ui.tab === "preview" && hasFiles ? '<iframe class="preview" id="preview" sandbox="allow-scripts allow-forms allow-modals allow-popups" title="תצוגה מקדימה"></iframe>' : chatHTML}
      ${busyHTML}
    </div>
    ${p.publishedURL ? `<div class="published">🌐 <a href="${esc(p.publishedURL)}" target="_blank" rel="noopener">${esc(p.publishedURL.replace("https://", ""))}</a>
      <button class="icon-btn" data-act="share" aria-label="שתף">⬆︎</button></div>` : ""}
    <div class="composer">
      <textarea id="input" rows="1" placeholder="${hasFiles ? "מה לשנות? (למשל: תחליף את הצבע לכחול)" : "תאר את האתר שאתה רוצה…"}">${esc(ui.draft)}</textarea>
      <button class="send" data-act="send" aria-label="שלח" ${ui.busy ? "disabled" : ""}>↑</button>
    </div>`;

  if (ui.tab === "preview" && hasFiles) loadPreview(p);
  const sc = document.getElementById("chatScroll");
  if (sc) sc.scrollTop = sc.scrollHeight;
  const ta = document.getElementById("input");
  autoGrow(ta);
  ta.addEventListener("input", () => { ui.draft = ta.value; autoGrow(ta); });
}

function autoGrow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 140) + "px"; }
function linkify(html) { return html.replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>'); }
function updateBusy() {
  if (!ui.busy) return;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v || ""; };
  set("busyT", ui.busy.title); set("busyS", ui.busy.sub); set("busyC", ui.busy.count);
}
function isStandalone() { return window.navigator.standalone || matchMedia("(display-mode: standalone)").matches; }

// ---------- תצוגה מקדימה ----------
// מכניס את קובצי ה-CSS/JS לתוך הדף, ומעביר לחיצות על קישורים פנימיים בחזרה לאפליקציה
function buildPage(files, page) {
  let html = files[page] ?? files["index.html"] ?? "<p>אין index.html</p>";
  const resolve = (href) => href.replace(/^\.\//, "").replace(/^\//, "").split(/[?#]/)[0];
  html = html.replace(/<link\b[^>]*?href=["']([^"']+\.css)["'][^>]*>/gi, (m, href) => {
    const f = files[resolve(href)];
    return f != null ? `<style>\n${f}\n</style>` : m;
  });
  html = html.replace(/<script\b([^>]*?)src=["']([^"']+\.js)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
    const f = files[resolve(src)];
    return f != null ? `<script${a}${b}>\n${f.replace(/<\/script/gi, "<\\/script")}\n</script>` : m;
  });
  const nav = `<script>
document.addEventListener("click", function (e) {
  var a = e.target.closest && e.target.closest("a[href]"); if (!a) return;
  var h = a.getAttribute("href") || "";
  if (h.charAt(0) === "#") return;
  if (/^[a-z]+:/i.test(h) || h.indexOf("//") === 0) { a.target = "_blank"; return; }
  e.preventDefault(); parent.postMessage({ sbNav: h }, "*");
}, true);
</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, nav + "</body>") : html + nav;
}
function loadPreview(p) {
  const f = document.getElementById("preview");
  if (f) f.srcdoc = buildPage(p.files, p.files[ui.page] != null ? ui.page : "index.html");
}
window.addEventListener("message", (e) => {
  if (!e.data || typeof e.data.sbNav !== "string") return;
  const p = getProject(ui.projectId); if (!p) return;
  const target = e.data.sbNav.replace(/^\.\//, "").replace(/^\//, "").split(/[?#]/)[0] || "index.html";
  if (p.files[target] != null) { ui.page = target; loadPreview(p); }
  else toast("העמוד " + target + " לא קיים עדיין");
});

// ---------- AI ----------
const SYSTEM_PROMPT = `You are an expert web designer and front-end developer working inside a mobile website-builder app.
The user describes a website (often in Hebrew) and you build it as a static site: HTML, CSS and vanilla JavaScript only. No build step, no frameworks that need compiling, no server code.

Output format (strict):
- Return every file you create or change as:
  <file path="index.html">
  ...full file content...
  </file>
- Always return the COMPLETE content of each file you return, never a diff or "rest unchanged".
- Return only files that are new or changed. Files you do not return stay as they are.
- The entry page is always index.html. Use relative links between pages and to css/js files.
- Do not wrap files in markdown code fences.
- After the files, write one or two short sentences, in the user's language, saying what you built or changed. Nothing else outside the file blocks.

Design rules:
- Modern, polished, responsive design that looks great on phones first, then desktop.
- If the content is in Hebrew or Arabic: <html lang="he" dir="rtl"> and RTL-correct layout.
- Use Google Fonts that support the language (for Hebrew: Heebo, Assistant or Rubik).
- Images: use https://picsum.photos/seed/<word>/<width>/<height> or inline SVG. Never invent other image URLs.
- Write real, specific, believable content for the business or topic, not lorem ipsum.
- Forms: there is no backend. Use a mailto: link, or show a friendly thank-you message in JavaScript.
- Keep it lean: usually index.html plus style.css (and script.js only when needed).`;

function buildMessages(p, request) {
  const files = p.files;
  let content;
  if (!Object.keys(files).length) content = "Build a new website:\n\n" + request;
  else {
    content = "Current website files:\n\n";
    for (const path of Object.keys(files).sort()) content += `<file path="${path}">\n${files[path]}\n</file>\n\n`;
    content += "Change request:\n" + request;
  }
  let msgs = p.chat.slice(-8).map((m) => ({ role: m.role, content: m.text }));
  while (msgs.length && msgs[0].role === "assistant") msgs.shift();
  msgs.push({ role: "user", content });
  const merged = [];
  for (const m of msgs) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += "\n\n" + m.content; else merged.push({ ...m });
  }
  return merged;
}

async function* sseLines(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { yield buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1); }
  }
  if (buf) yield buf;
}

class AIError extends Error {}

async function friendlyError(res, name) {
  let detail = "";
  try { const j = await res.json(); detail = j.error?.message || JSON.stringify(j).slice(0, 300); } catch { detail = ""; }
  if (res.status === 401 || res.status === 403) return new AIError(`מפתח ה-${name} לא תקין. בדוק אותו בהגדרות.`);
  if (res.status === 413) return new AIError("האתר גדול מדי לתוכנית החינמית של Groq. נסה בקשה קטנה יותר, או עבור ל-Claude בהגדרות.");
  if (res.status === 429) return new AIError(`${name} עמוס או שהגעת למגבלת השימוש. חכה דקה ונסה שוב.`);
  return new AIError(`שגיאה מ-${name} (${res.status}): ${detail}`);
}

async function streamGroq(messages, onText, signal, model = "openai/gpt-oss-120b") {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + settings.groqKey },
    body: JSON.stringify({
      model, stream: true, max_completion_tokens: 32000, reasoning_effort: "low",
      messages: [{ role: "system", content: SYSTEM_PROMPT }, ...messages],
    }),
  });
  if (!res.ok) {
    // מגבלה של התוכנית החינמית ← מודל קטן ומהיר יותר
    if ((res.status === 429 || res.status === 413) && model !== "openai/gpt-oss-20b") {
      return streamGroq(messages, onText, signal, "openai/gpt-oss-20b");
    }
    throw await friendlyError(res, "Groq");
  }
  let text = "";
  for await (const line of sseLines(res)) {
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") break;
    let j; try { j = JSON.parse(payload); } catch { continue; }
    if (j.error) throw new AIError("שגיאה מ-Groq: " + (j.error.message || ""));
    const piece = j.choices?.[0]?.delta?.content;
    if (piece) { text += piece; onText(text); }
  }
  return text;
}

async function streamClaude(messages, onText, signal) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", signal,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": settings.claudeKey,
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: "claude-opus-5-5", max_tokens: 64000, stream: true,
      system: SYSTEM_PROMPT, messages,
      output_config: { effort: "medium" },
      fallbacks: "default",
    }),
  });
  if (!res.ok) throw await friendlyError(res, "Claude");
  let text = "", stop = null;
  for await (const line of sseLines(res)) {
    if (!line.startsWith("data:")) continue;
    let j; try { j = JSON.parse(line.slice(5).trim()); } catch { continue; }
    if (j.type === "content_block_delta" && j.delta?.type === "text_delta") { text += j.delta.text; onText(text); }
    else if (j.type === "message_delta" && j.delta?.stop_reason) stop = j.delta.stop_reason;
    else if (j.type === "error") throw new AIError("שגיאה מ-Claude: " + (j.error?.message || ""));
  }
  if (stop === "refusal") throw new AIError("Claude סירב לבקשה הזו. נסה לנסח אותה אחרת.");
  return text;
}

function safePath(path) {
  const parts = String(path).trim().replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (!parts.length || parts.includes("..") || parts.includes(".")) return null;
  return parts.join("/");
}
function stripFences(s) {
  const lines = s.replace(/^\s*\n/, "").replace(/\s+$/, "").split("\n");
  if (lines.length >= 2 && lines[0].trim().startsWith("```") && lines[lines.length - 1].trim() === "```") {
    lines.shift(); lines.pop();
  }
  return lines.join("\n") + "\n";
}
function parseAI(text) {
  const files = {};
  const re = /<file\s+path\s*=\s*"([^"]+)"\s*>\s*\n?([\s\S]*?)<\/file>/g;
  let m;
  while ((m = re.exec(text))) { const p = safePath(m[1]); if (p) files[p] = stripFences(m[2]); }
  const summary = text.replace(re, "").trim();
  return { files, summary };
}
function currentFile(text) {
  const i = text.lastIndexOf('<file path="');
  if (i < 0) return null;
  const after = text.slice(i + 12);
  if (after.includes("</file>")) return null;
  return after.split('"')[0];
}

async function send() {
  const p = getProject(ui.projectId);
  const text = (ui.draft || "").trim();
  if (!p || !text || ui.busy) return;
  if (!currentKey()) {
    toast(`חסר מפתח ${settings.provider === "claude" ? "Claude" : "Groq"}. הוסף אותו בהגדרות.`);
    openSettings(); return;
  }
  const messages = buildMessages(p, text);
  p.chat.push({ role: "user", text }); touch(p);
  ui.draft = ""; ui.tab = "chat";
  const ctrl = new AbortController(); ui.abort = ctrl;
  ui.busy = { kind: "ai", title: "ה-AI חושב…", sub: "", count: "" };
  render();
  let wake = null;
  try { wake = await navigator.wakeLock?.request("screen"); } catch {}

  try {
    const onText = (t) => {
      ui.busy.title = "בונה את האתר…";
      const f = currentFile(t);
      ui.busy.sub = f ? "כותב את " + f : "";
      ui.busy.count = t.length.toLocaleString("he-IL") + " תווים";
      updateBusy();
    };
    const raw = settings.provider === "claude"
      ? await streamClaude(messages, onText, ctrl.signal)
      : await streamGroq(messages, onText, ctrl.signal);
    const { files, summary } = parseAI(raw);
    if (!Object.keys(files).length) {
      throw new AIError(summary ? "ה-AI לא החזיר קבצים: " + summary.slice(0, 300) : "ה-AI לא החזיר קבצים. נסה לנסח שוב.");
    }
    p.history.push({ ...p.files });
    if (p.history.length > 10) p.history.shift();
    Object.assign(p.files, files);
    p.chat.push({ role: "assistant", text: (summary || "מוכן!") + "\n\n📄 " + Object.keys(files).sort().join(", ") });
    touch(p);
    ui.tab = "preview"; ui.page = "index.html";
  } catch (e) {
    const msg = e.name === "AbortError" ? "⏹ נעצר." : "⚠️ " + (e instanceof AIError ? e.message : "בעיית חיבור: " + e.message);
    p.chat.push({ role: "assistant", text: msg }); touch(p);
  } finally {
    ui.busy = null; ui.abort = null;
    try { await wake?.release(); } catch {}
    render();
  }
}

// ---------- פרסום ל-Netlify ----------
async function sha1(str) {
  const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function netlify(method, path, body, raw) {
  const headers = { Authorization: "Bearer " + settings.netlifyToken };
  let payload;
  if (raw != null) { headers["Content-Type"] = "application/octet-stream"; payload = raw; }
  else if (body) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch("https://api.netlify.com/api/v1" + path, { method, headers, body: payload });
  let json = null; try { json = await res.json(); } catch {}
  return { status: res.status, json };
}
function checkNetlify(r) {
  if (r.status >= 200 && r.status < 300) return;
  if (r.status === 401 || r.status === 403) throw new AIError("טוקן ה-Netlify לא תקין. בדוק אותו בהגדרות.");
  throw new AIError(`שגיאה מ-Netlify (${r.status}): ${r.json?.message || ""}`);
}

async function publish() {
  const p = getProject(ui.projectId);
  if (!p || ui.busy) return;
  if (!settings.netlifyToken) { toast("כדי לפרסם צריך טוקן Netlify (חינמי). הוסף אותו בהגדרות."); openSettings(); return; }
  ui.busy = { kind: "publish", title: "מפרסם…", sub: "מכין אתר ב-Netlify", count: "" };
  render();
  const status = (s) => { ui.busy.sub = s; updateBusy(); };
  try {
    let siteId = p.netlifySiteId, url = null;
    if (siteId) {
      const r = await netlify("GET", "/sites/" + siteId);
      if (r.status === 404) siteId = null; else { checkNetlify(r); url = r.json.ssl_url || r.json.url; }
    }
    if (!siteId) {
      const r = await netlify("POST", "/sites", {});
      checkNetlify(r);
      siteId = r.json.id; url = r.json.ssl_url || r.json.url;
    }
    const digests = {}, bySha = {};
    for (const [path, content] of Object.entries(p.files)) {
      const h = await sha1(content);
      digests["/" + path] = h; bySha[h] = { path, content };
    }
    status("שולח רשימת קבצים");
    const d = await netlify("POST", `/sites/${siteId}/deploys`, { files: digests });
    checkNetlify(d);
    const deployId = d.json.id, required = d.json.required || [];
    for (let i = 0; i < required.length; i++) {
      const f = bySha[required[i]]; if (!f) continue;
      status(`מעלה קובץ ${i + 1} מתוך ${required.length}`);
      const enc = f.path.split("/").map(encodeURIComponent).join("/");
      checkNetlify(await netlify("PUT", `/deploys/${deployId}/files/${enc}`, null, new TextEncoder().encode(f.content)));
    }
    status("מחכה שהאתר יעלה");
    for (let i = 0; i < 30; i++) {
      const r = await netlify("GET", "/deploys/" + deployId);
      checkNetlify(r);
      if (r.json.state === "ready") break;
      if (r.json.state === "error") throw new AIError("Netlify נכשל בפרסום האתר.");
      await new Promise((r) => setTimeout(r, 1000));
    }
    const first = !p.publishedURL;
    p.netlifySiteId = siteId; p.publishedURL = url || `https://${siteId}.netlify.app`;
    p.chat.push({ role: "assistant", text: (first ? "🚀 האתר באוויר!\n" : "🔄 האתר עודכן.\n") + p.publishedURL });
    touch(p);
  } catch (e) {
    toast(e instanceof AIError ? e.message : "בעיית חיבור: " + e.message, 5000);
  } finally {
    ui.busy = null; render();
  }
}

// ---------- הגדרות ----------
function openSettings() {
  const bg = document.createElement("div");
  bg.className = "sheet-bg";
  bg.innerHTML = `<div class="sheet" role="dialog" aria-label="הגדרות">
    <h2>הגדרות <button class="icon-btn" data-close aria-label="סגור">✕</button></h2>
    <div class="group">
      <label class="title">מי בונה את האתרים</label>
      <label class="radio"><input type="radio" name="prov" value="groq" ${settings.provider === "groq" ? "checked" : ""}> Groq (חינמי)</label>
      <label class="radio"><input type="radio" name="prov" value="claude" ${settings.provider === "claude" ? "checked" : ""}> Claude (בתשלום, איכותי יותר)</label>
      <div class="hint">Groq חינמי ומהיר. Claude בונה אתרים יפים ומדויקים יותר, ומחויב לפי שימוש (בערך כמה סנטים לאתר).</div>
    </div>
    <div class="group">
      <label class="title" for="k1">מפתח Groq</label>
      <input class="field" id="k1" type="password" autocomplete="off" placeholder="gsk_…" value="${esc(settings.groqKey)}">
      <div class="hint"><a href="https://console.groq.com/keys" target="_blank" rel="noopener">יצירת מפתח חינמי ב-console.groq.com</a></div>
    </div>
    <div class="group">
      <label class="title" for="k2">מפתח Claude (לא חובה)</label>
      <input class="field" id="k2" type="password" autocomplete="off" placeholder="sk-ant-…" value="${esc(settings.claudeKey)}">
      <div class="hint"><a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">יצירת מפתח ב-console.anthropic.com</a></div>
    </div>
    <div class="group">
      <label class="title" for="k3">טוקן Netlify (לפרסום)</label>
      <input class="field" id="k3" type="password" autocomplete="off" placeholder="טוקן אישי" value="${esc(settings.netlifyToken)}">
      <div class="hint">חשבון חינמי ב-Netlify ← User settings ← Applications ← New access token.
        <a href="https://app.netlify.com/user/applications#personal-access-tokens" target="_blank" rel="noopener">פתח</a></div>
    </div>
    <div class="hint" style="margin:0 4px 14px">המפתחות נשמרים רק בדפדפן במכשיר הזה ונשלחים רק לשירות שלהם.</div>
    <button class="full" data-save>שמור</button>
  </div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  bg.addEventListener("click", (e) => {
    if (e.target === bg || e.target.closest("[data-close]")) close();
    if (e.target.closest("[data-save]")) {
      settings.provider = bg.querySelector('input[name="prov"]:checked').value;
      settings.groqKey = bg.querySelector("#k1").value.trim();
      settings.claudeKey = bg.querySelector("#k2").value.trim();
      settings.netlifyToken = bg.querySelector("#k3").value.trim();
      saveSettings(); close(); toast("נשמר"); render();
    }
  });
}

// ---------- לחיצות ----------
$app.addEventListener("click", (e) => {
  const t = e.target;
  const del = t.closest("[data-del]");
  if (del) {
    e.stopPropagation();
    const p = getProject(del.dataset.del);
    if (p && confirm(`למחוק את "${p.name}"?\nאם פרסמת אותו, הוא יישאר באוויר ב-Netlify.`)) {
      projects = projects.filter((x) => x.id !== p.id); saveProjects(); render();
    }
    return;
  }
  const open = t.closest("[data-open]");
  if (open) { Object.assign(ui, { view: "editor", projectId: open.dataset.open, page: "index.html", draft: "" });
    const p = getProject(ui.projectId); ui.tab = Object.keys(p.files).length ? "preview" : "chat"; render(); return; }
  const idea = t.closest("[data-idea]");
  if (idea) { ui.draft = idea.dataset.idea; render(); document.getElementById("input").focus(); return; }
  const tab = t.closest("[data-tab]");
  if (tab) { ui.tab = tab.dataset.tab; render(); return; }
  const act = t.closest("[data-act]")?.dataset.act;
  if (!act) return;
  const p = getProject(ui.projectId);
  switch (act) {
    case "settings": openSettings(); break;
    case "new": {
      const name = prompt("איך לקרוא לאתר? (רק בשבילך)", "אתר חדש");
      if (name === null) return;
      const np = { id: uid(), name: name.trim() || "אתר חדש", createdAt: Date.now(), updatedAt: Date.now(),
        files: {}, chat: [], history: [], netlifySiteId: null, publishedURL: null };
      projects.unshift(np); saveProjects();
      Object.assign(ui, { view: "editor", projectId: np.id, tab: "chat", page: "index.html", draft: "" });
      render(); break;
    }
    case "back": if (!ui.busy) { ui.view = "list"; render(); } break;
    case "rename": {
      const n = prompt("שם חדש", p.name);
      if (n && n.trim()) { p.name = n.trim(); touch(p); render(); }
      break;
    }
    case "undo":
      if (p.history.length) { p.files = p.history.pop(); p.chat.push({ role: "assistant", text: "↩️ השינוי האחרון בוטל." }); touch(p); ui.page = "index.html"; render(); }
      break;
    case "send": send(); break;
    case "stop": ui.abort?.abort(); break;
    case "publish": publish(); break;
    case "share":
      if (navigator.share) navigator.share({ title: p.name, url: p.publishedURL }).catch(() => {});
      else navigator.clipboard?.writeText(p.publishedURL).then(() => toast("הקישור הועתק"));
      break;
  }
});
$app.addEventListener("keydown", (e) => {
  if (e.target.id === "input" && e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
render();
