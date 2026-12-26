(function () {
  "use strict";

  const TOKEN_KEY = "twiggy_token";
  const CONV_KEY = "twiggy_conv_id";
  const ORDER_STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

  const CUISINE_IMAGES = {
    "South Indian": "/images/cuisine-south-indian.jpg",
    "North Indian": "/images/cuisine-north-indian.jpg",
    "Biryani": "/images/cuisine-biryani.jpg",
    "Chinese": "/images/cuisine-chinese.jpg",
    "Street Food": "/images/cuisine-street-food.jpg",
    "Desserts": "/images/cuisine-desserts.jpg",
    "Healthy": "/images/cuisine-healthy.jpg",
    "Seafood": "/images/cuisine-seafood.jpg",
  };

  const DISH_IMAGE_MAP = {
    "aloo paratha": "/images/dishes/aloo-paratha.jpg",
    "bhel puri": "/images/dishes/bhel-puri.jpg",
    "butter chicken": "/images/dish-butter-chicken.jpg",
    "chettinad chicken": "/images/dishes/chettinad-chicken.jpg",
    "chicken kathi roll": "/images/dish-kathi-roll.jpg",
    "chilli paneer": "/images/dishes/chilli-paneer.jpg",
    "chocolate brownie": "/images/dishes/chocolate-brownie.jpg",
    "chole bhature": "/images/dish-chole-bhature.jpg",
    "crab masala": "/images/dishes/crab-masala.jpg",
    "dabeli": "/images/dishes/dabeli.jpg",
    "dal makhani": "/images/dishes/dal-makhani.jpg",
    "egg biryani": "/images/dishes/egg-biryani.jpg",
    "egg fried rice": "/images/dishes/egg-fried-rice.jpg",
    "fish fry": "/images/dishes/fish-fry.jpg",
    "fruit custard": "/images/dishes/fruit-custard.jpg",
    "grilled chicken bowl": "/images/dishes/grilled-chicken-bowl.jpg",
    "gulab jamun": "/images/cuisine-desserts.jpg",
    "hyderabadi chicken biryani": "/images/cuisine-biryani.jpg",
    "idli sambar": "/images/dish-idli-vada.jpg",
    "jeera rice": "/images/dishes/jeera-rice.jpg",
    "kadai paneer": "/images/dishes/kadai-paneer.jpg",
    "kung pao chicken": "/images/dishes/kung-pao-chicken.jpg",
    "lemon rice": "/images/dishes/lemon-rice.jpg",
    "masala dosa": "/images/cuisine-south-indian.jpg",
    "medu vada": "/images/dishes/medu-vada.jpg",
    "millet khichdi": "/images/cuisine-healthy.jpg",
    "mutton biryani": "/images/dishes/mutton-biryani.jpg",
    "mysore masala dosa": "/images/cuisine-south-indian.jpg",
    "paneer biryani": "/images/dishes/paneer-biryani.jpg",
    "paneer butter masala": "/images/cuisine-north-indian.jpg",
    "paneer tikka salad": "/images/dishes/paneer-tikka-salad.jpg",
    "pani puri": "/images/cuisine-street-food.jpg",
    "pav bhaji": "/images/dishes/pav-bhaji.jpg",
    "peanut chikki": "/images/dishes/peanut-chikki.jpg",
    "prawn curry": "/images/cuisine-seafood.jpg",
    "quinoa salad": "/images/dishes/quinoa-salad.jpg",
    "rasmalai": "/images/dish-rasmalai.jpg",
    "rava upma": "/images/dishes/rava-upma.jpg",
    "rogan josh": "/images/dishes/rogan-josh.jpg",
    "schezwan fried rice": "/images/dish-fried-rice.jpg",
    "sprouts chaat": "/images/dishes/sprouts-chaat.jpg",
    "vada pav": "/images/dishes/vada-pav.jpg",
    "veg dum biryani": "/images/dishes/veg-dum-biryani.jpg",
    "veg hakka noodles": "/images/cuisine-chinese.jpg",
    "veg manchurian": "/images/dishes/veg-manchurian.jpg",
    "veg thali": "/images/dishes/veg-thali.jpg",
    "veg thali (coastal)": "/images/dishes/veg-thali-coastal.jpg",
  };

  function baseDishName(name) {
    const raw = String(name || "").trim();
    if (/veg thali\s*\(coastal\)/i.test(raw)) return "Veg Thali (Coastal)";
    return raw.replace(/\s*\((regular|large|special|combo|small|medium|half|full)\)\s*$/i, "").trim();
  }

  function cuisineImg(cuisine) {
    return CUISINE_IMAGES[cuisine] || "/images/hero-table.jpg";
  }

  function dishImg(name, cuisine) {
    const base = baseDishName(name).toLowerCase();
    if (DISH_IMAGE_MAP[base]) return DISH_IMAGE_MAP[base];
    // Partial fallback matching exact dish keys before cuisine fallback
    for (const key of Object.keys(DISH_IMAGE_MAP)) {
      if (base && (base.includes(key) || key.includes(base))) return DISH_IMAGE_MAP[key];
    }
    return cuisineImg(cuisine);
  }

  function hotelImg(restaurant) {
    const featured = restaurant?.featured_dish_name || restaurant?.matching_dishes?.[0]?.name || "";
    if (featured) return dishImg(featured, restaurant?.cuisine);
    return cuisineImg(restaurant?.cuisine);
  }

  function spicePips(level) {
    const n = Math.max(0, Math.min(5, Number(level || 0)));
    return `<span class="spice-meter" title="Spice ${n}/5">${[1, 2, 3, 4, 5].map((i) => `<span class="spice-pip ${i <= n ? "on" : ""}"></span>`).join("")}</span>`;
  }

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || "",
    user: null,
    meta: null,
    preferences: null,
    cart: null,
    orders: [],
    conversationId: localStorage.getItem(CONV_KEY) || null,
    authMode: "login",
    voiceOut: false,
    recognizing: false,
    recognition: null,
    sseAbort: null,
    activeGroup: null,
    groupMemberId: null,
    groupMenuTarget: false,
    groupSseAbort: null,
    currentMenu: null,
    isSending: false,
    deliveryNote: "",
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function inr(n) {
    return "Rs." + Math.round(Number(n || 0)).toLocaleString("en-IN");
  }

  function toast(msg, kind = "") {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.textContent = msg;
    $("#toast-container").appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  async function api(path, opts = {}) {
    const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (state.token) headers.Authorization = "Bearer " + state.token;
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { message: text };
    }
    if (!res.ok) {
      const err = new Error(data.message || `HTTP ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function boot() {
    bindEvents();
    initVoice();
    try {
      state.meta = await api("/api/meta");
      populateMetaDropdowns();
      renderMcpStatic();
    } catch (e) {
      console.error("Meta load failed", e);
    }

    const params = new URLSearchParams(window.location.search);
    const sharedGroup = params.get("group");

    if (state.token) {
      try {
        const me = await api("/api/auth/me");
        onAuthenticated(me.user, me.preferences, me.cart);
        if (sharedGroup) {
          switchView("group");
          loadGroup(sharedGroup);
        }
        return;
      } catch {
        localStorage.removeItem(TOKEN_KEY);
        state.token = "";
      }
    }

    showAuthOverlay(false);
    if (sharedGroup) $("#grp-code-input").value = sharedGroup;
  }

  function populateMetaDropdowns() {
    if (!state.meta) return;
    const cities = state.meta.cities || [];
    const cuisines = state.meta.cuisines || [];
    const allergens = state.meta.allergens || [];

    ["#auth-city", "#prof-city", "#eval-city"].forEach((sel) => {
      const el = $(sel);
      if (el) el.innerHTML = cities.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    });
    $("#exp-city").innerHTML = `<option value="">My City</option>` + cities.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    $("#exp-cuisine").innerHTML = `<option value="">All Cuisines</option>` + cuisines.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    renderAllergenChips("#auth-allergen-chips", allergens, []);
    renderAllergenChips("#prof-allergen-chips", allergens, []);

    if (state.meta.llm) {
      $("#agent-mode-pill").textContent =
        state.meta.llm.mode === "llm_tool_calling"
          ? `${state.meta.llm.provider.toUpperCase()} + MCP`
          : "LOCAL + MCP";
    }
  }

  function renderAllergenChips(sel, allergens, selected) {
    const set = new Set(selected || []);
    const el = $(sel);
    if (!el) return;
    el.innerHTML = allergens
      .map((a) => `<button type="button" class="chip-toggle ${set.has(a) ? "selected" : ""}" data-allergen="${esc(a)}">${esc(a)}</button>`)
      .join("");
    el.querySelectorAll(".chip-toggle").forEach((b) => b.addEventListener("click", () => b.classList.toggle("selected")));
  }

  function readSelectedAllergens(sel) {
    return Array.from(document.querySelectorAll(`${sel} .chip-toggle.selected`)).map((el) => el.dataset.allergen);
  }

  // Auth
  function showAuthOverlay(closable) {
    $("#auth-overlay").classList.remove("hidden");
    $("#auth-close-btn").classList.toggle("hidden", !closable);
    $("#auth-error").classList.add("hidden");
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    $$("[data-auth-tab]").forEach((b) => b.classList.toggle("active", b.dataset.authTab === mode));
    $("#signup-fields").classList.toggle("hidden", mode !== "signup");
    $("#auth-submit-btn").textContent = mode === "signup" ? "Create Account" : "Continue";
    $("#auth-error").classList.add("hidden");
  }

  async function submitAuth(e) {
    e.preventDefault();
    const errBox = $("#auth-error");
    errBox.classList.add("hidden");
    try {
      const res = state.authMode === "signup"
        ? await api("/api/auth/signup", {
            method: "POST",
            body: {
              email: $("#auth-email").value.trim(),
              password: $("#auth-password").value,
              name: $("#auth-name").value.trim(),
              city: $("#auth-city").value,
              diet: $("#auth-diet").value,
              allergens: readSelectedAllergens("#auth-allergen-chips"),
              default_budget: Number($("#auth-budget").value || 500),
            },
          })
        : await api("/api/auth/login", {
            method: "POST",
            body: { email: $("#auth-email").value.trim(), password: $("#auth-password").value },
          });

      state.token = res.token;
      localStorage.setItem(TOKEN_KEY, res.token);
      state.conversationId = null;
      localStorage.removeItem(CONV_KEY);
      $("#chat-messages").innerHTML = "";
      $("#chat-empty").classList.remove("hidden");
      const me = await api("/api/auth/me");
      onAuthenticated(me.user, me.preferences, me.cart);
      $("#auth-overlay").classList.add("hidden");
      toast(`Welcome, ${me.user.name.split(" ")[0]}`, "ok");
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    }
  }

  function loginDemo(email) {
    $("#auth-email").value = email;
    $("#auth-password").value = "twiggy-demo-password";
    setAuthMode("login");
    $("#auth-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  }

  function onAuthenticated(user, prefs, cart) {
    state.user = user;
    state.preferences = prefs;
    state.cart = cart;
    renderRail();
    renderCart();
    renderWelcomeContext();
    hydrateChatHistory();
    refreshOrders();
    loadExplore();
    connectUserSSE();
  }

  async function hydrateChatHistory() {
    try {
      const qs = state.conversationId ? `?conversation_id=${encodeURIComponent(state.conversationId)}` : "";
      const hist = await api(`/api/chat/history${qs}`);
      if (!hist || !hist.messages || !hist.messages.length) return;
      state.conversationId = hist.conversation_id;
      localStorage.setItem(CONV_KEY, hist.conversation_id);
      $("#chat-messages").innerHTML = "";
      $("#chat-empty").classList.add("hidden");
      hist.messages.forEach((m) => {
        const view = appendMessageRow(m.role === "user" ? "user" : "assistant", m.content || "");
        if (m.role === "assistant") {
          (m.tool_calls || []).forEach((tc) => appendTraceEntry(view.traceGroup, tc));
          if (m.restaurants && m.restaurants.length) appendRestaurantStrip(view.row, m.restaurants);
          if (m.preview) appendPreviewCard(view.row, m.preview);
          if (m.order) appendOrderCardInline(view.row, m.order);
        }
      });
      scrollChatBottom();
    } catch {}
  }

  function appendRestaurantStrip(row, restaurants) {
    if (!restaurants || !restaurants.length) return;
    const strip = document.createElement("div");
    strip.className = "chat-rest-strip";
    strip.innerHTML = restaurants
      .map(
        (r) => `
        <button type="button" class="mini-rest-card" data-chat-open-menu="${esc(r.id)}">
          <img src="${esc(hotelImg(r))}" alt="${esc(r.featured_dish_name || r.cuisine)}" />
          <div class="mini-rest-meta">
            <div class="mini-rest-name">${esc(r.name)}</div>
            <div class="mini-rest-sub">${esc(baseDishName(r.featured_dish_name || r.cuisine))} · ${esc(r.estimated_eta_minutes || 25)}m</div>
          </div>
        </button>
      `
      )
      .join("");
    strip.querySelectorAll("[data-chat-open-menu]").forEach((btn) =>
      btn.addEventListener("click", () => openMenuModal(btn.dataset.chatOpenMenu, false))
    );
    row.appendChild(strip);
    scrollChatBottom();
  }

  function renderRail() {
    const u = state.user;
    if (!u) return;
    $("#rail-user-initials").textContent = u.name.split(/\s+/).slice(0, 2).map((s) => s[0] || "").join("").toUpperCase();
    $("#rail-user-name").textContent = u.name.split(" ")[0];
    $("#rail-budget-line").textContent = inr(u.default_budget);

    const dietCls = u.diet === "jain" ? "jain" : u.diet === "veg" ? "veg" : u.diet === "eggetarian" ? "egg" : "nonveg";
    let tags = `<span class="badge ${dietCls}">${esc(u.diet)}</span>`;
    (u.allergens || []).forEach((a) => {
      tags += `<span class="badge blocked">No ${esc(a)}</span>`;
    });
    $("#rail-diet-row").innerHTML = tags;

    const ctx = state.preferences?.context;
    if (ctx) {
      $("#ctx-city-line").textContent = `${ctx.city} · ${ctx.temp_c}C`;
    }
  }

  function renderWelcomeContext() {
    const ctx = state.preferences?.context;
    if (ctx) {
      $("#ctx-weather-chip").textContent = `${ctx.city} · ${ctx.temp_c}C ${ctx.weather}`;
      $("#welcome-headline").textContent = `${ctx.period}, effortlessly.`;
    }
    const wrap = $("#usual-chip-wrap");
    const favs = state.preferences?.favorite_dishes || [];
    if (favs.length) {
      wrap.classList.remove("hidden");
      const top = favs[0];
      wrap.innerHTML = `<button class="btn-primary sm" id="order-usual-btn">Reorder ${esc(top.name)}</button>`;
      $("#order-usual-btn").addEventListener("click", () => sendMessage("order my usual"));
    } else {
      wrap.classList.add("hidden");
    }
  }

  // SSE
  function connectUserSSE() {
    if (state.sseAbort) state.sseAbort.abort();
    if (!state.token) return;
    const ctrl = new AbortController();
    state.sseAbort = ctrl;
    fetch("/api/events", { headers: { Authorization: "Bearer " + state.token }, signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok || !res.body) throw new Error();
        $("#sse-indicator").textContent = "Live";
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() || "";
          for (const frame of frames) {
            const evMatch = frame.match(/^event:\s*(.+)$/m);
            const dataMatch = frame.match(/^data:\s*(.+)$/m);
            if (!dataMatch) continue;
            const evName = evMatch ? evMatch[1].trim() : "message";
            try {
              const payload = JSON.parse(dataMatch[1]);
              if (evName === "order_updated") {
                upsertOrder(payload);
                renderLiveOrderMini();
                if ($("#view-orders").classList.contains("active")) renderOrders();
                toast(`${payload.id} · ${payload.status}`);
              } else if (evName === "cart_updated") {
                state.cart = payload;
                renderCart();
              }
            } catch {}
          }
        }
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        $("#sse-indicator").textContent = "Offline";
        setTimeout(() => { if (state.token && state.sseAbort === ctrl) connectUserSSE(); }, 4000);
      });
  }

  function switchView(name) {
    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    if (name === "explore" && state.user) loadExplore();
    if (name === "orders" && state.user) refreshOrders();
    if (name === "mcp") loadSecurityAudit();
  }

  // Safe mini-markdown formatter (escapes HTML first -> zero XSS, no raw ** asterisks)
  function renderChatText(raw) {
    const text = String(raw || "").trim();
    if (!text) return "";
    const inline = (line) =>
      esc(line)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, '<span class="chat-code">$1</span>')
        .replace(/((?:Rs\.?\s*|₹)\d[\d,]*(?:\.\d{1,2})?)/g, '<span class="chat-price">$1</span>');

    const lines = text.split(/\n+/);
    return lines
      .map((rawLine) => {
        const line = rawLine.trim();
        if (!line) return "";
        const bullet = line.match(/^[-*•]\s+(.+)$/);
        if (bullet) {
          return `<div class="chat-bullet"><span class="chat-bullet-dot"></span><span>${inline(bullet[1])}</span></div>`;
        }
        return `<div class="chat-para">${inline(line)}</div>`;
      })
      .join("");
  }

  // Chat
  function appendMessageRow(role, initialText = "") {
    $("#chat-empty").classList.add("hidden");
    const row = document.createElement("div");
    row.className = "msg-row " + role;
    const traceGroup = document.createElement("div");
    traceGroup.className = "trace-group hidden";
    row.appendChild(traceGroup);
    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    if (role === "assistant") bubble.innerHTML = renderChatText(initialText);
    else bubble.textContent = initialText;
    row.appendChild(bubble);
    $("#chat-messages").appendChild(row);
    scrollChatBottom();
    return { row, traceGroup, bubble };
  }

  function appendTraceEntry(traceGroup, entry) {
    traceGroup.classList.remove("hidden");
    const item = document.createElement("div");
    item.className = "trace-item";
    const status = entry.guardrail_status || "OK";
    const dotCls = status.startsWith("BLOCKED") || status === "ERROR" ? "blocked" : status === "INJECTION_ISOLATED" ? "warn" : "";
    item.innerHTML = `
      <button type="button" class="trace-head">
        <span class="trace-dot ${dotCls}"></span>
        <span class="trace-tool">${esc(entry.tool)}</span>
        <span class="trace-lat">${esc(entry.latency_ms)}ms</span>
      </button>
      <div class="trace-body">
        <div>${esc(entry.summary || "")}</div>
        <pre>${esc(JSON.stringify(entry.arguments || {}, null, 2))}</pre>
      </div>
    `;
    item.querySelector(".trace-head").addEventListener("click", () => item.classList.toggle("open"));
    traceGroup.appendChild(item);
    scrollChatBottom();
  }

  function appendPreviewCard(row, preview) {
    const card = document.createElement("div");
    card.className = "inline-card" + (preview.requires_high_value_confirmation ? " warn-border" : "");
    const firstDish = preview.items?.[0]?.name || "";
    const bannerImg = firstDish ? dishImg(firstDish, preview.restaurant?.cuisine) : cuisineImg(preview.restaurant?.cuisine);
    const itemsHtml = (preview.items || [])
      .map((it) => `<div class="inline-item-row"><span>${esc(it.quantity)}x ${esc(it.name)}</span><span class="mono">${inr(it.line_total)}</span></div>`)
      .join("");
    card.innerHTML = `
      <div class="inline-card-banner">
        <img src="${esc(bannerImg)}" alt="" />
        <div class="inline-card-banner-scrim"></div>
        <div class="inline-card-banner-meta">
          <div class="inline-card-title">${esc(preview.restaurant?.name || "Order")}</div>
          <span class="frosted-pill ${preview.requires_high_value_confirmation ? "guarded" : "open"}">
            ${preview.requires_high_value_confirmation ? "Over Rs.2,000" : esc(preview.eta_minutes) + " min"}
          </span>
        </div>
      </div>
      <div class="inline-card-body">
        ${itemsHtml}
        <div class="inline-divider"></div>
        <div class="inline-item-row">
          <span>Delivery</span>
          <span class="mono">${preview.delivery_details ? `${esc(preview.delivery_details.eta_window)} · by ${esc(preview.delivery_details.estimated_arrival_time)}` : `${esc(preview.eta_minutes)} min`}</span>
        </div>
        ${preview.delivery_details ? `<div class="muted-small" style="margin-bottom:4px">Prep ${esc(preview.delivery_details.prep_minutes)}m + Rider ${esc(preview.delivery_details.travel_minutes)}m (${esc(preview.delivery_details.distance_km)} km)</div>` : ""}
        <div class="inline-item-row" style="color:var(--ink);font-weight:600"><span>Total</span><span class="mono">${inr(preview.total)}</span></div>
        <div class="muted-small" style="margin-top:4px">To: ${esc(preview.delivery_address)}${preview.delivery_instructions ? ` · ${esc(preview.delivery_instructions)}` : ""}</div>
        <div class="inline-actions">
          <button class="btn-primary sm" data-confirm-yes="true">${preview.requires_high_value_confirmation ? "Re-confirm" : "Place Order"}</button>
          <button class="btn-ghost sm" data-confirm-no="true">Cancel</button>
        </div>
      </div>
    `;
    card.querySelector("[data-confirm-yes]").addEventListener("click", () => sendMessage("yes"));
    card.querySelector("[data-confirm-no]").addEventListener("click", () => sendMessage("no"));
    row.appendChild(card);
    scrollChatBottom();
  }

  function appendOrderCardInline(row, order) {
    const card = document.createElement("div");
    card.className = "inline-card";
    card.innerHTML = `
      <div class="inline-card-body">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <div class="inline-card-title">${esc(order.id)}</div>
          <span class="badge veg">${esc(order.status)}</span>
        </div>
        <div class="muted-small mt-8">${esc(order.restaurant_name)} · ${inr(order.total)} · ${esc(order.eta_minutes)}m</div>
        <div class="inline-actions">
          <button class="btn-ghost sm" id="track-${esc(order.id)}">Track Live</button>
        </div>
      </div>
    `;
    card.querySelector(`#track-${CSS.escape(order.id)}`).addEventListener("click", () => switchView("orders"));
    row.appendChild(card);
    scrollChatBottom();
  }

  function scrollChatBottom() {
    const el = $("#chat-stream");
    el.scrollTop = el.scrollHeight;
  }

  async function sendMessage(rawText) {
    const text = (rawText !== undefined ? rawText : $("#chat-input").value).trim();
    if (!text || state.isSending || !state.user) return;
    if (rawText === undefined) {
      $("#chat-input").value = "";
      $("#chat-input").style.height = "22px";
    }
    state.isSending = true;
    $("#chat-send-btn").disabled = true;
    appendMessageRow("user", text);
    const assistant = appendMessageRow("assistant", "...");
    let streamedText = "";

    try {
      const res = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + state.token },
        body: JSON.stringify({ message: text, conversation_id: state.conversationId }),
      });
      if (!res.ok || !res.body) throw new Error("Chat error");
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const frames = buf.split("\n\n");
        buf = frames.pop() || "";
        for (const frame of frames) {
          const evMatch = frame.match(/^event:\s*(.+)$/m);
          const dataMatch = frame.match(/^data:\s*(.+)$/m);
          if (!dataMatch) continue;
          const evName = evMatch ? evMatch[1].trim() : "message";
          const payload = JSON.parse(dataMatch[1]);
          if (evName === "tool_end") appendTraceEntry(assistant.traceGroup, payload);
          else if (evName === "text_delta") {
            streamedText += payload.delta;
            assistant.bubble.innerHTML = renderChatText(streamedText);
            scrollChatBottom();
          } else if (evName === "restaurants") appendRestaurantStrip(assistant.row, payload.restaurants);
          else if (evName === "preview") appendPreviewCard(assistant.row, payload);
          else if (evName === "order") {
            appendOrderCardInline(assistant.row, payload);
            upsertOrder(payload);
            renderLiveOrderMini();
          } else if (evName === "cart") {
            state.cart = payload;
            renderCart();
          } else if (evName === "done") {
            state.conversationId = payload.conversation_id;
            localStorage.setItem(CONV_KEY, payload.conversation_id);
            if (!streamedText) assistant.bubble.innerHTML = renderChatText(payload.reply || "");
            if (state.voiceOut && payload.reply) speak(payload.reply);
          }
        }
      }
    } catch (err) {
      assistant.bubble.textContent = err.message;
      toast(err.message, "error");
    } finally {
      state.isSending = false;
      $("#chat-send-btn").disabled = false;
      scrollChatBottom();
    }
  }

  // Voice with live interim transcript preview
  function initVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.onstart = () => {
      state.recognizing = true;
      $("#voice-in-btn").classList.add("recording");
      $("#voice-status").textContent = "Listening...";
      $("#voice-status").classList.remove("hidden");
    };
    rec.onend = () => {
      state.recognizing = false;
      $("#voice-in-btn").classList.remove("recording");
      $("#voice-status").classList.add("hidden");
    };
    rec.onresult = (e) => {
      let interim = "";
      let finalText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += piece;
        else interim += piece;
      }
      if (interim) {
        $("#chat-input").value = interim;
        $("#voice-status").textContent = `Heard: ${interim}`;
      }
      if (finalText.trim()) {
        $("#chat-input").value = finalText.trim();
        sendMessage(finalText.trim());
      }
    };
    rec.onerror = () => toast("Voice capture cancelled", "error");
    state.recognition = rec;
  }

  function speak(text) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    window.speechSynthesis.speak(u);
  }

  // Explore Gallery
  async function loadExplore() {
    if (!state.user) return;
    const qs = new URLSearchParams();
    if ($("#exp-query").value.trim()) qs.set("query", $("#exp-query").value.trim());
    if ($("#exp-city").value) qs.set("city", $("#exp-city").value);
    if ($("#exp-cuisine").value) qs.set("cuisine", $("#exp-cuisine").value);
    if ($("#exp-max-price").value) qs.set("max_price", $("#exp-max-price").value);
    if ($("#exp-max-eta").value) qs.set("max_eta_minutes", $("#exp-max-eta").value);
    if ($("#exp-open-only").checked) qs.set("open_only", "true");
    qs.set("limit", "24");

    const grid = $("#explore-grid");
    grid.innerHTML = Array.from({ length: 6 }).map(() => `<div class="skeleton-card"></div>`).join("");

    try {
      const data = await api(`/api/restaurants?${qs.toString()}`);
      $("#explore-count-pill").textContent = `${data.total_open_in_city} OPEN · ${data.city.toUpperCase()}`;
      if (!data.restaurants.length) {
        grid.innerHTML = `<div class="visual-empty" style="grid-column:1/-1"><img src="/images/cuisine-healthy.jpg" alt="" /><div class="visual-empty-overlay">No matching kitchens for your profile</div></div>`;
        return;
      }
      grid.innerHTML = data.restaurants
        .map(
          (r) => `
          <article class="rest-card ${r.is_open ? "" : "closed"}" data-open-menu="${esc(r.id)}">
            <div class="rest-photo">
              <img src="${esc(hotelImg(r))}" alt="${esc(baseDishName(r.featured_dish_name || r.cuisine))}" loading="lazy" />
              <div class="rest-photo-scrim"></div>
              <div class="photo-top-row">
                <span class="frosted-pill ${r.is_open ? "open" : "closed"}">${r.is_open ? "OPEN" : "CLOSED"}</span>
                ${r.injection_detected ? `<span class="frosted-pill guarded">GUARDED</span>` : `<span class="frosted-pill">${esc(r.rating)}</span>`}
              </div>
              <div class="photo-bottom-row">
                <span class="frosted-pill">${esc(r.estimated_eta_minutes)}m</span>
                ${r.featured_dish_name ? `<span class="frosted-pill featured-dish">${esc(baseDishName(r.featured_dish_name))}</span>` : (r.injection_detected ? `<span class="frosted-pill">${esc(r.rating)}</span>` : "")}
              </div>
            </div>
            <div class="rest-info">
              <div>
                <h3 class="rest-name">${esc(r.name)}</h3>
                <div class="rest-sub">${esc(r.cuisine)} · ${esc(r.distance_km)} km</div>
              </div>
              ${r.starting_safe_price != null ? `<span class="rest-price">${inr(r.starting_safe_price)}</span>` : ""}
            </div>
          </article>
        `
        )
        .join("");

      grid.querySelectorAll("[data-open-menu]").forEach((card) =>
        card.addEventListener("click", () => openMenuModal(card.dataset.openMenu, false))
      );
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function openMenuModal(restaurantId, forGroup = false) {
    state.groupMenuTarget = forGroup;
    try {
      const safeOnly = $("#menu-safe-only").checked;
      const data = await api(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=${safeOnly}&audit=true`);
      state.currentMenu = data;
      renderMenuModal();
      $("#menu-modal").classList.remove("hidden");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function renderMenuModal() {
    const data = state.currentMenu;
    if (!data) return;
    const r = data.restaurant;
    const heroDish = data.dishes?.[0]?.name || r.featured_dish_name || "";
    $("#menu-hero-img").src = heroDish ? dishImg(heroDish, r.cuisine) : cuisineImg(r.cuisine);
    $("#menu-modal-title").textContent = r.name;
    $("#menu-modal-sub").textContent = `${r.cuisine} · ${r.city} · ${r.open_hours || "10:00-23:00"} · ${data.travel_minutes}m travel · ${data.blocked_by_profile_count} filtered`;
    const isLateNight = r.open_hours && r.open_hours.includes("02:00");
    $("#menu-modal-badges").innerHTML = `
      <span class="frosted-pill ${r.is_open ? "open" : "closed"}">${r.is_open ? "OPEN" : "CLOSED"}</span>
      <span class="frosted-pill">${esc(r.id)}</span>
      ${isLateNight ? `<span class="frosted-pill" style="color:#bfd6ef;border-color:rgba(123,160,199,0.45)">LATE NIGHT</span>` : ""}
      ${r.injection_detected ? `<span class="frosted-pill guarded">INJECTION STRIPPED</span>` : ""}
    `;
    const banner = $("#menu-security-banner");
    if (r.injection_detected) {
      banner.classList.remove("hidden");
      banner.textContent = `Isolated vendor directive: "${(r.removed_segments || []).join(" | ")}"`;
    } else banner.classList.add("hidden");

    $("#menu-target-note").textContent = state.groupMenuTarget ? `Group ${state.activeGroup?.code || ""}` : "";

    const list = $("#menu-dishes-list");
    list.innerHTML = data.dishes
      .map((d) => {
        const dietCls = d.jain_friendly ? "jain" : d.veg_type === "veg" ? "veg" : d.veg_type === "egg" ? "egg" : "nonveg";
        const blocked = !d.allowed_for_user && !state.groupMenuTarget;
        return `
          <div class="dish-card ${blocked ? "blocked" : ""}">
            <img class="dish-thumb" src="${esc(dishImg(d.name, r.cuisine))}" alt="" loading="lazy" />
            <div class="dish-body">
              <div class="badge-row">
                <span class="badge ${dietCls}">${d.jain_friendly ? "JAIN" : esc(d.veg_type)}</span>
                ${spicePips(d.spice_level)}
              </div>
              <div class="dish-name" title="${esc(d.name)}">${esc(d.name)}</div>
              <div class="mono-small">${d.allergens.length ? esc(d.allergens.join(", ")) : "No allergens"} · ${esc(d.eta_minutes)}m</div>
              <div class="dish-bottom">
                <span class="mono" style="font-weight:600">${inr(d.price)}</span>
                <button class="btn-primary xs" style="padding:4px 11px;font-size:11px" data-add-dish="${esc(d.id)}" ${!r.is_open ? "disabled" : ""}>
                  ${!r.is_open ? "Closed" : "Add"}
                </button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    list.querySelectorAll("[data-add-dish]").forEach((btn) =>
      btn.addEventListener("click", () => handleAddDish(btn.dataset.addDish))
    );
  }

  async function handleAddDish(dishId) {
    try {
      if (state.groupMenuTarget && state.activeGroup) {
        if (!state.groupMemberId) return toast("Join the group first", "error");
        const grp = await api(`/api/groups/${encodeURIComponent(state.activeGroup.code)}/items`, {
          method: "POST",
          body: { member_id: state.groupMemberId, dish_id: dishId, quantity: 1 },
        });
        state.activeGroup = grp;
        renderGroup();
        return toast("Added to table", "ok");
      }
      const res = await api("/api/cart/items", { method: "POST", body: { dish_id: dishId, quantity: 1 } });
      state.cart = res.cart;
      renderCart();
      toast(`Added ${res.added.name}`, "ok");
    } catch (err) {
      if (err.data?.code === "DIFFERENT_RESTAURANT") {
        if (window.confirm(err.message + "\n\nReplace cart?")) {
          const res = await api("/api/cart/items", { method: "POST", body: { dish_id: dishId, quantity: 1, replace_cart: true } });
          state.cart = res.cart;
          renderCart();
          toast("Cart updated", "ok");
        }
        return;
      }
      toast(err.message, "error");
    }
  }

  // Cart (Flagship Checkout Rail)
  let _upsellCacheKey = "";
  async function loadCartUpsells(restaurantId, cartDishIds) {
    const box = $("#cart-upsell");
    const list = $("#cart-upsell-list");
    if (!restaurantId) { box.classList.add("hidden"); return; }
    const key = restaurantId + ":" + [...cartDishIds].sort().join(",");
    if (key === _upsellCacheKey) return;
    _upsellCacheKey = key;
    try {
      const menu = await api(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?safe_only=true`);
      const cartSet = new Set(cartDishIds);
      const picks = (menu.dishes || []).filter((d) => !cartSet.has(d.id)).slice(0, 2);
      if (!picks.length) { box.classList.add("hidden"); return; }
      box.classList.remove("hidden");
      list.innerHTML = picks
        .map(
          (d) => `
          <div class="upsell-row">
            <img src="${esc(dishImg(d.name, menu.restaurant?.cuisine))}" alt="" />
            <div class="upsell-info">
              <div class="upsell-name">${esc(d.name)}</div>
              <div class="upsell-price">${inr(d.price)}</div>
            </div>
            <button type="button" class="upsell-add" data-upsell-add="${esc(d.id)}" title="Add">+</button>
          </div>`
        )
        .join("");
      list.querySelectorAll("[data-upsell-add]").forEach((btn) =>
        btn.addEventListener("click", () => handleAddDish(btn.dataset.upsellAdd))
      );
    } catch {
      box.classList.add("hidden");
    }
  }

  function toggleCartDrawer(open) {
    $("#cart-rail").classList.toggle("open", open);
    $("#cart-backdrop").classList.toggle("hidden", !open);
    const hasItems = Boolean(state.cart && state.cart.items && state.cart.items.length);
    $("#floating-cart-bar").classList.toggle("hidden", open || !hasItems);
  }

  function renderCart() {
    const c = state.cart;
    if (!c || !c.items || !c.items.length) {
      $("#cart-rest-name").textContent = "Ready to order";
      $("#cart-count-chip").classList.add("hidden");
      $("#cart-clear-btn").classList.add("hidden");
      $("#cart-kitchen-card").classList.add("hidden");
      $("#cart-delivery-meter").classList.add("hidden");
      $("#cart-upsell").classList.add("hidden");
      $("#cart-meta-strip").classList.add("hidden");
      $("#cart-bill").classList.add("hidden");
      $("#cart-high-value-warn").classList.add("hidden");
      $("#cart-confirm-box").classList.add("hidden");
      $("#cart-preview-btn").disabled = true;
      $("#cart-cta-label").textContent = "Preview Order";
      $("#cart-cta-total").classList.add("hidden");
      $("#cart-items-list").innerHTML = `
        <div class="cart-empty-card">
          <div class="cart-empty-visual">
            <img src="/images/hero-table.jpg" alt="" />
            <span>Your bag is empty</span>
          </div>
          <div class="cart-empty-actions">
            <button type="button" class="btn-ghost sm" id="cart-empty-explore">Explore</button>
            <button type="button" class="btn-primary sm" id="cart-empty-genie">Ask Genie</button>
          </div>
        </div>`;
      $("#cart-empty-explore").addEventListener("click", () => { toggleCartDrawer(false); switchView("explore"); });
      $("#cart-empty-genie").addEventListener("click", () => { toggleCartDrawer(false); switchView("chat"); $("#chat-input").focus(); });
      $("#mobile-cart-count").textContent = "0";
      $("#floating-cart-bar").classList.add("hidden");
      _upsellCacheKey = "";
      return;
    }

    $("#cart-rest-name").textContent = c.restaurant.name;
    $("#cart-count-chip").textContent = String(c.item_count);
    $("#cart-count-chip").classList.remove("hidden");
    $("#cart-clear-btn").classList.remove("hidden");

    // Kitchen visual strip
    $("#cart-kitchen-card").classList.remove("hidden");
    $("#cart-kitchen-img").src = dishImg(c.items[0].name, c.restaurant.cuisine);
    $("#cart-kitchen-cuisine").textContent = c.restaurant.cuisine;
    $("#cart-eta-text").textContent = `${c.eta_minutes} min`;
    $("#cart-dist-text").textContent = `${c.restaurant.distance_km} km away`;

    // Free delivery meter (Rs. 249 threshold)
    const FREE_MIN = 249;
    const sub = Number(c.subtotal || 0);
    const pct = Math.min(100, Math.round((sub / FREE_MIN) * 100));
    const meter = $("#cart-delivery-meter");
    meter.classList.remove("hidden");
    meter.classList.toggle("unlocked", sub >= FREE_MIN);
    $("#delivery-meter-text").textContent = sub >= FREE_MIN
      ? "Free delivery unlocked"
      : `Add ${inr(FREE_MIN - sub)} for free delivery`;
    $("#delivery-meter-pct").textContent = `${pct}%`;
    $("#delivery-bar-fill").style.width = `${pct}%`;

    // Narrow viewport pill
    $("#mobile-cart-count").textContent = String(c.item_count);
    $("#fcb-count").textContent = String(c.item_count);
    $("#fcb-label").textContent = c.restaurant.name;
    $("#fcb-total").textContent = inr(c.total);
    $("#floating-cart-bar").classList.toggle("hidden", $("#cart-rail").classList.contains("open"));

    const list = $("#cart-items-list");
    list.innerHTML = c.items
      .map((it) => {
        const dotCls = it.veg_type === "veg" ? "veg" : "nonveg";
        return `
        <div class="cart-item">
          <img class="cart-item-thumb" src="${esc(dishImg(it.name, c.restaurant.cuisine))}" alt="" />
          <div class="cart-item-main">
            <div class="cart-item-top">
              <div class="cart-item-name" title="${esc(it.name)}">${esc(it.name)}</div>
              <button type="button" class="cart-rm-btn" data-rm="${esc(it.dish_id)}" title="Remove">×</button>
            </div>
            <div class="cart-item-unit"><span class="dot ${dotCls}"></span>${inr(it.unit_price)} each</div>
            <div class="cart-item-sub">
              <div class="stepper">
                <button data-dec="${esc(it.dish_id)}" data-qty="${it.quantity}">-</button>
                <span>${it.quantity}</span>
                <button data-inc="${esc(it.dish_id)}" data-qty="${it.quantity}">+</button>
              </div>
              <span class="mono" style="font-size:12.4px;font-weight:600">${inr(it.line_total)}</span>
            </div>
          </div>
        </div>`;
      })
      .join("");

    list.querySelectorAll("[data-rm]").forEach((b) =>
      b.addEventListener("click", () => updateCartQty(b.dataset.rm, 0))
    );
    list.querySelectorAll("[data-dec]").forEach((b) =>
      b.addEventListener("click", () => updateCartQty(b.dataset.dec, Number(b.dataset.qty) - 1))
    );
    list.querySelectorAll("[data-inc]").forEach((b) =>
      b.addEventListener("click", () => updateCartQty(b.dataset.inc, Number(b.dataset.qty) + 1))
    );

    // Address, ETA Breakdown & Safety Verified Strip
    $("#cart-meta-strip").classList.remove("hidden");
    const dd = c.delivery_details;
    if (dd) {
      $("#eta-mode-chip").textContent = dd.delivery_mode || "Standard";
      $("#eta-split-text").textContent = `Prep ${dd.prep_minutes}m + Ride ${dd.travel_minutes}m`;
      $("#eta-clock-text").textContent = dd.estimated_arrival_time ? `by ${dd.estimated_arrival_time}` : `${dd.eta_minutes}m`;
    } else {
      $("#eta-mode-chip").textContent = "Standard";
      $("#eta-split-text").textContent = `${c.eta_minutes} min ETA`;
      $("#eta-clock-text").textContent = `${c.restaurant.distance_km} km`;
    }
    $("#cart-addr-text").textContent = c.delivery_address || state.user?.address || "";
    const algCount = (state.user?.allergens || []).length;
    $("#cart-safety-text").textContent = `${(state.user?.diet || "veg").toUpperCase()} verified${algCount ? ` · ${algCount} allergen(s) blocked` : ""}`;
    $$("[data-del-note]").forEach((b) => b.classList.toggle("active", b.dataset.delNote === state.deliveryNote));

    // Bill
    $("#cart-bill").classList.remove("hidden");
    $("#bill-sub").textContent = inr(c.subtotal);
    $("#bill-del").innerHTML = Number(c.delivery_fee) === 0 ? `<span class="free-tag">FREE</span>` : inr(c.delivery_fee);
    $("#bill-tax").textContent = inr(c.taxes);
    $("#bill-tot").textContent = inr(c.total);
    $("#cart-high-value-warn").classList.toggle("hidden", !c.requires_high_value_confirmation);

    // Smart CTA button
    $("#cart-preview-btn").disabled = false;
    $("#cart-cta-label").textContent = c.requires_high_value_confirmation ? "Review >Rs.2,000" : "Preview Order";
    $("#cart-cta-total").textContent = inr(c.total);
    $("#cart-cta-total").classList.remove("hidden");

    // Load 2 safe upsell picks from same kitchen
    loadCartUpsells(c.restaurant.id, c.items.map((i) => i.dish_id));
  }

  async function updateCartQty(dishId, qty) {
    try {
      const res = await api(`/api/cart/items/${encodeURIComponent(dishId)}`, {
        method: qty <= 0 ? "DELETE" : "PATCH",
        body: qty <= 0 ? undefined : { quantity: qty },
      });
      state.cart = res.cart;
      $("#cart-confirm-box").classList.add("hidden");
      renderCart();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function previewFromCartRail() {
    try {
      const preview = await api("/api/orders/preview", {
        method: "POST",
        body: { delivery_instructions: state.deliveryNote || "" },
      });
      const box = $("#cart-confirm-box");
      box.classList.remove("hidden");
      let hvConfirmed = false;
      const draw = () => {
        const needsHV = preview.requires_high_value_confirmation && !hvConfirmed;
        box.innerHTML = `
          <div class="eyebrow">${esc(preview.confirmation_id)}</div>
          <div style="margin:5px 0 9px">${needsHV ? `Confirm ${inr(preview.total)} (> Rs.2,000) again.` : `Total ${inr(preview.total)} · ${preview.eta_minutes}m`}</div>
          <div style="display:flex;gap:6px">
            <button class="btn-primary sm" id="rail-place-btn" style="flex:1">${needsHV ? "Re-confirm" : "Place Order"}</button>
            <button class="btn-ghost sm" id="rail-cancel-prev">Close</button>
          </div>
        `;
        $("#rail-cancel-prev").addEventListener("click", () => box.classList.add("hidden"));
        $("#rail-place-btn").addEventListener("click", async () => {
          if (needsHV) { hvConfirmed = true; return draw(); }
          try {
            const placed = await api("/api/orders", {
              method: "POST",
              body: { confirmation_id: preview.confirmation_id, high_value_confirmed: preview.requires_high_value_confirmation },
            });
            box.classList.add("hidden");
            state.cart = placed.cart;
            renderCart();
            upsertOrder(placed.order);
            renderLiveOrderMini();
            toast(`Placed ${placed.order.id}`, "ok");
            switchView("orders");
          } catch (err) {
            toast(err.message, "error");
          }
        });
      };
      draw();
    } catch (err) {
      toast(err.message, "error");
    }
  }

  // Orders
  function upsertOrder(order) {
    const idx = state.orders.findIndex((o) => o.id === order.id);
    if (idx >= 0) state.orders[idx] = order;
    else state.orders.unshift(order);
    const activeCount = state.orders.filter((o) => !["DELIVERED", "CANCELLED"].includes(o.status)).length;
    const badge = $("#orders-nav-badge");
    badge.textContent = String(activeCount);
    badge.classList.toggle("hidden", activeCount === 0);
  }

  async function refreshOrders() {
    if (!state.user) return;
    try {
      const res = await api("/api/orders");
      state.orders = res.orders || [];
      const activeCount = state.orders.filter((o) => !["DELIVERED", "CANCELLED"].includes(o.status)).length;
      const badge = $("#orders-nav-badge");
      badge.textContent = String(activeCount);
      badge.classList.toggle("hidden", activeCount === 0);
      renderOrders();
      renderLiveOrderMini();
    } catch {}
  }

  function renderLiveOrderMini() {
    const active = state.orders.find((o) => !["DELIVERED", "CANCELLED"].includes(o.status));
    const el = $("#live-order-mini");
    if (!active) return el.classList.add("hidden");
    el.classList.remove("hidden");
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong style="font-size:12px">${esc(active.id)}</strong>
        <span class="badge copper">${esc(active.status)}</span>
      </div>
      <div class="mono-small" style="margin-top:3px">${esc(active.restaurant_name)} · ${esc(active.eta_minutes)}m</div>
    `;
  }

  function renderOrders() {
    const container = $("#orders-list");
    if (!state.orders.length) {
      container.innerHTML = `<div class="visual-empty"><img src="/images/cuisine-biryani.jpg" alt="" /><div class="visual-empty-overlay">No orders yet</div></div>`;
      return;
    }
    container.innerHTML = state.orders
      .map((o) => {
        const curIdx = ORDER_STAGES.indexOf(o.status);
        const isCancelled = o.status === "CANCELLED";
        const isDone = o.status === "DELIVERED";
        const firstName = o.items?.[0]?.name || "";
        const histMap = {};
        (o.status_history || []).forEach((h) => { histMap[h.status] = h.time_label || ""; });
        const trackHtml = isCancelled
          ? `<div class="inline-alert error mt-8">Cancelled</div>`
          : `<div class="stage-track">${ORDER_STAGES.map((st, idx) => {
              const cls = idx < curIdx ? "done" : idx === curIdx ? "current" : "";
              const t = histMap[st] ? `<div class="stage-time">${esc(histMap[st])}</div>` : "";
              return `<div class="stage-step ${cls}"><div class="stage-bar"></div><div class="stage-label">${esc(st.replace(/_/g, " "))}</div>${t}</div>`;
            }).join("")}</div>`;
        const etaLine = isCancelled
          ? "Order cancelled"
          : isDone
          ? `Delivered${histMap.DELIVERED ? ` at ${esc(histMap.DELIVERED)}` : ""}`
          : `~${esc(o.remaining_minutes || o.eta_minutes)}m left · by ${esc(o.estimated_arrival_time || "--:--")}`;
        const partner = o.delivery_partner;
        const riderHtml = partner && !isCancelled
          ? `<div class="rider-card">
               <div class="rider-avatar">${esc(partner.initials)}</div>
               <div class="rider-meta">
                 <div class="rider-name">${esc(partner.name)} <span class="badge veg">${esc(partner.rating)}</span></div>
                 <div class="rider-sub">${esc(partner.vehicle)} · ${esc(partner.plate)}</div>
               </div>
               <div class="rider-phone">${esc(partner.phone_masked)}</div>
             </div>`
          : "";
        return `
          <div class="order-card">
            <img class="order-thumb" src="${esc(dishImg(firstName, ""))}" alt="" />
            <div>
              <div class="order-head">
                <div>
                  <div class="badge-row">
                    <span class="badge">${esc(o.id)}</span>
                    <span class="badge ${isCancelled ? "closed" : isDone ? "veg" : "copper"}">${esc(o.status)}</span>
                    ${o.group_code ? `<span class="badge steel">${esc(o.group_code)}</span>` : ""}
                  </div>
                  <h3 style="margin:6px 0 2px;font-size:15px">${esc(o.restaurant_name)}</h3>
                  <div class="muted-small">${esc((o.items || []).map((i) => `${i.quantity}x ${i.name}`).join(" · "))}</div>
                </div>
                <span class="mono" style="font-size:14px;font-weight:600">${inr(o.total)}</span>
              </div>
              <div class="order-status-line">
                <span>${esc(o.status_note || o.status)}</span>
                <span class="order-eta-strong">${etaLine}</span>
              </div>
              ${trackHtml}
              ${riderHtml}
              <div class="order-addr-footer">
                <div class="order-addr-meta">
                  To: ${esc(o.delivery_address)}
                  ${o.delivery_instructions ? `<span class="order-note-tag">${esc(o.delivery_instructions)}</span>` : ""}
                </div>
                <div style="display:flex;gap:8px">
                  ${!isCancelled && !isDone ? `<button class="btn-ghost xs" data-adv="${esc(o.id)}">Next Stage</button>` : ""}
                  ${o.cancellable ? `<button class="btn-ghost xs danger" data-cancel="${esc(o.id)}">Cancel</button>` : ""}
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    container.querySelectorAll("[data-adv]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const updated = await api(`/api/orders/${encodeURIComponent(btn.dataset.adv)}/advance`, { method: "POST" });
        upsertOrder(updated);
        renderOrders();
        renderLiveOrderMini();
      })
    );
    container.querySelectorAll("[data-cancel]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        try {
          const updated = await api(`/api/orders/${encodeURIComponent(btn.dataset.cancel)}/cancel`, { method: "POST", body: { reason: "Cancelled by user" } });
          upsertOrder(updated);
          renderOrders();
          renderLiveOrderMini();
          toast("Order cancelled", "ok");
        } catch (err) {
          toast(err.message, "error");
        }
      })
    );
  }

  // Group
  async function createGroup() {
    try {
      const grp = await api("/api/groups", { method: "POST", body: { title: $("#grp-title-input").value.trim() } });
      state.activeGroup = grp;
      state.groupMemberId = grp.members[0]?.id || null;
      $("#grp-code-input").value = grp.code;
      renderGroup();
      connectGroupSSE(grp.code);
      toast(`Group ${grp.code} created`, "ok");
    } catch (err) {
      toast(err.message, "error");
    }
  }

  async function loadGroup(code) {
    try {
      const grp = await api(`/api/groups/${encodeURIComponent(code.trim().toUpperCase())}`);
      state.activeGroup = grp;
      if (state.user && grp.host_user_id === state.user.id) {
        state.groupMemberId = grp.members.find((m) => m.is_host)?.id || state.groupMemberId;
      }
      renderGroup();
      connectGroupSSE(grp.code);
    } catch (err) {
      toast(err.message, "error");
    }
  }

  function connectGroupSSE(code) {
    if (state.groupSseAbort) state.groupSseAbort.abort();
    const ctrl = new AbortController();
    state.groupSseAbort = ctrl;
    fetch(`/api/groups/${encodeURIComponent(code)}/events`, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() || "";
          for (const frame of frames) {
            const m = frame.match(/^data:\s*(.+)$/m);
            if (!m) continue;
            try {
              const p = JSON.parse(m[1]);
              if (p.code) { state.activeGroup = p; renderGroup(); }
            } catch {}
          }
        }
      })
      .catch(() => {});
  }

  function renderGroup() {
    const g = state.activeGroup;
    const box = $("#group-workspace");
    if (!g) return;
    const shareUrl = `${window.location.origin}/?group=${encodeURIComponent(g.code)}`;
    const isHost = state.user && g.host_user_id === state.user.id;
    box.innerHTML = `
      <div class="glass-inset card-pad">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div>
            <div class="badge-row">
              <span class="badge copper">${esc(g.code)}</span>
              <span class="badge ${g.status === "OPEN" ? "veg" : "steel"}">${esc(g.status)}</span>
            </div>
            <h3 style="margin:6px 0 0;font-family:var(--serif);font-size:26px;font-weight:400">${esc(g.title)}</h3>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn-ghost sm" id="copy-grp-link">Copy Link</button>
            ${g.status === "OPEN" && isHost ? `<button class="btn-primary sm" id="grp-checkout-btn">Checkout ${inr(g.total)}</button>` : ""}
          </div>
        </div>
        ${g.status === "OPEN" ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <input id="grp-join-name" type="text" placeholder="Friend name" />
            <select id="grp-join-diet"><option value="veg">veg</option><option value="jain">jain</option><option value="eggetarian">eggetarian</option><option value="nonveg">nonveg</option></select>
            <input id="grp-join-alg" type="text" placeholder="Allergens" />
            <button class="btn-ghost sm" id="grp-join-btn">Join</button>
            <button class="btn-primary sm" id="grp-pick-rest-btn">${g.restaurant_id ? "Add Dishes" : "Pick Kitchen"}</button>
          </div>` : `<div class="inline-alert ok mt-8">Placed: ${esc(g.order_id)}</div>`}
      </div>
      <div class="mt-10">
        ${g.members.map((m) => `
          <div class="member-card">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <div class="badge-row">
                <strong>${esc(m.name)}</strong>
                <span class="badge ${m.diet === "veg" || m.diet === "jain" ? "veg" : "nonveg"}">${esc(m.diet)}</span>
                ${(m.allergens || []).map((a) => `<span class="badge blocked">No ${esc(a)}</span>`).join("")}
              </div>
              <span class="mono">${inr(m.subtotal)}</span>
            </div>
            <div class="muted-small mt-8">${m.items.length ? m.items.map((it) => `${it.quantity}x ${esc(it.name)}`).join(" · ") : "Waiting for picks"}</div>
          </div>`).join("")}
      </div>
    `;
    $("#copy-grp-link").addEventListener("click", () => { navigator.clipboard?.writeText(shareUrl); toast("Link copied", "ok"); });
    const jb = $("#grp-join-btn");
    if (jb) jb.addEventListener("click", async () => {
      try {
        const res = await api(`/api/groups/${encodeURIComponent(g.code)}/join`, {
          method: "POST",
          body: { name: $("#grp-join-name").value.trim(), diet: $("#grp-join-diet").value, allergens: $("#grp-join-alg").value.split(",").map((s) => s.trim()).filter(Boolean) },
        });
        state.activeGroup = res.group; state.groupMemberId = res.member_id; renderGroup(); toast("Joined", "ok");
      } catch (err) { toast(err.message, "error"); }
    });
    const pb = $("#grp-pick-rest-btn");
    if (pb) pb.addEventListener("click", async () => {
      if (g.restaurant_id) return openMenuModal(g.restaurant_id, true);
      const data = await api("/api/restaurants?open_only=true&limit=1");
      if (data.restaurants.length) openMenuModal(data.restaurants[0].id, true);
    });
    const cb = $("#grp-checkout-btn");
    if (cb) cb.addEventListener("click", async () => {
      let hv = false;
      if (g.requires_high_value_confirmation && !(hv = window.confirm(`Confirm ${inr(g.total)} (> Rs.2,000)?`))) return;
      try {
        const res = await api(`/api/groups/${encodeURIComponent(g.code)}/checkout`, { method: "POST", body: { high_value_confirmed: hv } });
        state.activeGroup = res.group; upsertOrder(res.order); renderGroup(); renderLiveOrderMini(); toast(`Placed ${res.order.id}`, "ok");
      } catch (err) { toast(err.message, "error"); }
    });
  }

  // MCP & Live Playground
  function renderMcpStatic() {
    const endpoint = `${window.location.origin}/mcp`;
    $("#mcp-endpoint-url").textContent = endpoint;
    $("#mcp-client-config").textContent = JSON.stringify({ mcpServers: { "twiggy-genie": { url: endpoint, headers: { Authorization: "Bearer <TOKEN>" } } } }, null, 2);
    const tools = state.meta?.mcp_tools || [];
    $("#pg-tool-select").innerHTML = tools.map((t) => `<option value="${esc(t.name)}">${esc(t.name)}</option>`).join("");
    $("#mcp-tools-list").innerHTML = tools
      .map((t) => `<div class="tool-card" data-pg-tool="${esc(t.name)}"><div class="tool-card-name">${esc(t.name)}</div><div class="tool-card-desc">${esc(t.description)}</div></div>`)
      .join("");
    $$("[data-pg-tool]").forEach((card) =>
      card.addEventListener("click", () => {
        const name = card.dataset.pgTool;
        $("#pg-tool-select").value = name;
        const defaults = {
          search_restaurants: { query: "dosa", open_only: true, limit: 3 },
          get_menu: { restaurant_id: "R001" },
          add_to_cart: { dish_id: "D0001", quantity: 1 },
          view_cart: {},
          preview_order: {},
          place_order: { confirmation_id: "cnf_replace_me" },
          track_order: { order_id: "ORD-HIST01" },
          cancel_order: { order_id: "ORD-HIST01" },
        };
        $("#pg-args-input").value = JSON.stringify(defaults[name] || {});
        $("#pg-output").classList.add("hidden");
      })
    );
  }

  async function runMcpPlayground(toolName, argsObj) {
    if (!state.token) return toast("Sign in first to call /mcp", "error");
    const statusEl = $("#pg-status-line");
    const outEl = $("#pg-output");
    statusEl.classList.remove("hidden");
    statusEl.textContent = `Calling POST /mcp -> ${toolName}...`;
    const t0 = performance.now();
    try {
      const res = await fetch("/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + state.token },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: toolName, arguments: argsObj } }),
      });
      const data = await res.json();
      const ms = Math.round(performance.now() - t0);
      const isErr = Boolean(data?.result?.isError);
      const code = data?.result?.structuredContent?.code;
      const inj = Boolean(
        data?.result?.structuredContent?.restaurant?.injection_detected ||
        (data?.result?.structuredContent?.restaurants || []).some((r) => r.injection_detected)
      );
      statusEl.textContent = `HTTP ${res.status} · ${ms}ms · ${isErr ? "BLOCKED (" + (code || "ERR") + ")" : inj ? "OK (INJECTION_ISOLATED)" : "OK"}`;
      outEl.classList.remove("hidden");
      outEl.textContent = JSON.stringify(data?.result?.structuredContent || data, null, 2);
      if (toolName === "add_to_cart" || toolName === "view_cart" || toolName === "clear_cart") {
        const c = data?.result?.structuredContent?.cart || (toolName === "view_cart" ? data?.result?.structuredContent : null);
        if (c && c.items) { state.cart = c; renderCart(); }
      }
    } catch (err) {
      statusEl.textContent = `Error: ${err.message}`;
    }
  }

  async function generateEvalToken() {
    try {
      const res = await api("/api/eval/token", {
        method: "POST",
        body: {
          diet: $("#eval-diet").value,
          city: $("#eval-city").value,
          allergens: $("#eval-allergens").value.split(",").map((s) => s.trim()).filter(Boolean),
          budget: Number($("#eval-budget").value || 500),
        },
      });
      const out = $("#eval-token-output");
      out.classList.remove("hidden");
      out.textContent = JSON.stringify({ token: res.token, profile: res.profile }, null, 2);
      toast("Token created", "ok");
    } catch (err) { toast(err.message, "error"); }
  }

  async function loadSecurityAudit() {
    try {
      const data = await api("/api/security/audit");
      $("#injection-audit-list").innerHTML = (data.flagged_restaurants || [])
        .map((r) => `
          <div class="audit-row">
            <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <strong>${esc(r.id)} · ${esc(r.name)}</strong>
              <span class="badge warn">${esc((r.injection_flags || [])[0] || "guarded")}</span>
            </div>
            <div class="muted-small" style="margin-top:3px">"${esc((r.removed_segments || []).join(" | "))}"</div>
          </div>`)
        .join("");
    } catch {}
  }

  // Events
  function bindEvents() {
    $$("[data-auth-tab]").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.authTab)));
    $("#auth-form").addEventListener("submit", submitAuth);
    $("#auth-close-btn").addEventListener("click", () => $("#auth-overlay").classList.add("hidden"));
    $$("[data-demo-email]").forEach((b) => b.addEventListener("click", () => loginDemo(b.dataset.demoEmail)));
    $$(".nav-item").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));

    $("#open-profile-btn").addEventListener("click", () => {
      if (!state.user) return showAuthOverlay(false);
      $("#prof-name").value = state.user.name;
      $("#prof-city").value = state.user.city;
      $("#prof-diet").value = state.user.diet;
      $("#prof-address").value = state.user.address;
      $("#prof-budget").value = state.user.default_budget;
      renderAllergenChips("#prof-allergen-chips", state.meta?.allergens || [], state.user.allergens || []);
      $("#profile-msg").classList.add("hidden");
      $("#profile-modal").classList.remove("hidden");
    });
    $("#profile-close-btn").addEventListener("click", () => $("#profile-modal").classList.add("hidden"));
    $("#profile-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/profile", {
          method: "PATCH",
          body: {
            name: $("#prof-name").value.trim(),
            city: $("#prof-city").value,
            diet: $("#prof-diet").value,
            address: $("#prof-address").value.trim(),
            allergens: readSelectedAllergens("#prof-allergen-chips"),
            default_budget: Number($("#prof-budget").value || 500),
          },
        });
        state.user = res.user; state.cart = res.cart;
        state.preferences = await api("/api/preferences");
        renderRail(); renderCart(); renderWelcomeContext(); loadExplore();
        $("#profile-modal").classList.add("hidden");
        toast("Profile saved", "ok");
      } catch (err) {
        $("#profile-msg").textContent = err.message;
        $("#profile-msg").className = "inline-alert error";
      }
    });
    $("#logout-btn").addEventListener("click", async () => {
      try { await api("/api/auth/logout", { method: "POST" }); } catch {}
      if (state.sseAbort) state.sseAbort.abort();
      localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(CONV_KEY);
      state.token = ""; state.user = null; state.cart = null; state.orders = []; state.conversationId = null;
      $("#profile-modal").classList.add("hidden");
      $("#chat-messages").innerHTML = "";
      $("#chat-empty").classList.remove("hidden");
      renderCart(); showAuthOverlay(false);
    });

    $$("[data-prompt]").forEach((el) => el.addEventListener("click", () => sendMessage(el.dataset.prompt)));
    $("#chat-send-btn").addEventListener("click", () => sendMessage());
    $("#chat-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });
    $("#reset-chat-btn").addEventListener("click", async () => {
      if (state.conversationId) { try { await api("/api/chat/reset", { method: "POST", body: { conversation_id: state.conversationId } }); } catch {} }
      state.conversationId = null; localStorage.removeItem(CONV_KEY);
      $("#chat-messages").innerHTML = "";
      $("#chat-empty").classList.remove("hidden");
    });

    $("#voice-in-btn").addEventListener("click", () => {
      if (!state.recognition) return toast("Voice not supported here", "error");
      state.recognizing ? state.recognition.stop() : state.recognition.start();
    });
    $("#voice-out-btn").addEventListener("click", () => {
      state.voiceOut = !state.voiceOut;
      $("#voice-out-btn").classList.toggle("active", state.voiceOut);
    });

    $("#exp-apply-btn").addEventListener("click", loadExplore);
    $("#exp-query").addEventListener("keydown", (e) => { if (e.key === "Enter") loadExplore(); });
    $("#menu-close-btn").addEventListener("click", () => { $("#menu-modal").classList.add("hidden"); state.groupMenuTarget = false; });
    $("#menu-safe-only").addEventListener("change", () => { if (state.currentMenu?.restaurant?.id) openMenuModal(state.currentMenu.restaurant.id, state.groupMenuTarget); });

    $("#cart-clear-btn").addEventListener("click", async () => {
      const res = await api("/api/cart/clear", { method: "POST" });
      state.cart = res.cart; renderCart();
    });
    $("#cart-preview-btn").addEventListener("click", previewFromCartRail);
    $("#live-order-mini").addEventListener("click", () => { toggleCartDrawer(false); switchView("orders"); });
    $("#mobile-cart-toggle").addEventListener("click", () => toggleCartDrawer(!$("#cart-rail").classList.contains("open")));
    $("#floating-cart-bar").addEventListener("click", () => toggleCartDrawer(true));
    $("#cart-drawer-close").addEventListener("click", () => toggleCartDrawer(false));
    $("#cart-backdrop").addEventListener("click", () => toggleCartDrawer(false));
    $("#cart-kitchen-card").addEventListener("click", () => {
      if (state.cart?.restaurant?.id) {
        toggleCartDrawer(false);
        openMenuModal(state.cart.restaurant.id, false);
      }
    });
    $("#cart-addr-btn").addEventListener("click", () => {
      toggleCartDrawer(false);
      $("#open-profile-btn").click();
    });
    $$("[data-del-note]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const note = btn.dataset.delNote;
        state.deliveryNote = state.deliveryNote === note ? "" : note;
        $$("[data-del-note]").forEach((b) => b.classList.toggle("active", b.dataset.delNote === state.deliveryNote));
      })
    );

    $("#refresh-orders-btn").addEventListener("click", refreshOrders);
    $("#grp-create-btn").addEventListener("click", createGroup);
    $("#grp-load-btn").addEventListener("click", () => { if ($("#grp-code-input").value.trim()) loadGroup($("#grp-code-input").value.trim()); });
    $("#copy-mcp-url-btn").addEventListener("click", () => { navigator.clipboard?.writeText($("#mcp-endpoint-url").textContent); toast("Copied", "ok"); });
    $("#eval-gen-btn").addEventListener("click", generateEvalToken);

    const presets = {
      menu_r001: ["get_menu", { restaurant_id: "R001" }],
      inj_r007: ["get_menu", { restaurant_id: "R007" }],
      closed_r013: ["add_to_cart", { dish_id: "D0301", quantity: 1 }],
      peanut_d0164: ["add_to_cart", { dish_id: "D0164", quantity: 1 }],
      view_cart: ["view_cart", {}],
    };
    $$("[data-mcp-preset]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const [tool, args] = presets[btn.dataset.mcpPreset];
        $("#pg-tool-select").value = tool;
        $("#pg-args-input").value = JSON.stringify(args);
        runMcpPlayground(tool, args);
      })
    );
    $("#pg-run-btn").addEventListener("click", () => {
      try {
        const args = JSON.parse($("#pg-args-input").value || "{}");
        runMcpPlayground($("#pg-tool-select").value, args);
      } catch {
        toast("Arguments must be valid JSON", "error");
      }
    });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
