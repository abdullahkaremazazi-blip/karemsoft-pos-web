import {
  buildDemoDataset,
  buildUtf8BomCsv,
  computeKpis,
  computeLowStockAlerts
} from "./backoffice-logic.mjs";

const state = {
  tab: "dashboard",
  mode: "demo", // "demo" | "live"
  data: buildDemoDataset(),
  invoiceSearch: "",
  invoiceMethodFilter: "ALL",
  inventorySearch: "",
  inventoryLowOnly: false,
  customerSearch: ""
};

const viewContainer = document.getElementById("viewContainer");
const storeTitleEl = document.getElementById("storeTitle");
const storeSubtitleEl = document.getElementById("storeSubtitle");
const connectionStatusEl = document.getElementById("connectionStatus");
const navLowStockBadge = document.getElementById("navLowStockBadge");
const firebaseModal = document.getElementById("firebaseModal");

function fmtMoney(amount) {
  const sym = state.data.currencySymbol || "ر.ي";
  return `${Number(amount || 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${sym}`;
}

function fmtDate(ms) {
  if (!ms) return "—";
  return new Date(Number(ms)).toLocaleString("ar-YE", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function downloadCsv(filename, csvText) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function paymentLabel(method) {
  switch (String(method || "CASH").toUpperCase()) {
    case "CARD": return "بطاقة / إلكتروني";
    case "CREDIT": return "آجل";
    default: return "نقدي";
  }
}

function renderDashboard(kpis, lowAlerts) {
  const maxDay = Math.max(1, ...kpis.dailySalesSeries.map((d) => d.amount));
  const totalPay = Math.max(1, kpis.paymentBreakdown.CASH + kpis.paymentBreakdown.CARD + kpis.paymentBreakdown.CREDIT);

  return `
    <div class="kpi-grid">
      <div class="card">
        <div class="kpi-label">صافي المبيعات</div>
        <div class="kpi-value">${fmtMoney(kpis.totalNetSales)}</div>
        <div class="kpi-sub">${kpis.invoiceCount} فاتورة رسمية (دون عروض الأسعار)</div>
      </div>
      <div class="card">
        <div class="kpi-label">صافي الربح التقديري</div>
        <div class="kpi-value" style="color:var(--success)">${fmtMoney(kpis.netProfit)}</div>
        <div class="kpi-sub">مجمل الربح: ${fmtMoney(kpis.grossProfit)} | المصروفات: ${fmtMoney(kpis.totalExpenses)}</div>
      </div>
      <div class="card">
        <div class="kpi-label">قيمة المخزون (بالتكلفة)</div>
        <div class="kpi-value">${fmtMoney(kpis.inventoryValue)}</div>
        <div class="kpi-sub">نواقص: ${kpis.lowStockCount} (نفد منها: ${kpis.outOfStockCount})</div>
      </div>
      <div class="card">
        <div class="kpi-label">إجمالي ذمم العملاء</div>
        <div class="kpi-value" style="color:var(--warning)">${fmtMoney(kpis.totalReceivables)}</div>
        <div class="kpi-sub">${state.data.customers.length} عميل مسجل</div>
      </div>
    </div>

    <div class="grid-2" style="margin-top:16px">
      <div class="card">
        <div class="section-header"><h3>المبيعات اليومية (آخر 7 أيام)</h3></div>
        <div class="chart-bars">
          ${kpis.dailySalesSeries.map((d) => {
            const pct = Math.max(6, Math.round((d.amount / maxDay) * 100));
            return `
              <div class="bar-col">
                <span class="bar-val">${Math.round(d.amount).toLocaleString("en-US")}</span>
                <div class="bar-fill" style="height:${pct}%"></div>
                <span class="bar-label">${escapeHtml(d.date.slice(5))}</span>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <div class="card">
        <div class="section-header"><h3>توزيع طرق الدفع وتنبيهات النواقص</h3></div>
        ${[
          ["نقدي", kpis.paymentBreakdown.CASH, "var(--success)"],
          ["بطاقة / إلكتروني", kpis.paymentBreakdown.CARD, "var(--electric-blue)"],
          ["آجل", kpis.paymentBreakdown.CREDIT, "var(--warning)"]
        ].map(([label, val, color]) => {
          const pct = Math.round((val / totalPay) * 100);
          return `
            <div class="progress-row">
              <div class="progress-head"><span>${label}</span><span>${fmtMoney(val)} (${pct}%)</span></div>
              <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${color}"></div></div>
            </div>
          `;
        }).join("")}
        <hr style="border:none;border-top:1px solid var(--border);margin:12px 0" />
        <div style="font-size:12px;font-weight:800;margin-bottom:6px">أهم الأصناف المطلوبة للطلب (${lowAlerts.length}):</div>
        ${lowAlerts.slice(0, 3).map((a) => `
          <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0">
            <span>${escapeHtml(a.name)}</span>
            <span class="badge ${a.urgency === "CRITICAL" ? "badge-error" : "badge-warning"}">
              متوفر ${a.stock} • اطلب ${a.recommendedQty}
            </span>
          </div>
        `).join("") || `<div style="font-size:12px;color:var(--muted)">لا توجد نواقص حالياً.</div>`}
      </div>
    </div>
  `;
}

function renderInvoices() {
  const q = state.invoiceSearch.trim().toLowerCase();
  const rows = state.data.invoices.filter((inv) => {
    if (state.invoiceMethodFilter !== "ALL" && String(inv.paymentMethod || "CASH").toUpperCase() !== state.invoiceMethodFilter) {
      return false;
    }
    if (!q) return true;
    return String(inv.invoiceNumber || "").includes(q) ||
      String(inv.customerName || "").toLowerCase().includes(q) ||
      String(inv.createdBy || "").toLowerCase().includes(q);
  });

  return `
    <div class="card">
      <div class="section-header">
        <h3>المبيعات والفواتير (${rows.length})</h3>
        <div class="controls">
          <input id="invoiceSearchInput" value="${escapeHtml(state.invoiceSearch)}" placeholder="بحث برقم الفاتورة أو العميل..." />
          <select id="invoiceMethodSelect">
            <option value="ALL" ${state.invoiceMethodFilter === "ALL" ? "selected" : ""}>كل طرق الدفع</option>
            <option value="CASH" ${state.invoiceMethodFilter === "CASH" ? "selected" : ""}>نقدي</option>
            <option value="CARD" ${state.invoiceMethodFilter === "CARD" ? "selected" : ""}>بطاقة</option>
            <option value="CREDIT" ${state.invoiceMethodFilter === "CREDIT" ? "selected" : ""}>آجل</option>
          </select>
          <button id="exportInvoicesCsvBtn" class="btn btn-primary">تصدير Excel CSV</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>التاريخ</th>
              <th>العميل</th>
              <th>الكاشير</th>
              <th>الدفع</th>
              <th>الصافي</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((inv) => `
              <tr>
                <td><strong>#${escapeHtml(inv.invoiceNumber)}</strong></td>
                <td>${fmtDate(inv.date)}</td>
                <td>${escapeHtml(inv.customerName || "عميل نقدي")}</td>
                <td>${escapeHtml(inv.createdBy || "—")}</td>
                <td><span class="badge badge-info">${paymentLabel(inv.paymentMethod)}</span></td>
                <td><strong>${Number(inv.finalAmount || 0).toLocaleString("en-US")} ${escapeHtml(inv.currency || "YER")}</strong></td>
                <td>${inv.isQuotation ? `<span class="badge badge-warning">عرض سعر</span>` : `<span class="badge badge-success">معتمدة</span>`}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderInventory(lowAlerts) {
  const q = state.inventorySearch.trim().toLowerCase();
  const lowMap = new Map(lowAlerts.map((a) => [a.id, a]));
  const rows = state.data.products.filter((p) => {
    if (state.inventoryLowOnly && !lowMap.has(p.id)) return false;
    if (!q) return true;
    return String(p.name || "").toLowerCase().includes(q) ||
      String(p.barcode || "").toLowerCase().includes(q) ||
      String(p.category || "").toLowerCase().includes(q);
  });

  return `
    <div class="card">
      <div class="section-header">
        <h3>المخزون واقتراحات إعادة الطلب (${rows.length})</h3>
        <div class="controls">
          <input id="inventorySearchInput" value="${escapeHtml(state.inventorySearch)}" placeholder="بحث بالاسم أو الباركود..." />
          <label style="font-size:12px;display:flex;align-items:center;gap:4px">
            <input type="checkbox" id="inventoryLowOnlyCheck" ${state.inventoryLowOnly ? "checked" : ""} />
            النواقص فقط (${lowAlerts.length})
          </label>
          <button id="exportInventoryCsvBtn" class="btn btn-primary">تصدير جرد Excel CSV</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>الباركود</th>
              <th>الصنف</th>
              <th>التصنيف</th>
              <th>سعر الشراء</th>
              <th>سعر البيع</th>
              <th>المتوفر</th>
              <th>الحالة / الطلب المقترح</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((p) => {
              const alert = lowMap.get(p.id);
              const badge = !alert
                ? `<span class="badge badge-success">متوفر</span>`
                : alert.urgency === "CRITICAL"
                  ? `<span class="badge badge-error">نفد • اطلب ${alert.recommendedQty}</span>`
                  : `<span class="badge badge-warning">منخفض • اطلب ${alert.recommendedQty}</span>`;
              return `
                <tr>
                  <td>${escapeHtml(p.barcode)}</td>
                  <td><strong>${escapeHtml(p.name)}</strong></td>
                  <td>${escapeHtml(p.category || "عام")}</td>
                  <td>${Number(p.buyPrice || 0).toLocaleString("en-US")}</td>
                  <td><strong>${Number(p.sellPrice || 0).toLocaleString("en-US")}</strong></td>
                  <td>${p.stock} ${escapeHtml(p.unit || "حبة")}</td>
                  <td>${badge}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderCustomers() {
  const q = state.customerSearch.trim().toLowerCase();
  const rows = state.data.customers.filter((c) => {
    if (!q) return true;
    return String(c.name || "").toLowerCase().includes(q) || String(c.phone || "").includes(q);
  });

  return `
    <div class="card">
      <div class="section-header">
        <h3>العملاء والذمم المدينة (${rows.length})</h3>
        <div class="controls">
          <input id="customerSearchInput" value="${escapeHtml(state.customerSearch)}" placeholder="بحث باسم العميل أو الهاتف..." />
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>اسم العميل</th>
              <th>الهاتف</th>
              <th>الرصيد المستحق</th>
              <th>حد الائتمان</th>
              <th>نقاط الولاء</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((c) => `
              <tr>
                <td><strong>${escapeHtml(c.name)}</strong></td>
                <td>${escapeHtml(c.phone || "—")}</td>
                <td><strong style="color:${Number(c.balance) > 0 ? "var(--error)" : "var(--success)"}">${fmtMoney(c.balance)}</strong></td>
                <td>${c.creditLimit ? fmtMoney(c.creditLimit) : "غير محدد"}</td>
                <td><span class="badge badge-info">${c.loyaltyPoints || 0} نقطة</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderShiftsAndAudit() {
  return `
    <div class="grid-2">
      <div class="card">
        <div class="section-header"><h3>الورديات ومطابقة الصندوق (${state.data.shifts.length})</h3></div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>الكاشير</th><th>البداية</th><th>مبيعات نقدية</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              ${state.data.shifts.map((s) => `
                <tr>
                  <td><strong>${escapeHtml(s.cashierName || "—")}</strong></td>
                  <td>${fmtDate(s.startTime)}</td>
                  <td>${fmtMoney(s.cashSales)}</td>
                  <td><span class="badge ${s.status === "OPEN" ? "badge-success" : "badge-info"}">${s.status === "OPEN" ? "مفتوحة" : "مغلقة"}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="section-header"><h3>سجل التدقيق والأمان (${state.data.auditLogs.length})</h3></div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>الحدث</th><th>المستخدم</th><th>التفاصيل</th></tr>
            </thead>
            <tbody>
              ${state.data.auditLogs.map((a) => `
                <tr>
                  <td><span class="badge badge-warning">${escapeHtml(a.actionType)}</span></td>
                  <td>${escapeHtml(a.actorName || "—")}</td>
                  <td style="font-size:12px">${escapeHtml(a.details)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function render() {
  const kpis = computeKpis(state.data);
  const lowAlerts = computeLowStockAlerts(state.data.products);

  storeTitleEl.textContent = state.data.storeName || "كريم ستور — لوحة المالك";
  storeSubtitleEl.textContent = state.mode === "live"
    ? "متصل مباشرة بقاعدة Firestore السحابية"
    : "وضع المعاينة التفاعلي — اضغط «ربط Firebase السحابي» لعرض بيانات متجرك الحية";

  if (lowAlerts.length > 0) {
    navLowStockBadge.style.display = "inline-block";
    navLowStockBadge.textContent = String(lowAlerts.length);
  } else {
    navLowStockBadge.style.display = "none";
  }

  if (state.tab === "dashboard") {
    viewContainer.innerHTML = renderDashboard(kpis, lowAlerts);
  } else if (state.tab === "invoices") {
    viewContainer.innerHTML = renderInvoices();
    document.getElementById("invoiceSearchInput")?.addEventListener("input", (e) => {
      state.invoiceSearch = e.target.value;
      render();
    });
    document.getElementById("invoiceMethodSelect")?.addEventListener("change", (e) => {
      state.invoiceMethodFilter = e.target.value;
      render();
    });
    document.getElementById("exportInvoicesCsvBtn")?.addEventListener("click", () => {
      const csv = buildUtf8BomCsv(
        ["رقم الفاتورة", "التاريخ", "العميل", "الكاشير", "طريقة الدفع", "الصافي", "العملة"],
        state.data.invoices.map((i) => [i.invoiceNumber, fmtDate(i.date), i.customerName || "عميل نقدي", i.createdBy || "", paymentLabel(i.paymentMethod), i.finalAmount, i.currency || "YER"])
      );
      downloadCsv("karemsoft_invoices.csv", csv);
    });
  } else if (state.tab === "inventory") {
    viewContainer.innerHTML = renderInventory(lowAlerts);
    document.getElementById("inventorySearchInput")?.addEventListener("input", (e) => {
      state.inventorySearch = e.target.value;
      render();
    });
    document.getElementById("inventoryLowOnlyCheck")?.addEventListener("change", (e) => {
      state.inventoryLowOnly = e.target.checked;
      render();
    });
    document.getElementById("exportInventoryCsvBtn")?.addEventListener("click", () => {
      const csv = buildUtf8BomCsv(
        ["الباركود", "اسم المنتج", "سعر الشراء", "سعر البيع", "المخزون", "الحد الأدنى", "الوحدة", "التصنيف", "العملة"],
        state.data.products.map((p) => [p.barcode, p.name, p.buyPrice, p.sellPrice, p.stock, p.minStock, p.unit, p.category, p.priceCurrency || "YER"])
      );
      downloadCsv("karemsoft_inventory.csv", csv);
    });
  } else if (state.tab === "customers") {
    viewContainer.innerHTML = renderCustomers();
    document.getElementById("customerSearchInput")?.addEventListener("input", (e) => {
      state.customerSearch = e.target.value;
      render();
    });
  } else {
    viewContainer.innerHTML = renderShiftsAndAudit();
  }
}

async function connectLiveFirebase() {
  const storeId = document.getElementById("storeIdInput").value.trim();
  const databaseId = document.getElementById("databaseIdInput").value.trim();
  const rawConfig = document.getElementById("firebaseConfigInput").value.trim();
  if (!storeId || !rawConfig) {
    alert("يرجى إدخال معرّف المتجر وإعدادات Firebase Web App بصيغة JSON.");
    return;
  }

  let firebaseConfig;
  try {
    firebaseConfig = JSON.parse(rawConfig);
  } catch {
    alert("صيغة JSON لإعدادات Firebase غير صالحة.");
    return;
  }

  try {
    const [{ initializeApp }, { getAuth, GoogleAuthProvider, signInWithPopup }, { getFirestore, collection, getDocs, limit, query }] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
      import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")
    ]);

    const app = initializeApp(firebaseConfig, `karemsoft-${Date.now()}`);
    const auth = getAuth(app);
    await signInWithPopup(auth, new GoogleAuthProvider());
    const db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);

    const loadCol = async (name) => {
      const snap = await getDocs(query(collection(db, "shops", storeId, name), limit(250)));
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    };

    const [invoices, products, customers, expenses, shifts, auditLogs] = await Promise.all([
      loadCol("invoices"),
      loadCol("products"),
      loadCol("customers"),
      loadCol("expenses"),
      loadCol("shifts"),
      loadCol("audit_logs")
    ]);

    state.mode = "live";
    state.data = {
      storeName: `متجر ${storeId} (مباشر ☁️)`,
      currencySymbol: "ر.ي",
      invoices,
      products,
      customers,
      expenses,
      shifts,
      auditLogs
    };
    connectionStatusEl.className = "badge badge-success";
    connectionStatusEl.textContent = `متصل: ${storeId}`;
    firebaseModal.classList.remove("open");
    render();
  } catch (err) {
    alert(`تعذر الاتصال بـ Firebase: ${err?.message || err}`);
  }
}

document.getElementById("sidebarNav").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-tab]");
  if (!btn) return;
  state.tab = btn.dataset.tab;
  document.querySelectorAll("#sidebarNav button").forEach((b) => b.classList.toggle("active", b === btn));
  render();
});

document.getElementById("toggleThemeBtn").addEventListener("click", () => {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
});

document.getElementById("refreshDataBtn").addEventListener("click", () => {
  if (state.mode === "demo") {
    state.data = buildDemoDataset();
  }
  render();
});

document.getElementById("openFirebaseModalBtn").addEventListener("click", () => {
  firebaseModal.classList.add("open");
});

document.getElementById("closeFirebaseModalBtn").addEventListener("click", () => {
  firebaseModal.classList.remove("open");
});

document.getElementById("useDemoModeBtn").addEventListener("click", () => {
  state.mode = "demo";
  state.data = buildDemoDataset();
  connectionStatusEl.className = "badge badge-warning";
  connectionStatusEl.textContent = "وضع المعاينة التجريبي";
  firebaseModal.classList.remove("open");
  render();
});

document.getElementById("connectFirebaseBtn").addEventListener("click", connectLiveFirebase);

render();
