
"use strict";

const API_BASE = "http://localhost:8080/api";

const $ = (selector) => document.querySelector(selector);

let products = [];
let sales = [];
let lastNotifiedLowStockSignature = "";

/* -------------------- HELPERS -------------------- */

function money(value) {
    return Number(value || 0).toLocaleString("en-IN", {
        style: "currency",
        currency: "INR"
    });
}

// PDF fonts such as Helvetica do not reliably support ₹.
// Use Rs. only inside generated PDF documents.
function pdfMoney(value) {
    return "Rs. " + Number(value || 0).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    }[character]));
}

function showMessage(selector, message, isError = false) {
    const element = $(selector);
    if (!element) return;

    element.textContent = message;
    element.classList.toggle("error", isError);
    element.classList.toggle("success", !isError);
}

async function apiRequest(path, options = {}) {
    const response = await window.stockFlowAuth.authorizedFetch(
        `${API_BASE}${path}`,
        {
            ...options,
            headers: {
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        }
    );

    if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || `Request failed: ${response.status}`);
    }

    if (response.status === 204) return null;

    const responseText = await response.text();
    if (!responseText) {
    return null;
    }

    try {
        return JSON.parse(responseText);
    } catch {
        return responseText;
    }
}

function normalizeProduct(product) {
    return {
        ...product,
        id: Number(product.id),
        price: Number(product.price),
        quantity: Number(product.quantity),
        minimum: Number(product.minimumStock ?? product.minimum ?? 0)
    };
}

function productPayload(product) {
    return {
        name: product.name,
        category: product.category,
        price: Number(product.price),
        quantity: Number(product.quantity),
        minimumStock: Number(product.minimum)
    };
}

function getStockStatus(product) {
    if (product.quantity <= 0) return "Out of stock";
    if (product.quantity <= product.minimum) return "Low stock";
    return "In stock";
}

function getStatusClass(product) {
    if (product.quantity <= 0) return "out-of-stock";
    if (product.quantity <= product.minimum) return "low-stock";
    return "in-stock";
}

function getSaleItems(sale) {
    return Array.isArray(sale.items) ? sale.items : [];
}

function getSaleTotal(sale) {
    const items = getSaleItems(sale);

    return items.reduce((total, item) => {
        const subtotal = Number(
            item.subtotal ??
            (Number(item.quantity || 0) * Number(item.unitPrice || 0))
        );

        return total + subtotal;
    }, 0);
}

function getSaleQuantity(sale) {
    return getSaleItems(sale).reduce(
        (total, item) => total + Number(item.quantity || 0),
        0
    );
}

function getSaleProductsText(sale) {
    const items = getSaleItems(sale);

    if (!items.length) return "—";

    return items.map(item =>
        `${item.productName || "Product"} × ${Number(item.quantity || 0)}`
    ).join(", ");
}

/* -------------------- PRODUCTS -------------------- */

async function loadProducts() {
    try {
        const data = await apiRequest("/products");

        products = (Array.isArray(data) ? data : []).map(normalizeProduct);

        renderAll();
        checkLowStockNotifications();

    } catch (error) {
        console.error("Could not load products:", error);
        alert("Could not load products. Make sure Spring Boot is running.");
    }
}

async function createProduct(product) {
    return apiRequest("/products", {
        method: "POST",
        body: JSON.stringify(productPayload(product))
    });
}

async function updateProduct(product) {
    return apiRequest(`/products/${product.id}`, {
        method: "PUT",
        body: JSON.stringify(productPayload(product))
    });
}

async function removeProduct(id) {
    return apiRequest(`/products/${id}`, {
        method: "DELETE"
    });
}

async function handleProductSubmit(event) {
    event.preventDefault();

    const name = $("#product-name").value.trim();
    const category = $("#product-category").value.trim();
    const price = Number($("#product-price").value);
    const quantity = Number($("#product-quantity").value);
    const minimum = Number($("#product-minimum").value);

    if (
        !name ||
        !category ||
        !Number.isFinite(price) ||
        price <= 0 ||
        !Number.isInteger(quantity) ||
        quantity < 0 ||
        !Number.isInteger(minimum) ||
        minimum < 0
    ) {
        showMessage("#product-message", "Enter valid product details.", true);
        return;
    }

    try {
        const existingProduct = products.find(product =>
            product.name.toLowerCase() === name.toLowerCase() &&
            product.category.toLowerCase() === category.toLowerCase()
        );

        if (existingProduct) {
            const updatedProduct = {
                ...existingProduct,
                quantity: existingProduct.quantity + quantity,
                price,
                minimum
            };

            await updateProduct(updatedProduct);

            showMessage("#product-message", "Existing product stock updated.");
        } else {
            await createProduct({ name, category, price, quantity, minimum });

            showMessage("#product-message", "Product added successfully.");
        }

        $("#product-form").reset();
        $("#product-minimum").value = "5";

        await loadProducts();

    } catch (error) {
        console.error(error);
        showMessage("#product-message", error.message || "Could not save product.", true);
    }
}

/* -------------------- DASHBOARD -------------------- */

async function renderDashboardSummary() {
    try {
        const summary = await apiRequest("/dashboard/summary");

        if ($("#total-revenue")) {
            $("#total-revenue").textContent = money(summary.totalRevenue);
        }

        if ($("#total-sales")) {
            $("#total-sales").textContent = summary.totalSales ?? 0;
        }

        if ($("#today-sales-count")) {
            $("#today-sales-count").textContent = summary.todaySalesCount ?? 0;
        }

        if ($("#today-revenue")) {
            $("#today-revenue").textContent = money(summary.todaySales);
        }

        if ($("#total-products")) {
            $("#total-products").textContent =
                summary.totalProducts ?? products.length;
        }

    } catch (error) {
        console.error("Dashboard summary error:", error);

        if ($("#total-revenue")) {
            $("#total-revenue").textContent = money(
                sales.reduce((total, sale) => total + getSaleTotal(sale), 0)
            );
        }

        if ($("#total-sales")) {
            $("#total-sales").textContent = sales.length;
        }

        if ($("#today-sales-count")) {
            $("#today-sales-count").textContent = sales.filter(sale =>
                getSaleDateKey(sale.saleDate) === getTodayDateKey()
            ).length;
        }

        if ($("#today-revenue")) {
            const todayRevenue = sales
                .filter(sale => getSaleDateKey(sale.saleDate) === getTodayDateKey())
                .reduce((total, sale) => total + getSaleTotal(sale), 0);

            $("#today-revenue").textContent = money(todayRevenue);
        }

        if ($("#total-products")) {
            $("#total-products").textContent = products.length;
        }
    }

    if ($("#total-units")) {
        $("#total-units").textContent = products.reduce(
            (total, product) => total + product.quantity,
            0
        );
    }

    const lowStockProducts = products.filter(
        product => product.quantity <= product.minimum
    );

    if ($("#low-stock")) {
        $("#low-stock").textContent = lowStockProducts.length;
    }

    renderLowStockAlerts();
}

function renderLowStockAlerts() {
    const lowStockTable = $("#low-stock-table");
    const lowStockProducts = products.filter(
        product => product.quantity <= product.minimum
    );

    if ($("#low-stock-alert-count")) {
        $("#low-stock-alert-count").textContent =
            `${lowStockProducts.length} Alert${lowStockProducts.length === 1 ? "" : "s"}`;
    }

    const notice = $("#low-stock-notice");
    const noticeText = $("#low-stock-notice-text");

    if (notice && noticeText) {
        if (lowStockProducts.length > 0) {
            notice.classList.remove("hidden");

            noticeText.textContent =
                `${lowStockProducts.length} product(s) have reached or fallen below their minimum stock level.`;
        } else {
            notice.classList.add("hidden");
            noticeText.textContent = "All products have sufficient stock.";
        }
    }

    if (!lowStockTable) return;

    lowStockTable.innerHTML = lowStockProducts.length
        ? lowStockProducts.map(product => `
            <tr>
                <td>${escapeHTML(product.name)}</td>
                <td>${escapeHTML(product.category)}</td>
                <td>${product.quantity}</td>
                <td>${product.minimum}</td>
                <td>
                    <span class="status-badge ${getStatusClass(product)}">
                        ${getStockStatus(product)}
                    </span>
                </td>
            </tr>
        `).join("")
        : `<tr><td colspan="5">All products have sufficient stock.</td></tr>`;
}

function checkLowStockNotifications() {
    if (!("Notification" in window)) return;
    if (Notification.permission !== "granted") return;

    const lowStockProducts = products.filter(
        product => product.quantity <= product.minimum
    );

    if (lowStockProducts.length === 0) {
        lastNotifiedLowStockSignature = "";
        return;
    }

    const signature = lowStockProducts
        .map(product => `${product.id}:${product.quantity}`)
        .sort()
        .join("|");

    if (signature === lastNotifiedLowStockSignature) return;

    lastNotifiedLowStockSignature = signature;

    try {
        new Notification("StockFlow – Low Stock Alert", {
            body: `${lowStockProducts.length} product(s) need restocking.`,
            icon: ""
        });
    } catch (error) {
        console.warn("Browser notification could not be displayed:", error);
    }
}

async function enableBrowserNotifications() {
    if (!("Notification" in window)) {
        alert("Your browser does not support desktop notifications.");
        return;
    }

    try {
        const permission = await Notification.requestPermission();

        if (permission === "granted") {
            alert("Notifications enabled successfully!");
            lastNotifiedLowStockSignature = "";
            checkLowStockNotifications();
        } else if (permission === "denied") {
            alert("Notifications are blocked. Allow them in your browser site settings.");
        } else {
            alert("Notification permission was not granted.");
        }
    } catch (error) {
        console.error(error);
        alert("Could not enable notifications.");
    }
}

function renderDashboardTable() {
    const table = $("#dashboard-table");
    if (!table) return;

    table.innerHTML = products.length
        ? products.map(product => `
            <tr>
                <td>${escapeHTML(product.name)}</td>
                <td>${escapeHTML(product.category)}</td>
                <td>${money(product.price)}</td>
                <td>${product.quantity}</td>
                <td>
                    <span class="status-badge ${getStatusClass(product)}">
                        ${getStockStatus(product)}
                    </span>
                </td>
            </tr>
        `).join("")
        : `<tr><td colspan="5">No products available.</td></tr>`;
}

function renderStockTable() {
    const table = $("#stock-table");
    if (!table) return;

    const search = ($("#search")?.value || "").toLowerCase();

    const filteredProducts = products.filter(product =>
        product.name.toLowerCase().includes(search) ||
        product.category.toLowerCase().includes(search)
    );

    table.innerHTML = filteredProducts.length
        ? filteredProducts.map(product => `
            <tr>
                <td>${product.id}</td>
                <td>${escapeHTML(product.name)}</td>
                <td>${escapeHTML(product.category)}</td>
                <td>${money(product.price)}</td>
                <td>${product.quantity}</td>
                <td>${product.minimum}</td>
                <td>
                    <span class="status-badge ${getStatusClass(product)}">
                        ${getStockStatus(product)}
                    </span>
                </td>
                <td>
                    <button class="table-action" data-edit="${product.id}">
                        Edit
                    </button>

                    <button class="table-action delete" data-delete="${product.id}">
                        Delete
                    </button>
                </td>
            </tr>
        `).join("")
        : `<tr><td colspan="8">No products found.</td></tr>`;
}

function renderSaleDropdown() {
    const select = $("#sale-product");
    if (!select) return;

    const previousValue = select.value;

    select.innerHTML = `
        <option value="">Select a product</option>

        ${products.filter(product => product.quantity > 0).map(product => `
            <option value="${product.id}">
                ${escapeHTML(product.name)} - ${money(product.price)}
                (Stock: ${product.quantity})
            </option>
        `).join("")}
    `;

    if (products.some(product =>
        String(product.id) === previousValue && product.quantity > 0
    )) {
        select.value = previousValue;
    }

    updateSaleTotal();
}

/* -------------------- STOCK ACTIONS -------------------- */

async function handleStockTableClick(event) {
    const editButton = event.target.closest("[data-edit]");
    const deleteButton = event.target.closest("[data-delete]");

    if (editButton) {
        const editId = editButton.dataset.edit;

        const product = products.find(item => item.id === Number(editId));
        if (!product) return;

        const name = prompt("Product name:", product.name);
        if (name === null) return;

        const price = prompt("Product price:", product.price);
        if (price === null) return;

        const quantity = prompt("Product quantity:", product.quantity);
        if (quantity === null) return;

        const minimum = prompt("Minimum stock:", product.minimum);
        if (minimum === null) return;

        const updated = {
            ...product,
            name: name.trim(),
            price: Number(price),
            quantity: Number(quantity),
            minimum: Number(minimum)
        };

        if (
            !updated.name ||
            !Number.isFinite(updated.price) ||
            updated.price <= 0 ||
            !Number.isInteger(updated.quantity) ||
            updated.quantity < 0 ||
            !Number.isInteger(updated.minimum) ||
            updated.minimum < 0
        ) {
            alert("Please enter valid product details.");
            return;
        }

        try {
            await updateProduct(updated);
            await loadProducts();
        } catch (error) {
            alert("Could not update product.");
            console.error(error);
        }
    }

    if (deleteButton) {
        const deleteId = deleteButton.dataset.delete;

        if (!confirm("Are you sure you want to delete this product?")) {
            return;
        }

        try {
            await removeProduct(Number(deleteId));
            await loadProducts();
        } catch (error) {
            alert("Could not delete product.");
            console.error(error);
        }
    }
}

/* -------------------- SALES -------------------- */

async function loadSales() {
    try {
        const data = await apiRequest("/sales");

        sales = Array.isArray(data) ? data : [];

        renderSalesTable();
        renderDashboardSummary();

    } catch (error) {
        console.error("Could not load sales:", error);

        const table = $("#sales-table");

        if (table) {
            table.innerHTML = `
                <tr>
                    <td colspan="7">Could not load sales history.</td>
                </tr>
            `;
        }

        showMessage("#sale-message", "Could not load sales history.", true);
    }
}

function getSaleDateKey(value) {
    if (!value) return "";

    const dateString = String(value);

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
        return dateString;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "";
    }

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function getTodayDateKey() {
    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function formatSaleDate(value) {
    if (!value) return "—";

    const dateString = String(value);
    let date;

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
        const [year, month, day] = dateString.split("-").map(Number);
        date = new Date(year, month - 1, day);
    } else {
        date = new Date(value);
    }

    if (Number.isNaN(date.getTime())) {
        return dateString;
    }

    return date.toLocaleString("en-IN");
}

/* -------------------- SALES DATE FILTER -------------------- */

function getFilteredSales() {
    const fromDate = $("#history-from-date")?.value || "";
    const toDate = $("#history-to-date")?.value || "";

    if (fromDate && toDate && fromDate > toDate) {
        return null;
    }

    return [...sales]
        .filter(sale => {
            const saleDateKey = getSaleDateKey(sale.saleDate);

            if (!saleDateKey) return false;
            if (fromDate && saleDateKey < fromDate) return false;
            if (toDate && saleDateKey > toDate) return false;

            return true;
        })
        .sort((a, b) => {
            const dateA = new Date(a.saleDate || 0).getTime();
            const dateB = new Date(b.saleDate || 0).getTime();

            return dateB - dateA;
        });
}

function renderSalesTable() {
    const table = $("#sales-table");
    if (!table) return;

    const filteredSales = getFilteredSales();

    if (filteredSales === null) {
        table.innerHTML = `
            <tr>
                <td colspan="7">From Date cannot be later than To Date.</td>
            </tr>
        `;

        updateReportSummary([]);
        return;
    }

    if (filteredSales.length === 0) {
        table.innerHTML = `
            <tr>
                <td colspan="7">No sales found for the selected date range.</td>
            </tr>
        `;

        updateReportSummary([]);
        return;
    }

    table.innerHTML = filteredSales.map(sale => `
        <tr>
            <td>${escapeHTML(sale.id ?? "—")}</td>
            <td>${escapeHTML(formatSaleDate(sale.saleDate))}</td>
            <td>${escapeHTML(sale.customerName || "Walk-in Customer")}</td>
            <td class="products-cell">${escapeHTML(getSaleProductsText(sale))}</td>
            <td>${getSaleQuantity(sale)}</td>
            <td>${money(getSaleTotal(sale))}</td>
            <td>
                <button
                    type="button"
                    class="table-action invoice-btn"
                    data-invoice="${escapeHTML(sale.id)}">
                    PDF Invoice
                </button>
            </td>
        </tr>
    `).join("");

    updateReportSummary(filteredSales);
}

function applySalesDateFilter() {
    const fromDate = $("#history-from-date")?.value || "";
    const toDate = $("#history-to-date")?.value || "";

    if (fromDate && toDate && fromDate > toDate) {
        showMessage(
            "#history-filter-message",
            "From Date cannot be later than To Date.",
            true
        );

        return;
    }

    showMessage(
        "#history-filter-message",
        "Date filter applied successfully."
    );

    renderSalesTable();
}

function clearSalesDateFilter() {
    if ($("#history-from-date")) {
        $("#history-from-date").value = "";
    }

    if ($("#history-to-date")) {
        $("#history-to-date").value = "";
    }

    showMessage("#history-filter-message", "Showing all sales.");

    renderSalesTable();
}

function updateReportSummary(filteredSales) {
    const count = filteredSales.length;

    const revenue = filteredSales.reduce(
        (total, sale) => total + getSaleTotal(sale),
        0
    );

    if ($("#filtered-sale-count")) {
        $("#filtered-sale-count").textContent = count;
    }

    if ($("#filtered-sale-revenue")) {
        $("#filtered-sale-revenue").textContent = money(revenue);
    }
}

/* -------------------- SALE TOTAL -------------------- */

function updateSaleTotal() {
    const productId = Number($("#sale-product")?.value);
    const quantity = Number($("#sale-quantity")?.value);

    const product = products.find(item => item.id === productId);

    if ($("#sale-total")) {
        $("#sale-total").textContent = money(
            product && quantity > 0
                ? product.price * quantity
                : 0
        );
    }
}

/* -------------------- RECORD SALE -------------------- */

async function handleSaleSubmit(event) {
    event.preventDefault();

    const productId = Number($("#sale-product").value);
    const quantity = Number($("#sale-quantity").value);
    const customerName = $("#customer-name")?.value.trim();

    const product = products.find(item => item.id === productId);

    if (!customerName) {
        showMessage("#sale-message", "Please enter the customer name.", true);
        $("#customer-name")?.focus();
        return;
    }

    if (!product || !Number.isInteger(quantity) || quantity < 1) {
        showMessage(
            "#sale-message",
            "Select a product and enter a valid quantity.",
            true
        );
        return;
    }

    if (quantity > product.quantity) {
        showMessage("#sale-message", "Not enough stock available.", true);
        return;
    }

    try {
        await apiRequest("/sales", {
            method: "POST",
            body: JSON.stringify({
                customerName,
                items: [
                    {
                        productId: product.id,
                        quantity
                    }
                ]
            })
        });

        $("#sale-form").reset();
        updateSaleTotal();

        await loadProducts();
        await loadSales();

        showMessage("#sale-message", "Sale recorded successfully!");

    } catch (error) {
        console.error("Could not record sale:", error);

        showMessage(
            "#sale-message",
            error.message || "Could not record sale. Check the backend.",
            true
        );
    }
}

/* -------------------- PDF LIBRARY CHECK -------------------- */

function getJsPDF() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        alert(
            "PDF library could not be loaded. Check your internet connection and refresh the page."
        );

        return null;
    }

    return window.jspdf.jsPDF;
}

/* -------------------- PDF INVOICE -------------------- */

function generateInvoice(saleId) {
    const sale = sales.find(item => String(item.id) === String(saleId));

    if (!sale) {
        alert("Sale details could not be found.");
        return;
    }

    const items = getSaleItems(sale);

    if (items.length === 0) {
        alert("This sale has no item details. An invoice cannot be generated.");
        return;
    }

    const jsPDF = getJsPDF();
    if (!jsPDF) return;

    const doc = new jsPDF();

    const pageWidth = doc.internal.pageSize.getWidth();
    const left = 15;
    const right = pageWidth - 15;

    const customerName = sale.customerName || "Walk-in Customer";
    const saleDate = formatSaleDate(sale.saleDate);
    const invoiceTotal = getSaleTotal(sale);

    doc.setFillColor(23, 43, 77);
    doc.rect(0, 0, pageWidth, 42, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(23);
    doc.setFont("helvetica", "bold");
    doc.text("STOCKFLOW", left, 19);

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text("SMART SALES & INVENTORY MANAGEMENT", left, 27);

    doc.setFontSize(18);
    doc.setFont("helvetica", "bold");
    doc.text("INVOICE", right, 20, { align: "right" });

    doc.setTextColor(40, 50, 65);
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Invoice Details", left, 56);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(`Invoice Number: ${sale.id ?? "N/A"}`, left, 65);
    doc.text(`Date: ${saleDate}`, left, 72);
    doc.text(`Customer: ${customerName}`, left, 79);

    let y = 94;

    doc.setFillColor(237, 244, 255);
    doc.rect(left, y, pageWidth - 30, 10, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(23, 43, 77);

    doc.text("Product", left + 3, y + 7);
    doc.text("Qty", 112, y + 7, { align: "right" });
    doc.text("Unit Price", 145, y + 7, { align: "right" });
    doc.text("Subtotal", right - 3, y + 7, { align: "right" });

    y += 10;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(55, 65, 81);

    items.forEach(item => {
        if (y > 255) {
            doc.addPage();
            y = 20;
        }

        const productName = String(item.productName || "Product");
        const quantity = Number(item.quantity || 0);
        const unitPrice = Number(item.unitPrice || 0);
        const subtotal = Number(
            item.subtotal ?? quantity * unitPrice
        );

        const productLines = doc.splitTextToSize(productName, 75);

        doc.text(productLines, left + 3, y + 7);
        doc.text(String(quantity), 112, y + 7, { align: "right" });
        doc.text(pdfMoney(unitPrice), 145, y + 7, { align: "right" });
        doc.text(pdfMoney(subtotal), right - 3, y + 7, { align: "right" });

        const rowHeight = Math.max(10, productLines.length * 5 + 4);

        doc.setDrawColor(225, 230, 238);
        doc.line(left, y + rowHeight, right, y + rowHeight);

        y += rowHeight;
    });

    y += 12;

    if (y > 260) {
        doc.addPage();
        y = 25;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(23, 43, 77);

    doc.text("Total Amount:", 125, y, { align: "right" });
    doc.text(pdfMoney(invoiceTotal), right - 3, y, { align: "right" });

    y += 22;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 110, 125);
    doc.text("Thank you for your purchase!", pageWidth / 2, y, {
        align: "center"
    });

    doc.setFontSize(8);
    doc.text("Generated by StockFlow", pageWidth / 2, y + 8, {
        align: "center"
    });

    doc.save(`StockFlow_Invoice_${sale.id ?? "sale"}.pdf`);
}

/* -------------------- CSV SALES REPORT -------------------- */

function csvEscape(value) {
    const text = String(value ?? "");
    return `"${text.replace(/"/g, '""')}"`;
}

function downloadCSVReport() {
    const filteredSales = getFilteredSales();

    if (filteredSales === null) {
        alert("Please correct the selected date range.");
        return;
    }

    if (filteredSales.length === 0) {
        alert("There are no sales in the selected date range.");
        return;
    }

    const rows = [
        [
            "Sale ID",
            "Sale Date",
            "Customer Name",
            "Product Name",
            "Quantity",
            "Unit Price",
            "Subtotal"
        ]
    ];

    filteredSales.forEach(sale => {
        getSaleItems(sale).forEach(item => {
            rows.push([
                sale.id ?? "",
                formatSaleDate(sale.saleDate),
                sale.customerName || "Walk-in Customer",
                item.productName || "",
                Number(item.quantity || 0),
                Number(item.unitPrice || 0).toFixed(2),
                Number(
                    item.subtotal ??
                    Number(item.quantity || 0) * Number(item.unitPrice || 0)
                ).toFixed(2)
            ]);
        });
    });

    const csvContent = "\uFEFF" + rows
        .map(row => row.map(csvEscape).join(","))
        .join("\r\n");

    const blob = new Blob([csvContent], {
        type: "text/csv;charset=utf-8;"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `StockFlow_Sales_Report_${getTodayDateKey()}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
}

/* -------------------- PDF SALES REPORT -------------------- */

function downloadPDFReport() {
    const filteredSales = getFilteredSales();

    if (filteredSales === null) {
        alert("Please correct the selected date range.");
        return;
    }

    if (filteredSales.length === 0) {
        alert("There are no sales in the selected date range.");
        return;
    }

    const jsPDF = getJsPDF();
    if (!jsPDF) return;

    const doc = new jsPDF();

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const left = 15;
    const right = pageWidth - 15;

    const fromDate = $("#history-from-date")?.value || "All dates";
    const toDate = $("#history-to-date")?.value || "All dates";

    const totalRevenue = filteredSales.reduce(
        (total, sale) => total + getSaleTotal(sale),
        0
    );

    const totalQuantity = filteredSales.reduce(
        (total, sale) => total + getSaleQuantity(sale),
        0
    );

    doc.setFillColor(23, 43, 77);
    doc.rect(0, 0, pageWidth, 40, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(20);
    doc.text("STOCKFLOW", left, 18);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text("SALES REPORT", left, 28);

    doc.setTextColor(40, 50, 65);
    doc.setFontSize(10);
    doc.text(`Report generated: ${new Date().toLocaleString("en-IN")}`, left, 52);
    doc.text(`From: ${fromDate}`, left, 60);
    doc.text(`To: ${toDate}`, left, 68);

    doc.setFillColor(237, 244, 255);
    doc.roundedRect(left, 78, pageWidth - 30, 27, 3, 3, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(23, 43, 77);

    doc.text(`Transactions: ${filteredSales.length}`, left + 5, 89);
    doc.text(`Total Quantity: ${totalQuantity}`, left + 65, 89);
    doc.text(`Revenue: ${pdfMoney(totalRevenue)}`, right - 5, 89, {
        align: "right"
    });

    let y = 120;

    function drawTableHeader() {
        doc.setFillColor(23, 43, 77);
        doc.rect(left, y, pageWidth - 30, 10, "F");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(255, 255, 255);

        doc.text("Sale ID", left + 2, y + 7);
        doc.text("Date", left + 23, y + 7);
        doc.text("Customer", left + 57, y + 7);
        doc.text("Products", left + 94, y + 7);
        doc.text("Amount", right - 2, y + 7, { align: "right" });

        y += 10;
    }

    drawTableHeader();

    filteredSales.forEach(sale => {
        const productText = getSaleProductsText(sale);
        const productLines = doc.splitTextToSize(productText, 48);
        const customerLines = doc.splitTextToSize(
            String(sale.customerName || "Walk-in Customer"),
            32
        );

        const rowHeight = Math.max(
            10,
            productLines.length * 4 + 4,
            customerLines.length * 4 + 4
        );

        if (y + rowHeight > pageHeight - 25) {
            doc.addPage();
            y = 20;
            drawTableHeader();
        }

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(55, 65, 81);

        doc.text(String(sale.id ?? "—"), left + 2, y + 7);
        doc.text(
            getSaleDateKey(sale.saleDate) || "—",
            left + 23,
            y + 7
        );
        doc.text(customerLines, left + 57, y + 7);
        doc.text(productLines, left + 94, y + 7);
        doc.text(pdfMoney(getSaleTotal(sale)), right - 2, y + 7, {
            align: "right"
        });

        doc.setDrawColor(225, 230, 238);
        doc.line(left, y + rowHeight, right, y + rowHeight);

        y += rowHeight;
    });

    if (y + 20 > pageHeight - 15) {
        doc.addPage();
        y = 25;
    } else {
        y += 15;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(23, 43, 77);
    doc.text(`Total Revenue: ${pdfMoney(totalRevenue)}`, right, y, {
        align: "right"
    });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(120, 130, 145);
    doc.text("Generated by StockFlow", pageWidth / 2, pageHeight - 10, {
        align: "center"
    });

    doc.save(`StockFlow_Sales_Report_${getTodayDateKey()}.pdf`);
}

/* -------------------- NAVIGATION -------------------- */

function showPage(pageName) {
    document.querySelectorAll(".page").forEach(page => {
        const selected = page.id === pageName;

        page.classList.toggle("hidden", !selected);
        page.classList.toggle("active", selected);
    });

    document.querySelectorAll(".nav-btn").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.page === pageName
        );
    });

    const titles = {
        dashboard: "Dashboard",
        stock: "Products & Stock",
        sales: "Record Sale",
        history: "Sales History"
    };

    if ($("#topbar-title")) {
        $("#topbar-title").textContent = titles[pageName] || "StockFlow";
    }
}

/* -------------------- RENDER ALL -------------------- */

function renderAll() {
    renderDashboardTable();
    renderStockTable();
    renderSaleDropdown();
    renderDashboardSummary();
    renderLowStockAlerts();
}

/* -------------------- STARTUP -------------------- */

document.addEventListener("DOMContentLoaded", async () => {

    // Do not initialize the dashboard unless the user has a login session.
    if (!window.stockFlowAuth || !window.stockFlowAuth.isAuthenticated()) {
        window.location.replace("login.html");
        return;
    }

    const currentUser = window.stockFlowAuth.getCurrentUser();
    const userNameElement = $("#current-user-name");
    const userRoleElement = $("#current-user-role");
    const userAvatarElement = $("#user-avatar");

    if (userNameElement) userNameElement.textContent = currentUser.username || "User";
    if (userRoleElement) userRoleElement.textContent = currentUser.role || "STAFF";
    if (userAvatarElement) {
        userAvatarElement.textContent = (currentUser.username || "U").charAt(0).toUpperCase();
    }

    $("#logout-button")?.addEventListener("click", () => {
        window.stockFlowAuth.logout();
    });

    if ($("#today-label")) {
        $("#today-label").textContent =
            new Date().toLocaleDateString("en-IN", {
                weekday: "short",
                day: "numeric",
                month: "short",
                year: "numeric"
            });
    }

    // Product events
    $("#product-form")?.addEventListener(
        "submit",
        handleProductSubmit
    );

    $("#stock-table")?.addEventListener(
        "click",
        handleStockTableClick
    );

    $("#search")?.addEventListener(
        "input",
        renderStockTable
    );

    // Sales events
    $("#sale-form")?.addEventListener(
        "submit",
        handleSaleSubmit
    );

    $("#sale-product")?.addEventListener(
        "change",
        updateSaleTotal
    );

    $("#sale-quantity")?.addEventListener(
        "input",
        updateSaleTotal
    );

    // Sales history date filter
    $("#apply-date-filter")?.addEventListener(
        "click",
        applySalesDateFilter
    );

    $("#clear-date-filter")?.addEventListener(
        "click",
        clearSalesDateFilter
    );

    // Invoice buttons
    $("#sales-table")?.addEventListener("click", event => {
        const invoiceButton = event.target.closest("[data-invoice]");

        if (invoiceButton) {
            generateInvoice(invoiceButton.dataset.invoice);
        }
    });

    // PDF and CSV reports
    $("#download-pdf-report")?.addEventListener(
        "click",
        downloadPDFReport
    );

    $("#download-csv-report")?.addEventListener(
        "click",
        downloadCSVReport
    );

    // Low-stock browser notifications
    $("#enable-notifications")?.addEventListener(
        "click",
        enableBrowserNotifications
    );

    // Navigation
    document.querySelectorAll(".nav-btn").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.page);
        });
    });

    document.querySelectorAll("[data-go-page]").forEach(button => {
        button.addEventListener("click", () => {
            showPage(button.dataset.goPage);
        });
    });

    // Dashboard add-product button
    $("#dashboard-add-product")?.addEventListener("click", () => {
        showPage("stock");
        $("#product-name")?.focus();
    });

    // Load application data
    await loadProducts();
    await loadSales();

    showPage("dashboard");
});
