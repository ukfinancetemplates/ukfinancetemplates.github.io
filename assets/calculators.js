(function () {
  "use strict";

  function gbp(val) {
    var num = Number(val || 0);
    var sign = num < 0 ? "-" : "";
    var abs = Math.abs(num);
    return (
      sign +
      "£" +
      abs.toLocaleString("en-GB", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })
    );
  }

  function gbp0(val) {
    var num = Number(val || 0);
    var sign = num < 0 ? "-" : "";
    return sign + "£" + Math.round(Math.abs(num)).toLocaleString("en-GB");
  }

  function pct(val) {
    return Number(val || 0).toFixed(1) + "%";
  }

  function setText(id, txt) {
    var el = document.getElementById(id);
    if (el) el.textContent = txt;
  }

  function setClass(id, baseClass, extraClass) {
    var el = document.getElementById(id);
    if (el) el.className = extraClass ? baseClass + " " + extraClass : baseClass;
  }

  function renderStackedBar(containerId, segments) {
    var el = document.getElementById(containerId);
    if (!el) return;
    var total = 0;
    for (var i = 0; i < segments.length; i++) {
      total += Math.max(0, Number(segments[i].value || 0));
    }
    if (total <= 0) total = 1;

    var rects = "";
    var legend = "";
    var x = 0;
    for (var j = 0; j < segments.length; j++) {
      var seg = segments[j];
      var v = Math.max(0, Number(seg.value || 0));
      var w = (v / total) * 100;
      if (w > 0) {
        rects +=
          '<rect x="' +
          x.toFixed(2) +
          '%" y="0" width="' +
          w.toFixed(2) +
          '%" height="14" fill="' +
          seg.color +
          '" />';
        x += w;
      }
      legend +=
        '<span class="legend-item"><span class="legend-swatch" style="background:' +
        seg.color +
        '"></span>' +
        seg.label +
        ": <strong>" +
        gbp0(v) +
        "</strong></span>";
    }

    el.innerHTML =
      '<svg width="100%" height="14" viewBox="0 0 100 14" preserveAspectRatio="none" role="img" aria-label="Breakdown chart" style="border-radius:7px;overflow:hidden;background:#E2DDD3;">' +
      rects +
      "</svg>" +
      '<div class="bar-legend">' +
      legend +
      "</div>";
  }

  function readQueryParams(form) {
    if (!window.URLSearchParams) return;
    var params = new URLSearchParams(window.location.search);
    params.forEach(function (value, key) {
      var input = form.elements.namedItem(key);
      if (!input) return;
      if (input.type === "checkbox") {
        input.checked = value === "1" || value === "true";
      } else {
        input.value = value;
      }
    });
  }

  function syncQueryParams(form) {
    if (!window.history || !window.history.replaceState || !window.URLSearchParams) return;
    var params = new URLSearchParams();
    for (var i = 0; i < form.elements.length; i++) {
      var el = form.elements[i];
      if (!el.name) continue;
      if (el.type === "checkbox") {
        params.set(el.name, el.checked ? "1" : "0");
      } else {
        params.set(el.name, el.value);
      }
    }
    var nextUrl = window.location.pathname + "?" + params.toString() + window.location.hash;
    try {
      window.history.replaceState(null, "", nextUrl);
    } catch (err) {
      // Ignore file:// or restricted history errors
    }
  }

  function applyPreset(form, rawJson) {
    try {
      var data = JSON.parse(rawJson);
      Object.keys(data).forEach(function (k) {
        var el = form.elements.namedItem(k);
        if (!el) return;
        if (el.type === "checkbox") {
          el.checked = Boolean(data[k]);
        } else {
          el.value = String(data[k]);
        }
      });
    } catch (err) {
      // Ignore malformed preset
    }
  }

  function bindPresets(form, onUpdate) {
    var btns = document.querySelectorAll(".preset-btn[data-preset]");
    btns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        btns.forEach(function (b) {
          b.classList.remove("is-active");
        });
        btn.classList.add("is-active");
        applyPreset(form, btn.getAttribute("data-preset"));
        onUpdate(true);
      });
    });
  }

  function initTakeHome(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcTakeHome(
        {
          salary: form.salary.value,
          pensionPct: form.pensionPct.value,
          plan: form.plan.value,
          hasPostgrad: form.hasPostgrad.checked,
          isaUsed: form.isaUsed ? form.isaUsed.value : 0,
          taxYear: "2026/27"
        },
        rates
      );
      setText("out-net-annual", gbp(res.netAnnual));
      setText("out-net-monthly", gbp(res.netMonthly) + " a month after deductions");
      setText("out-adjusted-gross", gbp(res.adjustedGross));
      setText("out-personal-allowance", gbp(res.personalAllowance));
      setText("out-income-tax", gbp(res.incomeTax));
      setText("out-class1-ni", gbp(res.class1NI));
      setText("out-student-loan", gbp(res.studentLoan));
      setText("out-pension-contrib", gbp(res.pensionContribution));
      setText("out-marginal-rate", pct(res.marginalTaxAndNiPct));
      setText("out-isa-remaining", gbp0(res.isaRemaining) + " left of £20,000");

      var alertEl = document.getElementById("out-trap-banner");
      if (alertEl) {
        if (res.in100kTrapBand) {
          alertEl.className = "status-banner is-warn";
          alertEl.textContent =
            "You are in the 62% Personal Allowance taper band. Sacrificing " +
            gbp0(res.sacrificeNeeded) +
            " extra into your pension restores your full £12,570 allowance.";
        } else if (res.trapTriggered) {
          alertEl.className = "status-banner is-warn";
          alertEl.textContent =
            "Your adjusted pay exceeds £100,000. Put " +
            gbp0(res.sacrificeNeeded) +
            " into a pension or Gift Aid to protect funded childcare eligibility.";
        } else {
          alertEl.className = "status-banner is-good";
          alertEl.textContent =
            "Adjusted pay is within £100,000, so you keep your full £12,570 Personal Allowance.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Take-home pay", value: res.netAnnual, color: "#14533C" },
        { label: "Income Tax", value: res.incomeTax, color: "#2563EB" },
        { label: "Class 1 NI", value: res.class1NI, color: "#D97706" },
        { label: "Pension", value: res.pensionContribution, color: "#059669" },
        { label: "Student Loan", value: res.studentLoan, color: "#64748B" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function init100kTrap(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calc100kTrap(
        {
          grossSalary: form.grossSalary.value,
          existingPension: form.existingPension.value,
          childrenUnder4: form.childrenUnder4.value,
          giftAid: form.giftAid.value
        },
        rates
      );
      setText("out-combined-gain", gbp0(res.combinedWealthGain));
      setText(
        "out-combined-sub",
        res.sacrificeNeeded > 0
          ? "Sacrifice " + gbp0(res.sacrificeNeeded) + " extra into pension for £" + Math.round(res.netPensionCost).toLocaleString("en-GB") + " net out-of-pocket cost"
          : "Your adjusted net income is already at or under £100,000"
      );
      setText("out-ani-now", gbp0(res.adjustedNetIncomeNow));
      setText("out-pa-now", gbp0(res.personalAllowanceNow));
      setText("out-sacrifice-needed", gbp0(res.sacrificeNeeded));
      setText("out-tax-ni-saved", gbp(res.taxAndNiSaved));
      setText("out-net-cost", gbp(res.netPensionCost));
      setText("out-effective-relief", pct(res.effectiveReliefPct));
      setText("out-childcare-saved", gbp0(res.childcareSaved));
      setText("out-takehome-now", gbp(res.netTakeHomeNow));

      var banner = document.getElementById("out-trap-status");
      if (banner) {
        if (res.sacrificeNeeded > 0) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Crossing £100,000 drops your Personal Allowance to " +
            gbp0(res.personalAllowanceNow) +
            ". Putting " +
            gbp0(res.sacrificeNeeded) +
            " into salary sacrifice recovers £" +
            Math.round(res.taxAndNiSaved).toLocaleString("en-GB") +
            " in tax and National Insurance.";
        } else {
          banner.className = "status-banner is-good";
          banner.textContent =
            "Adjusted net income is " +
            gbp0(res.adjustedNetIncomeNow) +
            ", keeping your full £12,570 Personal Allowance and Tax-Free Childcare eligibility.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Tax & NI saved", value: res.taxAndNiSaved, color: "#14533C" },
        { label: "Childcare protected", value: res.childcareSaved, color: "#059669" },
        { label: "Net out-of-pocket pension cost", value: res.netPensionCost, color: "#64748B" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initLandlord(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcLandlordSection24(
        {
          otherIncome: form.otherIncome.value,
          rentalIncome: form.rentalIncome.value,
          allowableExpenses: form.allowableExpenses.value,
          mortgageInterest: form.mortgageInterest.value
        },
        rates
      );
      setText("out-spv-net", gbp(res.spvNetCashRetained));
      setText(
        "out-spv-sub",
        "After 19% to 25% Corporation Tax vs " + gbp(res.personal2027NetCash) + " personal post-April 2027"
      );
      setText("out-taxable-profit", gbp(res.taxablePropertyProfit));
      setText("out-pretax-cash", gbp(res.preTaxCashflow));
      setText("out-tax-2026", gbp(res.personal2026Tax));
      setText("out-net-2026", gbp(res.personal2026NetCash));
      setText("out-tax-2027", gbp(res.personal2027Tax));
      setText("out-net-2027", gbp(res.personal2027NetCash));
      setText("out-extra-2027", "+" + gbp(Math.max(0, res.apr2027ExtraTax)) + " extra tax");
      setText("out-spv-ct", gbp(res.spvCorpTax));
      setText("out-icr", res.icrPct !== null ? pct(res.icrPct) : "No mortgage");

      var banner = document.getElementById("out-landlord-banner");
      if (banner) {
        if (res.personal2027NetCash < 0) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Warning: Under April 2027 property tax rates (24%, 44% and 49%), this property leaves negative cashflow after tax (" +
            gbp(res.personal2027NetCash) +
            " a year) in a personal name.";
        } else if (res.spvAdvantageVs2027 > 500) {
          banner.className = "status-banner is-good";
          banner.textContent =
            "A Limited Company SPV saves " +
            gbp0(res.spvAdvantageVs2027) +
            " a year compared with holding in your personal name from April 2027 (note: check mortgage lender ICR and incorporation SDLT before moving existing homes).";
        } else {
          banner.className = "status-banner is-neutral";
          banner.textContent =
            "Personal April 2027 extra tax hit is " +
            gbp(res.apr2027ExtraTax) +
            " a year. Interest coverage ratio is " +
            (res.icrPct !== null ? pct(res.icrPct) : "unencumbered") +
            ".";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Personal Net (Apr 2027)", value: Math.max(0, res.personal2027NetCash), color: "#D97706" },
        { label: "SPV Retained Net", value: Math.max(0, res.spvNetCashRetained), color: "#14533C" },
        { label: "Apr 2027 Personal Tax", value: res.personal2027Tax, color: "#2563EB" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initSideHustle(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcSideHustle(
        {
          payeSalary: form.payeSalary.value,
          sideRevenue: form.sideRevenue.value,
          actualExpenses: form.actualExpenses.value,
          plan: form.plan.value,
          hasPostgrad: form.hasPostgrad.checked
        },
        rates
      );
      setText("out-monthly-pot", gbp(res.monthlyTaxPot));
      setText("out-annual-bill", "Total extra Self-Assessment bill: " + gbp(res.totalExtraSaBill) + " a year");
      setText("out-allowance-method", res.recommendedMethod);
      setText("out-taxable-profit", gbp(res.taxableSideProfit));
      setText("out-extra-tax", gbp(res.extraIncomeTax));
      setText("out-class4-ni", gbp(res.class4NI));
      setText("out-extra-sl", gbp(res.extraStudentLoan));
      setText("out-net-kept", gbp(res.netKeptAfterTax));
      setText("out-jan-bill", res.paymentsOnAccountTriggered ? gbp(res.firstJanPaymentWithPoA) + " (includes first 50% PoA)" : gbp(res.totalExtraSaBill) + " (No PoA due)");

      var banner = document.getElementById("out-sh-banner");
      if (banner) {
        if (!res.registrationRequired) {
          banner.className = "status-banner is-good";
          banner.textContent =
            "Side revenue is at or under £1,000, so the HMRC Trading Allowance covers it in full with no extra tax due.";
        } else if (res.paymentsOnAccountTriggered) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Self-Assessment bill exceeds £1,000, triggering Payments on Account in January and July unless 80% or more is already collected through PAYE.";
        } else {
          banner.className = "status-banner is-neutral";
          banner.textContent =
            "Self-Assessment registration is required (side sales over £1,000), and " +
            res.recommendedMethod +
            " lowers your taxable side profit.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Side Cash Kept", value: Math.max(0, res.netKeptAfterTax), color: "#14533C" },
        { label: "Extra Income Tax", value: res.extraIncomeTax, color: "#2563EB" },
        { label: "Class 4 NI", value: res.class4NI, color: "#D97706" },
        { label: "Extra Student Loan", value: res.extraStudentLoan, color: "#64748B" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initLtdDirector(form, rates) {
    function render(pushUrl) {
      var rawDiv = form.dividendsDrawn && form.dividendsDrawn.value !== "" ? form.dividendsDrawn.value : undefined;
      var res = window.UKTaxEngine.calcLtdDirector(
        {
          companyProfit: form.companyProfit.value,
          directorSalary: form.directorSalary.value,
          soleDirector: form.soleDirector.checked,
          dividendsDrawn: rawDiv,
          unpaidDla: form.unpaidDla.value
        },
        rates
      );
      setText("out-net-director", gbp(res.netDirectorTakeHome));
      setText(
        "out-director-sub",
        "Effective combined company and personal tax rate: " + pct(res.effectiveTotalTaxPct)
      );
      setText("out-employer-ni", gbp(res.employerNI));
      setText("out-corp-tax", gbp(res.corporationTax));
      setText("out-max-div", gbp(res.maxDistributable));
      setText("out-div-drawn", gbp(res.dividendsDrawn));
      setText("out-retained", gbp(res.retainedInCompany));
      setText("out-div-tax", gbp(res.dividendTax));
      setText("out-emp-ni", gbp(res.employeeNI + res.salaryIncomeTax));
      setText("out-s455", gbp(res.s455Exposure));

      var banner = document.getElementById("out-ltd-banner");
      if (banner) {
        if (res.unpaidDla > 0) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "An unpaid Director's Loan Account of " +
            gbp0(res.unpaidDla) +
            " triggers " +
            gbp(res.s455Exposure) +
            " temporary Section 455 Corporation Tax (35.75%) if left unpaid 9 months and 1 day after year end.";
        } else if (res.in100kTrap) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Salary plus dividends pushes total personal income above £100,000, eroding your Personal Allowance.";
        } else {
          banner.className = "status-banner is-good";
          banner.textContent =
            "Zero Section 455 loan exposure. Leave unused post-tax profit (" +
            gbp0(res.retainedInCompany) +
            ") in the company or contribute via employer pension to shelter higher-rate dividend tax.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Director Take-Home", value: res.netDirectorTakeHome, color: "#14533C" },
        { label: "Corporation Tax", value: res.corporationTax, color: "#2563EB" },
        { label: "Dividend & Salary Tax/NI", value: res.dividendTax + res.employeeNI + res.salaryIncomeTax + res.employerNI, color: "#D97706" },
        { label: "Retained in Co.", value: res.retainedInCompany, color: "#059669" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initFtbSdlt(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcFtbSdltLisa(
        {
          propertyPrice: form.propertyPrice.value,
          isFirstTimeBuyer: form.isFirstTimeBuyer.checked,
          depositSaved: form.depositSaved.value,
          lisaBalance: form.lisaBalance.value,
          legalFees: form.legalFees.value
        },
        rates
      );
      setText("out-total-cash", gbp0(res.totalCashNeeded));
      setText(
        "out-cash-sub",
        "Deposit " + gbp0(res.depositSaved) + " plus Stamp Duty " + gbp0(res.actualSdlt) + " plus " + gbp0(res.legalFees) + " fees"
      );
      setText("out-actual-sdlt", gbp(res.actualSdlt));
      setText("out-standard-sdlt", gbp(res.standardSdlt));
      setText("out-sdlt-saved", gbp(res.sdltSaved));
      setText("out-mortgage-req", gbp0(res.mortgageRequired));
      setText("out-lisa-charge", gbp(res.lisaWithdrawalCharge));
      setText("out-lisa-usable", gbp(res.usableLisaCash));

      var banner = document.getElementById("out-ftb-banner");
      if (banner) {
        if (res.cliffLostFtbRelief || !res.lisaEligible) {
          var parts = [];
          if (res.cliffLostFtbRelief) {
            parts.push("Property price exceeds £500,000, so First-Time Buyer Stamp Duty relief is lost completely.");
          }
          if (!res.lisaEligible && res.lisaBalance > 0) {
            parts.push("Exceeding £450,000 triggers a 20% Lifetime ISA withdrawal charge of " + gbp0(res.lisaWithdrawalCharge) + ".");
          }
          banner.className = "status-banner is-warn";
          banner.textContent = parts.join(" ");
        } else if (res.sdltSaved > 0) {
          banner.className = "status-banner is-good";
          banner.textContent =
            "Eligible for both First-Time Buyer Stamp Duty relief (saving " +
            gbp0(res.sdltSaved) +
            ") and penalty-free Lifetime ISA use up to £450,000.";
        } else {
          banner.className = "status-banner is-neutral";
          banner.textContent = "Zero Stamp Duty applies up to £300,000 for first-time buyers.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Deposit", value: res.depositSaved, color: "#14533C" },
        { label: "Stamp Duty", value: res.actualSdlt, color: "#D97706" },
        { label: "Legal & Survey Fees", value: res.legalFees, color: "#64748B" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initPensionIht(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcPensionIht2027(
        {
          nonPensionEstate: form.nonPensionEstate.value,
          pensionPot: form.pensionPot.value,
          leaveToDirectDescendants: form.leaveToDirectDescendants.checked,
          useCoupleAllowance: form.useCoupleAllowance.checked,
          deathAge75Plus: form.deathAge75Plus.checked,
          beneficiaryTaxRatePct: form.beneficiaryTaxRatePct.value
        },
        rates
      );
      setText("out-extra-iht", gbp0(res.extraIhtFromPension));
      setText(
        "out-iht-sub",
        "Total estate " + gbp0(res.totalEstate) + " | Combined pension tax rate " + pct(res.combinedPensionTaxRatePct)
      );
      setText("out-pre-iht", gbp0(res.preApr2027Iht));
      setText("out-post-iht", gbp0(res.postApr2027Iht));
      setText("out-rnrb-lost", gbp0(res.rnrbLostFromPension));
      setText("out-ben-tax", gbp0(res.beneficiaryIncomeTax));
      setText("out-combined-rate", pct(res.combinedPensionTaxRatePct));
      setText("out-net-legacy", gbp0(res.netLegacyPostApr2027));

      var banner = document.getElementById("out-iht-banner");
      if (banner) {
        if (res.combinedPensionTaxRatePct >= 60) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Double-tax trap active: April 2027 IHT plus beneficiary Income Tax removes " +
            pct(res.combinedPensionTaxRatePct) +
            " of the unused pension pot.";
        } else if (res.extraIhtFromPension > 0) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Including the pension in your estate adds " +
            gbp0(res.extraIhtFromPension) +
            " of 40% Inheritance Tax from April 2027.";
        } else {
          banner.className = "status-banner is-good";
          banner.textContent =
            "Total estate remains within available Nil-Rate Band allowances (" +
            gbp0(res.allowancePost) +
            ").";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Net Legacy Kept", value: res.netLegacyPostApr2027, color: "#14533C" },
        { label: "Pre-2027 IHT", value: res.preApr2027Iht, color: "#2563EB" },
        { label: "Extra 2027 Pension IHT", value: res.extraIhtFromPension, color: "#D97706" },
        { label: "Beneficiary Income Tax", value: res.beneficiaryIncomeTax, color: "#92400E" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initStudentLoanOverpay(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcStudentLoanOverpay(
        {
          plan: form.plan.value,
          loanBalance: form.loanBalance.value,
          annualSalary: form.annualSalary.value,
          salaryGrowthPct: form.salaryGrowthPct.value,
          interestRatePct: form.interestRatePct.value,
          yearsRemaining: form.yearsRemaining.value,
          monthlyOverpayment: form.monthlyOverpayment.value,
          isaReturnPct: form.isaReturnPct.value
        },
        rates
      );
      setText(
        "out-sl-verdict-val",
        res.netRepaymentSaving >= 0 ? gbp0(res.netRepaymentSaving) + " saved" : gbp0(Math.abs(res.netRepaymentSaving)) + " extra paid"
      );
      setText(
        "out-sl-sub",
        "Baseline total repaid " + gbp0(res.baselineTotalRepaid) + " vs overpaying " + gbp0(res.overpayTotalRepaid)
      );
      setText("out-base-repaid", gbp0(res.baselineTotalRepaid));
      setText("out-base-writeoff", res.baselineCleared ? "Cleared in " + res.baselineYearsToClear + " yrs" : gbp0(res.baselineWrittenOff) + " written off");
      setText("out-over-repaid", gbp0(res.overpayTotalRepaid));
      setText("out-over-writeoff", res.overpayCleared ? "Cleared in " + res.overpayYearsToClear + " yrs" : gbp0(res.overpayWrittenOff) + " written off");
      setText("out-isa-pot", gbp0(res.isaPotAlternative));
      setText("out-thresh-freeze", gbp0(res.threshold2026) + " to " + gbp0(res.threshold2027));

      var banner = document.getElementById("out-sl-banner");
      if (banner) {
        if (!res.baselineCleared && !res.overpayCleared) {
          banner.className = "status-banner is-warn";
          banner.textContent =
            "Loan is still written off at term end. Overpaying adds " +
            gbp0(Math.abs(res.netRepaymentSaving)) +
            " to your payments without clearing the debt.";
        } else if (res.netRepaymentSaving > 0) {
          banner.className = "status-banner is-good";
          banner.textContent =
            "You clear the loan " +
            Math.max(0, res.baselineYearsToClear - res.overpayYearsToClear) +
            " years earlier and cut total repayments by " +
            gbp0(res.netRepaymentSaving) +
            ". Compare against " +
            gbp0(res.isaPotAlternative) +
            " ISA growth.";
        } else {
          banner.className = "status-banner is-neutral";
          banner.textContent =
            "Baseline clears the loan, or overpaying costs more than mandatory deductions alone.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Overpay Total Paid", value: res.overpayTotalRepaid, color: "#14533C" },
        { label: "Net Saving vs Baseline", value: Math.max(0, res.netRepaymentSaving), color: "#059669" },
        { label: "Alternative ISA Pot", value: res.isaPotAlternative, color: "#2563EB" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initNetWorthIsaMortgage(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcNetWorthIsaMortgage({
        propertyValue: form.elements.propertyValue.value,
        mortgageBalance: form.elements.mortgageBalance.value,
        interestRatePct: form.elements.interestRatePct.value,
        remainingTermYears: form.elements.remainingTermYears.value,
        monthlyOverpayment: form.elements.monthlyOverpayment.value,
        cashIsaBalance: form.elements.cashIsaBalance.value,
        ssIsaBalance: form.elements.ssIsaBalance.value,
        isaUsed2026: form.elements.isaUsed2026.value,
        pensionInvestments: form.elements.pensionInvestments.value,
        otherDebts: form.elements.otherDebts.value
      }, rates);

      setText("out-nw-total", gbp0(res.totalNetWorth));
      setText(
        "out-nw-sub",
        "Total assets " + gbp0(res.totalAssets) + " minus liabilities " + gbp0(res.totalLiabilities)
      );
      setText("out-home-equity-pct", pct(res.homeEquityPct) + " (" + gbp0(res.homeEquity) + ")");
      setText("out-isa-remaining", gbp0(res.remainingIsaAllowance) + " left of " + gbp0(res.isaAnnualLimit));
      setText(
        "out-mort-saved",
        gbp0(res.interestSaved) + " saved | " + res.monthsCut + " months cut"
      );
      setText("out-base-mort-pay", gbp(res.baseMonthlyPayment) + "/mo (" + res.baselineMonths + " mos)");
      setText("out-over-mort-pay", gbp(res.newMonthlyPayment) + "/mo (" + res.overpayMonths + " mos)");

      var banner = document.getElementById("out-nw-banner");
      if (banner) {
        if (res.interestSaved > 0) {
          banner.className = "status-banner is-good";
          banner.textContent =
            "Overpaying saves " +
            gbp0(res.interestSaved) +
            " in mortgage interest and clears your loan " +
            res.monthsCut +
            " months earlier, with " +
            gbp0(res.remainingIsaAllowance) +
            " of 2026/27 ISA allowance remaining.";
        } else {
          banner.className = "status-banner is-neutral";
          banner.textContent =
            "Home equity is " +
            pct(res.homeEquityPct) +
            " with " +
            gbp0(res.remainingIsaAllowance) +
            " of your 2026/27 £20,000 ISA allowance left.";
        }
      }

      renderStackedBar("out-bar", [
        { label: "Home Equity", value: Math.max(0, res.homeEquity), color: "#14533C" },
        { label: "ISAs & Pensions", value: res.totalIsaBalance + Number(form.elements.pensionInvestments.value || 0), color: "#2563EB" },
        { label: "Total Debt", value: res.totalLiabilities, color: "#D97706" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initCisRefund(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcCisRefund({
        grossInvoiced: form.elements.grossInvoiced.value,
        materialsCost: form.elements.materialsCost.value,
        cisStatus: form.elements.cisStatus.value,
        otherExpenses: form.elements.otherExpenses.value
      }, rates);

      if (res.isRefund) {
        setText("out-cis-hero-label", "Estimated HMRC CIS Tax Refund Due");
        setText("out-cis-hero-value", gbp(res.refundOrPayable));
        setText("out-cis-hero-sub", "CIS deducted " + gbp(res.cisDeducted) + " minus Self-Assessment bill " + gbp(res.totalTaxAndNi));
        setClass("out-cis-banner", "status-banner", "is-good");
        setText("out-cis-banner", "Your contractor CIS deductions exceed your 2026/27 Income Tax and Class 4 NI bill by " + gbp(res.refundOrPayable) + ".");
      } else {
        setText("out-cis-hero-label", "Estimated Extra Balancing Payment Due");
        setText("out-cis-hero-value", gbp(Math.abs(res.refundOrPayable)));
        setText("out-cis-hero-sub", "Self-Assessment bill " + gbp(res.totalTaxAndNi) + " exceeds CIS deducted " + gbp(res.cisDeducted));
        setClass("out-cis-banner", "status-banner", "is-warn");
        setText("out-cis-banner", "Set aside " + gbp(Math.abs(res.refundOrPayable)) + " extra for your 31 January Self-Assessment balancing payment.");
      }

      setText("out-net-labour", gbp(res.netLabour));
      setText("out-cis-deducted", gbp(res.cisDeducted) + " (" + res.cisRatePct.toFixed(0) + "%)");
      setText("out-taxable-profit", gbp(res.taxableProfit));
      setText("out-income-tax", gbp(res.incomeTax));
      setText("out-class4-ni", gbp(res.class4NI));
      setText("out-total-liability", gbp(res.totalTaxAndNi));
      setText("out-net-kept", gbp(res.netCashKept));

      renderStackedBar("out-bar", [
        { label: "Net Cash Kept", value: res.netCashKept, color: "#14533C" },
        { label: "Tax & Class 4 NI", value: res.totalTaxAndNi, color: "#2563EB" },
        { label: "Materials & Costs", value: res.materialsCost + res.otherExpenses, color: "#D97706" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initIr35Umbrella(form, rates) {
    function render(pushUrl) {
      var res = window.UKTaxEngine.calcIr35Umbrella({
        dayRate: form.elements.dayRate.value,
        workingDays: form.elements.workingDays.value,
        umbrellaMarginWeekly: form.elements.umbrellaMarginWeekly.value,
        apprenticeshipLevy: form.elements.apprenticeshipLevy.checked,
        ltdExpensesAnnual: form.elements.ltdExpensesAnnual.value,
        directorSalary: form.elements.directorSalary.value,
        soleDirector: form.elements.soleDirector.checked
      }, rates);

      if (res.outsideVsInsideDiff >= 0) {
        setText("out-ir35-hero-value", "+" + gbp(res.outsideVsInsideDiff) + "/yr");
        setText("out-ir35-hero-sub", "Outside IR35 Ltd keeps " + gbp(res.outsideNetPay) + " vs " + gbp(res.umbrellaNetPay) + " inside an umbrella (" + gbp(res.outsideMonthlyDiff) + "/mo more)");
        setClass("out-ir35-banner", "status-banner", "is-good");
        setText("out-ir35-banner", "Outside IR35 Limited Company retains " + gbp(res.outsideVsInsideDiff) + " more net take-home a year at 2026/27 rates.");
      } else {
        setText("out-ir35-hero-value", gbp(res.outsideVsInsideDiff) + "/yr");
        setText("out-ir35-hero-sub", "Inside IR35 umbrella keeps " + gbp(res.umbrellaNetPay) + " vs " + gbp(res.outsideNetPay) + " via Ltd");
        setClass("out-ir35-banner", "status-banner", "is-warn");
        setText("out-ir35-banner", "At these expenses and salary settings, Inside IR35 umbrella net pay leads by " + gbp(Math.abs(res.outsideVsInsideDiff)) + " a year.");
      }

      setText("out-gross-billing", gbp(res.grossBilling));
      setText("out-umb-assignment", gbp(res.assignmentRate));
      setText("out-umb-emp-costs", gbp(res.umbrellaEmployerNI + res.apprenticeshipLevy));
      setText("out-umb-gross-sal", gbp(res.umbrellaGrossSalary));
      setText("out-umb-personal-tax", gbp(res.umbrellaIncomeTax + res.umbrellaEmployeeNI));
      setText("out-umb-net", gbp(res.umbrellaNetPay));
      setText("out-ltd-corp-tax", gbp(res.outsideCorpTax + res.outsideEmployerNI));
      setText("out-ltd-personal-tax", gbp(res.outsidePersonalTax));
      setText("out-ltd-net", gbp(res.outsideNetPay));

      renderStackedBar("out-bar", [
        { label: "Inside IR35 Net", value: res.umbrellaNetPay, color: "#2563EB" },
        { label: "Outside IR35 Net", value: res.outsideNetPay, color: "#14533C" },
        { label: "Inside Tax & Margin", value: Math.max(0, res.grossBilling - res.umbrellaNetPay), color: "#D97706" }
      ]);
      if (pushUrl) syncQueryParams(form);
    }
    readQueryParams(form);
    bindPresets(form, render);
    form.addEventListener("input", function () { render(true); });
    form.addEventListener("change", function () { render(true); });
    render(false);
  }

  function initTemplatesFilter() {
    var filterBtns = document.querySelectorAll(".filter-btn[data-filter]");
    var cards = document.querySelectorAll(".template-item[data-group]");
    if (!filterBtns.length || !cards.length) return;
    filterBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var target = btn.getAttribute("data-filter");
        filterBtns.forEach(function (b) { b.classList.remove("is-active"); });
        btn.classList.add("is-active");
        cards.forEach(function (card) {
          var group = card.getAttribute("data-group");
          card.style.display = target === "all" || target === group ? "" : "none";
        });
      });
    });
  }

  function initShareButtons() {
    var copyBtns = document.querySelectorAll("[data-copy-utm]");
    copyBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var url = btn.getAttribute("data-copy-utm");
        if (!url) return;
        var orig = btn.textContent;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(function () {
            btn.textContent = "Copied UTM Link";
            setTimeout(function () { btn.textContent = orig; }, 2000);
          });
        } else {
          btn.textContent = url;
        }
      });
    });
  }

  function initUrgencyBanner() {
    var banner = document.querySelector("[data-urgency-banner]");
    if (!banner) return;
    var key = "ukft_sa_banner_dismissed";
    try {
      if (window.sessionStorage && window.sessionStorage.getItem(key) === "1") {
        banner.setAttribute("hidden", "");
        return;
      }
    } catch (err) {
      // Ignore storage access errors
    }
    var btn = banner.querySelector("[data-dismiss-urgency]");
    if (btn) {
      btn.addEventListener("click", function () {
        banner.setAttribute("hidden", "");
        try {
          if (window.sessionStorage) window.sessionStorage.setItem(key, "1");
        } catch (err) {
          // Ignore storage access errors
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    initUrgencyBanner();
    initTemplatesFilter();
    initShareButtons();
    var form = document.querySelector("form[data-calculator]");
    if (!form || !window.UKTaxEngine || !window.UK_TAX_RATES_2026_27) return;
    var kind = form.getAttribute("data-calculator");
    var rates = window.UK_TAX_RATES_2026_27;

    if (kind === "take-home") initTakeHome(form, rates);
    else if (kind === "trap-100k") init100kTrap(form, rates);
    else if (kind === "landlord") initLandlord(form, rates);
    else if (kind === "side-hustle") initSideHustle(form, rates);
    else if (kind === "ltd-director") initLtdDirector(form, rates);
    else if (kind === "ftb-sdlt") initFtbSdlt(form, rates);
    else if (kind === "pension-iht") initPensionIht(form, rates);
    else if (kind === "student-loan") initStudentLoanOverpay(form, rates);
    else if (kind === "net-worth-isa-mortgage") initNetWorthIsaMortgage(form, rates);
    else if (kind === "cis-refund") initCisRefund(form, rates);
    else if (kind === "ir35-umbrella") initIr35Umbrella(form, rates);
  });
})();
