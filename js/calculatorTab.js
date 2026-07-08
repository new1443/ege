import {
  normalize,
  entriesTotal,
  subtractTotals,
  areaToFaddanDecimal,
  calcRent,
  formatUnits,
  formatMoney,
  calcRentVsPayment,
  calcOverdue,
  calcRentDistribution,
} from "./calculator.js";
import { saveRentPrice, getRentPrice } from "./rentPricesRepo.js";
import { showToast } from "./errorHandler.js";

export function renderCalculatorTab(container) {
  container.innerHTML = `
    <h2>🧮 العمليات الحسابية</h2>
    <div class="calc-menu">
      <button class="calc-menu-btn active" data-calc="units">تحويل حصص</button>
      <button class="calc-menu-btn" data-calc="distribution">توزيع الإيجار</button>
      <button class="calc-menu-btn" data-calc="payment">سداد</button>
      <button class="calc-menu-btn" data-calc="overdue">تأخير</button>
    </div>
    <div id="calc-body"></div>
  `;

  const body = container.querySelector("#calc-body");
  const menuBtns = container.querySelectorAll(".calc-menu-btn");
  const renderers = { units: renderUnitsCalc, distribution: renderDistributionCalc, payment: renderPaymentCalc, overdue: renderOverdueCalc };

  menuBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      menuBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      renderers[btn.dataset.calc](body);
    });
  });

  renderUnitsCalc(body);
}

// ------------------------------------------------------------
// 1) حاسبة تحويل الحصص + الجمع والطرح والإيجار الصافي
// ------------------------------------------------------------
function renderUnitsCalc(body) {
  body.innerHTML = `
    <div class="calc-card">
      <h3>➕ إجمالي الجمع</h3>
      <div id="add-rows" class="unit-rows"></div>
      <button class="mini-btn" id="add-row-btn">+ إضافة سطر</button>
      <div class="calc-result" id="add-total">الإجمالي: 0 فدان : 0 قيراط : 0 سهم</div>
    </div>
    <div class="calc-card">
      <h3>➖ إجمالي الطرح</h3>
      <div id="sub-rows" class="unit-rows"></div>
      <button class="mini-btn" id="sub-row-btn">+ إضافة سطر</button>
      <div class="calc-result" id="sub-total">الإجمالي: 0 فدان : 0 قيراط : 0 سهم</div>
    </div>
    <div class="calc-card highlight">
      <h3>= المساحة الصافية</h3>
      <div class="calc-result big" id="net-total">0 فدان : 0 قيراط : 0 سهم</div>
      <div class="rent-year-row">
        <label>سنة الإيجار:
          <select id="rent-year-select"></select>
        </label>
        <label>سعر الفدان (ج.م):
          <input type="number" id="rent-price-input" placeholder="مثال: 45000" />
        </label>
        <button class="mini-btn" id="save-price-btn">حفظ السعر</button>
      </div>
      <div class="calc-result" id="net-rent">الإيجار الصافي: 0 ج.م</div>
    </div>
  `;

  const addRows = body.querySelector("#add-rows");
  const subRows = body.querySelector("#sub-rows");

  const makeRow = () => {
    const row = document.createElement("div");
    row.className = "unit-row";
    row.innerHTML = `
      <input type="number" step="any" placeholder="فدان" class="u-faddan" value="0" />
      <input type="number" step="any" placeholder="قيراط" class="u-qirat" value="0" />
      <input type="number" step="any" placeholder="سهم" class="u-sahm" value="0" />
      <button class="remove-row" title="حذف السطر">×</button>
    `;
    row.querySelectorAll("input").forEach((inp) => inp.addEventListener("input", recompute));
    row.querySelector(".remove-row").addEventListener("click", () => {
      row.remove();
      recompute();
    });
    return row;
  };

  body.querySelector("#add-row-btn").addEventListener("click", () => addRows.appendChild(makeRow()));
  body.querySelector("#sub-row-btn").addEventListener("click", () => subRows.appendChild(makeRow()));
  addRows.appendChild(makeRow());
  subRows.appendChild(makeRow());

  const readRows = (wrap) =>
    [...wrap.querySelectorAll(".unit-row")].map((row) => ({
      faddan: row.querySelector(".u-faddan").value,
      qirat: row.querySelector(".u-qirat").value,
      sahm: row.querySelector(".u-sahm").value,
    }));

  let currentRentPrice = 0;

  async function recompute() {
    const addTotal = entriesTotal(readRows(addRows));
    const subTotal = entriesTotal(readRows(subRows));
    const net = subtractTotals(addTotal, subTotal);

    body.querySelector("#add-total").textContent = "الإجمالي: " + formatUnits(addTotal);
    body.querySelector("#sub-total").textContent = "الإجمالي: " + formatUnits(subTotal);
    body.querySelector("#net-total").textContent = formatUnits(net);

    const decimal = areaToFaddanDecimal(net.faddan, net.qirat, net.sahm);
    const rent = calcRent(decimal, currentRentPrice);
    body.querySelector("#net-rent").textContent = "الإيجار الصافي: " + formatMoney(rent);
  }

  // إعداد اختيار السنة وسعر الفدان (مربوط بجدول rent_prices في Supabase، مشترك بين كل المستخدمين)
  const yearSelect = body.querySelector("#rent-year-select");
  const priceInput = body.querySelector("#rent-price-input");
  const saveBtn = body.querySelector("#save-price-btn");
  const nowYear = new Date().getFullYear();
  for (let y = nowYear + 1; y >= nowYear - 6; y--) {
    const opt = document.createElement("option");
    opt.value = y;
    opt.textContent = y;
    yearSelect.appendChild(opt);
  }

  async function loadPriceForYear(year) {
    priceInput.value = "";
    const rec = await getRentPrice(year);
    currentRentPrice = rec ? rec.price : 0;
    priceInput.value = rec ? rec.price : "";
    recompute();
  }
  yearSelect.addEventListener("change", () => loadPriceForYear(yearSelect.value));
  saveBtn.addEventListener("click", async () => {
    saveBtn.disabled = true;
    const ok = await saveRentPrice(yearSelect.value, priceInput.value || 0);
    saveBtn.disabled = false;
    if (!ok) return; // فشل الحفظ، الرسالة عُرضت بالفعل عبر handleError داخل المستودع
    showToast("تم حفظ سعر الفدان", "success");
    currentRentPrice = Number(priceInput.value) || 0;
    recompute();
  });

  loadPriceForYear(yearSelect.value);
}

// ------------------------------------------------------------
// 2) حاسبة توزيع الإيجار على المساحة
// ------------------------------------------------------------
function renderDistributionCalc(body) {
  body.innerHTML = `
    <div class="calc-card">
      <h3>توزيع الإيجار على المساحة</h3>
      <label>قيمة الإيجار الكلية (ج.م)
        <input type="number" id="dist-total-rent" placeholder="مثال: 500000" />
      </label>
      <label>إجمالي الأفدنة
        <input type="number" step="any" id="dist-total-feddan" placeholder="مثال: 12.5" />
      </label>
      <div class="calc-result big" id="dist-result">القيمة لكل فدان: 0 ج.م</div>
    </div>
  `;
  const rentInput = body.querySelector("#dist-total-rent");
  const feddanInput = body.querySelector("#dist-total-feddan");
  const result = body.querySelector("#dist-result");
  const recompute = () => {
    const value = calcRentDistribution(Number(rentInput.value) || 0, Number(feddanInput.value) || 0);
    result.textContent = "القيمة لكل فدان: " + formatMoney(value);
  };
  rentInput.addEventListener("input", recompute);
  feddanInput.addEventListener("input", recompute);
}

// ------------------------------------------------------------
// 3) حاسبة الإيجار مقابل السداد
// ------------------------------------------------------------
function renderPaymentCalc(body) {
  body.innerHTML = `
    <div class="calc-card">
      <h3>الإيجار مقابل السداد</h3>
      <label>قيمة الإيجار (ج.م)
        <input type="number" id="pay-rent-value" placeholder="مثال: 45000" />
      </label>
      <label>المبلغ المسدد (ج.م)
        <input type="number" id="pay-amount-paid" placeholder="مثال: 20000" />
      </label>
      <div class="calc-result" id="pay-result"></div>
    </div>
  `;
  const rentValue = body.querySelector("#pay-rent-value");
  const amountPaid = body.querySelector("#pay-amount-paid");
  const result = body.querySelector("#pay-result");
  const recompute = () => {
    const { remaining, percentPaid, status } = calcRentVsPayment(Number(rentValue.value) || 0, Number(amountPaid.value) || 0);
    result.innerHTML = `المتبقي: ${formatMoney(remaining)}<br/>نسبة السداد: ${percentPaid}%<br/>الحالة: ${status}`;
  };
  rentValue.addEventListener("input", recompute);
  amountPaid.addEventListener("input", recompute);
  recompute();
}

// ------------------------------------------------------------
// 4) حاسبة الأيام المتأخرة والغرامة الاختيارية
// ------------------------------------------------------------
function renderOverdueCalc(body) {
  body.innerHTML = `
    <div class="calc-card">
      <h3>الأيام المتأخرة والغرامة (اختياري)</h3>
      <label>تاريخ الاستحقاق
        <input type="date" id="ov-due-date" />
      </label>
      <label>المبلغ المتبقي (ج.م)
        <input type="number" id="ov-remaining" placeholder="مثال: 10000" />
      </label>
      <label>نسبة غرامة شهرية تجريبية % (اختياري)
        <input type="number" id="ov-penalty-pct" placeholder="مثال: 1" />
      </label>
      <div class="calc-result" id="ov-result"></div>
      <small class="muted">الغرامة هنا للتجربة فقط ولا تُحفظ في القاعدة إلا بعد التأكيد اليدوي.</small>
    </div>
  `;
  const due = body.querySelector("#ov-due-date");
  const remaining = body.querySelector("#ov-remaining");
  const pct = body.querySelector("#ov-penalty-pct");
  const result = body.querySelector("#ov-result");
  const recompute = () => {
    const { daysOverdue, penalty, note } = calcOverdue(due.value, Number(remaining.value) || 0, Number(pct.value) || 0);
    result.innerHTML = note
      ? note
      : `عدد أيام التأخير: ${daysOverdue} يوم<br/>الغرامة التقديرية: ${formatMoney(penalty)}`;
  };
  [due, remaining, pct].forEach((el) => el.addEventListener("input", recompute));
}
