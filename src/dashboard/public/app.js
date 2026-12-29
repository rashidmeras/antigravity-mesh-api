(() => {
  const INR_PER_USD = 85;
  const PAGE_SIZE = 30;

  const TAB_META = {
    overview: {
      title: "Usage & Charges",
      subtitle:
        "Live balance, spend breakdown by model, rate limits, and request telemetry",
    },
    catalog: {
      title: "Model Catalog",
      subtitle:
        "Browse 1,200+ Mesh API models, compare per-1M token & image pricing, and assign priorities",
    },
    priorities: {
      title: "Priority & Antigravity Sync",
      subtitle:
        "Rank fallback order per task and sync directly to Antigravity Rules",
    },
    playground: {
      title: "Route & Compare",
      subtitle:
        "Preview Mesh Auto Routing for free and run live side-by-side model comparisons",
    },
  };

  const state = {
    tab: "overview",
    currency: localStorage.getItem("mesh-currency") || "USD",
    theme: localStorage.getItem("mesh-theme") || "dark",
    overview: null,
    models: [],
    modelsLoaded: false,
    catalogPage: 1,
    priorities: null,
    taskLabels: {},
    rulePreview: "",
    activeTask: "coding",
  };

  const $ = (id) => document.getElementById(id);

  function showToast(message, isError = false) {
    const el = $("toast");
    el.textContent = message;
    el.className = `toast${isError ? " error" : ""}`;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add("hidden"), 3400);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function formatMoney(usdValue, decimals = 4) {
    const num = Number(usdValue);
    if (!Number.isFinite(num)) return "—";
    if (state.currency === "INR") {
      const inr = num * INR_PER_USD;
      const digits = inr >= 10 ? 2 : Math.min(decimals, 4);
      return `₹${inr.toFixed(digits)}`;
    }
    const digits = num >= 10 ? 2 : decimals;
    return `$${num.toFixed(digits)}`;
  }

  function formatCompactNumber(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
    return String(Math.round(num));
  }

  function formatTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function applyTheme(theme) {
    state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("mesh-theme", theme);
    $("theme-toggle").textContent = theme === "dark" ? "Light" : "Dark";
  }

  function applyCurrency(currency) {
    state.currency = currency;
    localStorage.setItem("mesh-currency", currency);
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.currency === currency);
    });
    if (state.overview) renderOverview();
    if (state.modelsLoaded) renderCatalog();
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tab}`);
    });
    const meta = TAB_META[tab];
    $("page-heading").textContent = meta.title;
    $("page-subtitle").textContent = meta.subtitle;

    if ((tab === "catalog" || tab === "priorities") && !state.modelsLoaded) {
      loadModels();
    }
  }

  async function apiFetch(url, options) {
    const res = await fetch(url, options);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || `Request failed (${res.status})`);
    }
    return json;
  }

  async function loadOverview() {
    $("refresh-btn").disabled = true;
    try {
      const data = await apiFetch("/api/overview?limit=30");
      state.overview = data;
      state.priorities = data.priorities;
      state.taskLabels = data.taskLabels || {};
      state.rulePreview = data.rulePreview || "";
      renderOverview();
      renderPriorities();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      $("refresh-btn").disabled = false;
    }
  }

  async function loadModels(forceRefresh = false) {
    const tbody = $("catalog-tbody");
    tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">Loading Mesh catalog…</td></tr>`;
    try {
      const data = await apiFetch(`/api/models${forceRefresh ? "?refresh=1" : ""}`);
      state.models = data.models || [];
      state.modelsLoaded = true;
      state.catalogPage = 1;
      $("nav-catalog-count").textContent = String(state.models.length);
      populateBrandFilter();
      populateModelDatalist();
      renderCatalog();
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">${escapeHtml(err.message)}</td></tr>`;
      showToast(err.message, true);
    }
  }

  function populateBrandFilter() {
    const brands = Array.from(
      new Set(
        state.models.map((m) => m.brand || (m.id.includes("/") ? m.id.split("/")[0] : ""))
      )
    )
      .filter(Boolean)
      .sort();

    const select = $("catalog-brand");
    const current = select.value;
    select.innerHTML =
      `<option value="">All Brands (${brands.length})</option>` +
      brands.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join("");
    select.value = current;
  }

  function populateModelDatalist() {
    const list = $("all-models-datalist");
    list.innerHTML = state.models
      .map((m) => `<option value="${escapeHtml(m.id)}"></option>`)
      .join("");
  }

  function renderOverview() {
    const ov = state.overview;
    if (!ov) return;

    // Balance
    if (ov.balance?.ok) {
      const b = ov.balance.data;
      const avail = formatMoney(b.available_usd, 4);
      $("kpi-balance").textContent = avail;
      $("sidebar-balance").textContent = avail;
      $("kpi-balance-meta").textContent = `Reserved: ${formatMoney(b.reserved_usd, 4)} · Total: ${formatMoney(b.balance_usd, 4)}`;
      $("sidebar-updated").textContent = `Updated ${formatTime(b.updated_at || ov.fetchedAt)}`;
    } else {
      $("kpi-balance").textContent = "Error";
      $("kpi-balance-meta").textContent = ov.balance?.error || "Unavailable";
    }

    // Usage & spend alert
    if (ov.usage?.ok) {
      const u = ov.usage.data;
      const totalCost = Number(u.total_cost_usd || 0);
      const alertThreshold = Number(state.priorities?.spendAlertUsd || 5);
      $("kpi-spend").textContent = formatMoney(totalCost, 4);
      $("kpi-spend-meta").textContent = `Alert threshold: ${formatMoney(alertThreshold, 2)}`;

      const pct = alertThreshold > 0 ? Math.min(100, (totalCost / alertThreshold) * 100) : 0;
      const spendBar = $("kpi-spend-bar");
      spendBar.style.width = `${pct}%`;
      spendBar.className = `progress-fill${pct >= 100 ? " danger" : pct >= 75 ? " warn" : ""}`;

      const banner = $("spend-alert-banner");
      if (alertThreshold > 0 && totalCost >= alertThreshold) {
        banner.textContent = `Spend alert: Total key spend (${formatMoney(totalCost, 4)}) has reached your ${formatMoney(alertThreshold, 2)} threshold.`;
        banner.classList.remove("hidden");
      } else {
        banner.classList.add("hidden");
      }

      const totalReq = Number(u.total_requests || 0);
      const okReq = Number(u.successful_requests || 0);
      const rate = totalReq > 0 ? `${((okReq / totalReq) * 100).toFixed(1)}% ok` : "No requests yet";
      $("kpi-requests").textContent = `${totalReq} (${rate})`;
      $("kpi-requests-meta").textContent = `Tokens: ${formatCompactNumber(u.total_tokens)} (${formatCompactNumber(u.prompt_tokens)} in / ${formatCompactNumber(u.completion_tokens)} out)`;

      renderSpendByModel(u.by_model || []);
    } else {
      $("kpi-spend").textContent = "Error";
      $("spend-by-model-list").innerHTML = `<div class="empty-state">${escapeHtml(ov.usage?.error || "Usage unavailable")}</div>`;
    }

    // Rate limits
    if (ov.rateLimits?.ok && ov.rateLimits.data?.key) {
      const k = ov.rateLimits.data.key;
      setRateRow("rpm", k.rpm);
      setRateRow("rpd", k.rpd);
      setRateRow("tpm", k.tpm);
    }

    // Priority summary
    renderOverviewPriorities();

    // Events table
    if (ov.events?.ok) {
      renderEventsTable(ov.events.data?.events || []);
    } else {
      $("events-tbody").innerHTML = `<tr><td colspan="8" class="empty-cell">${escapeHtml(ov.events?.error || "Events unavailable")}</td></tr>`;
    }
  }

  function setRateRow(key, bucket) {
    if (!bucket) return;
    const pct = Math.min(100, Math.max(0, Number(bucket.pct || 0)));
    $(`rate-${key}-bar`).style.width = `${pct}%`;
    $(`rate-${key}-val`).textContent = `${formatCompactNumber(bucket.current)} / ${formatCompactNumber(bucket.limit)}`;
  }

  function renderSpendByModel(rows) {
    const container = $("spend-by-model-list");
    if (!rows.length) {
      container.innerHTML = `<div class="empty-state">No model usage recorded for this API key yet.</div>`;
      return;
    }

    const sorted = [...rows].sort(
      (a, b) => Number(b.cost_usd || 0) - Number(a.cost_usd || 0)
    );
    const maxCost = Math.max(...sorted.map((r) => Number(r.cost_usd || 0)), 0.000001);

    container.innerHTML = sorted
      .map((row) => {
        const cost = Number(row.cost_usd || 0);
        const width = Math.max(2, (cost / maxCost) * 100);
        return `
          <div class="bar-item">
            <div class="bar-item-head">
              <span class="mono">${escapeHtml(row.model)}</span>
              <strong class="mono">${formatMoney(cost, 5)}</strong>
            </div>
            <div class="bar-track">
              <div class="bar-fill" style="width:${width.toFixed(1)}%"></div>
            </div>
            <div class="bar-item-meta">
              ${row.requests} req · ${formatCompactNumber(row.total_tokens || 0)} tokens${row.error_requests ? ` · ${row.error_requests} err` : ""}
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderOverviewPriorities() {
    const container = $("overview-priorities-summary");
    if (!state.priorities) return;
    const tasks = Object.keys(state.priorities.profiles || {});
    container.innerHTML = tasks
      .map((task) => {
        const list = state.priorities.profiles[task] || [];
        const label = state.taskLabels[task]?.title || task;
        const primary = list[0] || "auto";
        const fallbacks = list.length > 1 ? ` (+${list.length - 1} fallback)` : "";
        return `
          <div class="priority-summary-row">
            <span class="priority-summary-task">${escapeHtml(label)}</span>
            <span class="priority-summary-model mono">${escapeHtml(primary)}${escapeHtml(fallbacks)}</span>
          </div>
        `;
      })
      .join("");
  }

  function renderEventsTable(events) {
    $("events-count-label").textContent = `${events.length} most recent`;
    const tbody = $("events-tbody");
    if (!events.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="empty-cell">No request events found yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = events
      .map((ev) => {
        const isOk = ev.status === "success";
        const statusBadge = isOk
          ? `<span class="badge badge-ok">success</span>`
          : `<span class="badge badge-err">${escapeHtml(ev.error_code || ev.status || "error")}</span>`;
        const tps =
          ev.tokens_per_second != null ? `${Number(ev.tokens_per_second).toFixed(1)} tok/s` : "—";
        const latency = ev.latency_ms != null ? `${ev.latency_ms} ms` : "—";
        return `
          <tr>
            <td class="muted">${escapeHtml(formatTime(ev.created_at || ev.timestamp))}</td>
            <td class="mono">${escapeHtml(ev.model)}</td>
            <td class="muted">${escapeHtml(ev.model_provider || "—")}</td>
            <td class="num mono">${formatCompactNumber(ev.prompt_tokens || 0)} / ${formatCompactNumber(ev.completion_tokens || 0)}</td>
            <td class="num mono">${escapeHtml(latency)}</td>
            <td class="num mono">${escapeHtml(tps)}</td>
            <td>${statusBadge}</td>
            <td class="num mono">${formatMoney(ev.cost_usd || 0, 6)}</td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Catalog ---
  function getPromptPrice(m) {
    const val = Number(m.pricing?.prompt_usd_per_1m);
    return Number.isFinite(val) ? val : null;
  }

  function getOutputPrice(m) {
    const comp = Number(m.pricing?.completion_usd_per_1m);
    if (Number.isFinite(comp)) return { value: comp, isImage: false };
    const img = Number(m.pricing?.image_output_usd_per_image);
    if (Number.isFinite(img)) return { value: img, isImage: true };
    return null;
  }

  function getFilteredModels() {
    const q = $("catalog-search").value.trim().toLowerCase();
    const brand = $("catalog-brand").value;
    const type = $("catalog-type").value;
    const onlyThinking = $("filter-thinking").checked;
    const onlyTools = $("filter-tools").checked;
    const onlyFree = $("filter-free").checked;
    const sortBy = $("catalog-sort").value;

    const filtered = state.models.filter((m) => {
      if (q && !m.id.toLowerCase().includes(q) && !(m.name || "").toLowerCase().includes(q)) {
        return false;
      }
      if (brand) {
        const mBrand = m.brand || (m.id.includes("/") ? m.id.split("/")[0] : "");
        if (mBrand !== brand) return false;
      }
      if (type && m.model_type !== type) return false;
      if (onlyThinking && !m.supports_thinking) return false;
      if (onlyTools && !m.supports_tools) return false;
      if (onlyFree && !m.is_free) return false;
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === "prompt_asc") {
        return (getPromptPrice(a) ?? Infinity) - (getPromptPrice(b) ?? Infinity);
      }
      if (sortBy === "prompt_desc") {
        return (getPromptPrice(b) ?? -1) - (getPromptPrice(a) ?? -1);
      }
      if (sortBy === "ctx_desc") {
        return (b.context_length || 0) - (a.context_length || 0);
      }
      return a.id.localeCompare(b.id);
    });

    return filtered;
  }

  function renderCatalog() {
    const filtered = getFilteredModels();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (state.catalogPage > totalPages) state.catalogPage = totalPages;

    const start = (state.catalogPage - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);

    $("catalog-match-count").textContent = `${filtered.length} matching of ${state.models.length}`;
    $("catalog-page-info").textContent = `Page ${state.catalogPage} of ${totalPages}`;
    $("catalog-prev").disabled = state.catalogPage <= 1;
    $("catalog-next").disabled = state.catalogPage >= totalPages;

    const tbody = $("catalog-tbody");
    if (!slice.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty-cell">No models match those filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = slice
      .map((m) => {
        const promptPrice = getPromptPrice(m);
        const outPrice = getOutputPrice(m);
        const promptText = m.is_free
          ? "Free"
          : promptPrice != null
            ? formatMoney(promptPrice, 3)
            : "—";
        const outText = m.is_free
          ? "Free"
          : outPrice
            ? `${formatMoney(outPrice.value, 3)}${outPrice.isImage ? "/img" : ""}`
            : "—";

        const badges = [];
        if (m.is_free) badges.push(`<span class="badge badge-ok">Free</span>`);
        if (m.supports_thinking) badges.push(`<span class="badge badge-info">Thinking</span>`);
        if (m.supports_tools) badges.push(`<span class="badge">Tools</span>`);

        const ctx = m.context_length ? `${Math.round(m.context_length / 1000)}k` : "—";

        return `
          <tr>
            <td>
              <div class="mono">${escapeHtml(m.id)}</div>
              ${m.name ? `<div class="model-cell-name">${escapeHtml(m.name)}</div>` : ""}
            </td>
            <td><span class="badge">${escapeHtml(m.model_type || "text")}</span></td>
            <td class="num mono">${ctx}</td>
            <td class="num mono">${promptText}</td>
            <td class="num mono">${outText}</td>
            <td>${badges.join("") || `<span class="muted">—</span>`}</td>
            <td class="num">
              <select class="select assign-select" data-assign-model="${escapeHtml(m.id)}" aria-label="Assign priority for ${escapeHtml(m.id)}">
                <option value="">+ Prioritize…</option>
                <option value="coding">Coding</option>
                <option value="fast">Fast &amp; Cheap</option>
                <option value="reasoning">Reasoning</option>
                <option value="image">Image Gen</option>
                <option value="vision">Vision</option>
                <option value="blocked">Block Model</option>
              </select>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  // --- Priorities ---
  function renderPriorities() {
    if (!state.priorities) return;
    const p = state.priorities;

    const tabs = [...Object.keys(p.profiles), "blocked"];
    $("priority-task-tabs").innerHTML = tabs
      .map((t) => {
        const count =
          t === "blocked" ? p.blocked.length : (p.profiles[t] || []).length;
        const label = t === "blocked" ? "Blocked" : state.taskLabels[t]?.title || t;
        return `
          <button
            class="task-tab-btn${state.activeTask === t ? " active" : ""}"
            data-task-tab="${escapeHtml(t)}"
          >
            ${escapeHtml(label)} (${count})
          </button>
        `;
      })
      .join("");

    $("active-task-desc").textContent =
      state.activeTask === "blocked"
        ? "Models in this list are excluded from priority fallbacks and Auto Router previews."
        : state.taskLabels[state.activeTask]?.description || "";

    const list =
      state.activeTask === "blocked"
        ? p.blocked
        : p.profiles[state.activeTask] || [];

    const container = $("priority-list");
    if (!list.length) {
      container.innerHTML = `<div class="empty-state">No models assigned yet. Add one below or pick from Model Catalog.</div>`;
    } else {
      container.innerHTML = list
        .map(
          (modelId, idx) => `
          <div class="priority-item">
            <span class="priority-rank${idx === 0 && state.activeTask !== "blocked" ? " primary" : ""}">
              ${state.activeTask === "blocked" ? "✕" : idx + 1}
            </span>
            <span class="priority-model-id mono">${escapeHtml(modelId)}</span>
            <div class="priority-controls">
              ${
                state.activeTask !== "blocked"
                  ? `<button class="icon-btn" data-move="up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""} title="Move up">↑</button>
                     <button class="icon-btn" data-move="down" data-idx="${idx}" ${idx === list.length - 1 ? "disabled" : ""} title="Move down">↓</button>`
                  : ""
              }
              <button class="icon-btn danger" data-remove="${idx}" title="Remove">✕</button>
            </div>
          </div>
        `
        )
        .join("");
    }

    $("default-weight-profile").value = p.defaultWeightProfile || "balanced";
    $("spend-alert-input").value = String(p.spendAlertUsd ?? 5);
    $("rule-preview").textContent = state.rulePreview;
  }

  async function persistPriorities(message = "Priorities saved.") {
    try {
      const data = await apiFetch("/api/priorities", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.priorities),
      });
      state.priorities = data.priorities;
      state.rulePreview = data.rulePreview;
      renderPriorities();
      renderOverviewPriorities();
      $("priority-save-status").textContent = `Saved ${formatTime(data.priorities.updatedAt)}`;
      showToast(message);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function assignModelToTarget(modelId, target) {
    if (!state.priorities) return;
    if (target === "blocked") {
      if (!state.priorities.blocked.includes(modelId)) {
        state.priorities.blocked.push(modelId);
      }
    } else {
      const list = state.priorities.profiles[target] || [];
      if (!list.includes(modelId)) {
        list.push(modelId);
        state.priorities.profiles[target] = list;
      }
      state.priorities.blocked = state.priorities.blocked.filter((id) => id !== modelId);
    }
    await persistPriorities(`Added ${modelId} to ${target}`);
  }

  // --- Event bindings ---
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  $("jump-priorities-btn").addEventListener("click", () => switchTab("priorities"));
  $("theme-toggle").addEventListener("click", () =>
    applyTheme(state.theme === "dark" ? "light" : "dark")
  );
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => applyCurrency(btn.dataset.currency));
  });
  $("refresh-btn").addEventListener("click", () => {
    loadOverview();
    if (state.tab === "catalog") loadModels(true);
  });

  // Catalog filters
  ["catalog-search", "catalog-brand", "catalog-type", "catalog-sort"].forEach((id) => {
    $(id).addEventListener("input", () => {
      state.catalogPage = 1;
      renderCatalog();
    });
  });
  ["filter-thinking", "filter-tools", "filter-free"].forEach((id) => {
    $(id).addEventListener("change", () => {
      state.catalogPage = 1;
      renderCatalog();
    });
  });
  $("catalog-prev").addEventListener("click", () => {
    state.catalogPage = Math.max(1, state.catalogPage - 1);
    renderCatalog();
  });
  $("catalog-next").addEventListener("click", () => {
    state.catalogPage += 1;
    renderCatalog();
  });
  $("catalog-refresh-btn").addEventListener("click", () => loadModels(true));

  $("catalog-tbody").addEventListener("change", async (e) => {
    const select = e.target.closest("select[data-assign-model]");
    if (!select || !select.value) return;
    const modelId = select.dataset.assignModel;
    const target = select.value;
    select.value = "";
    await assignModelToTarget(modelId, target);
  });

  // Priority controls
  $("priority-task-tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-task-tab]");
    if (!btn) return;
    state.activeTask = btn.dataset.taskTab;
    renderPriorities();
  });

  $("priority-list").addEventListener("click", (e) => {
    const moveBtn = e.target.closest("button[data-move]");
    const removeBtn = e.target.closest("button[data-remove]");
    if (!state.priorities) return;

    const list =
      state.activeTask === "blocked"
        ? state.priorities.blocked
        : state.priorities.profiles[state.activeTask];

    if (moveBtn) {
      const idx = Number(moveBtn.dataset.idx);
      const swapIdx = moveBtn.dataset.move === "up" ? idx - 1 : idx + 1;
      if (swapIdx >= 0 && swapIdx < list.length) {
        [list[idx], list[swapIdx]] = [list[swapIdx], list[idx]];
        renderPriorities();
      }
    } else if (removeBtn) {
      const idx = Number(removeBtn.dataset.remove);
      list.splice(idx, 1);
      renderPriorities();
    }
  });

  $("add-priority-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("add-priority-input");
    const modelId = input.value.trim();
    if (!modelId || !state.priorities) return;
    if (state.activeTask === "blocked") {
      if (!state.priorities.blocked.includes(modelId)) {
        state.priorities.blocked.push(modelId);
      }
    } else {
      const list = state.priorities.profiles[state.activeTask];
      if (!list.includes(modelId)) list.push(modelId);
    }
    input.value = "";
    renderPriorities();
  });

  $("save-priorities-btn").addEventListener("click", async () => {
    if (!state.priorities) return;
    state.priorities.defaultWeightProfile = $("default-weight-profile").value;
    state.priorities.spendAlertUsd = Number($("spend-alert-input").value || 0);
    await persistPriorities("Priorities saved to mesh-priorities.json");
  });

  $("reset-priorities-btn").addEventListener("click", async () => {
    try {
      const data = await apiFetch("/api/priorities/reset", { method: "POST" });
      state.priorities = data.priorities;
      state.rulePreview = data.rulePreview;
      renderPriorities();
      renderOverviewPriorities();
      showToast("Reset priorities to defaults.");
    } catch (err) {
      showToast(err.message, true);
    }
  });

  async function syncRule(target) {
    try {
      state.priorities.defaultWeightProfile = $("default-weight-profile").value;
      state.priorities.spendAlertUsd = Number($("spend-alert-input").value || 0);
      const data = await apiFetch("/api/sync-rule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target, priorities: state.priorities }),
      });
      state.rulePreview = data.rulePreview;
      $("rule-preview").textContent = data.rulePreview;
      showToast(`Synced Antigravity rule to ${data.targetPath}`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  $("sync-workspace-btn").addEventListener("click", () => syncRule("workspace"));
  $("sync-global-btn").addEventListener("click", () => syncRule("global"));
  $("copy-rule-btn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(state.rulePreview);
      showToast("Copied Antigravity Rule Markdown to clipboard.");
    } catch {
      showToast("Could not access clipboard; copy directly from the preview box.", true);
    }
  });

  // Playground: Route preview
  $("route-preview-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("route-preview-btn");
    const box = $("route-preview-result");
    btn.disabled = true;
    btn.textContent = "Previewing…";
    try {
      const data = await apiFetch("/api/route-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: $("route-prompt").value,
          task: $("route-task").value,
          weightProfile: $("route-weight").value,
        }),
      });
      const meshPick =
        data.decision?.model || data.decision?.resolved_model_id || "unknown";
      const effort = data.decision?.reasoning_effort || "default";
      const routerVer = data.decision?.auto_router?.router_version || "live";
      box.innerHTML = `
        <div><strong>Mesh Auto Router Pick:</strong> <span class="mono">${escapeHtml(meshPick)}</span> <span class="badge badge-info">${escapeHtml(effort)}</span> <span class="badge">${escapeHtml(routerVer)}</span></div>
        <div><strong>Your Priority #1 (${escapeHtml(data.task)}):</strong> <span class="mono">${escapeHtml(data.priorityPrimary)}</span></div>
        <div class="muted">Fallback chain: <span class="mono">${escapeHtml((data.priorityChain || []).join(" → ") || "auto")}</span></div>
      `;
      box.classList.remove("hidden");
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Preview Routing Decision (Free)";
    }
  });

  // Playground: Compare
  $("use-fast-priorities-btn").addEventListener("click", () => {
    const fast = state.priorities?.profiles?.fast || [];
    if (fast.length) {
      $("compare-models").value = fast.slice(0, 3).join(", ");
    }
  });

  $("compare-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("compare-run-btn");
    const resultsEl = $("compare-results");
    const models = $("compare-models")
      .value.split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (!models.length) {
      showToast("Enter at least one model ID to compare.", true);
      return;
    }

    btn.disabled = true;
    btn.textContent = "Running Comparison…";
    resultsEl.innerHTML = `<div class="empty-state">Running ${models.length} model(s) in parallel…</div>`;

    try {
      const data = await apiFetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: $("compare-prompt").value,
          models,
          skipComparison: $("compare-skip-judge").checked,
        }),
      });

      const cards = (data.results || []).map((r) => {
        const meta = r.error
          ? `<span class="badge badge-err">${escapeHtml(r.error_code || "error")}</span>`
          : `<span class="badge badge-ok">${r.latency_ms} ms</span><span class="badge">${formatCompactNumber(r.usage?.total_tokens || 0)} tok</span>`;
        return `
          <article class="compare-card">
            <div class="compare-card-head">
              <strong class="mono">${escapeHtml(r.model)}</strong>
              <div>${meta}</div>
            </div>
            <p class="compare-card-body">${escapeHtml(r.error || r.content || "(empty)")}</p>
          </article>
        `;
      });

      if (data.comparison) {
        cards.push(`
          <article class="compare-card">
            <div class="compare-card-head">
              <strong>Judge Synthesis (${escapeHtml(data.comparison_model || "judge")})</strong>
              <span class="badge badge-info">${data.total_latency_ms} ms total</span>
            </div>
            <p class="compare-card-body">${escapeHtml(data.comparison)}</p>
          </article>
        `);
      }

      resultsEl.innerHTML = cards.join("");
      // Refresh balance & recent events after a billed call
      loadOverview();
    } catch (err) {
      resultsEl.innerHTML = `<div class="empty-state">${escapeHtml(err.message)}</div>`;
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Run Live Comparison";
    }
  });

  // Init
  applyTheme(state.theme);
  applyCurrency(state.currency);
  loadOverview();
  loadModels();
})();
