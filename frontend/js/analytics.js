
"use strict";

(() => {
    const API = "http://localhost:8080/api";

    let products = [];
    let sales = [];
    let charts = {};
    let selectedPeriod = "month";
    let customFrom = "";
    let customTo = "";
    let chartLibraryReady = false;

    const $ = (selector) => document.querySelector(selector);

    /* -------------------- HELPERS -------------------- */

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        })[char]);
    }

    function money(value) {
        return Number(value || 0).toLocaleString("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 2
        });
    }

    function getProductId(product) {
        return product.id ?? product.productId;
    }

    function getProductName(product) {
        return product.name ?? product.productName ?? "Unknown Product";
    }

    function getQuantity(product) {
        return Number(product.quantity ?? product.stock ?? 0);
    }

    function getMinimum(product) {
        return Number(
            product.minimumStock ??
            product.minimum ??
            product.minStock ??
            5
        );
    }

    function getSaleDate(sale) {
        const value =
            sale.saleDate ??
            sale.date ??
            sale.createdAt;

        if (!value) return null;

        const date = new Date(value);

        return Number.isNaN(date.getTime()) ? null : date;
    }

    function getDateKey(date) {
        if (!date) return "";

        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");

        return `${year}-${month}-${day}`;
    }

    function getSaleItems(sale) {
        return Array.isArray(sale.items) ? sale.items : [];
    }

    function getItemQuantity(item) {
        return Number(item.quantity || 0);
    }

    function getItemRevenue(item) {
        if (item.subtotal !== undefined && item.subtotal !== null) {
            return Number(item.subtotal) || 0;
        }

        return (
            Number(item.quantity || 0) *
            Number(item.unitPrice || item.price || 0)
        );
    }

    function getSaleRevenue(sale) {
        const items = getSaleItems(sale);

        if (items.length) {
            return items.reduce(
                (total, item) => total + getItemRevenue(item),
                0
            );
        }

        return Number(
            sale.totalAmount ??
            sale.total ??
            sale.amount ??
            sale.grandTotal ??
            0
        );
    }

    function getFilteredSales() {
        const now = new Date();
        const today = getDateKey(now);

        let from = "";
        let to = today;

        if (selectedPeriod === "today") {
            from = today;
        } else if (selectedPeriod === "week") {
            const start = new Date(now);
            const day = start.getDay();
            start.setDate(start.getDate() - (day === 0 ? 6 : day - 1));
            from = getDateKey(start);
        } else if (selectedPeriod === "month") {
            from = `${now.getFullYear()}-${String(
                now.getMonth() + 1
            ).padStart(2, "0")}-01`;
        } else if (selectedPeriod === "custom") {
            from = customFrom;
            to = customTo || today;
        }

        return sales.filter(sale => {
            const date = getSaleDate(sale);
            if (!date) return false;

            const key = getDateKey(date);

            if (from && key < from) return false;
            if (to && key > to) return false;

            return true;
        });
    }

    function getFilteredRangeLabel() {
        if (selectedPeriod === "today") return "Today";
        if (selectedPeriod === "week") return "This Week";
        if (selectedPeriod === "month") return "This Month";

        return `${customFrom || "Start"} to ${customTo || "Today"}`;
    }

    function getProductMap() {
        const map = new Map();

        products.forEach(product => {
            map.set(
                String(getProductId(product)),
                product
            );

            map.set(
                getProductName(product).toLowerCase(),
                product
            );
        });

        return map;
    }

    function findProduct(item, productMap) {
        const id = item.productId ?? item.id;

        if (id !== undefined && productMap.has(String(id))) {
            return productMap.get(String(id));
        }

        const name = item.productName ?? item.name ?? "";

        return productMap.get(String(name).toLowerCase()) || null;
    }

    function getItemProductName(item) {
        return item.productName ?? item.name ?? "Unknown Product";
    }

    function getCategory(product) {
        return product?.category || "Uncategorized";
    }

    function getStockStatus(product) {
        const quantity = getQuantity(product);
        const minimum = getMinimum(product);

        if (quantity <= 0) return "Out of Stock";
        if (quantity <= minimum) return "Low Stock";

        return "In Stock";
    }

    /* -------------------- LOAD CHART.JS -------------------- */

    function loadChartLibrary() {
        return new Promise((resolve, reject) => {
            if (window.Chart) {
                chartLibraryReady = true;
                resolve();
                return;
            }

            const script = document.createElement("script");

            script.src =
                "https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js";

            script.onload = () => {
                chartLibraryReady = true;
                resolve();
            };

            script.onerror = () => {
                reject(new Error("Could not load Chart.js."));
            };

            document.head.appendChild(script);
        });
    }

    /* -------------------- ANALYTICS CSS -------------------- */

    function addStyles() {
        if ($("#stockflow-analytics-styles")) return;

        const style = document.createElement("style");
        style.id = "stockflow-analytics-styles";

        style.textContent = `
            .analytics-toolbar {
                display:flex;
                align-items:end;
                justify-content:space-between;
                gap:15px;
                flex-wrap:wrap;
                background:#fff;
                border:1px solid #e8edf4;
                border-radius:11px;
                padding:18px;
                margin-bottom:20px;
            }

            .analytics-periods {
                display:flex;
                gap:8px;
                flex-wrap:wrap;
            }

            .analytics-period-btn {
                border:1px solid #dce3ee;
                background:#fff;
                color:#53647c;
                padding:9px 14px;
                border-radius:7px;
                font-size:12px;
                font-weight:600;
                cursor:pointer;
            }

            .analytics-period-btn.active {
                background:#3978ed;
                color:#fff;
                border-color:#3978ed;
            }

            .analytics-custom-dates {
                display:flex;
                align-items:end;
                gap:9px;
                flex-wrap:wrap;
            }

            .analytics-custom-dates label {
                display:flex;
                flex-direction:column;
                gap:6px;
                color:#53647c;
                font-size:11px;
                font-weight:600;
            }

            .analytics-custom-dates input {
                border:1px solid #dce3ee;
                border-radius:7px;
                padding:9px;
                min-height:37px;
                color:#26344a;
            }

            .analytics-kpi-grid {
                display:grid;
                grid-template-columns:repeat(3,minmax(0,1fr));
                gap:15px;
                margin-bottom:20px;
            }

            .analytics-kpi {
                background:#fff;
                border:1px solid #e8edf4;
                border-radius:11px;
                padding:19px;
            }

            .analytics-kpi span {
                display:block;
                color:#8490a3;
                font-size:12px;
                margin-bottom:10px;
            }

            .analytics-kpi strong {
                color:#172b4d;
                font-size:24px;
                overflow-wrap:anywhere;
            }

            .analytics-grid {
                display:grid;
                grid-template-columns:repeat(2,minmax(0,1fr));
                gap:18px;
            }

            .analytics-chart-card {
                background:#fff;
                border:1px solid #e8edf4;
                border-radius:11px;
                padding:20px;
                min-width:0;
            }

            .analytics-chart-card.full-width {
                grid-column:1/-1;
            }

            .analytics-chart-heading {
                margin-bottom:16px;
            }

            .analytics-chart-heading h3 {
                color:#172b4d;
                font-size:15px;
                margin-bottom:5px;
            }

            .analytics-chart-heading p {
                color:#8490a3;
                font-size:11px;
            }

            .analytics-canvas-wrap {
                position:relative;
                width:100%;
                height:290px;
            }

            .analytics-detail {
                background:#f7f9fc;
                border:1px solid #e8edf4;
                border-radius:9px;
                padding:17px;
                margin-top:17px;
            }

            .analytics-detail h4 {
                color:#172b4d;
                font-size:13px;
                margin-bottom:12px;
            }

            .analytics-detail p {
                color:#8490a3;
                font-size:12px;
            }

            .analytics-detail table {
                min-width:480px;
            }

            .analytics-detail td,
            .analytics-detail th {
                padding:10px;
            }

            .analytics-status {
                display:inline-block;
                padding:5px 9px;
                border-radius:20px;
                font-size:10px;
                font-weight:700;
            }

            .analytics-status.fast {
                background:#e6f7ef;
                color:#16875d;
            }

            .analytics-status.slow {
                background:#fff3dd;
                color:#bd7918;
            }

            .analytics-status.none {
                background:#ffebeb;
                color:#c73d3d;
            }

            .analytics-loading {
                color:#8490a3;
                padding:25px;
                text-align:center;
                font-size:13px;
            }

            .analytics-error {
                color:#c73d3d;
                background:#ffebeb;
                border-radius:8px;
                padding:15px;
                margin-bottom:15px;
                font-size:12px;
            }

            @media(max-width:850px) {
                .analytics-grid {
                    grid-template-columns:1fr;
                }

                .analytics-chart-card.full-width {
                    grid-column:auto;
                }

                .analytics-kpi-grid {
                    grid-template-columns:repeat(2,minmax(0,1fr));
                }
            }

            @media(max-width:550px) {
                .analytics-kpi-grid {
                    grid-template-columns:1fr;
                }

                .analytics-toolbar {
                    align-items:stretch;
                }

                .analytics-periods {
                    display:grid;
                    grid-template-columns:repeat(2,minmax(0,1fr));
                }

                .analytics-period-btn {
                    width:100%;
                }

                .analytics-custom-dates {
                    flex-direction:column;
                    align-items:stretch;
                }

                .analytics-custom-dates label {
                    width:100%;
                }

                .analytics-custom-dates input {
                    width:100%;
                }

                .analytics-canvas-wrap {
                    height:250px;
                }
            }
        `;

        document.head.appendChild(style);
    }

    /* -------------------- CREATE ANALYTICS PAGE -------------------- */

    function createAnalyticsPage() {
        if ($("#analytics")) return;

        const nav = $(".sidebar-nav");
        const main = $(".main-content");
        const footer = $("footer");

        if (!nav || !main) {
            console.error("StockFlow layout elements were not found.");
            return;
        }

        const analyticsButton = document.createElement("button");

        analyticsButton.className = "nav-btn";
        analyticsButton.dataset.page = "analytics";
        analyticsButton.innerHTML = `
            <span class="nav-icon">▥</span> Analytics
        `;

        nav.appendChild(analyticsButton);

        const page = document.createElement("section");

        page.id = "analytics";
        page.className = "page hidden";

        page.innerHTML = `
            <div class="page-heading">
                <div>
                    <h2>Business Analytics</h2>
                    <p>Explore your sales performance and inventory insights.</p>
                </div>
            </div>

            <div id="analytics-error"></div>

            <div class="analytics-toolbar">
                <div>
                    <div class="analytics-periods">
                        <button class="analytics-period-btn"
                                data-period="today">Today</button>

                        <button class="analytics-period-btn"
                                data-period="week">This Week</button>

                        <button class="analytics-period-btn active"
                                data-period="month">This Month</button>

                        <button class="analytics-period-btn"
                                data-period="custom">Custom</button>
                    </div>
                </div>

                <div class="analytics-custom-dates" id="analytics-custom-dates">
                    <label>
                        From Date
                        <input type="date" id="analytics-from">
                    </label>

                    <label>
                        To Date
                        <input type="date" id="analytics-to">
                    </label>

                    <button class="primary-btn" id="analytics-apply">
                        Apply
                    </button>
                </div>
            </div>

            <div class="analytics-kpi-grid">
                <div class="analytics-kpi">
                    <span>Total Revenue</span>
                    <strong id="analytics-total-revenue">₹0.00</strong>
                </div>

                <div class="analytics-kpi">
                    <span>Total Transactions</span>
                    <strong id="analytics-total-sales">0</strong>
                </div>

                <div class="analytics-kpi">
                    <span>Units Sold</span>
                    <strong id="analytics-units-sold">0</strong>
                </div>
            </div>

            <div class="analytics-grid">

                <div class="analytics-chart-card full-width">
                    <div class="analytics-chart-heading">
                        <h3>Monthly Sales Trend</h3>
                        <p>Click a month to explore its sales details.</p>
                    </div>

                    <div class="analytics-canvas-wrap">
                        <canvas id="analytics-monthly-chart"></canvas>
                    </div>

                    <div class="analytics-detail" id="analytics-monthly-detail">
                        <h4>Monthly Details</h4>
                        <p>Click a month in the graph to see its details.</p>
                    </div>
                </div>

                <div class="analytics-chart-card full-width">
                    <div class="analytics-chart-heading">
                        <h3>Daily Revenue</h3>
                        <p>Click a day to view its transactions.</p>
                    </div>

                    <div class="analytics-canvas-wrap">
                        <canvas id="analytics-daily-chart"></canvas>
                    </div>

                    <div class="analytics-detail" id="analytics-daily-detail">
                        <h4>Daily Details</h4>
                        <p>Click a bar to view the sales made that day.</p>
                    </div>
                </div>

                <div class="analytics-chart-card">
                    <div class="analytics-chart-heading">
                        <h3>Top-Selling Products</h3>
                        <p>Click a product to view its performance.</p>
                    </div>

                    <div class="analytics-canvas-wrap">
                        <canvas id="analytics-products-chart"></canvas>
                    </div>

                    <div class="analytics-detail" id="analytics-products-detail">
                        <h4>Product Details</h4>
                        <p>Click a product in the graph.</p>
                    </div>
                </div>

                <div class="analytics-chart-card">
                    <div class="analytics-chart-heading">
                        <h3>Category-Wise Sales</h3>
                        <p>Click a category to explore its products.</p>
                    </div>

                    <div class="analytics-canvas-wrap">
                        <canvas id="analytics-category-chart"></canvas>
                    </div>

                    <div class="analytics-detail" id="analytics-category-detail">
                        <h4>Category Details</h4>
                        <p>Click a category in the chart.</p>
                    </div>
                </div>

                <div class="analytics-chart-card full-width">
                    <div class="analytics-chart-heading">
                        <h3>Inventory Status</h3>
                        <p>Click a stock status to see the products.</p>
                    </div>

                    <div class="analytics-canvas-wrap">
                        <canvas id="analytics-inventory-chart"></canvas>
                    </div>

                    <div class="analytics-detail" id="analytics-inventory-detail">
                        <h4>Inventory Details</h4>
                        <p>Click a stock status in the chart.</p>
                    </div>
                </div>

                <div class="analytics-chart-card full-width">
                    <div class="analytics-chart-heading">
                        <h3>Product Movement Analysis</h3>
                        <p>
                            Products are classified using units sold during
                            the selected period.
                        </p>
                    </div>

                    <div class="analytics-detail" id="analytics-movement-detail">
                        <h4>Product Movement</h4>
                        <p>Loading product movement...</p>
                    </div>
                </div>

            </div>
        `;

        if (footer) {
            main.insertBefore(page, footer);
        } else {
            main.appendChild(page);
        }
    }

    /* -------------------- NAVIGATION -------------------- */

    function showAnalyticsPage() {
        document.querySelectorAll(".page").forEach(page => {
            page.classList.add("hidden");
        });

        document.querySelectorAll(".nav-btn").forEach(button => {
            button.classList.remove("active");
        });

        const page = $("#analytics");
        const button = document.querySelector(
            '.nav-btn[data-page="analytics"]'
        );

        if (page) page.classList.remove("hidden");
        if (button) button.classList.add("active");

        const title = $("#topbar-title");
        if (title) title.textContent = "Analytics";

        refreshAnalytics();
    }

    function handleNavigation(event) {
        const button = event.target.closest(".nav-btn");

        if (!button) return;

        if (button.dataset.page === "analytics") {
            event.preventDefault();
            showAnalyticsPage();
        } else {
            const analyticsPage = $("#analytics");

            if (analyticsPage) {
                analyticsPage.classList.add("hidden");
            }
        }
    }

    /* -------------------- DATA LOADING -------------------- */

    async function loadData() {
        const [productResponse, salesResponse] = await Promise.all([
            window.stockFlowAuth.authorizedFetch(`${API}/products`),
            window.stockFlowAuth.authorizedFetch(`${API}/sales`)
        ]);

        if (!productResponse.ok) {
            throw new Error("Unable to load products from the backend.");
        }

        if (!salesResponse.ok) {
            throw new Error("Unable to load sales from the backend.");
        }

        const productData = await productResponse.json();
        const salesData = await salesResponse.json();

        products = Array.isArray(productData)
            ? productData
            : productData.content || productData.products || [];

        sales = Array.isArray(salesData)
            ? salesData
            : salesData.content || salesData.sales || [];
    }

    /* -------------------- SUMMARY CARDS -------------------- */

    function renderSummary(filteredSales) {
        const revenue = filteredSales.reduce(
            (total, sale) => total + getSaleRevenue(sale),
            0
        );

        const units = filteredSales.reduce(
            (total, sale) => total +
                getSaleItems(sale).reduce(
                    (sum, item) => sum + getItemQuantity(item),
                    0
                ),
            0
        );

        $("#analytics-total-revenue").textContent = money(revenue);
        $("#analytics-total-sales").textContent = filteredSales.length;
        $("#analytics-units-sold").textContent = units;
    }

    /* -------------------- MONTHLY SALES TREND -------------------- */

    function renderMonthlyChart(filteredSales) {
        const monthly = {};

        filteredSales.forEach(sale => {
            const date = getSaleDate(sale);
            if (!date) return;

            const key = `${date.getFullYear()}-${String(
                date.getMonth() + 1
            ).padStart(2, "0")}`;

            monthly[key] = (monthly[key] || 0) + getSaleRevenue(sale);
        });

        const labels = Object.keys(monthly).sort();
        const values = labels.map(key => monthly[key]);

        createChart("monthly", "analytics-monthly-chart", {
            type: "line",
            data: {
                labels: labels.map(key => {
                    const [year, month] = key.split("-");
                    return new Date(
                        Number(year),
                        Number(month) - 1
                    ).toLocaleString("en-IN", {
                        month: "short",
                        year: "numeric"
                    });
                }),
                datasets: [{
                    label: "Revenue",
                    data: values,
                    borderColor: "#3978ed",
                    backgroundColor: "rgba(57,120,237,0.12)",
                    fill: true,
                    tension: 0.35,
                    pointRadius: 5
                }]
            },
            options: chartOptions("Revenue (₹)")
        }, (index) => {
            const key = labels[index];
            if (!key) return;

            const monthSales = filteredSales.filter(sale => {
                const date = getSaleDate(sale);
                return date &&
                    `${date.getFullYear()}-${String(
                        date.getMonth() + 1
                    ).padStart(2, "0")}` === key;
            });

            renderTransactionDetails(
                "analytics-monthly-detail",
                "Monthly Details",
                monthSales
            );
        });
    }

    /* -------------------- DAILY REVENUE -------------------- */

    function renderDailyChart(filteredSales) {
        const daily = {};

        filteredSales.forEach(sale => {
            const date = getSaleDate(sale);
            if (!date) return;

            const key = getDateKey(date);
            daily[key] = (daily[key] || 0) + getSaleRevenue(sale);
        });

        const labels = Object.keys(daily).sort();
        const values = labels.map(key => daily[key]);

        createChart("daily", "analytics-daily-chart", {
            type: "bar",
            data: {
                labels,
                datasets: [{
                    label: "Daily Revenue",
                    data: values,
                    backgroundColor: "#3978ed",
                    borderRadius: 6
                }]
            },
            options: chartOptions("Revenue (₹)")
        }, index => {
            const day = labels[index];
            if (!day) return;

            const daySales = filteredSales.filter(
                sale => getDateKey(getSaleDate(sale)) === day
            );

            renderTransactionDetails(
                "analytics-daily-detail",
                `Sales on ${day}`,
                daySales
            );
        });
    }

    /* -------------------- TOP-SELLING PRODUCTS -------------------- */

    function getProductSales(filteredSales) {
        const map = new Map();

        filteredSales.forEach(sale => {
            getSaleItems(sale).forEach(item => {
                const name = getItemProductName(item);
                const key = name.toLowerCase();

                if (!map.has(key)) {
                    map.set(key, {
                        name,
                        units: 0,
                        revenue: 0,
                        transactions: 0
                    });
                }

                const product = map.get(key);

                product.units += getItemQuantity(item);
                product.revenue += getItemRevenue(item);
                product.transactions += 1;
            });
        });

        return [...map.values()].sort(
            (a, b) => b.units - a.units
        );
    }

    function renderTopProductsChart(filteredSales) {
        const productSales = getProductSales(filteredSales);
        const topProducts = productSales.slice(0, 8);

        createChart("products", "analytics-products-chart", {
            type: "bar",
            data: {
                labels: topProducts.map(item => item.name),
                datasets: [{
                    label: "Units Sold",
                    data: topProducts.map(item => item.units),
                    backgroundColor: "#3978ed",
                    borderRadius: 5
                }]
            },
            options: {
                ...chartOptions("Units Sold"),
                indexAxis: "y"
            }
        }, index => {
            const selected = topProducts[index];
            if (!selected) return;

            const product = products.find(
                item => getProductName(item).toLowerCase() ===
                    selected.name.toLowerCase()
            );

            $("#analytics-products-detail").innerHTML = `
                <h4>${escapeHTML(selected.name)}</h4>
                <p>Units Sold: <strong>${selected.units}</strong></p>
                <p>Total Revenue: <strong>${money(selected.revenue)}</strong></p>
                <p>Transactions: <strong>${selected.transactions}</strong></p>
                <p>Current Stock: <strong>${
                    product ? getQuantity(product) : "Not available"
                }</strong></p>
            `;
        });
    }

    /* -------------------- CATEGORY-WISE SALES -------------------- */

    function getCategorySales(filteredSales) {
        const productMap = getProductMap();
        const categories = {};

        filteredSales.forEach(sale => {
            getSaleItems(sale).forEach(item => {
                const product = findProduct(item, productMap);
                const category = getCategory(product);

                if (!categories[category]) {
                    categories[category] = {
                        revenue: 0,
                        units: 0,
                        products: {}
                    };
                }

                categories[category].revenue += getItemRevenue(item);
                categories[category].units += getItemQuantity(item);

                const name = getItemProductName(item);

                if (!categories[category].products[name]) {
                    categories[category].products[name] = {
                        units: 0,
                        revenue: 0
                    };
                }

                categories[category].products[name].units +=
                    getItemQuantity(item);

                categories[category].products[name].revenue +=
                    getItemRevenue(item);
            });
        });

        return categories;
    }

    function renderCategoryChart(filteredSales) {
        const categories = getCategorySales(filteredSales);
        const labels = Object.keys(categories);

        const colors = [
            "#3978ed",
            "#19a974",
            "#e69b31",
            "#8761d8",
            "#e05252",
            "#22a6b3",
            "#77849a"
        ];

        createChart("category", "analytics-category-chart", {
            type: "doughnut",
            data: {
                labels,
                datasets: [{
                    data: labels.map(
                        name => categories[name].revenue
                    ),
                    backgroundColor: colors,
                    borderWidth: 2,
                    borderColor: "#ffffff"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "bottom"
                    },
                    tooltip: {
                        callbacks: {
                            label: context =>
                                `${context.label}: ${money(context.raw)}`
                        }
                    }
                }
            }
        }, index => {
            const category = labels[index];
            if (!category) return;

            const data = categories[category];

            const rows = Object.entries(data.products)
                .sort((a, b) => b[1].units - a[1].units);

            const best = rows[0];
            const slow = rows.length ? rows[rows.length - 1] : null;

            $("#analytics-category-detail").innerHTML = `
                <h4>${escapeHTML(category)}</h4>
                <p>Total Revenue: <strong>${money(data.revenue)}</strong></p>
                <p>Units Sold: <strong>${data.units}</strong></p>
                <p>Fastest-Selling Product: <strong>${
                    best ? escapeHTML(best[0]) : "N/A"
                }</strong></p>
                <p>Lowest-Selling Product: <strong>${
                    slow ? escapeHTML(slow[0]) : "N/A"
                }</strong></p>

                <div class="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Product</th>
                                <th>Units Sold</th>
                                <th>Revenue</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rows.map(([name, values]) => `
                                <tr>
                                    <td>${escapeHTML(name)}</td>
                                    <td>${values.units}</td>
                                    <td>${money(values.revenue)}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            `;
        });
    }

    /* -------------------- INVENTORY STATUS -------------------- */

    function renderInventoryChart() {
        const counts = {
            "In Stock": 0,
            "Low Stock": 0,
            "Out of Stock": 0
        };

        products.forEach(product => {
            counts[getStockStatus(product)]++;
        });

        const labels = Object.keys(counts);
        const values = labels.map(label => counts[label]);

        createChart("inventory", "analytics-inventory-chart", {
            type: "doughnut",
            data: {
                labels,
                datasets: [{
                    data: values,
                    backgroundColor: [
                        "#19a974",
                        "#e69b31",
                        "#e05252"
                    ],
                    borderWidth: 2,
                    borderColor: "#ffffff"
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: "bottom"
                    }
                }
            }
        }, index => {
            const status = labels[index];
            if (!status) return;

            const filteredProducts = products.filter(
                product => getStockStatus(product) === status
            );

            renderInventoryDetails(status, filteredProducts);
        });
    }

    function renderInventoryDetails(status, list) {
        $("#analytics-inventory-detail").innerHTML = `
            <h4>${escapeHTML(status)} Products (${list.length})</h4>

            ${list.length ? `
                <div class="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Product</th>
                                <th>Category</th>
                                <th>Available Stock</th>
                                <th>Minimum Stock</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${list.map(product => `
                                <tr>
                                    <td>${escapeHTML(getProductName(product))}</td>
                                    <td>${escapeHTML(product.category || "-")}</td>
                                    <td>${getQuantity(product)}</td>
                                    <td>${getMinimum(product)}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            ` : `<p>No products found in this category.</p>`}
        `;
    }

    /* -------------------- PRODUCT MOVEMENT -------------------- */

    function renderProductMovement(filteredSales) {
        const salesMap = getProductSales(filteredSales);

        const movement = products.map(product => {
            const name = getProductName(product);

            const sold = salesMap.find(
                item => item.name.toLowerCase() === name.toLowerCase()
            );

            return {
                name,
                units: sold?.units || 0,
                revenue: sold?.revenue || 0,
                stock: getQuantity(product)
            };
        });

        const average = movement.length
            ? movement.reduce((sum, item) => sum + item.units, 0) /
                movement.length
            : 0;

        $("#analytics-movement-detail").innerHTML = `
            <h4>Product Movement Details</h4>

            <div class="table-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Product</th>
                            <th>Units Sold</th>
                            <th>Current Stock</th>
                            <th>Revenue</th>
                            <th>Movement</th>
                        </tr>
                    </thead>

                    <tbody>
                        ${movement.map(item => {
                            let status;
                            let className;

                            if (item.units === 0) {
                                status = "Non-moving";
                                className = "none";
                            } else if (item.units >= average) {
                                status = "Fast-moving";
                                className = "fast";
                            } else {
                                status = "Slow-moving";
                                className = "slow";
                            }

                            return `
                                <tr>
                                    <td>${escapeHTML(item.name)}</td>
                                    <td>${item.units}</td>
                                    <td>${item.stock}</td>
                                    <td>${money(item.revenue)}</td>
                                    <td>
                                        <span class="analytics-status ${className}">
                                            ${status}
                                        </span>
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>
        `;
    }

    /* -------------------- TRANSACTION DETAILS -------------------- */

    function renderTransactionDetails(containerId, heading, list) {
        const container = $(`#${containerId}`);

        container.innerHTML = `
            <h4>${escapeHTML(heading)} (${list.length} transactions)</h4>

            ${list.length ? `
                <div class="table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Sale ID</th>
                                <th>Date</th>
                                <th>Customer</th>
                                <th>Products</th>
                                <th>Amount</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${list.map(sale => {
                                const names = getSaleItems(sale)
                                    .map(item =>
                                        escapeHTML(getItemProductName(item))
                                    ).join(", ");

                                return `
                                    <tr>
                                        <td>${escapeHTML(sale.id ?? "-")}</td>
                                        <td>${
                                            getDateKey(getSaleDate(sale)) || "-"
                                        }</td>
                                        <td>${escapeHTML(
                                            sale.customerName ??
                                            sale.customer ??
                                            "-"
                                        )}</td>
                                        <td>${names || "-"}</td>
                                        <td>${money(getSaleRevenue(sale))}</td>
                                    </tr>
                                `;
                            }).join("")}
                        </tbody>
                    </table>
                </div>
            ` : `<p>No transactions found for this selection.</p>`}
        `;
    }

    /* -------------------- CHART CONFIGURATION -------------------- */

    function chartOptions(axisTitle) {
        return {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                intersect: false,
                mode: "index"
            },
            plugins: {
                legend: {
                    display: false
                },
                tooltip: {
                    callbacks: {
                        label: context => {
                            const value = context.raw;

                            return axisTitle.includes("₹")
                                ? money(value)
                                : `${value} units`;
                        }
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    title: {
                        display: true,
                        text: axisTitle
                    }
                }
            }
        };
    }

    function createChart(name, canvasId, config, onClick) {
        if (!window.Chart) return;

        if (charts[name]) {
            charts[name].destroy();
        }

        const canvas = $(`#${canvasId}`);
        if (!canvas) return;

        config.options = config.options || {};
        config.options.onClick = (event, elements) => {
            if (!elements.length) return;

            onClick(elements[0].index);
        };

        charts[name] = new Chart(canvas, config);
    }

    /* -------------------- FILTER EVENTS -------------------- */

    function setupFilters() {
        document.querySelectorAll(".analytics-period-btn").forEach(button => {
            button.addEventListener("click", () => {
                document.querySelectorAll(".analytics-period-btn")
                    .forEach(item => item.classList.remove("active"));

                button.classList.add("active");

                selectedPeriod = button.dataset.period;

                if (selectedPeriod === "custom") {
                    $("#analytics-custom-dates").style.display = "flex";
                    return;
                }

                $("#analytics-custom-dates").style.display = "none";
                refreshAnalytics();
            });
        });

        $("#analytics-apply").addEventListener("click", () => {
            customFrom = $("#analytics-from").value;
            customTo = $("#analytics-to").value;

            if (!customFrom || !customTo) {
                alert("Please select both From Date and To Date.");
                return;
            }

            if (customFrom > customTo) {
                alert("From Date cannot be later than To Date.");
                return;
            }

            selectedPeriod = "custom";
            refreshAnalytics();
        });
    }

    /* -------------------- REFRESH ANALYTICS -------------------- */

    async function refreshAnalytics() {
        const errorBox = $("#analytics-error");

        if (!errorBox) return;

        errorBox.innerHTML = `
            <div class="analytics-loading">
                Loading your analytics...
            </div>
        `;

        try {
            await loadChartLibrary();
            await loadData();

            const filteredSales = getFilteredSales();

            errorBox.innerHTML = "";

            renderSummary(filteredSales);
            renderMonthlyChart(filteredSales);
            renderDailyChart(filteredSales);
            renderTopProductsChart(filteredSales);
            renderCategoryChart(filteredSales);
            renderInventoryChart();
            renderProductMovement(filteredSales);

            console.log("StockFlow Analytics loaded successfully.");
        } catch (error) {
            console.error("Analytics error:", error);

            errorBox.innerHTML = `
                <div class="analytics-error">
                    ${escapeHTML(error.message)}
                    <br><br>
                    Please make sure the StockFlow backend is running
                    and the products and sales APIs are accessible.
                </div>
            `;
        }
    }

    /* -------------------- INITIALIZATION -------------------- */

    function initializeAnalytics() {
        if (!document.querySelector(".sidebar-nav") ||
            !document.querySelector(".main-content")) {
            console.error("StockFlow page layout is missing.");
            return;
        }

        addStyles();
        createAnalyticsPage();
        setupFilters();

        $("#analytics-custom-dates").style.display = "none";

        document.addEventListener("click", handleNavigation);
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            initializeAnalytics
        );
    } else {
        initializeAnalytics();
    }
})();
