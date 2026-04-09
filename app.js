const STORAGE_KEY_V2 = "finance-app-v2";
const LEGACY_KEY = "finance-transactions-v1";

/** @type {'api' | 'local'} */
let storageMode = "local";
/** @type {{ version: number, accounts: any[], transactions: any[] } | null} */
let appState = null;

const DEFAULT_CATEGORIES = [
  "Food",
  "Transport",
  "Bills",
  "Shopping",
  "Entertainment",
  "Health",
  "Income",
  "Other",
];

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatMoney(n) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function monthKeyFromDate(isoDate) {
  return isoDate.slice(0, 7);
}

function currentMonthKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function parseAmount(value) {
  const n = Number.parseFloat(String(value).replace(/,/g, ""), 10);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function escapeHtml(s) {
  const div = document.createElement("div");
  div.textContent = s;
  return div.innerHTML;
}

function formatDisplayDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function defaultAccount() {
  return { id: uid(), name: "Cash", openingBalance: 0, createdAt: Date.now() };
}

function migrateLegacy() {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const acc = defaultAccount();
    const transactions = parsed.map((t) => ({
      id: t.id || uid(),
      date: t.date,
      type: t.type === "income" ? "income" : "expense",
      amount: t.amount,
      accountId: acc.id,
      category: (t.category && String(t.category).trim()) || "Other",
      note: t.note || "",
      createdAt: t.createdAt || Date.now(),
    }));
    localStorage.removeItem(LEGACY_KEY);
    return { version: 2, accounts: [acc], transactions };
  } catch {
    return null;
  }
}

function normalizeLoadedState(data) {
  const accounts = (data.accounts || []).map((a) => ({
    id: a.id,
    name: a.name,
    openingBalance: a.openingBalance ?? a.opening_balance ?? 0,
    createdAt: a.createdAt ?? a.created_at ?? Date.now(),
  }));
  const transactions = (data.transactions || []).map((t) => {
    const row = {
      id: t.id,
      date: t.date,
      type: t.type,
      amount: t.amount,
      note: t.note || "",
      createdAt: t.createdAt ?? t.created_at ?? Date.now(),
    };
    if (t.type === "transfer") {
      row.fromAccountId = t.fromAccountId ?? t.from_account_id;
      row.toAccountId = t.toAccountId ?? t.to_account_id;
    } else {
      row.accountId = t.accountId ?? t.account_id;
      row.category = t.category || "";
    }
    return row;
  });
  return { version: 2, accounts, transactions };
}

function tryReadBrowserBackup() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) return null;
    const data = normalizeLoadedState(JSON.parse(raw));
    if (data.accounts.length === 0 && data.transactions.length === 0) return null;
    return data;
  } catch {
    return null;
  }
}

function loadAppDataFromLocalStorage() {
  const migrated = migrateLegacy();
  if (migrated) {
    try {
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(migrated));
    } catch (_) {}
    return migrated;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_V2);
    if (!raw) {
      const initial = { version: 2, accounts: [defaultAccount()], transactions: [] };
      try {
        localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(initial));
      } catch (_) {}
      return initial;
    }
    const data = normalizeLoadedState(JSON.parse(raw));
    if (!data.accounts || !data.transactions) {
      const initial = { version: 2, accounts: [defaultAccount()], transactions: [] };
      try {
        localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(initial));
      } catch (_) {}
      return initial;
    }
    if (data.accounts.length === 0) {
      data.accounts = [defaultAccount()];
      try {
        localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(data));
      } catch (_) {}
    }
    return data;
  } catch {
    const initial = { version: 2, accounts: [defaultAccount()], transactions: [] };
    try {
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(initial));
    } catch (_) {}
    return initial;
  }
}

function setStorageFooter(mode) {
  const el = document.getElementById("storage-note");
  if (!el) return;
  if (mode === "api") {
    el.textContent = "Data: SQLite file finance.db (via local server).";
  } else {
    el.textContent = "Data: browser storage — run python server.py to use SQLite.";
  }
}

async function bootstrapStorage() {
  try {
    const res = await fetch("/api/state");
    if (!res.ok) throw new Error("bad status");
    const raw = await res.json();
    storageMode = "api";
    let data = normalizeLoadedState(raw);
    const isEmpty = data.accounts.length === 0 && data.transactions.length === 0;
    if (isEmpty) {
      const fromBrowser = tryReadBrowserBackup();
      if (fromBrowser) {
        appState = fromBrowser;
        await saveAppData(appState);
        try {
          localStorage.removeItem(STORAGE_KEY_V2);
        } catch (_) {}
      } else {
        appState = { version: 2, accounts: [defaultAccount()], transactions: [] };
        await saveAppData(appState);
      }
    } else {
      appState = data;
      if (appState.accounts.length === 0) {
        appState.accounts = [defaultAccount()];
        await saveAppData(appState);
      }
    }
    setStorageFooter("api");
  } catch {
    storageMode = "local";
    appState = loadAppDataFromLocalStorage();
    setStorageFooter("local");
  }
}

function loadAppData() {
  if (!appState) {
    throw new Error("Storage not ready");
  }
  return appState;
}

async function saveAppData(data) {
  data.version = 2;
  appState = data;
  if (storageMode === "api") {
    const res = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        version: 2,
        accounts: data.accounts,
        transactions: data.transactions,
      }),
    });
    if (!res.ok) {
      const msg = await res.text();
      throw new Error(msg || res.statusText || "Save failed");
    }
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(data));
  } catch (e) {
    throw new Error("Could not write to browser storage.");
  }
}

function accountById(data, id) {
  return data.accounts.find((a) => a.id === id);
}

function accountName(data, id) {
  const a = accountById(data, id);
  return a ? a.name : "Unknown";
}

function accountBalance(data, accountId) {
  const acc = accountById(data, accountId);
  if (!acc) return 0;
  let b = Number(acc.openingBalance) || 0;
  for (const t of data.transactions) {
    if (t.type === "income" && t.accountId === accountId) b += t.amount;
    if (t.type === "expense" && t.accountId === accountId) b -= t.amount;
    if (t.type === "transfer") {
      if (t.fromAccountId === accountId) b -= t.amount;
      if (t.toAccountId === accountId) b += t.amount;
    }
  }
  return b;
}

function transactionUsesAccount(t, accountId) {
  if (t.type === "transfer") {
    return t.fromAccountId === accountId || t.toAccountId === accountId;
  }
  return t.accountId === accountId;
}

function countTransactionsForAccount(data, accountId) {
  return data.transactions.filter((t) => transactionUsesAccount(t, accountId)).length;
}

function collectCategories(data) {
  const set = new Set(DEFAULT_CATEGORIES);
  data.transactions.forEach((t) => {
    if (t.type !== "transfer" && t.category && String(t.category).trim()) {
      set.add(String(t.category).trim());
    }
  });
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function collectUsedCategories(data) {
  const set = new Set();
  data.transactions.forEach((t) => {
    if (t.type !== "transfer" && t.category && String(t.category).trim()) {
      set.add(String(t.category).trim());
    }
  });
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function transactionsForMonth(data, ym) {
  return data.transactions.filter((t) => monthKeyFromDate(t.date) === ym);
}

function getPeriodMonth() {
  const el = document.getElementById("period-month");
  return el.value || currentMonthKey();
}

function setPeriodMonth(ym) {
  document.getElementById("period-month").value = ym;
}

function populateCategoryDatalist(data) {
  const dl = document.getElementById("category-datalist");
  dl.innerHTML = "";
  collectCategories(data).forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c;
    dl.appendChild(opt);
  });
}

function fillAccountSelect(selectEl, data, selectedId, includeEmpty) {
  const prev = selectedId;
  selectEl.innerHTML = "";
  if (includeEmpty) {
    const o = document.createElement("option");
    o.value = "";
    o.textContent = "—";
    selectEl.appendChild(o);
  }
  data.accounts.forEach((a) => {
    const o = document.createElement("option");
    o.value = a.id;
    o.textContent = a.name;
    selectEl.appendChild(o);
  });
  if (prev && [...selectEl.options].some((o) => o.value === prev)) {
    selectEl.value = prev;
  } else if (data.accounts.length && !includeEmpty) {
    selectEl.value = data.accounts[0].id;
  }
}

function updateAccountSelects(data) {
  const main = document.getElementById("account-id");
  const from = document.getElementById("from-account-id");
  const to = document.getElementById("to-account-id");
  const fa = document.getElementById("filter-account");
  const selMain = main.value;
  const selFrom = from.value;
  const selTo = to.value;
  const selFa = fa.value;

  fillAccountSelect(main, data, selMain, false);
  fillAccountSelect(from, data, selFrom, false);
  fillAccountSelect(to, data, selTo, false);

  fa.innerHTML = '<option value="">All accounts</option>';
  data.accounts.forEach((a) => {
    const o = document.createElement("option");
    o.value = a.id;
    o.textContent = a.name;
    fa.appendChild(o);
  });
  fa.value = selFa;
}

function updateCategoryFilter(data) {
  const sel = document.getElementById("filter-category");
  const prev = sel.value;
  sel.innerHTML = '<option value="">All categories</option>';
  collectCategories(data).forEach((c) => {
    const o = document.createElement("option");
    o.value = c;
    o.textContent = c;
    sel.appendChild(o);
  });
  if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function toggleTransactionFormType() {
  const type = document.getElementById("type").value;
  const rowAcc = document.getElementById("row-account");
  const rowCat = document.getElementById("row-category");
  const rowT1 = document.getElementById("row-transfer");
  const rowT2 = document.getElementById("row-transfer-to");
  const acc = document.getElementById("account-id");
  const cat = document.getElementById("category");
  const from = document.getElementById("from-account-id");
  const to = document.getElementById("to-account-id");

  if (type === "transfer") {
    rowAcc.classList.add("hidden");
    rowCat.classList.add("hidden");
    rowT1.classList.remove("hidden");
    rowT2.classList.remove("hidden");
    acc.removeAttribute("required");
    cat.removeAttribute("required");
    from.setAttribute("required", "");
    to.setAttribute("required", "");
  } else {
    rowAcc.classList.remove("hidden");
    rowCat.classList.remove("hidden");
    rowT1.classList.add("hidden");
    rowT2.classList.add("hidden");
    acc.setAttribute("required", "");
    cat.setAttribute("required", "");
    from.removeAttribute("required");
    to.removeAttribute("required");
  }
}

function getFilteredList(data) {
  const ym = getPeriodMonth();
  const accountId = document.getElementById("filter-account").value;
  const category = document.getElementById("filter-category").value;
  const fType = document.getElementById("filter-type").value;

  let list = data.transactions.filter((t) => monthKeyFromDate(t.date) === ym);
  if (accountId) {
    list = list.filter((t) => transactionUsesAccount(t, accountId));
  }
  if (category) {
    list = list.filter((t) => (t.category || "") === category);
  }
  if (fType) {
    list = list.filter((t) => t.type === fType);
  }
  return list.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

function renderDashboard(data) {
  const ym = getPeriodMonth();
  const monthTx = transactionsForMonth(data, ym);
  const income = monthTx.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0);
  const expense = monthTx.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0);
  const net = income - expense;

  document.getElementById("dashboard-period").textContent = monthLabel(ym);
  document.getElementById("stat-income").textContent = formatMoney(income);
  document.getElementById("stat-expense").textContent = formatMoney(expense);
  const netEl = document.getElementById("stat-net");
  netEl.textContent = formatMoney(net);
  netEl.classList.remove("stat-income", "stat-expense");
  if (net > 0) netEl.classList.add("stat-income");
  else if (net < 0) netEl.classList.add("stat-expense");

  const topEl = document.getElementById("top-categories");
  const topEmpty = document.getElementById("top-categories-empty");
  const expenses = monthTx.filter((t) => t.type === "expense");
  const byCat = new Map();
  expenses.forEach((t) => {
    const c = (t.category && t.category.trim()) || "Uncategorized";
    byCat.set(c, (byCat.get(c) || 0) + t.amount);
  });
  const sorted = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max = sorted.length ? sorted[0][1] : 0;

  topEl.innerHTML = "";
  if (sorted.length === 0) {
    topEmpty.classList.remove("hidden");
  } else {
    topEmpty.classList.add("hidden");
    sorted.forEach(([name, amt]) => {
      const pct = max > 0 ? Math.round((amt / max) * 100) : 0;
      const row = document.createElement("div");
      row.className = "top-cat-row";
      row.innerHTML = `
        <div class="top-cat-label">
          <span>${escapeHtml(name)}</span>
          <span class="top-cat-amt">${escapeHtml(formatMoney(amt))}</span>
        </div>
        <div class="top-cat-bar-wrap"><div class="top-cat-bar" style="width:${pct}%"></div></div>
      `;
      topEl.appendChild(row);
    });
  }

  const balList = document.getElementById("balance-list");
  balList.innerHTML = "";
  data.accounts.forEach((a) => {
    const b = accountBalance(data, a.id);
    const li = document.createElement("li");
    li.className = "balance-item";
    li.innerHTML = `
      <span class="balance-name">${escapeHtml(a.name)}</span>
      <span class="balance-amt ${b >= 0 ? "positive" : "negative"}">${escapeHtml(formatMoney(b))}</span>
    `;
    balList.appendChild(li);
  });
}

function renderTransactionList(data) {
  const listEl = document.getElementById("transaction-list");
  const emptyEl = document.getElementById("empty-state");
  const list = getFilteredList(data);

  listEl.innerHTML = "";
  if (list.length === 0) {
    emptyEl.classList.remove("hidden");
    return;
  }
  emptyEl.classList.add("hidden");

  list.forEach((t) => {
    const li = document.createElement("li");
    li.className = "transaction-item";
    let amountHtml = "";
    let metaHtml = "";

    if (t.type === "transfer") {
      const fromN = accountName(data, t.fromAccountId);
      const toN = accountName(data, t.toAccountId);
      metaHtml = `
        <div class="transaction-meta">
          <span class="transaction-date">${escapeHtml(formatDisplayDate(t.date))}</span>
          <span class="transaction-category transfer-pill">Transfer</span>
        </div>
        <p class="transaction-note">${escapeHtml(fromN)} → ${escapeHtml(toN)}</p>
        ${t.note ? `<p class="transaction-note subtle">${escapeHtml(t.note)}</p>` : ""}
      `;
      amountHtml = `<div class="transaction-amount transfer-amt">↔ ${escapeHtml(formatMoney(t.amount))}</div>`;
    } else {
      const sign = t.type === "income" ? "+" : "−";
      const amountClass = t.type === "income" ? "income" : "expense";
      const accN = accountName(data, t.accountId);
      metaHtml = `
        <div class="transaction-meta">
          <span class="transaction-date">${escapeHtml(formatDisplayDate(t.date))}</span>
          <span class="transaction-category">${escapeHtml(t.category || "—")}</span>
          <span class="transaction-account">${escapeHtml(accN)}</span>
        </div>
        ${t.note ? `<p class="transaction-note">${escapeHtml(t.note)}</p>` : ""}
      `;
      amountHtml = `<div class="transaction-amount ${amountClass}">${sign}${escapeHtml(formatMoney(t.amount))}</div>`;
    }

    li.innerHTML = `
      <div class="transaction-main">${metaHtml}</div>
      ${amountHtml}
      <div class="transaction-actions">
        <button type="button" class="btn btn-small btn-edit" data-action="edit" data-id="${escapeHtml(t.id)}">Edit</button>
        <button type="button" class="btn btn-small btn-delete" data-action="delete" data-id="${escapeHtml(t.id)}">Delete</button>
      </div>
    `;
    listEl.appendChild(li);
  });
}

function renderAccountsList(data) {
  const ul = document.getElementById("accounts-list");
  const empty = document.getElementById("accounts-empty");
  ul.innerHTML = "";
  if (data.accounts.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  data.accounts.forEach((a) => {
    const bal = accountBalance(data, a.id);
    const txCount = countTransactionsForAccount(data, a.id);
    const li = document.createElement("li");
    li.className = "account-card";
    li.dataset.accountId = a.id;
    li.innerHTML = `
      <div class="account-card-body">
        <label class="sr-only" for="acc-name-${escapeHtml(a.id)}">Account name</label>
        <input type="text" class="account-name-input" id="acc-name-${escapeHtml(a.id)}" value="${escapeHtml(a.name)}" maxlength="80" />
        <div class="account-meta">
          <span>Opening: ${formatMoney(Number(a.openingBalance) || 0)}</span>
          <span class="account-bal ${bal >= 0 ? "positive" : "negative"}">Balance: ${formatMoney(bal)}</span>
        </div>
        <div class="account-edit-row">
          <label class="small-label" for="acc-open-${escapeHtml(a.id)}">Set opening balance</label>
          <input type="number" class="account-opening-input" id="acc-open-${escapeHtml(a.id)}" step="0.01" value="${Number(a.openingBalance) || 0}" />
          <button type="button" class="btn btn-small btn-primary" data-save-account="${escapeHtml(a.id)}">Save changes</button>
        </div>
        <p class="account-tx-hint">${txCount} transaction(s) linked</p>
        <button type="button" class="btn btn-small btn-delete" data-delete-account="${escapeHtml(a.id)}" ${txCount > 0 ? "disabled" : ""}>Delete account</button>
      </div>
    `;
    ul.appendChild(li);
  });
}

function renderCategoriesManage(data) {
  const ul = document.getElementById("categories-manage-list");
  const empty = document.getElementById("categories-manage-empty");
  const used = collectUsedCategories(data);
  const custom = used.filter((c) => !DEFAULT_CATEGORIES.includes(c));

  ul.innerHTML = "";
  if (custom.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  custom.forEach((name) => {
    const count = data.transactions.filter(
      (t) => t.type !== "transfer" && (t.category || "") === name
    ).length;
    const li = document.createElement("li");
    li.className = "manage-row";
    li.innerHTML = `
      <span class="manage-name">${escapeHtml(name)}</span>
      <span class="manage-count">${count} use(s)</span>
      <input type="text" class="manage-rename-input" data-old-name="${escapeHtml(name)}" placeholder="New name" maxlength="60" />
      <button type="button" class="btn btn-small btn-edit" data-rename-cat="${escapeHtml(name)}">Rename</button>
      <button type="button" class="btn btn-small btn-ghost" data-merge-cat="${escapeHtml(name)}">Merge to Other</button>
    `;
    ul.appendChild(li);
  });
}

function refreshAll() {
  const data = loadAppData();
  const transferOpt = document.querySelector('#type option[value="transfer"]');
  if (transferOpt) {
    if (data.accounts.length < 2) {
      transferOpt.disabled = true;
      if (document.getElementById("type").value === "transfer") {
        document.getElementById("type").value = "expense";
      }
    } else {
      transferOpt.disabled = false;
    }
  }

  populateCategoryDatalist(data);
  updateAccountSelects(data);
  const fromSel = document.getElementById("from-account-id");
  const toSel = document.getElementById("to-account-id");
  if (
    data.accounts.length >= 2 &&
    fromSel.value &&
    toSel.value &&
    fromSel.value === toSel.value
  ) {
    const other = data.accounts.find((a) => a.id !== fromSel.value);
    if (other) toSel.value = other.id;
  }
  updateCategoryFilter(data);
  toggleTransactionFormType();
  renderDashboard(data);
  renderTransactionList(data);
  renderAccountsList(data);
  renderCategoriesManage(data);
}

function resetTransactionForm(data) {
  document.getElementById("transaction-form").reset();
  document.getElementById("edit-id").value = "";
  document.getElementById("date").value = todayIso();
  document.getElementById("category").value = "Other";
  document.getElementById("submit-btn").textContent = "Save";
  document.getElementById("cancel-edit").classList.add("hidden");
  updateAccountSelects(data);
  toggleTransactionFormType();
}

function showView(name) {
  document.querySelectorAll(".view").forEach((v) => {
    const show = v.id === `view-${name}`;
    v.classList.toggle("hidden", !show);
    v.hidden = !show;
  });
  document.querySelectorAll(".tab").forEach((btn) => {
    const on = btn.dataset.view === name;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
}

function buildTransactionFromForm(editId, data) {
  const date = document.getElementById("date").value;
  const type = document.getElementById("type").value;
  const amount = parseAmount(document.getElementById("amount").value);
  const note = document.getElementById("note").value.trim();

  if (!date || Number.isNaN(amount)) return null;

  if (type === "transfer") {
    if (data.accounts.length < 2) return null;
    const fromId = document.getElementById("from-account-id").value;
    const toId = document.getElementById("to-account-id").value;
    if (!fromId || !toId || fromId === toId) return null;
    return {
      id: editId || uid(),
      date,
      type: "transfer",
      amount,
      fromAccountId: fromId,
      toAccountId: toId,
      note,
      createdAt: editId ? data.transactions.find((x) => x.id === editId)?.createdAt || Date.now() : Date.now(),
    };
  }

  const category = document.getElementById("category").value.trim();
  const accountId = document.getElementById("account-id").value;
  if (!category || !accountId) return null;

  return {
    id: editId || uid(),
    date,
    type,
    amount,
    accountId,
    category,
    note,
    createdAt: editId ? data.transactions.find((x) => x.id === editId)?.createdAt || Date.now() : Date.now(),
  };
}

function init() {
  let data = loadAppData();
  setPeriodMonth(currentMonthKey());
  document.getElementById("date").value = todayIso();

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      showView(btn.dataset.view);
    });
  });

  document.getElementById("period-month").addEventListener("change", () => {
    refreshAll();
  });

  document.getElementById("type").addEventListener("change", () => {
    toggleTransactionFormType();
  });

  document.getElementById("transaction-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    data = loadAppData();
    const editId = document.getElementById("edit-id").value.trim();
    const tx = buildTransactionFromForm(editId || null, data);
    if (!tx) return;

    if (editId) {
      const idx = data.transactions.findIndex((t) => t.id === editId);
      if (idx === -1) return;
      data.transactions[idx] = tx;
    } else {
      data.transactions.push(tx);
    }
    try {
      await saveAppData(data);
    } catch (err) {
      alert(err.message || "Could not save.");
      return;
    }
    resetTransactionForm(data);
    setPeriodMonth(monthKeyFromDate(tx.date));
    refreshAll();
  });

  document.getElementById("cancel-edit").addEventListener("click", () => {
    data = loadAppData();
    resetTransactionForm(data);
    refreshAll();
  });

  ["filter-account", "filter-category", "filter-type"].forEach((id) => {
    document.getElementById(id).addEventListener("change", () => {
      renderTransactionList(loadAppData());
    });
  });

  document.getElementById("transaction-list").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    data = loadAppData();
    const id = btn.getAttribute("data-id");
    const action = btn.getAttribute("data-action");
    const t = data.transactions.find((x) => x.id === id);
    if (!t) return;

    if (action === "delete") {
      if (!confirm("Delete this transaction?")) return;
      data.transactions = data.transactions.filter((x) => x.id !== id);
      try {
        await saveAppData(data);
      } catch (err) {
        alert(err.message || "Could not save.");
        return;
      }
      resetTransactionForm(data);
      refreshAll();
      return;
    }

    if (action === "edit") {
      document.getElementById("edit-id").value = t.id;
      document.getElementById("date").value = t.date;
      document.getElementById("type").value = t.type;
      document.getElementById("amount").value = String(t.amount);
      document.getElementById("note").value = t.note || "";
      document.getElementById("submit-btn").textContent = "Update";
      document.getElementById("cancel-edit").classList.remove("hidden");
      updateAccountSelects(data);
      if (t.type === "transfer") {
        document.getElementById("from-account-id").value = t.fromAccountId;
        document.getElementById("to-account-id").value = t.toAccountId;
        document.getElementById("category").value = "";
      } else {
        document.getElementById("account-id").value = t.accountId;
        document.getElementById("category").value = t.category || "";
      }
      toggleTransactionFormType();
      populateCategoryDatalist(data);
      document.getElementById("date").focus();
    }
  });

  document.getElementById("account-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    data = loadAppData();
    const name = document.getElementById("new-account-name").value.trim();
    const opening = parseAmount(document.getElementById("new-account-opening").value);
    if (!name || Number.isNaN(opening)) return;
    data.accounts.push({
      id: uid(),
      name,
      openingBalance: opening,
      createdAt: Date.now(),
    });
    try {
      await saveAppData(data);
    } catch (err) {
      alert(err.message || "Could not save.");
      return;
    }
    document.getElementById("account-form").reset();
    document.getElementById("new-account-opening").value = "0";
    refreshAll();
  });

  document.getElementById("accounts-list").addEventListener("click", async (e) => {
    const saveBtn = e.target.closest("[data-save-account]");
    const delBtn = e.target.closest("[data-delete-account]");
    data = loadAppData();

    if (saveBtn) {
      const aid = saveBtn.getAttribute("data-save-account");
      const card = saveBtn.closest(".account-card");
      const newName = card.querySelector(".account-name-input").value.trim();
      const openVal = parseAmount(card.querySelector(".account-opening-input").value);
      if (!newName || Number.isNaN(openVal)) return;
      const acc = data.accounts.find((a) => a.id === aid);
      if (!acc) return;
      acc.name = newName;
      acc.openingBalance = openVal;
      try {
        await saveAppData(data);
      } catch (err) {
        alert(err.message || "Could not save.");
        return;
      }
      refreshAll();
      return;
    }

    if (delBtn && !delBtn.disabled) {
      const aid = delBtn.getAttribute("data-delete-account");
      if (countTransactionsForAccount(data, aid) > 0) {
        alert("Cannot delete an account that has transactions. Delete or edit those first.");
        return;
      }
      if (data.accounts.length <= 1) {
        alert("Keep at least one account.");
        return;
      }
      if (!confirm("Delete this account?")) return;
      data.accounts = data.accounts.filter((a) => a.id !== aid);
      try {
        await saveAppData(data);
      } catch (err) {
        alert(err.message || "Could not save.");
        return;
      }
      refreshAll();
    }
  });

  document.getElementById("categories-manage-list").addEventListener("click", async (e) => {
    const renameBtn = e.target.closest("[data-rename-cat]");
    const mergeBtn = e.target.closest("[data-merge-cat]");
    data = loadAppData();

    if (renameBtn) {
      const oldName = renameBtn.getAttribute("data-rename-cat");
      const row = renameBtn.closest(".manage-row");
      const input = row.querySelector(".manage-rename-input");
      const newName = input.value.trim();
      if (!newName || newName === oldName) return;
      data.transactions.forEach((t) => {
        if (t.type !== "transfer" && (t.category || "") === oldName) {
          t.category = newName;
        }
      });
      try {
        await saveAppData(data);
      } catch (err) {
        alert(err.message || "Could not save.");
        return;
      }
      refreshAll();
      return;
    }

    if (mergeBtn) {
      const name = mergeBtn.getAttribute("data-merge-cat");
      if (!confirm(`Move all "${name}" transactions to category "Other"?`)) return;
      data.transactions.forEach((t) => {
        if (t.type !== "transfer" && (t.category || "") === name) {
          t.category = "Other";
        }
      });
      try {
        await saveAppData(data);
      } catch (err) {
        alert(err.message || "Could not save.");
        return;
      }
      refreshAll();
    }
  });

  document.getElementById("btn-export").addEventListener("click", () => {
    data = loadAppData();
    const payload = {
      exportedAt: new Date().toISOString(),
      version: 2,
      accounts: data.accounts,
      transactions: data.transactions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `finance-backup-${currentMonthKey()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById("import-file").addEventListener("change", (ev) => {
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.transactions)) {
          alert("Invalid backup file.");
          return;
        }
        if (
          !confirm(
            "Restore this backup? All current data in this app will be replaced."
          )
        ) {
          return;
        }
        const accounts = parsed.accounts.length ? parsed.accounts : [defaultAccount()];
        const idSet = new Set(accounts.map((a) => a.id));
        const fallbackId = accounts[0].id;
        const transactions = parsed.transactions.map((t) => {
          const copy = { ...t };
          if (copy.type === "transfer") {
            if (!idSet.has(copy.fromAccountId)) copy.fromAccountId = fallbackId;
            if (!idSet.has(copy.toAccountId)) copy.toAccountId = fallbackId;
          } else if (!idSet.has(copy.accountId)) {
            copy.accountId = fallbackId;
          }
          return copy;
        });
        const next = normalizeLoadedState({
          version: 2,
          accounts,
          transactions,
        });
        try {
          await saveAppData(next);
        } catch (err) {
          alert(err.message || "Could not save.");
          return;
        }
        data = next;
        setPeriodMonth(currentMonthKey());
        resetTransactionForm(data);
        refreshAll();
      } catch {
        alert("Could not read that file.");
      }
    };
    reader.readAsText(file);
  });

  showView("dashboard");
  resetTransactionForm(data);
  refreshAll();
}

async function main() {
  await bootstrapStorage();
  init();
}

main().catch((err) => {
  console.error(err);
  const el = document.getElementById("storage-note");
  if (el) el.textContent = "Could not initialize storage. Try refreshing the page.";
});
