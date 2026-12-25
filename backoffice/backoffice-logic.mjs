/**
 * Pure analytics, KPI calculation, low-stock reorder, and UTF-8 BOM CSV export logic
 * shared between the KaremSoft POS Web Back-Office UI and Node unit tests.
 */

export function toNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function isOfficialInvoice(inv) {
  if (!inv) return false;
  if (inv.isQuotation === true) return false;
  if (String(inv.status || "").toUpperCase() === "CANCELLED") return false;
  return true;
}

export function computeKpis({
  invoices = [],
  products = [],
  customers = [],
  expenses = []
} = {}) {
  const officialInvoices = invoices.filter(isOfficialInvoice);

  let totalNetSales = 0;
  let totalCogs = 0;
  const paymentBreakdown = { CASH: 0, CARD: 0, CREDIT: 0 };
  const dailyMap = new Map();

  for (const inv of officialInvoices) {
    const rate = toNumber(inv.exchangeRateUsed, 1) || 1;
    const netInInvCurr = Math.max(0, toNumber(inv.finalAmount) - toNumber(inv.returnedAmount));
    const netBase = netInInvCurr * rate;
    const costBase = toNumber(inv.totalCost) * rate;

    totalNetSales += netBase;
    totalCogs += costBase;

    const method = String(inv.paymentMethod || "CASH").toUpperCase();
    if (Object.prototype.hasOwnProperty.call(paymentBreakdown, method)) {
      paymentBreakdown[method] += netBase;
    } else {
      paymentBreakdown.CASH += netBase;
    }

    const d = new Date(toNumber(inv.date, Date.now()));
    const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + netBase);
  }

  let totalExpenses = 0;
  for (const exp of expenses) {
    if (String(exp?.status || "").toUpperCase() === "CANCELLED") continue;
    const rate = toNumber(exp?.exchangeRateUsed, 1) || 1;
    totalExpenses += Math.max(0, toNumber(exp?.amount)) * rate;
  }

  let inventoryValue = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  for (const p of products) {
    const stock = Math.max(0, toNumber(p?.stock));
    const buyPrice = Math.max(0, toNumber(p?.buyPrice));
    const minStock = Math.max(0, toNumber(p?.minStock));
    inventoryValue += stock * buyPrice;
    if (minStock > 0 && stock <= minStock) {
      lowStockCount++;
      if (stock <= 0.0001) outOfStockCount++;
    }
  }

  let totalReceivables = 0;
  for (const c of customers) {
    const bal = toNumber(c?.balance);
    if (bal > 0) totalReceivables += bal;
  }

  const grossProfit = totalNetSales - totalCogs;
  const netProfit = grossProfit - totalExpenses;

  const dailySalesSeries = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-7)
    .map(([date, amount]) => ({ date, amount }));

  return {
    totalNetSales,
    totalCogs,
    grossProfit,
    totalExpenses,
    netProfit,
    invoiceCount: officialInvoices.length,
    inventoryValue,
    lowStockCount,
    outOfStockCount,
    totalReceivables,
    paymentBreakdown,
    dailySalesSeries
  };
}

export function computeLowStockAlerts(products = [], targetMultiplier = 2) {
  const mult = Math.max(1, toNumber(targetMultiplier, 2));
  return products
    .filter((p) => toNumber(p?.minStock) > 0 && toNumber(p?.stock) <= toNumber(p?.minStock))
    .map((p) => {
      const stock = Math.max(0, toNumber(p.stock));
      const minStock = toNumber(p.minStock);
      const buyPrice = Math.max(0, toNumber(p.buyPrice));
      const urgency = stock <= 0.0001 ? "CRITICAL" : "LOW";
      const recommendedQty = Math.ceil(Math.max(minStock * mult - stock, 1));
      return {
        id: p.id,
        name: p.name || "",
        barcode: p.barcode || "",
        unit: p.unit || "حبة",
        stock,
        minStock,
        urgency,
        recommendedQty,
        estimatedCost: recommendedQty * buyPrice
      };
    })
    .sort((a, b) => {
      if (a.urgency !== b.urgency) return a.urgency === "CRITICAL" ? -1 : 1;
      return a.stock - b.stock;
    });
}

export function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildUtf8BomCsv(headers, rows) {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return `\uFEFF${[headerLine, ...bodyLines].join("\n")}\n`;
}

export function buildDemoDataset(nowMs = Date.now()) {
  const day = 24 * 60 * 60 * 1000;
  return {
    storeName: "سوبرماركت كريم ستور (وضع المعاينة)",
    currencySymbol: "ر.ي",
    invoices: [
      { id: "inv-101", invoiceNumber: 101, date: nowMs - 4 * day, finalAmount: 42000, totalCost: 31000, returnedAmount: 0, paymentMethod: "CASH", currency: "YER", exchangeRateUsed: 1, customerName: "عميل نقدي", createdBy: "أحمد الكاشير" },
      { id: "inv-102", invoiceNumber: 102, date: nowMs - 3 * day, finalAmount: 68500, totalCost: 52000, returnedAmount: 0, paymentMethod: "CARD", currency: "YER", exchangeRateUsed: 1, customerName: "محل النور", createdBy: "أحمد الكاشير" },
      { id: "inv-103", invoiceNumber: 103, date: nowMs - 2 * day, finalAmount: 95000, totalCost: 71000, returnedAmount: 5000, paymentMethod: "CREDIT", currency: "YER", exchangeRateUsed: 1, customerName: "بقالة الأمل", createdBy: "سالم المدير" },
      { id: "inv-104", invoiceNumber: 104, date: nowMs - 1 * day, finalAmount: 120, totalCost: 85, returnedAmount: 0, paymentMethod: "CASH", currency: "SAR", exchangeRateUsed: 535, customerName: "عميل نقدي", createdBy: "أحمد الكاشير" },
      { id: "inv-105", invoiceNumber: 105, date: nowMs, finalAmount: 54000, totalCost: 40500, returnedAmount: 0, paymentMethod: "CASH", currency: "YER", exchangeRateUsed: 1, customerName: "أبو محمد", createdBy: "سالم المدير" },
      { id: "q-106", invoiceNumber: 106, date: nowMs, finalAmount: 250000, totalCost: 190000, returnedAmount: 0, paymentMethod: "CASH", currency: "YER", exchangeRateUsed: 1, isQuotation: true, customerName: "عرض سعر", createdBy: "سالم المدير" }
    ],
    products: [
      { id: "p-1", barcode: "690001", name: "سكر أبيض 10 كجم", category: "مواد غذائية", unit: "كيس", buyPrice: 8500, sellPrice: 9500, stock: 0, minStock: 5, priceCurrency: "YER" },
      { id: "p-2", barcode: "690002", name: "حليب ممتاز 1 لتر", category: "ألبان", unit: "حبة", buyPrice: 800, sellPrice: 1000, stock: 4, minStock: 10, priceCurrency: "YER" },
      { id: "p-3", barcode: "690003", name: "زيت طبخ 1.5 لتر", category: "مواد غذائية", unit: "عبوة", buyPrice: 2400, sellPrice: 2900, stock: 34, minStock: 8, priceCurrency: "YER" },
      { id: "p-4", barcode: "690004", name: "بن يمني فاخر 500جم", category: "مشروبات", unit: "علبة", buyPrice: 4000, sellPrice: 5200, stock: 18, minStock: 6, priceCurrency: "YER" }
    ],
    customers: [
      { id: "c-1", name: "بقالة الأمل", phone: "771234567", balance: 45000, creditLimit: 100000, loyaltyPoints: 240 },
      { id: "c-2", name: "محل النور التجاري", phone: "733456789", balance: 18500, creditLimit: 50000, loyaltyPoints: 110 },
      { id: "c-3", name: "أبو محمد", phone: "711223344", balance: 0, creditLimit: 20000, loyaltyPoints: 85 }
    ],
    expenses: [
      { id: "e-1", title: "فاتورة كهرباء المحل", amount: 15000, date: nowMs - 2 * day, exchangeRateUsed: 1 },
      { id: "e-2", title: "أجور توصيل بضاعة", amount: 8000, date: nowMs - 1 * day, exchangeRateUsed: 1 }
    ],
    shifts: [
      { id: "s-1", cashierName: "أحمد الكاشير", startTime: nowMs - 1 * day, endTime: nowMs - 12 * 3600000, startingCash: 20000, cashSales: 106200, actualCash: 126200, status: "CLOSED" },
      { id: "s-2", cashierName: "سالم المدير", startTime: nowMs - 4 * 3600000, endTime: null, startingCash: 25000, cashSales: 54000, actualCash: 0, status: "OPEN" }
    ],
    auditLogs: [
      { id: "a-1", actionType: "SPLIT_PAYMENT", actorName: "أحمد الكاشير", details: "نقدي: 30000 ر.ي + محفظة إلكترونية: 24000 ر.ي [مرجع: KR-9021]", timestamp: nowMs - 2 * 3600000 },
      { id: "a-2", actionType: "EDIT_PRICE", actorName: "سالم المدير", details: "تعديل سعر سكر أبيض 10 كجم من 9000 إلى 9500", timestamp: nowMs - 5 * 3600000 }
    ]
  };
}
