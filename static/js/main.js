/**
 * ========================================================
 *  Student AI Chatbot — Frontend JavaScript (v3)
 * ========================================================
 *  NEW in v3: localStorage Chat History
 *   - Every conversation is auto-saved as a "session"
 *   - Sessions are restored on page reload (messages +
 *     timestamps + titles)
 *   - Sidebar shows a scrollable list of past sessions
 *   - Clicking a session loads it instantly
 *   - "Clear History" button wipes all saved sessions
 *   - AI model state (Ollama status) is NOT stored
 *
 *  Storage schema (localStorage key: "studybot_sessions"):
 *    Array of Session objects:
 *    {
 *      id:        string  (e.g. "sb_1719500000000_abc")
 *      title:     string  (first 50 chars of first user msg)
 *      createdAt: number  (Date.now())
 *      updatedAt: number  (Date.now())
 *      messages:  Array<{
 *        role:      "user" | "assistant"
 *        content:   string
 *        timestamp: string  (e.g. "08:45 PM")
 *      }>
 *    }
 *
 *  Active session ID stored under: "studybot_active_id"
 *  Max sessions stored: MAX_SESSIONS (30)
 *
 *  Sections:
 *   1.  Constants & State
 *   2.  DOM Cache
 *   3.  ─── STORAGE MANAGER ───────────────────────────────
 *         3a. Read / Write helpers
 *         3b. Session CRUD
 *         3c. Session list renderer
 *   4.  Ollama Status Check
 *   5.  Message Rendering
 *   6.  Markdown Parser (v2 — tables, tasks, HR, strike)
 *   7.  Code Block Renderer
 *   8.  Typing / Thinking Indicator
 *   9.  Chat Logic (send / receive)
 *  10.  Error Handling
 *  11.  UI Helpers (scroll, resize, export)
 *  12.  Sidebar Controls
 *  13.  Quick Prompts
 *  14.  Event Listeners & Init
 * ========================================================
 */

"use strict";

// ════════════════════════════════════════════════════════════
// 1. CONSTANTS & STATE
// ════════════════════════════════════════════════════════════

/* ── localStorage keys ── */
const STORAGE_KEY = "studybot_sessions";   // Key for the sessions array
const ACTIVE_KEY  = "studybot_active_id";  // Key for the current session ID

/* ── Limits ── */
const MAX_SESSIONS = 30;   // Oldest session removed when this is exceeded

/* ── Phase labels for the multi-step thinking animation ── */
const THINKING_PHASES = ["Thinking", "Analyzing", "Generating", "Writing response"];

/* ── Runtime state ── */
let conversationHistory = [];  // [{role, content}] — for API calls; derived from session
let currentSessionId    = null; // ID of the currently displayed session
let isLoading           = false; // Prevents double-sends
let ollamaOnline        = false;
let userScrolledUp      = false;
let thinkingPhaseTimer  = null;


// ════════════════════════════════════════════════════════════
// 2. DOM CACHE
// ════════════════════════════════════════════════════════════

const $ = (sel) => document.querySelector(sel);

// Sidebar
const sidebar           = $("#sidebar");
const sidebarOverlay    = $("#sidebarOverlay");
const btnHamburger      = $("#btnHamburger");
const btnNewChat        = $("#btnNewChat");
const btnClearChat      = $("#btnClearChat");
const btnRefreshStatus  = $("#btnRefreshStatus");
const btnExport         = $("#btnExport");
const btnClearHistory   = $("#btnClearHistory");   // NEW
const sessionsList      = $("#sessionsList");       // NEW — container for session items

// About modal
const btnAbout          = $("#btnAbout");
const aboutModalOverlay = $("#aboutModalOverlay");
const btnCloseAbout     = $("#btnCloseAbout");

// Status indicators
const statusDot     = $("#statusDot");
const statusTitle   = $("#statusTitle");
const statusDetail  = $("#statusDetail");
const miniStatusDot  = $("#miniStatusDot");
const miniStatusText = $("#miniStatusText");

// Chat area
const chatContainer   = $("#chatContainer");
const messagesList    = $("#messagesList");
const welcomeScreen   = $("#welcomeScreen");
const btnScrollBottom = $("#btnScrollBottom");

// Input bar
const messageInput = $("#messageInput");
const btnSend      = $("#btnSend");


// ════════════════════════════════════════════════════════════
// 3a. STORAGE MANAGER — Read / Write helpers
// ════════════════════════════════════════════════════════════

/**
 * Returns all stored sessions as an array, newest first.
 * Never throws — returns [] on any error.
 * @returns {Array<Session>}
 */
function getAllSessions() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

/**
 * Persists the full sessions array to localStorage.
 * Silently ignores quota errors.
 * @param {Array<Session>} sessions
 */
function persistSessions(sessions) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch (e) {
    console.warn("StudyBot: localStorage write failed:", e);
  }
}

/**
 * Fetches a single session by ID, or null if not found.
 * @param {string} id
 * @returns {Session|null}
 */
function getSessionById(id) {
  return getAllSessions().find(s => s.id === id) || null;
}

/**
 * Saves (upserts) a session into the sessions array.
 * Enforces MAX_SESSIONS by removing the oldest session when exceeded.
 * @param {Session} session
 */
function upsertSession(session) {
  const sessions = getAllSessions().filter(s => s.id !== session.id);
  sessions.unshift(session); // Newest first
  if (sessions.length > MAX_SESSIONS) sessions.pop(); // Trim oldest
  persistSessions(sessions);
}

/**
 * Permanently removes a session by ID.
 * @param {string} id
 */
function deleteSessionById(id) {
  persistSessions(getAllSessions().filter(s => s.id !== id));
}

/**
 * Wipes all sessions and the active session pointer from localStorage.
 */
function clearAllStoredHistory() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(ACTIVE_KEY);
}

/**
 * Saves the active session ID to localStorage so it survives page reload.
 * @param {string} id
 */
function persistActiveId(id) {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {}
}

/**
 * Returns the ID of the last active session, or null.
 * @returns {string|null}
 */
function getStoredActiveId() {
  return localStorage.getItem(ACTIVE_KEY) || null;
}


// ════════════════════════════════════════════════════════════
// 3b. STORAGE MANAGER — Session CRUD
// ════════════════════════════════════════════════════════════

/**
 * Generates a unique session ID.
 * Format: "sb_<timestamp>_<random4hex>"
 * @returns {string}
 */
function generateSessionId() {
  return `sb_${Date.now()}_${Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0")}`;
}

/**
 * Derives a human-readable title from the first user message.
 * Truncates to 48 characters with an ellipsis if needed.
 * @param {string} firstMessage
 * @returns {string}
 */
function deriveTitleFromMessage(firstMessage) {
  const trimmed = firstMessage.trim().replace(/\s+/g, " ");
  return trimmed.length > 48 ? trimmed.slice(0, 48).trimEnd() + "…" : trimmed;
}

/**
 * Creates and activates a brand-new session (does NOT clear the UI).
 * Call this when starting a new conversation.
 * @returns {Session} The freshly-created session object
 */
function createNewSession() {
  const session = {
    id:        generateSessionId(),
    title:     "New Conversation",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages:  [],
  };
  currentSessionId = session.id;
  persistActiveId(session.id);
  upsertSession(session);
  return session;
}

/**
 * Appends one message to the current session in localStorage
 * and updates its `updatedAt` timestamp.
 * Also updates the session title from the first user message.
 *
 * @param {"user"|"assistant"} role
 * @param {string} content
 * @param {string} timestamp  Display timestamp string (e.g. "08:45 PM")
 */
function persistMessage(role, content, timestamp) {
  if (!currentSessionId) return;

  const sessions = getAllSessions();
  const idx = sessions.findIndex(s => s.id === currentSessionId);
  if (idx === -1) return;

  const session = sessions[idx];

  // Set title from first user message
  if (role === "user" && session.messages.filter(m => m.role === "user").length === 0) {
    session.title = deriveTitleFromMessage(content);
  }

  session.messages.push({ role, content, timestamp });
  session.updatedAt = Date.now();
  sessions.splice(idx, 1);     // Remove old entry
  sessions.unshift(session);   // Put updated session at front (newest first)

  persistSessions(sessions);
  renderSessionsList(); // Re-render the sidebar list to reflect new title/order
}

/**
 * Loads a past session into the chat UI.
 * Rebuilds `conversationHistory` from the stored messages (no model state).
 * @param {string} id
 */
function loadSessionById(id) {
  const session = getSessionById(id);
  if (!session) return;

  // Clear the current UI
  messagesList.innerHTML = "";
  conversationHistory = [];
  if (welcomeScreen) welcomeScreen.classList.add("hidden");

  // Replay each stored message into the UI
  session.messages.forEach(({ role, content, timestamp }) => {
    _renderMessageBubble(role, content, timestamp);
    // Rebuild the API history from stored messages (no model state)
    conversationHistory.push({ role, content });
  });

  // Update active session pointer
  currentSessionId = id;
  persistActiveId(id);

  // Scroll to bottom after restore
  scrollToBottom();
  renderSessionsList(); // Refresh highlights
  closeSidebar();
}


// ════════════════════════════════════════════════════════════
// 3c. STORAGE MANAGER — Session List Renderer
// ════════════════════════════════════════════════════════════

/**
 * Formats a Unix timestamp into a human-readable date label:
 *   - "Today"        if same calendar day
 *   - "Yesterday"    if the day before
 *   - "Jun 25"       if within the current year
 *   - "Jun 25, 2025" if older than the current year
 *
 * @param {number} ts  Unix timestamp (milliseconds)
 * @returns {string}
 */
function formatSessionDate(ts) {
  const d     = new Date(ts);
  const now   = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today - 86_400_000);
  const sessionDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());

  if (+sessionDay === +today)     return "Today";
  if (+sessionDay === +yesterday) return "Yesterday";

  const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const month = monthNames[d.getMonth()];
  const day   = d.getDate();

  return d.getFullYear() === now.getFullYear()
    ? `${month} ${day}`
    : `${month} ${day}, ${d.getFullYear()}`;
}

/**
 * Re-renders the session list in the sidebar from localStorage.
 * Groups sessions by date and highlights the currently active one.
 * Shows an empty-state message when there are no saved sessions.
 */
function renderSessionsList() {
  if (!sessionsList) return;
  sessionsList.innerHTML = "";

  const sessions = getAllSessions();

  // ── Empty state ──
  if (!sessions.length) {
    sessionsList.innerHTML = `
      <div class="sessions-empty">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
             fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
        <span>No saved chats yet.<br>Start a conversation!</span>
      </div>`;
    return;
  }

  // ── Group by date label ──
  let lastDateLabel = "";

  sessions.forEach((session) => {
    const dateLabel = formatSessionDate(session.updatedAt);

    // Insert a date group header when the label changes
    if (dateLabel !== lastDateLabel) {
      const groupHeader = document.createElement("div");
      groupHeader.className = "session-group-label";
      groupHeader.textContent = dateLabel;
      sessionsList.appendChild(groupHeader);
      lastDateLabel = dateLabel;
    }

    // ── Session item ──
    const item = document.createElement("div");
    item.className = `session-item${session.id === currentSessionId ? " active" : ""}`;
    item.setAttribute("data-id", session.id);
    item.title = session.title;

    const msgCount = session.messages.length;
    const countLabel = msgCount === 0 ? "empty" :
      `${Math.floor(msgCount / 2)} msg${Math.floor(msgCount / 2) !== 1 ? "s" : ""}`;

    item.innerHTML = `
      <div class="session-item-icon">
        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
             fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        </svg>
      </div>
      <div class="session-item-body">
        <span class="session-item-title">${escapeHtml(session.title)}</span>
        <span class="session-item-meta">${countLabel}</span>
      </div>
      <button class="session-item-delete" data-id="${session.id}" title="Delete this chat">
        <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24"
             fill="none" stroke="currentColor" stroke-width="2.5">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>`;

    // Click on the session item body → load that session
    item.addEventListener("click", (e) => {
      if (e.target.closest(".session-item-delete")) return; // Ignore delete btn clicks
      loadSessionById(session.id);
    });

    // Click on the ✕ button → delete just that session
    item.querySelector(".session-item-delete").addEventListener("click", (e) => {
      e.stopPropagation();
      deleteSessionById(session.id);

      // If we deleted the active session, start a new one
      if (session.id === currentSessionId) {
        startNewChat();
      } else {
        renderSessionsList();
      }
    });

    sessionsList.appendChild(item);
  });
}


// ════════════════════════════════════════════════════════════
// 4. OLLAMA STATUS CHECK  (unchanged — no model state stored)
// ════════════════════════════════════════════════════════════

async function checkOllamaStatus() {
  if (btnRefreshStatus) btnRefreshStatus.classList.add("spinning");
  setStatus("checking");
  try {
    const res  = await fetch("/api/status");
    const data = await res.json();
    ollamaOnline = data.ollama_online && data.model_available;
    if (data.ollama_online && data.model_available) {
      setStatus("online", "Online & Ready", data.message || "llama3.2:3b model loaded");
    } else if (data.ollama_online && !data.model_available) {
      setStatus("warning", "Model Missing", "Run: ollama pull llama3.2:3b");
    } else {
      setStatus("offline", "Offline", "Start Ollama to use the chatbot");
    }
  } catch {
    setStatus("offline", "Unreachable", "Cannot connect to server");
    ollamaOnline = false;
  } finally {
    if (btnRefreshStatus) btnRefreshStatus.classList.remove("spinning");
  }
}

function setStatus(state, title = "Checking…", detail = "Connecting to Ollama") {
  const cls = state !== "checking" ? state : "";
  if (statusDot)    statusDot.className    = `status-dot ${cls}`;
  if (statusTitle)  statusTitle.textContent  = title;
  if (statusDetail) statusDetail.textContent = detail;
  if (miniStatusDot)  miniStatusDot.className  = `mini-status-dot ${cls}`;
  if (miniStatusText) miniStatusText.textContent =
    state === "online" ? "Online" : state === "warning" ? "Warning" :
    state === "offline" ? "Offline" : "Checking";
}


// ════════════════════════════════════════════════════════════
// 5. MESSAGE RENDERING
// ════════════════════════════════════════════════════════════

/**
 * Public entry point: append a new message, persist it, and return the row.
 * Called during live chat AND during session restore (_renderMessageBubble
 * handles the restore path without persisting again).
 *
 * @param {"user"|"assistant"} role
 * @param {string} content
 * @returns {HTMLElement}
 */
function appendMessage(role, content) {
  const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  persistMessage(role, content, timeStr);  // ← Save to localStorage
  return _renderMessageBubble(role, content, timeStr);
}

/**
 * Internal renderer — builds and inserts the DOM bubble.
 * Used by both live appendMessage() and session-restore loadSessionById().
 * Does NOT touch localStorage.
 *
 * @param {"user"|"assistant"} role
 * @param {string} content
 * @param {string} timeStr  Pre-formatted time string
 * @returns {HTMLElement}
 */
function _renderMessageBubble(role, content, timeStr) {
  // Hide welcome screen on first message
  if (welcomeScreen && !welcomeScreen.classList.contains("hidden")) {
    welcomeScreen.classList.add("hidden");
  }

  const isUser = role === "user";

  // ── Row ──
  const row = document.createElement("div");
  row.className = `message-row ${isUser ? "user-row" : "ai-row"}`;

  // ── Avatar ──
  const avatar = document.createElement("div");
  avatar.className = `avatar ${isUser ? "user-avatar" : "ai-avatar"}`;
  avatar.textContent = isUser ? "You" : "AI";

  // ── Bubble wrapper ──
  const bubbleWrapper = document.createElement("div");
  bubbleWrapper.className = "bubble-wrapper";
  bubbleWrapper.style.alignItems = isUser ? "flex-end" : "flex-start";

  // ── Bubble ──
  const bubble = document.createElement("div");
  bubble.className = `message-bubble ${isUser ? "user-bubble" : "ai-bubble"}`;

  if (isUser) {
    bubble.textContent = content;
  } else {
    bubble.innerHTML = parseMarkdown(content);
    attachCopyButtons(bubble);
  }
  bubbleWrapper.appendChild(bubble);

  // ── Action bar (AI) or plain timestamp (user) ──
  if (!isUser) {
    const actionBar = document.createElement("div");
    actionBar.className = "msg-action-bar";

    const timeEl = document.createElement("span");
    timeEl.className = "message-time";
    timeEl.textContent = timeStr;

    // Copy full response button
    const copyBtn = document.createElement("button");
    copyBtn.className = "btn-copy-response";
    copyBtn.title = "Copy response";
    copyBtn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24"
           fill="none" stroke="currentColor" stroke-width="2">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
      </svg> Copy`;
    copyBtn.addEventListener("click", () => {
      navigator.clipboard.writeText(content).then(() => {
        copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polyline points="20 6 9 17 4 12"/></svg> Copied!`;
        copyBtn.classList.add("copied");
        setTimeout(() => {
          copyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13"
            viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg> Copy`;
          copyBtn.classList.remove("copied");
        }, 2500);
      }).catch(() => {
        copyBtn.textContent = "Failed";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 2000);
      });
    });

    actionBar.appendChild(timeEl);
    actionBar.appendChild(copyBtn);
    bubbleWrapper.appendChild(actionBar);
  } else {
    const timeEl = document.createElement("div");
    timeEl.className = "message-time";
    timeEl.textContent = timeStr;
    bubbleWrapper.appendChild(timeEl);
  }

  row.appendChild(avatar);
  row.appendChild(bubbleWrapper);
  messagesList.appendChild(row);

  if (!userScrolledUp) scrollToBottom();
  return row;
}


// ════════════════════════════════════════════════════════════
// 6. MARKDOWN PARSER  (v2 — unchanged from previous version)
// ════════════════════════════════════════════════════════════

function parseMarkdown(text) {
  if (!text) return "";

  // Protect fenced code blocks
  const codeBlocks = [];
  text = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push({ lang: lang || "plaintext", code: code.trimEnd() });
    return `%%CB_${idx}%%`;
  });

  // Escape HTML
  text = text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

  // Horizontal rules
  text = text.replace(/^-{3,}$/gm, "<hr>").replace(/^\*{3,}$/gm, "<hr>");

  // Headers
  text = text.replace(/^#### (.+)$/gm,"<h4>$1</h4>");
  text = text.replace(/^### (.+)$/gm, "<h3>$1</h3>");
  text = text.replace(/^## (.+)$/gm,  "<h2>$1</h2>");
  text = text.replace(/^# (.+)$/gm,   "<h1>$1</h1>");

  // Blockquotes
  text = text.replace(/(^&gt; .+\n?)+/gm, (block) => {
    const inner = block.split("\n").filter(Boolean)
      .map(l => l.replace(/^&gt; /,"")).join("<br>");
    return `<blockquote>${inner}</blockquote>`;
  });

  // GFM Tables
  text = text.replace(/^(\|.+\|)\n\|[-| :]+\|\n((?:\|.+\|\n?)*)/gm,
    (_m, header, rows) => {
      const ths = header.split("|").filter(c=>c.trim()).map(c=>`<th>${c.trim()}</th>`).join("");
      const trs = rows.trim().split("\n").map(row => {
        const tds = row.split("|").filter(c=>c.trim()).map(c=>`<td>${c.trim()}</td>`).join("");
        return `<tr>${tds}</tr>`;
      }).join("");
      return `<div class="md-table-wrapper"><table class="md-table">
        <thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
    });

  // Task lists
  text = text.replace(/^- \[x\] (.+)$/gim,
    '<li class="task-item task-done"><span class="task-cb checked"></span>$1</li>');
  text = text.replace(/^- \[ \] (.+)$/gim,
    '<li class="task-item"><span class="task-cb"></span>$1</li>');
  text = text.replace(/(<li class="task-item[^"]*">.*<\/li>(\n|$))+/g,
    m => `<ul class="task-list">${m}</ul>`);

  // Unordered lists
  text = text.replace(/^[\-\*\+] (.+)$/gm,"<li>$1</li>");
  text = text.replace(/(<li>[\s\S]*?<\/li>(\n|$))+/g, m => {
    if (m.includes('class="task-item')) return m;
    return `<ul>${m}</ul>`;
  });

  // Ordered lists
  text = text.replace(/^\d+\. (.+)$/gm,"<li>$1</li>");
  text = text.replace(/(?<!<ul>)(<li>[\s\S]*?<\/li>(\n|$))+(?!<\/ul>)/g,
    m => `<ol>${m}</ol>`);

  // Inline
  text = text.replace(/~~(.+?)~~/g,"<del>$1</del>");
  text = text.replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>");
  text = text.replace(/__(.+?)__/g,   "<strong>$1</strong>");
  text = text.replace(/\*(?!\s)(.+?)(?<!\s)\*/g,"<em>$1</em>");
  text = text.replace(/\b_(?!\s)(.+?)(?<!\s)_\b/g,"<em>$1</em>");
  text = text.replace(/`([^`\n]+)`/g,"<code class='inline-code'>$1</code>");
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Restore code blocks
  text = text.replace(/%%CB_(\d+)%%/g, (_m, i) => {
    const { lang, code } = codeBlocks[+i];
    return buildCodeBlock(lang, code);
  });

  // Paragraph wrapping
  const BLOCK_TAGS = /^<(h[1-6]|ul|ol|li|blockquote|div|table|hr|pre)/;
  return text.split(/\n{2,}/).map(p => {
    const t = p.trim();
    if (!t) return "";
    if (BLOCK_TAGS.test(t)) return t;
    return `<p>${t.replace(/\n/g,"<br>")}</p>`;
  }).join("\n");
}


// ════════════════════════════════════════════════════════════
// 7. CODE BLOCK RENDERER
// ════════════════════════════════════════════════════════════

function buildCodeBlock(lang, code) {
  const escaped = code
    .replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

  const displayLang = lang && lang !== "plaintext" ? lang : "code";
  const lineCount = code.split("\n").length;
  const lineLabel = `${lineCount} line${lineCount !== 1 ? "s" : ""}`;

  return `<div class="code-block-wrapper">
    <div class="code-block-header">
      <div class="code-block-meta">
        <span class="code-block-lang">${displayLang}</span>
        <span class="code-block-lines">${lineLabel}</span>
      </div>
      <button class="btn-copy-code" data-code="${escapeAttr(code)}" title="Copy code">
        <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24"
             fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg> Copy
      </button>
    </div>
    <div class="code-block-body">
      <code class="code-block-code">${escaped}</code>
    </div>
  </div>`;
}

function escapeAttr(str) {
  return str.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/'/g,"&#39;")
            .replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
    .replace(/\n/g,"<br>");
}

function attachCopyButtons(bubble) {
  bubble.addEventListener("click", (e) => {
    const btn = e.target.closest(".btn-copy-code");
    if (!btn) return;
    const raw = btn.getAttribute("data-code")
      .replace(/&amp;/g,"&").replace(/&quot;/g,'"')
      .replace(/&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">");
    navigator.clipboard.writeText(raw).then(() => {
      btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"
        viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="20 6 9 17 4 12"/></svg> Copied!`;
      btn.classList.add("copied");
      setTimeout(() => {
        btn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </svg> Copy`;
        btn.classList.remove("copied");
      }, 2500);
    }).catch(() => {
      btn.textContent = "Failed";
      setTimeout(() => { btn.textContent = "Copy"; }, 2000);
    });
  });
}


// ════════════════════════════════════════════════════════════
// 8. TYPING / THINKING INDICATOR
// ════════════════════════════════════════════════════════════

let typingRow = null;
let thinkingPhaseIndex = 0;

function showTypingIndicator() {
  thinkingPhaseIndex = 0;
  typingRow = document.createElement("div");
  typingRow.className = "typing-row";
  typingRow.innerHTML = `
    <div class="avatar ai-avatar">AI</div>
    <div class="typing-bubble">
      <span class="thinking-phase">${THINKING_PHASES[0]}</span>
      <div class="typing-dots">
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
        <div class="typing-dot"></div>
      </div>
    </div>`;
  chatContainer.appendChild(typingRow);
  scrollToBottom();
  thinkingPhaseTimer = setInterval(() => {
    thinkingPhaseIndex = (thinkingPhaseIndex + 1) % THINKING_PHASES.length;
    const el = typingRow && typingRow.querySelector(".thinking-phase");
    if (el) el.textContent = THINKING_PHASES[thinkingPhaseIndex];
  }, 2000);
}

function hideTypingIndicator() {
  if (thinkingPhaseTimer) { clearInterval(thinkingPhaseTimer); thinkingPhaseTimer = null; }
  if (typingRow) { typingRow.remove(); typingRow = null; }
}


// ════════════════════════════════════════════════════════════
// 9. CHAT LOGIC
// ════════════════════════════════════════════════════════════

async function sendMessage(overrideMessage) {
  const text = (overrideMessage || messageInput.value).trim();
  if (!text || isLoading) return;

  // Ensure we always have an active session before sending
  if (!currentSessionId) createNewSession();

  if (!overrideMessage) { messageInput.value = ""; autoResizeTextarea(); }

  isLoading = true;
  btnSend.disabled = true;
  userScrolledUp = false;

  appendMessage("user", text);
  conversationHistory.push({ role: "user", content: text });
  showTypingIndicator();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history: conversationHistory.slice(-20) }),
    });
    hideTypingIndicator();

    if (res.ok) {
      const data = await res.json();
      if (data.error) {
        appendErrorMessage(data.error, "api");
      } else {
        const aiText = data.response || "I didn't generate a response. Please try again.";
        appendMessage("assistant", aiText);
        conversationHistory.push({ role: "assistant", content: aiText });
      }
    } else {
      const errData = await res.json().catch(() => ({}));
      const errType = res.status === 503 ? "offline" : res.status === 504 ? "timeout" : "api";
      appendErrorMessage(errData.error || `Server error: ${res.status}`, errType);
    }
  } catch {
    hideTypingIndicator();
    appendErrorMessage("Cannot reach the Flask server.", "network");
  } finally {
    isLoading = false;
    btnSend.disabled = false;
    messageInput.focus();
  }
}


// ════════════════════════════════════════════════════════════
// 10. ERROR HANDLING
// ════════════════════════════════════════════════════════════

const ERROR_CONFIGS = {
  offline: { icon:"🔌", title:"Ollama is not running",   help:`Start it with: <code>ollama serve</code>` },
  timeout: { icon:"⏱️", title:"Response timed out",      help:"Try a shorter or simpler question." },
  network: { icon:"📡", title:"Network error",           help:`Make sure Flask is running: <code>python app.py</code>` },
  api:     { icon:"⚠️", title:"API error",               help:`Ensure the model is downloaded: <code>ollama pull llama3.2:3b</code>` },
};

function appendErrorMessage(errorText, type = "api") {
  if (welcomeScreen && !welcomeScreen.classList.contains("hidden"))
    welcomeScreen.classList.add("hidden");

  const cfg  = ERROR_CONFIGS[type] || ERROR_CONFIGS.api;
  const time = new Date().toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });

  const row = document.createElement("div");
  row.className = "message-row ai-row";
  row.innerHTML = `
    <div class="avatar ai-avatar">AI</div>
    <div class="bubble-wrapper" style="align-items:flex-start">
      <div class="message-bubble ai-bubble error-bubble">
        <div class="error-header">
          <span class="error-emoji">${cfg.icon}</span>
          <span class="error-title">${cfg.title}</span>
        </div>
        <p class="error-body">${escapeHtml(errorText)}</p>
        <div class="error-help">💡 ${cfg.help}</div>
      </div>
      <div class="message-time">${time}</div>
    </div>`;
  messagesList.appendChild(row);
  if (!userScrolledUp) scrollToBottom();
}


// ════════════════════════════════════════════════════════════
// 11. UI HELPERS
// ════════════════════════════════════════════════════════════

function scrollToBottom() {
  requestAnimationFrame(() => { chatContainer.scrollTop = chatContainer.scrollHeight; });
}

function autoResizeTextarea() {
  messageInput.style.height = "auto";
  messageInput.style.height = Math.min(messageInput.scrollHeight, 160) + "px";
}

function handleChatScroll() {
  const distFromBottom = chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight;
  userScrolledUp = distFromBottom > 80;
  if (btnScrollBottom) btnScrollBottom.classList.toggle("visible", userScrolledUp);
}

/** Export the current session to a .txt file */
function exportConversation() {
  if (!conversationHistory.length) { alert("Nothing to export — start a conversation first!"); return; }
  const session = getSessionById(currentSessionId);
  const lines = [
    "Student AI Chatbot — Conversation Export",
    `Title : ${session ? session.title : "Untitled"}`,
    `Date  : ${new Date().toLocaleString()}`,
    "═".repeat(50), "",
  ];
  conversationHistory.forEach(({ role, content }) => {
    lines.push(`[${role === "user" ? "You" : "StudyBot"}]`);
    lines.push(content.trim());
    lines.push("");
  });
  const blob = new Blob([lines.join("\n")], { type: "text/plain" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url; a.download = `studybot-chat-${Date.now()}.txt`; a.click();
  URL.revokeObjectURL(url);
}


// ════════════════════════════════════════════════════════════
// 12. SIDEBAR CONTROLS
// ════════════════════════════════════════════════════════════

/** Starts a fresh chat — creates a new session in localStorage */
function startNewChat() {
  conversationHistory = [];
  messagesList.innerHTML = "";
  if (welcomeScreen) welcomeScreen.classList.remove("hidden");
  messageInput.value = "";
  autoResizeTextarea();
  createNewSession();       // ← Creates and persists a new blank session
  renderSessionsList();     // ← Refresh sidebar list
  messageInput.focus();
  closeSidebar();
}

/** Clears the current chat UI + resets the session (same ID, empty messages) */
function clearChat() {
  conversationHistory = [];
  messagesList.innerHTML = "";
  if (welcomeScreen) welcomeScreen.classList.remove("hidden");

  // Reset the current session's messages in storage (keep session, wipe messages)
  if (currentSessionId) {
    const session = getSessionById(currentSessionId);
    if (session) {
      session.messages = [];
      session.title    = "New Conversation";
      session.updatedAt = Date.now();
      upsertSession(session);
      renderSessionsList();
    }
  }
  closeSidebar();
}

/**
 * Wipes ALL saved sessions from localStorage with a confirmation dialog.
 * Resets the UI to the welcome state and starts a fresh session.
 */
function clearAllHistory() {
  const count = getAllSessions().length;
  if (count === 0) { alert("No saved chats to clear."); return; }

  const confirmed = confirm(
    `Delete all ${count} saved conversation${count !== 1 ? "s" : ""}?\n\nThis cannot be undone.`
  );
  if (!confirmed) return;

  clearAllStoredHistory();
  conversationHistory = [];
  messagesList.innerHTML = "";
  if (welcomeScreen) welcomeScreen.classList.remove("hidden");
  createNewSession();
  renderSessionsList();
  closeSidebar();
}

function openSidebar()  { if (sidebar) sidebar.classList.add("open"); if (sidebarOverlay) sidebarOverlay.classList.add("show"); }
function closeSidebar() { if (sidebar) sidebar.classList.remove("open"); if (sidebarOverlay) sidebarOverlay.classList.remove("show"); }


// ════════════════════════════════════════════════════════════
// 13. QUICK PROMPTS
// ════════════════════════════════════════════════════════════

function setupQuickPrompts() {
  document.querySelectorAll(".chip").forEach(chip => {
    chip.addEventListener("click", () => {
      const prompt = chip.getAttribute("data-prompt");
      if (prompt) sendMessage(prompt);
      closeSidebar();
    });
  });
  document.querySelectorAll(".welcome-card").forEach(card => {
    card.addEventListener("click", () => {
      const prompt = card.getAttribute("data-prompt");
      if (prompt) sendMessage(prompt);
    });
  });
}


// ════════════════════════════════════════════════════════════
// 14. INIT & EVENT LISTENERS
// ════════════════════════════════════════════════════════════

document.addEventListener("DOMContentLoaded", () => {

  // ── Restore or create session on page load ──────────────────
  const savedId    = getStoredActiveId();
  const savedSessions = getAllSessions();

  if (savedId && savedSessions.some(s => s.id === savedId)) {
    // Restore the last active session
    const session = getSessionById(savedId);
    if (session && session.messages.length > 0) {
      currentSessionId = savedId;
      // Replay messages into the UI
      session.messages.forEach(({ role, content, timestamp }) => {
        _renderMessageBubble(role, content, timestamp);
        conversationHistory.push({ role, content });
      });
      scrollToBottom();
    } else {
      // Session exists but is empty — just activate it
      currentSessionId = savedId;
      if (welcomeScreen) welcomeScreen.classList.remove("hidden");
    }
  } else if (savedSessions.length > 0) {
    // Restore the most recent session
    const latest = savedSessions[0];
    currentSessionId = latest.id;
    persistActiveId(latest.id);
    if (latest.messages.length > 0) {
      latest.messages.forEach(({ role, content, timestamp }) => {
        _renderMessageBubble(role, content, timestamp);
        conversationHistory.push({ role, content });
      });
      scrollToBottom();
    } else {
      if (welcomeScreen) welcomeScreen.classList.remove("hidden");
    }
  } else {
    // Brand new user — create the first session
    createNewSession();
  }

  // Render the session list sidebar
  renderSessionsList();

  // ── Input handling ──────────────────────────────────────────
  messageInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  messageInput.addEventListener("input", autoResizeTextarea);
  btnSend.addEventListener("click", () => sendMessage());

  // ── Sidebar buttons ─────────────────────────────────────────
  if (btnNewChat)       btnNewChat.addEventListener("click",        startNewChat);
  if (btnClearChat)     btnClearChat.addEventListener("click",      clearChat);
  if (btnRefreshStatus) btnRefreshStatus.addEventListener("click",  checkOllamaStatus);
  if (btnExport)        btnExport.addEventListener("click",         exportConversation);
  if (btnClearHistory)  btnClearHistory.addEventListener("click",   clearAllHistory);
  if (btnHamburger)     btnHamburger.addEventListener("click",      openSidebar);
  if (sidebarOverlay)   sidebarOverlay.addEventListener("click",    closeSidebar);

  // ── About modal ──────────────────────────────────────────────
  if (btnAbout) btnAbout.addEventListener("click", () => {
    aboutModalOverlay.classList.add("open");
    closeSidebar();
  });
  if (btnCloseAbout) btnCloseAbout.addEventListener("click", () => aboutModalOverlay.classList.remove("open"));
  if (aboutModalOverlay) aboutModalOverlay.addEventListener("click", (e) => {
    if (e.target === aboutModalOverlay) aboutModalOverlay.classList.remove("open");
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") aboutModalOverlay && aboutModalOverlay.classList.remove("open");
  });

  // ── Floating scroll button ───────────────────────────────────
  if (btnScrollBottom) {
    btnScrollBottom.addEventListener("click", () => { userScrolledUp = false; scrollToBottom(); });
  }
  chatContainer.addEventListener("scroll", handleChatScroll, { passive: true });

  // ── Quick prompts ────────────────────────────────────────────
  setupQuickPrompts();

  // ── Ollama status ────────────────────────────────────────────
  checkOllamaStatus();
  setInterval(checkOllamaStatus, 30000);

  // ── Auto-focus on desktop ────────────────────────────────────
  if (window.innerWidth > 768) messageInput.focus();

  console.log("🎓 StudyBot AI v1.0 initialized");
  console.log(`📂 Sessions in storage: ${getAllSessions().length}`);
  console.log("📡 Connecting to Ollama at http://localhost:11434…");
});
