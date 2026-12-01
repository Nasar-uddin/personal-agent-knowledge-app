export function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Graphini Personal AI Agent — Gateway UI</title>
  <style>
    :root {
      --bg: #0f172a;
      --panel: #1e293b;
      --panel-2: #0b1220;
      --border: #334155;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --accent-hover: #0ea5e9;
      --ok: #22c55e;
      --warn: #f59e0b;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      background: var(--panel);
      border-bottom: 1px solid var(--border);
      padding: 14px 24px;
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      font-weight: 700;
      font-size: 1.1rem;
    }
    .badge {
      font-size: 0.75rem;
      padding: 2px 8px;
      border-radius: 999px;
      background: #1e293b;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .badge.ok { color: var(--ok); border-color: rgba(34,197,94,0.4); }
    .badge.err { color: var(--danger); border-color: rgba(239,68,68,0.4); }
    .auth-bar {
      display: flex;
      gap: 8px;
      align-items: center;
      flex-wrap: wrap;
    }
    input, select, textarea {
      background: var(--panel-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 0.9rem;
      font-family: inherit;
    }
    textarea { width: 100%; min-height: 96px; resize: vertical; }
    button {
      background: var(--accent);
      color: #082f49;
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-weight: 600;
      cursor: pointer;
      font-size: 0.9rem;
    }
    button:hover { background: var(--accent-hover); }
    button.secondary {
      background: transparent;
      color: var(--text);
      border: 1px solid var(--border);
    }
    button.danger {
      background: rgba(239,68,68,0.15);
      color: #fca5a5;
      border: 1px solid rgba(239,68,68,0.4);
    }
    nav {
      display: flex;
      gap: 6px;
      padding: 12px 24px 0;
      border-bottom: 1px solid var(--border);
      background: var(--panel-2);
    }
    nav button {
      background: transparent;
      color: var(--muted);
      border-radius: 6px 6px 0 0;
      padding: 10px 16px;
      border: 1px solid transparent;
      border-bottom: none;
    }
    nav button.active {
      background: var(--bg);
      color: var(--accent);
      border-color: var(--border);
    }
    main {
      max-width: 1120px;
      margin: 0 auto;
      padding: 20px 24px 48px;
    }
    .tab { display: none; }
    .tab.active { display: block; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
      gap: 16px;
      margin-bottom: 16px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px;
      margin-bottom: 16px;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 12px;
    }
    .card h3 {
      margin: 0;
      font-size: 1rem;
      color: var(--accent);
    }
    .row {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .row > * { flex: 1; min-width: 140px; }
    .row > button { flex: 0 0 auto; }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
      align-items: center;
    }
    .chip {
      background: var(--panel-2);
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 0.8rem;
      font-weight: 500;
      cursor: pointer;
    }
    .chip.active {
      background: rgba(56,189,248,0.15);
      color: var(--accent);
      border-color: var(--accent);
    }
    .result-item {
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      margin-top: 10px;
    }
    .result-meta {
      font-size: 0.78rem;
      color: var(--muted);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 6px;
    }
    pre {
      background: var(--panel-2);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      overflow-x: auto;
      font-size: 0.82rem;
      margin: 10px 0 0;
      white-space: pre-wrap;
      word-break: break-word;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.85rem;
    }
    th, td {
      text-align: left;
      padding: 8px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }
    th { color: var(--muted); font-weight: 600; }
    .status-msg { font-size: 0.85rem; color: var(--muted); margin-top: 8px; }
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.75);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      z-index: 50;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      width: 100%;
      max-width: 540px;
      padding: 20px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.5);
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <span>Graphini Personal Agent</span>
      <span id="healthBadge" class="badge">Checking health...</span>
      <span id="chromaBadge" class="badge">Chroma: ?</span>
    </div>
    <div class="auth-bar">
      <input id="tokenInput" type="password" placeholder="Paste Bearer Token..." style="min-width: 260px;" />
      <button type="button" onclick="saveToken()">Connect</button>
      <button type="button" class="secondary" onclick="clearToken()">Clear</button>
      <button type="button" class="secondary" onclick="checkHealth()">Health</button>
    </div>
  </header>

  <nav>
    <button type="button" class="active" onclick="switchTab('memories', this)">Memories</button>
    <button type="button" onclick="switchTab('ingest', this)">Ingestion &amp; Chat</button>
    <button type="button" onclick="switchTab('projects', this)">Projects</button>
    <button type="button" onclick="switchTab('audit', this)">Audit Log</button>
  </nav>

  <main>
    <!-- MEMORIES TAB (Home: Memory List & Browse by Project ID) -->
    <section id="tab-memories" class="tab active">
      <div class="card">
        <div class="card-header">
          <h3>Memory List</h3>
          <div style="display:flex; gap:8px;">
            <button type="button" class="secondary" onclick="refreshMemoriesAndProjects()">Refresh</button>
            <button type="button" onclick="openSaveMemoryModal()">+ Save Memory</button>
          </div>
        </div>

        <div class="row">
          <input id="searchQuery" placeholder="Optional search query (leave empty to list all)..." onkeydown="if(event.key==='Enter')searchMemories()" />
          <input id="searchProject" placeholder="Project ID (optional)" onkeydown="if(event.key==='Enter')searchMemories()" />
        </div>
        <div class="row">
          <select id="searchSourceType" onchange="searchMemories()">
            <option value="">Any sourceType</option>
            <option value="note">note</option>
            <option value="document">document</option>
            <option value="chat">chat</option>
            <option value="code">code</option>
            <option value="web">web</option>
          </select>
          <select id="searchSensitivity" onchange="searchMemories()">
            <option value="private">up to private</option>
            <option value="normal">normal only</option>
          </select>
          <button type="button" onclick="searchMemories()">Search / List</button>
        </div>

        <div id="projectChips" class="chips"></div>
        <div id="memSearchResults"></div>
      </div>
    </section>

    <!-- INGESTION & CHAT TAB -->
    <section id="tab-ingest" class="tab">
      <div class="grid">
        <div class="card">
          <h3>Ingest Local File (POST /ingest/file)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="ingestFilePath" placeholder="Path to .txt, .md, or .pdf" />
            <input id="ingestFileProject" placeholder="Project ID (optional)" />
          </div>
          <button type="button" onclick="ingestFile()">Ingest File</button>
          <pre id="ingestFileOut" style="display:none;"></pre>
        </div>

        <div class="card">
          <h3>Ingest Web URL (POST /ingest/url)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="ingestUrlInput" placeholder="https://..." />
            <input id="ingestUrlProject" placeholder="Project ID (optional)" />
          </div>
          <button type="button" onclick="ingestUrl()">Ingest URL</button>
          <pre id="ingestUrlOut" style="display:none;"></pre>
        </div>
      </div>

      <div class="grid">
        <div class="card">
          <h3>Import Chat (POST /ingest/chat)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="chatTitle" placeholder="Conversation title (optional)" />
            <input id="chatProject" placeholder="Project ID (optional)" />
          </div>
          <input id="chatFilePath" placeholder="Chat export file path (optional)" style="width:100%; margin-bottom:8px;" />
          <textarea id="chatMessagesJson" placeholder='Or paste JSON messages: [{"role":"user","content":"..."}]'></textarea>
          <button type="button" style="margin-top:8px;" onclick="ingestChat()">Import Chat</button>
          <pre id="ingestChatOut" style="display:none;"></pre>
        </div>

        <div class="card">
          <h3>Search Conversations (GET /conversations/search)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="convQuery" placeholder="Keyword..." />
            <input id="convProject" placeholder="Project ID (optional)" />
            <button type="button" onclick="searchConversations()">Search</button>
          </div>
          <pre id="convSearchOut" style="display:none;"></pre>
        </div>
      </div>
    </section>

    <!-- PROJECTS TAB -->
    <section id="tab-projects" class="tab">
      <div class="grid">
        <div class="card">
          <h3>Index Project (POST /projects/index)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="projIndexPath" placeholder="d:/ExperimentCode/packages/graphini" />
            <button type="button" onclick="indexProject()">Index</button>
          </div>
          <pre id="projIndexOut" style="display:none;"></pre>
        </div>

        <div class="card">
          <h3>Project Overview (GET /projects/:project/overview)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="projOverviewId" placeholder="Project ID, name, or root path" />
            <button type="button" onclick="getProjectOverview()">Load Overview</button>
          </div>
          <pre id="projOverviewOut" style="display:none;"></pre>
        </div>
      </div>

      <div class="grid">
        <div class="card">
          <h3>Search Code (GET /projects/search-code)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="codeSearchQ" placeholder="Code query..." />
            <input id="codeSearchProj" placeholder="Project (optional)" />
            <button type="button" onclick="searchCode()">Search</button>
          </div>
          <pre id="codeSearchOut" style="display:none;"></pre>
        </div>

        <div class="card">
          <h3>Find Symbol (GET /projects/find-symbol)</h3>
          <div class="row" style="margin-top:10px;">
            <input id="symbolQuery" placeholder="Symbol name..." />
            <input id="symbolProj" placeholder="Project (optional)" />
            <button type="button" onclick="findSymbol()">Find</button>
          </div>
          <pre id="symbolOut" style="display:none;"></pre>
        </div>
      </div>
    </section>

    <!-- AUDIT LOG TAB -->
    <section id="tab-audit" class="tab">
      <div class="card">
        <div class="card-header">
          <h3>Recent Audit Events (GET /audit)</h3>
          <button type="button" onclick="loadAudit()">Refresh</button>
        </div>
        <div id="auditTableWrap" style="overflow-x:auto;"></div>
      </div>
    </section>
  </main>

  <!-- SAVE MEMORY MODAL WINDOW -->
  <div id="saveMemoryModal" class="modal-backdrop" onclick="if(event.target===this)closeSaveMemoryModal()">
    <div class="modal">
      <div class="card-header">
        <h3>Save Memory (POST /memories)</h3>
        <button type="button" class="secondary" onclick="closeSaveMemoryModal()">Close</button>
      </div>
      <textarea id="memContent" placeholder="Enter fact or note to remember..."></textarea>
      <div class="row" style="margin-top: 10px;">
        <input id="memProject" placeholder="Project ID (optional)" />
        <select id="memSensitivity">
          <option value="normal">normal</option>
          <option value="private">private</option>
        </select>
        <select id="memSourceType">
          <option value="note">note</option>
          <option value="document">document</option>
          <option value="chat">chat</option>
        </select>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:8px;">
        <button type="button" class="secondary" onclick="closeSaveMemoryModal()">Cancel</button>
        <button type="button" onclick="createMemory()">Save Memory</button>
      </div>
      <div id="memCreateStatus" class="status-msg"></div>
    </div>
  </div>

  <script>
    const TOKEN_KEY = "graphini_gateway_token";
    const tokenInput = document.getElementById("tokenInput");
    tokenInput.value = localStorage.getItem(TOKEN_KEY) || "";

    function saveToken() {
      localStorage.setItem(TOKEN_KEY, tokenInput.value.trim());
      checkHealth();
      refreshMemoriesAndProjects();
    }

    function clearToken() {
      tokenInput.value = "";
      localStorage.removeItem(TOKEN_KEY);
    }

    function openSaveMemoryModal() {
      document.getElementById("memCreateStatus").textContent = "";
      const activeProj = document.getElementById("searchProject").value.trim();
      if (activeProj && !document.getElementById("memProject").value) {
        document.getElementById("memProject").value = activeProj;
      }
      document.getElementById("saveMemoryModal").classList.add("open");
      document.getElementById("memContent").focus();
    }

    function closeSaveMemoryModal() {
      document.getElementById("saveMemoryModal").classList.remove("open");
    }

    function switchTab(name, btn) {
      document.querySelectorAll(".tab").forEach((el) => el.classList.remove("active"));
      document.querySelectorAll("nav button").forEach((el) => el.classList.remove("active"));
      document.getElementById("tab-" + name).classList.add("active");
      btn.classList.add("active");
      if (name === "audit") loadAudit();
      if (name === "memories") refreshMemoriesAndProjects();
    }

    async function api(path, options = {}) {
      const token = (tokenInput.value || localStorage.getItem(TOKEN_KEY) || "").trim();
      const headers = Object.assign({}, options.headers || {});
      if (token) headers["Authorization"] = "Bearer " + token;
      if (options.body && !headers["Content-Type"]) {
        headers["Content-Type"] = "application/json";
      }
      const res = await fetch(path, { ...options, headers });
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { data = text; }
      if (!res.ok) {
        const msg = typeof data === "object" && data && data.error ? JSON.stringify(data.error) : String(data);
        throw new Error("HTTP " + res.status + ": " + msg);
      }
      return data;
    }

    function showPre(id, data) {
      const el = document.getElementById(id);
      el.style.display = "block";
      el.textContent = typeof data === "string" ? data : JSON.stringify(data, null, 2);
    }

    async function checkHealth() {
      const hb = document.getElementById("healthBadge");
      const cb = document.getElementById("chromaBadge");
      try {
        const res = await fetch("/health");
        const data = await res.json();
        hb.textContent = "Gateway: OK (" + data.host + ":" + data.port + ")";
        hb.className = "badge ok";
        if (data.vectorMode === "chroma-http") {
          cb.textContent = "Vector: Chroma HTTP";
          cb.className = "badge ok";
        } else if (data.vectorMode === "embedded") {
          cb.textContent = "Vector: Embedded (Active)";
          cb.className = "badge ok";
        } else {
          cb.textContent = "Vector: " + (data.chromaAvailable ? "Connected" : "SQLite Fallback");
          cb.className = "badge " + (data.chromaAvailable ? "ok" : "");
        }
      } catch (err) {
        hb.textContent = "Gateway: Error";
        hb.className = "badge err";
      }
    }

    async function loadProjectChips() {
      const wrap = document.getElementById("projectChips");
      const token = (tokenInput.value || localStorage.getItem(TOKEN_KEY) || "").trim();
      if (!token) {
        wrap.innerHTML = "";
        return;
      }
      try {
        const sens = document.getElementById("searchSensitivity").value;
        const data = await api("/memories/projects?maxSensitivity=" + encodeURIComponent(sens));
        const projects = data.projects || [];
        const current = document.getElementById("searchProject").value.trim();

        let html = '<span style="font-size:0.8rem;color:var(--muted);">Projects:</span>';
        html += '<button type="button" class="chip ' + (!current ? 'active' : '') + '" onclick="selectProject(\\'\\')">All</button>';
        for (const p of projects) {
          const active = current === p.projectId ? "active" : "";
          html += '<button type="button" class="chip ' + active + '" onclick="selectProject(\\'' + escapeAttr(p.projectId) + '\\')">' +
            escapeHtml(p.projectId) + ' (' + p.count + ')</button>';
        }
        wrap.innerHTML = html;
      } catch {
        wrap.innerHTML = "";
      }
    }

    function selectProject(projectId) {
      document.getElementById("searchProject").value = projectId;
      loadProjectChips();
      searchMemories();
    }

    async function refreshMemoriesAndProjects() {
      await loadProjectChips();
      await searchMemories();
    }

    async function createMemory() {
      const status = document.getElementById("memCreateStatus");
      try {
        const body = {
          content: document.getElementById("memContent").value,
          projectId: document.getElementById("memProject").value.trim() || undefined,
          sensitivity: document.getElementById("memSensitivity").value,
          sourceType: document.getElementById("memSourceType").value,
        };
        const mem = await api("/memories", { method: "POST", body: JSON.stringify(body) });
        status.textContent = "Saved memory: " + mem.id;
        document.getElementById("memContent").value = "";
        closeSaveMemoryModal();
        await refreshMemoriesAndProjects();
      } catch (err) {
        status.textContent = "Error: " + err.message;
      }
    }

    async function searchMemories() {
      const wrap = document.getElementById("memSearchResults");
      const token = (tokenInput.value || localStorage.getItem(TOKEN_KEY) || "").trim();
      if (!token) {
        wrap.innerHTML = "<div class='status-msg'>Enter your Bearer Token above and click Connect to browse memories.</div>";
        return;
      }
      wrap.innerHTML = "<div class='status-msg'>Loading...</div>";
      try {
        const params = new URLSearchParams();
        const q = document.getElementById("searchQuery").value.trim();
        const proj = document.getElementById("searchProject").value.trim();
        const st = document.getElementById("searchSourceType").value;
        const sens = document.getElementById("searchSensitivity").value;
        if (q) params.set("q", q);
        if (proj) params.set("projectId", proj);
        if (st) params.set("sourceType", st);
        params.set("maxSensitivity", sens);

        const data = await api("/memories/search?" + params.toString());
        renderMemoryResults(data.results || [], Boolean(q));
      } catch (err) {
        wrap.innerHTML = "<div class='status-msg'>Error: " + escapeHtml(err.message) + "</div>";
      }
    }

    function renderMemoryResults(items, showScore) {
      const wrap = document.getElementById("memSearchResults");
      if (!items.length) {
        wrap.innerHTML = "<div class='status-msg'>No memories found.</div>";
        return;
      }
      wrap.innerHTML = items.map((r) => {
        const m = r.memory;
        return '<div class="result-item" id="mem-' + m.id + '">' +
          '<div class="result-meta">' +
            '<span>ID: ' + escapeHtml(m.id) + ' | ' + escapeHtml(m.sourceType) + ' | ' + escapeHtml(m.sensitivity) +
              (m.projectId ? ' | project: ' + escapeHtml(m.projectId) : '') + '</span>' +
            (showScore ? '<span>score: ' + Number(r.score || 0).toFixed(3) + '</span>' : '') +
          '</div>' +
          '<div>' + escapeHtml(r.matchedChunk || m.content) + '</div>' +
          '<div class="row" style="margin-top:8px;">' +
            '<button type="button" class="secondary" onclick="editMemory(\\'' + m.id + '\\')">Edit</button>' +
            '<button type="button" class="danger" onclick="deleteMemory(\\'' + m.id + '\\')">Forget</button>' +
          '</div>' +
        '</div>';
      }).join("");
    }

    async function editMemory(id) {
      const next = prompt("Enter updated content for memory " + id + ":");
      if (!next) return;
      try {
        await api("/memories/" + encodeURIComponent(id), {
          method: "PATCH",
          body: JSON.stringify({ content: next }),
        });
        await refreshMemoriesAndProjects();
      } catch (err) {
        alert("Error: " + err.message);
      }
    }

    async function deleteMemory(id) {
      if (!confirm("Forget memory " + id + "?")) return;
      try {
        await api("/memories/" + encodeURIComponent(id), { method: "DELETE" });
        await refreshMemoriesAndProjects();
      } catch (err) {
        alert("Error: " + err.message);
      }
    }

    async function ingestFile() {
      try {
        const res = await api("/ingest/file", {
          method: "POST",
          body: JSON.stringify({
            filePath: document.getElementById("ingestFilePath").value.trim(),
            projectId: document.getElementById("ingestFileProject").value.trim() || undefined,
          }),
        });
        showPre("ingestFileOut", res);
      } catch (err) { showPre("ingestFileOut", err.message); }
    }

    async function ingestUrl() {
      try {
        const res = await api("/ingest/url", {
          method: "POST",
          body: JSON.stringify({
            url: document.getElementById("ingestUrlInput").value.trim(),
            projectId: document.getElementById("ingestUrlProject").value.trim() || undefined,
          }),
        });
        showPre("ingestUrlOut", res);
      } catch (err) { showPre("ingestUrlOut", err.message); }
    }

    async function ingestChat() {
      try {
        const filePath = document.getElementById("chatFilePath").value.trim();
        const rawMsgs = document.getElementById("chatMessagesJson").value.trim();
        const body = {
          title: document.getElementById("chatTitle").value.trim() || undefined,
          projectId: document.getElementById("chatProject").value.trim() || undefined,
          filePath: filePath || undefined,
          messages: rawMsgs ? JSON.parse(rawMsgs) : undefined,
        };
        const res = await api("/ingest/chat", { method: "POST", body: JSON.stringify(body) });
        showPre("ingestChatOut", res);
      } catch (err) { showPre("ingestChatOut", err.message); }
    }

    async function searchConversations() {
      try {
        const params = new URLSearchParams({ q: document.getElementById("convQuery").value });
        const proj = document.getElementById("convProject").value.trim();
        if (proj) params.set("projectId", proj);
        const res = await api("/conversations/search?" + params.toString());
        showPre("convSearchOut", res);
      } catch (err) { showPre("convSearchOut", err.message); }
    }

    async function indexProject() {
      try {
        const res = await api("/projects/index", {
          method: "POST",
          body: JSON.stringify({ path: document.getElementById("projIndexPath").value.trim() }),
        });
        showPre("projIndexOut", res);
      } catch (err) { showPre("projIndexOut", err.message); }
    }

    async function getProjectOverview() {
      try {
        const proj = document.getElementById("projOverviewId").value.trim();
        const res = await api("/projects/" + encodeURIComponent(proj) + "/overview");
        showPre("projOverviewOut", res);
      } catch (err) { showPre("projOverviewOut", err.message); }
    }

    async function searchCode() {
      try {
        const params = new URLSearchParams({ q: document.getElementById("codeSearchQ").value });
        const proj = document.getElementById("codeSearchProj").value.trim();
        if (proj) params.set("project", proj);
        const res = await api("/projects/search-code?" + params.toString());
        showPre("codeSearchOut", res);
      } catch (err) { showPre("codeSearchOut", err.message); }
    }

    async function findSymbol() {
      try {
        const params = new URLSearchParams({ symbol: document.getElementById("symbolQuery").value });
        const proj = document.getElementById("symbolProj").value.trim();
        if (proj) params.set("project", proj);
        const res = await api("/projects/find-symbol?" + params.toString());
        showPre("symbolOut", res);
      } catch (err) { showPre("symbolOut", err.message); }
    }

    async function loadAudit() {
      const wrap = document.getElementById("auditTableWrap");
      try {
        const data = await api("/audit?limit=50");
        const events = data.events || [];
        if (!events.length) {
          wrap.innerHTML = "<div class='status-msg'>No audit events yet.</div>";
          return;
        }
        wrap.innerHTML = '<table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Tool</th><th>Resource</th><th>Decision</th></tr></thead><tbody>' +
          events.map((e) =>
            '<tr><td>' + escapeHtml(e.created_at) + '</td>' +
            '<td>' + escapeHtml(e.actor) + '</td>' +
            '<td>' + escapeHtml(e.action) + '</td>' +
            '<td>' + escapeHtml(e.tool_name || "-") + '</td>' +
            '<td>' + escapeHtml(e.resource || "-") + '</td>' +
            '<td>' + escapeHtml(e.decision) + '</td></tr>'
          ).join("") + '</tbody></table>';
      } catch (err) {
        wrap.innerHTML = "<div class='status-msg'>Error: " + escapeHtml(err.message) + "</div>";
      }
    }

    function escapeHtml(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function escapeAttr(str) {
      return String(str ?? "").replace(/\\\\/g, "\\\\\\\\").replace(/'/g, "\\\\'");
    }

    checkHealth();
    refreshMemoriesAndProjects();
  </script>
</body>
</html>`;
}
