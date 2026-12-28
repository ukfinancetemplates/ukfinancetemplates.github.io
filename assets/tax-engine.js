(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.UKTaxEngine = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function num(v, fallback) {
    var parsed = Number(v);
    return Number.isFinite(parsed) ? parsed : (fallback || 0);
  }

  function calcPersonalAllowance(adjustedNetIncome, rates) {
    var it = rates.income_tax_ewni;
    var ani = Math.max(0, num(adjustedNetIncome, 0));
    var reduction = Math.max(0, ani - it.pa_taper_threshold_gbp) / 2;
    return round2(Math.max(0, it.personal_allowance_gbp - reduction));
  }

  function calcIncomeTax(adjustedGross, rates, giftAidNet) {
    var it = rates.income_tax_ewni;
    var gross = Math.max(0, num(adjustedGross, 0));
    var giftAidGross = Math.max(0, num(giftAidNet, 0)) * 1.25;
    var ani = Math.max(0, gross - giftAidGross);
    var pa = calcPersonalAllowance(ani, rates);

    var basicWidth = it.basic_band_width_gbp + giftAidGross;
    var taxable = Math.max(0, gross - pa);
    var basicTaxable = Math.min(taxable, basicWidth);
    var higherLimitAbovePa = Math.max(0, it.pa_zero_threshold_gbp + giftAidGross - pa);
    var higherBandWidth = Math.max(0, higherLimitAbovePa - basicWidth);
    var higherTaxable = Math.min(Math.max(0, taxable - basicWidth), higherBandWidth);
    var additionalTaxable = Math.max(0, taxable - basicWidth - higherBandWidth);

    var basicTax = basicTaxable * it.rates.basic;
    var higherTax = higherTaxable * it.rates.higher;
    var additionalTax = additionalTaxable * it.rates.additional;
    var totalTax = basicTax + higherTax + additionalTax;

    var in100kTrap = ani > it.pa_taper_threshold_gbp && ani <= it.pa_zero_threshold_gbp + giftAidGross;
    var marginalRatePct = 0;
    if (gross <= pa) {
      marginalRatePct = 0;
    } else if (taxable <= basicWidth) {
      marginalRatePct = it.rates.basic * 100;
    } else if (in100kTrap) {
      marginalRatePct = 60;
    } else if (additionalTaxable > 0) {
      marginalRatePct = it.rates.additional * 100;
    } else {
      marginalRatePct = it.rates.higher * 100;
    }

    return {
      adjustedGross: round2(gross),
      adjustedNetIncome: round2(ani),
      personalAllowance: round2(pa),
      taxableIncome: round2(taxable),
      basicTax: round2(basicTax),
      higherTax: round2(higherTax),
      additionalTax: round2(additionalTax),
      totalTax: round2(totalTax),
      effectiveTaxRatePct: gross > 0 ? round2((totalTax / gross) * 100) : 0,
      marginalTaxRatePct: round2(marginalRatePct),
      in100kTrap: in100kTrap
    };
  }

  function calcClass1NI(adjustedGross, rates) {
    var c1 = rates.national_insurance.class_1_employee;
    var gross = Math.max(0, num(adjustedGross, 0));
    var mainSlice = Math.max(0, Math.min(gross, c1.uel_annual) - c1.primary_threshold_annual);
    var upperSlice = Math.max(0, gross - c1.uel_annual);
    var mainNI = mainSlice * c1.main_rate;
    var upperNI = upperSlice * c1.upper_rate;
    var totalNI = mainNI + upperNI;

    var marginalRatePct = 0;
    if (gross > c1.uel_annual) {
      marginalRatePct = c1.upper_rate * 100;
    } else if (gross > c1.primary_threshold_annual) {
      marginalRatePct = c1.main_rate * 100;
    }

    return {
      adjustedGross: round2(gross),
      mainNI: round2(mainNI),
      upperNI: round2(upperNI),
      totalNI: round2(totalNI),
      marginalNIRatePct: round2(marginalRatePct)
    };
  }

  function calcClass4NI(profit, rates) {
    var c4 = rates.national_insurance.class_4_self_employed;
    var p = Math.max(0, num(profit, 0));
    var mainSlice = Math.max(0, Math.min(p, c4.upper_profits_limit) - c4.lower_profits_limit);
    var upperSlice = Math.max(0, p - c4.upper_profits_limit);
    var mainNI = mainSlice * c4.main_rate;
    var upperNI = upperSlice * c4.upper_rate;
    var totalNI = mainNI + upperNI;

    var marginalRatePct = 0;
    if (p > c4.upper_profits_limit) {
      marginalRatePct = c4.upper_rate * 100;
    } else if (p > c4.lower_profits_limit) {
      marginalRatePct = c4.main_rate * 100;
    }

    return {
      profit: round2(p),
      mainNI: round2(mainNI),
      upperNI: round2(upperNI),
      totalNI: round2(totalNI),
      marginalNIRatePct: round2(marginalRatePct)
    };
  }

  function calcCorporationTax(profit, rates, associatedCompanies) {
    var ct = rates.corporation_tax;
    var assoc = Math.max(1, Math.floor(num(associatedCompanies, 1) || 1));
    var p = Math.max(0, num(profit, 0));
    var smallLimit = ct.small_profits_limit_gbp / assoc;
    var upperLimit = ct.upper_limit_gbp / assoc;

    var totalTax = 0;
    var marginalRatePct = 0;
    if (p <= 0) {
      totalTax = 0;
      marginalRatePct = 0;
    } else if (p <= smallLimit) {
      totalTax = p * ct.small_profits_rate;
      marginalRatePct = ct.small_profits_rate * 100;
    } else if (p >= upperLimit) {
      totalTax = p * ct.main_rate;
      marginalRatePct = ct.main_rate * 100;
    } else {
      var relief = (upperLimit - p) * (3 / 200);
      totalTax = Math.max(0, p * ct.main_rate - relief);
      marginalRatePct = ct.marginal_effective_rate * 100;
    }

    return {
      taxableProfit: round2(p),
      smallLimit: round2(smallLimit),
      upperLimit: round2(upperLimit),
      totalTax: round2(totalTax),
      effectiveRatePct: p > 0 ? round2((totalTax / p) * 100) : 0,
      marginalRatePct: round2(marginalRatePct)
    };
  }

  function calcStudentLoan(income, plan, hasPostgrad, taxYear, rates) {
    var yearKey = taxYear && rates.student_loans[taxYear] ? taxYear : "2026/27";
    var sl = rates.student_loans[yearKey];
    var inc = Math.max(0, num(income, 0));
    var pKey = (plan || "none").toLowerCase();

    var ugThreshold = null;
    if (Object.prototype.hasOwnProperty.call(sl, pKey) && pKey !== "postgrad") {
      ugThreshold = sl[pKey];
    }

    var ugRepayment = ugThreshold !== null ? Math.max(0, inc - ugThreshold) * sl.ug_rate : 0;
    var pgRepayment = hasPostgrad ? Math.max(0, inc - sl.postgrad) * sl.pg_rate : 0;
    var totalRepayment = ugRepayment + pgRepayment;

    var combinedMarginalPct = 0;
    if (ugThreshold !== null && inc > ugThreshold) {
      combinedMarginalPct += sl.ug_rate * 100;
    }
    if (hasPostgrad && inc > sl.postgrad) {
      combinedMarginalPct += sl.pg_rate * 100;
    }

    return {
      taxYear: yearKey,
      plan: pKey,
      ugThreshold: ugThreshold,
      ugRepayment: round2(ugRepayment),
      pgRepayment: round2(pgRepayment),
      totalRepayment: round2(totalRepayment),
      combinedMarginalRatePct: round2(combinedMarginalPct)
    };
  }

  function calcTakeHome(input, rates) {
    var salary = Math.max(0, num(input.salary, 0));
    var pensionPct = Math.max(0, Math.min(100, num(input.pensionPct, 0)));
    var plan = input.plan || "none";
    var hasPostgrad = Boolean(input.hasPostgrad);
    var isaUsed = Math.max(0, num(input.isaUsed, 0));
    var taxYear = input.taxYear || "2026/27";

    var pensionContribution = salary * (pensionPct / 100);
    var adjustedGross = Math.max(0, salary - pensionContribution);
    var tax = calcIncomeTax(adjustedGross, rates, 0);
    var ni = calcClass1NI(adjustedGross, rates);
    var sl = calcStudentLoan(adjustedGross, plan, hasPostgrad, taxYear, rates);

    var netPay = Math.max(0, adjustedGross - tax.totalTax - ni.totalNI - sl.totalRepayment);
    var marginalTaxAndNiPct = round2(tax.marginalTaxRatePct + ni.marginalNIRatePct);
    var trapLimit = rates.income_tax_ewni.pa_taper_threshold_gbp;
    var trapTriggered = adjustedGross > trapLimit;
    var sacrificeNeeded = trapTriggered ? round2(adjustedGross - trapLimit) : 0;
    var isaAllowance = rates.pensions_and_isa.isa_allowance_gbp;
    var isaRemaining = Math.max(0, isaAllowance - isaUsed);

    return {
      salary: round2(salary),
      pensionPct: round2(pensionPct),
      pensionContribution: round2(pensionContribution),
      adjustedGross: round2(adjustedGross),
      personalAllowance: tax.personalAllowance,
      incomeTax: tax.totalTax,
      class1NI: ni.totalNI,
      studentLoan: sl.totalRepayment,
      netAnnual: round2(netPay),
      netMonthly: round2(netPay / 12),
      marginalTaxAndNiPct: marginalTaxAndNiPct,
      marginalWithLoanPct: round2(marginalTaxAndNiPct + sl.combinedMarginalRatePct),
      effectiveDeductionPct: salary > 0 ? round2(((salary - pensionContribution - netPay) / salary) * 100) : 0,
      trapTriggered: trapTriggered,
      in100kTrapBand: tax.in100kTrap,
      sacrificeNeeded: sacrificeNeeded,
      isaAllowance: isaAllowance,
      isaUsed: round2(isaUsed),
      isaRemaining: round2(isaRemaining)
    };
  }

  function calc100kTrap(input, rates) {
    var grossSalary = Math.max(0, num(input.grossSalary, 0));
    var existingPension = Math.max(0, num(input.existingPension, 0));
    var giftAid = Math.max(0, num(input.giftAid, 0));
    var childrenUnder4 = Math.max(0, Math.floor(num(input.childrenUnder4, 0)));
    var childcareValuePerChild = input.childcareValuePerChild !== undefined
      ? Math.max(0, num(input.childcareValuePerChild, 5250))
      : 5250;

    var adjustedSalaryNow = Math.max(0, grossSalary - existingPension);
    var taxNow = calcIncomeTax(adjustedSalaryNow, rates, giftAid);
    var niNow = calcClass1NI(adjustedSalaryNow, rates);

    var threshold = rates.income_tax_ewni.pa_taper_threshold_gbp;
    var sacrificeNeeded = Math.max(0, taxNow.adjustedNetIncome - threshold);
    var targetAdjustedSalary = Math.max(0, adjustedSalaryNow - sacrificeNeeded);

    var taxAfter = calcIncomeTax(targetAdjustedSalary, rates, giftAid);
    var niAfter = calcClass1NI(targetAdjustedSalary, rates);

    var taxSaved = Math.max(0, taxNow.totalTax - taxAfter.totalTax);
    var niSaved = Math.max(0, niNow.totalNI - niAfter.totalNI);
    var taxAndNiSaved = taxSaved + niSaved;
    var netPensionCost = Math.max(0, sacrificeNeeded - taxAndNiSaved);
    var effectiveReliefPct = sacrificeNeeded > 0 ? (taxAndNiSaved / sacrificeNeeded) * 100 : 0;

    var childcareAtRisk = sacrificeNeeded > 0 ? childrenUnder4 * childcareValuePerChild : 0;
    var combinedWealthGain = taxAndNiSaved + childcareAtRisk;

    return {
      grossSalary: round2(grossSalary),
      existingPension: round2(existingPension),
      giftAid: round2(giftAid),
      adjustedNetIncomeNow: taxNow.adjustedNetIncome,
      personalAllowanceNow: taxNow.personalAllowance,
      incomeTaxNow: taxNow.totalTax,
      niNow: niNow.totalNI,
      netTakeHomeNow: round2(adjustedSalaryNow - taxNow.totalTax - niNow.totalNI),
      sacrificeNeeded: round2(sacrificeNeeded),
      personalAllowanceAfter: taxAfter.personalAllowance,
      taxSaved: round2(taxSaved),
      niSaved: round2(niSaved),
      taxAndNiSaved: round2(taxAndNiSaved),
      netPensionCost: round2(netPensionCost),
      effectiveReliefPct: round2(effectiveReliefPct),
      childcareSaved: round2(childcareAtRisk),
      combinedWealthGain: round2(combinedWealthGain),
      totalPensionBoost: round2(existingPension + sacrificeNeeded)
    };
  }

  function calcBandStackedTax(baseNonPropertyIncome, extraPropertyProfit, propertyRates, rates) {
    var it = rates.income_tax_ewni;
    var base = Math.max(0, num(baseNonPropertyIncome, 0));
    var extra = Math.max(0, num(extraPropertyProfit, 0));
    var totalIncome = base + extra;

    var paBaseOnly = calcPersonalAllowance(base, rates);
    var paCombined = calcPersonalAllowance(totalIncome, rates);

    function computeTaxSlice(incomeAmount, paUsed, bandRates) {
      var taxable = Math.max(0, incomeAmount - paUsed);
      var basicW = it.basic_band_width_gbp;
      var higherW = Math.max(0, it.pa_zero_threshold_gbp - paUsed - basicW);

      var bSlice = Math.min(taxable, basicW);
      var hSlice = Math.min(Math.max(0, taxable - basicW), higherW);
      var aSlice = Math.max(0, taxable - basicW - higherW);
      return {
        b: bSlice * bandRates[0],
        h: hSlice * bandRates[1],
        a: aSlice * bandRates[2],
        total: bSlice * bandRates[0] + hSlice * bandRates[1] + aSlice * bandRates[2],
        bSlice: bSlice,
        hSlice: hSlice,
        aSlice: aSlice
      };
    }

    var baseTaxStandard = computeTaxSlice(base, paBaseOnly, [it.rates.basic, it.rates.higher, it.rates.additional]).total;
    var baseTaxAtNewPa = computeTaxSlice(base, paCombined, [it.rates.basic, it.rates.higher, it.rates.additional]);
    var combinedWithPropertyRates = computeTaxSlice(totalIncome, paCombined, propertyRates);

    var propTaxOnPropertySlice = (combinedWithPropertyRates.b - baseTaxAtNewPa.bSlice * propertyRates[0]) +
      (combinedWithPropertyRates.h - baseTaxAtNewPa.hSlice * propertyRates[1]) +
      (combinedWithPropertyRates.a - baseTaxAtNewPa.aSlice * propertyRates[2]);
    var paDragOnBase = baseTaxAtNewPa.total - baseTaxStandard;

    return Math.max(0, propTaxOnPropertySlice + paDragOnBase);
  }

  function calcLandlordSection24(input, rates) {
    var otherIncome = Math.max(0, num(input.otherIncome, 0));
    var rentalIncome = Math.max(0, num(input.rentalIncome, 0));
    var allowableExpenses = Math.max(0, num(input.allowableExpenses, 0));
    var mortgageInterest = Math.max(0, num(input.mortgageInterest, 0));

    var s24 = rates.property_tax_section24;
    var taxablePropertyProfit = Math.max(0, rentalIncome - allowableExpenses);
    var preTaxCashflow = rentalIncome - allowableExpenses - mortgageInterest;
    var icrPct = mortgageInterest > 0 ? (rentalIncome / mortgageInterest) * 100 : null;

    var grossTax2026 = calcBandStackedTax(otherIncome, taxablePropertyProfit, s24["2026_27_rates"], rates);
    var credit2026 = Math.min(mortgageInterest, taxablePropertyProfit) * s24["2026_27_rates"][0];
    var propertyTax2026 = Math.max(0, grossTax2026 - credit2026);
    var netCash2026 = preTaxCashflow - propertyTax2026;

    var grossTaxApr2027 = calcBandStackedTax(otherIncome, taxablePropertyProfit, s24.apr_2027_rates, rates);
    var creditApr2027 = Math.min(mortgageInterest, taxablePropertyProfit) * s24.apr_2027_rates[0];
    var propertyTaxApr2027 = Math.max(0, grossTaxApr2027 - creditApr2027);
    var netCashApr2027 = preTaxCashflow - propertyTaxApr2027;

    var spvProfit = Math.max(0, rentalIncome - allowableExpenses - mortgageInterest);
    var spvCt = calcCorporationTax(spvProfit, rates, 1);
    var netCashSpv = preTaxCashflow - spvCt.totalTax;

    return {
      otherIncome: round2(otherIncome),
      rentalIncome: round2(rentalIncome),
      allowableExpenses: round2(allowableExpenses),
      mortgageInterest: round2(mortgageInterest),
      taxablePropertyProfit: round2(taxablePropertyProfit),
      preTaxCashflow: round2(preTaxCashflow),
      icrPct: icrPct !== null ? round2(icrPct) : null,
      passesSpvIcr125: icrPct === null || icrPct >= 125,
      passesPersonalIcr145: icrPct === null || icrPct >= 145,
      personal2026Tax: round2(propertyTax2026),
      personal2026Credit: round2(credit2026),
      personal2026NetCash: round2(netCash2026),
      personal2027Tax: round2(propertyTaxApr2027),
      personal2027Credit: round2(creditApr2027),
      personal2027NetCash: round2(netCashApr2027),
      apr2027ExtraTax: round2(propertyTaxApr2027 - propertyTax2026),
      spvTaxableProfit: round2(spvProfit),
      spvCorpTax: spvCt.totalTax,
      spvNetCashRetained: round2(netCashSpv),
      spvAdvantageVs2027: round2(netCashSpv - netCashApr2027)
    };
  }

  function calcSideHustle(input, rates) {
    var payeSalary = Math.max(0, num(input.payeSalary, 0));
    var sideRevenue = Math.max(0, num(input.sideRevenue, 0));
    var actualExpenses = Math.max(0, num(input.actualExpenses, 0));
    var plan = input.plan || "none";
    var hasPostgrad = Boolean(input.hasPostgrad);
    var taxYear = input.taxYear || "2026/27";

    var tradingAllowance = rates.national_insurance.trading_allowance_gbp;
    var registrationRequired = sideRevenue > tradingAllowance;
    var useActualExpenses = actualExpenses > tradingAllowance;
    var deductionUsed = Math.min(sideRevenue, useActualExpenses ? actualExpenses : tradingAllowance);
    var taxableSideProfit = Math.max(0, sideRevenue - deductionUsed);

    var payeTaxOnly = calcIncomeTax(payeSalary, rates, 0).totalTax;
    var combinedTax = calcIncomeTax(payeSalary + taxableSideProfit, rates, 0).totalTax;
    var extraIncomeTax = Math.max(0, combinedTax - payeTaxOnly);

    var class4 = calcClass4NI(taxableSideProfit, rates);
    var slPaye = calcStudentLoan(payeSalary, plan, hasPostgrad, taxYear, rates).totalRepayment;
    var slCombined = calcStudentLoan(payeSalary + taxableSideProfit, plan, hasPostgrad, taxYear, rates).totalRepayment;
    var extraStudentLoan = Math.max(0, slCombined - slPaye);

    var totalExtraSaBill = extraIncomeTax + class4.totalNI + extraStudentLoan;
    var monthlyTaxPot = totalExtraSaBill / 12;
    var cashProfit = sideRevenue - actualExpenses;
    var netKeptAfterTax = cashProfit - totalExtraSaBill;
    var paymentsOnAccountTriggered = totalExtraSaBill > 1000;

    return {
      payeSalary: round2(payeSalary),
      sideRevenue: round2(sideRevenue),
      actualExpenses: round2(actualExpenses),
      recommendedMethod: useActualExpenses ? "Actual Business Expenses" : "£1,000 Trading Allowance",
      registrationRequired: registrationRequired,
      deductionUsed: round2(deductionUsed),
      taxableSideProfit: round2(taxableSideProfit),
      extraIncomeTax: round2(extraIncomeTax),
      class4NI: class4.totalNI,
      extraStudentLoan: round2(extraStudentLoan),
      totalExtraSaBill: round2(totalExtraSaBill),
      monthlyTaxPot: round2(monthlyTaxPot),
      netKeptAfterTax: round2(netKeptAfterTax),
      paymentsOnAccountTriggered: paymentsOnAccountTriggered,
      firstJanPaymentWithPoA: round2(paymentsOnAccountTriggered ? totalExtraSaBill * 1.5 : totalExtraSaBill)
    };
  }

  function calcLtdDirector(input, rates) {
    var companyProfit = Math.max(0, num(input.companyProfit, 0));
    var directorSalary = Math.max(0, num(input.directorSalary, 0));
    var soleDirector = input.soleDirector !== undefined ? Boolean(input.soleDirector) : true;
    var unpaidDla = Math.max(0, num(input.unpaidDla, 0));

    var empCfg = rates.national_insurance.class_1_employer;
    var grossEmployerNI = Math.max(0, directorSalary - empCfg.secondary_threshold_annual) * empCfg.rate;
    var eaOffset = soleDirector ? 0 : Math.min(grossEmployerNI, empCfg.employment_allowance_gbp);
    var employerNI = Math.max(0, grossEmployerNI - eaOffset);

    var taxableCompanyProfit = Math.max(0, companyProfit - directorSalary - employerNI);
    var ct = calcCorporationTax(taxableCompanyProfit, rates, 1);
    var maxDistributable = Math.max(0, taxableCompanyProfit - ct.totalTax);

    var requestedDividends = input.dividendsDrawn === undefined || input.dividendsDrawn === null
      ? maxDistributable
      : Math.max(0, num(input.dividendsDrawn, maxDistributable));
    var dividendsDrawn = Math.min(requestedDividends, maxDistributable);

    var salaryTaxRes = calcIncomeTax(directorSalary, rates, 0);
    var employeeNI = calcClass1NI(directorSalary, rates).totalNI;

    var divCfg = rates.dividends_2026_27;
    var totalPersonalIncome = directorSalary + dividendsDrawn;
    var paCombined = calcPersonalAllowance(totalPersonalIncome, rates);
    var it = rates.income_tax_ewni;

    var salaryTaxAtCombinedPa = Math.max(0, directorSalary - paCombined);
    var divTaxableAfterUnusedPa = Math.max(0, dividendsDrawn - Math.max(0, paCombined - directorSalary));
    var divTaxableAfterAllowance = Math.max(0, divTaxableAfterUnusedPa - divCfg.allowance_gbp);

    var basicCap = it.basic_band_width_gbp;
    var higherCap = Math.max(0, it.pa_zero_threshold_gbp - paCombined);

    var startPos = salaryTaxAtCombinedPa + Math.min(divTaxableAfterUnusedPa, divCfg.allowance_gbp);
    var basicRoomLeft = Math.max(0, basicCap - startPos);
    var divBasic = Math.min(divTaxableAfterAllowance, basicRoomLeft);

    var posAfterBasic = startPos + divBasic;
    var higherRoomLeft = Math.max(0, higherCap - posAfterBasic);
    var divHigher = Math.min(Math.max(0, divTaxableAfterAllowance - divBasic), higherRoomLeft);
    var divAdditional = Math.max(0, divTaxableAfterAllowance - divBasic - divHigher);

    var dividendTax = divBasic * divCfg.basic_rate + divHigher * divCfg.higher_rate + divAdditional * divCfg.additional_rate;

    var combinedTaxOnlyOnTotal = calcIncomeTax(totalPersonalIncome, rates, 0);
    var baseSalaryNonDivTax = (function () {
      var taxableSal = Math.max(0, directorSalary - paCombined);
      var bS = Math.min(taxableSal, basicCap);
      var hCap = Math.max(0, higherCap - basicCap);
      var hS = Math.min(Math.max(0, taxableSal - basicCap), hCap);
      var aS = Math.max(0, taxableSal - basicCap - hCap);
      return bS * it.rates.basic + hS * it.rates.higher + aS * it.rates.additional;
    })();

    var personalIncomeTaxOnSalary = dividendsDrawn > 0 ? baseSalaryNonDivTax : salaryTaxRes.totalTax;
    var totalPersonalTax = personalIncomeTaxOnSalary + employeeNI + dividendTax;
    var netDirectorTakeHome = Math.max(0, directorSalary + dividendsDrawn - totalPersonalTax);
    var retainedInCompany = Math.max(0, maxDistributable - dividendsDrawn);
    var s455Exposure = unpaidDla * rates.corporation_tax.s455_rate;

    return {
      companyProfit: round2(companyProfit),
      directorSalary: round2(directorSalary),
      soleDirector: soleDirector,
      employerNI: round2(employerNI),
      taxableCompanyProfit: round2(taxableCompanyProfit),
      corporationTax: ct.totalTax,
      maxDistributable: round2(maxDistributable),
      dividendsDrawn: round2(dividendsDrawn),
      retainedInCompany: round2(retainedInCompany),
      employeeNI: round2(employeeNI),
      salaryIncomeTax: round2(personalIncomeTaxOnSalary),
      dividendTax: round2(dividendTax),
      netDirectorTakeHome: round2(netDirectorTakeHome),
      effectiveTotalTaxPct: companyProfit > 0 ? round2(((companyProfit - retainedInCompany - netDirectorTakeHome) / companyProfit) * 100) : 0,
      unpaidDla: round2(unpaidDla),
      s455Exposure: round2(s455Exposure),
      in100kTrap: combinedTaxOnlyOnTotal.in100kTrap
    };
  }

  function calcStandardSdlt(price) {
    var p = Math.max(0, num(price, 0));
    var bands = [
      [125000, 0.0],
      [250000, 0.02],
      [925000, 0.05],
      [1500000, 0.10],
      [Infinity, 0.12]
    ];
    var prev = 0;
    var tax = 0;
    for (var i = 0; i < bands.length; i++) {
      var cap = bands[i][0];
      var rate = bands[i][1];
      if (p <= prev) break;
      var slice = Math.min(p, cap) - prev;
      tax += slice * rate;
      prev = cap;
    }
    return round2(tax);
  }

  function calcFtbSdltLisa(input, rates) {
    var price = Math.max(0, num(input.propertyPrice, 0));
    var isFtb = input.isFirstTimeBuyer !== undefined ? Boolean(input.isFirstTimeBuyer) : true;
    var depositPct = input.depositPct !== undefined ? Math.max(0, Math.min(100, num(input.depositPct, 10))) : null;
    var depositSaved = input.depositSaved !== undefined
      ? Math.max(0, num(input.depositSaved, 0))
      : round2(price * ((depositPct || 10) / 100));
    var lisaBalance = Math.max(0, num(input.lisaBalance, 0));
    var legalFees = input.legalFees !== undefined ? Math.max(0, num(input.legalFees, 2500)) : 2500;

    var sdltCfg = rates.sdlt_england_ni;
    var lisaCfg = rates.pensions_and_isa;

    var standardSdlt = calcStandardSdlt(price);
    var ftbEligible = isFtb && price <= sdltCfg.ftb_5pct_cap_gbp;
    var ftbSdlt = ftbEligible
      ? round2(Math.max(0, price - sdltCfg.ftb_zero_band_gbp) * 0.05)
      : standardSdlt;

    var actualSdlt = isFtb ? ftbSdlt : standardSdlt;
    var sdltSaved = isFtb && ftbEligible ? round2(standardSdlt - ftbSdlt) : 0;

    var lisaEligible = price <= lisaCfg.lisa_property_cap_gbp;
    var lisaWithdrawalCharge = lisaEligible ? 0 : round2(lisaBalance * lisaCfg.lisa_withdrawal_charge_post_oct_2026);
    var usableLisaCash = Math.max(0, lisaBalance - lisaWithdrawalCharge);

    var mortgageRequired = Math.max(0, price - depositSaved);
    var totalCashNeeded = depositSaved + actualSdlt + legalFees;

    return {
      propertyPrice: round2(price),
      isFirstTimeBuyer: isFtb,
      ftbEligible: ftbEligible,
      cliffLostFtbRelief: isFtb && price > sdltCfg.ftb_5pct_cap_gbp,
      standardSdlt: round2(standardSdlt),
      actualSdlt: round2(actualSdlt),
      sdltSaved: round2(sdltSaved),
      lisaBalance: round2(lisaBalance),
      lisaEligible: lisaEligible,
      lisaWithdrawalCharge: round2(lisaWithdrawalCharge),
      usableLisaCash: round2(usableLisaCash),
      depositSaved: round2(depositSaved),
      mortgageRequired: round2(mortgageRequired),
      legalFees: round2(legalFees),
      totalCashNeeded: round2(totalCashNeeded)
    };
  }

  function calcPensionIht2027(input, rates) {
    var ihtCfg = rates.inheritance_tax;
    var nonPensionEstate = Math.max(0, num(input.nonPensionEstate, 0));
    var pensionPot = Math.max(0, num(input.pensionPot, 0));
    var leaveToDirectDescendants = input.leaveToDirectDescendants !== undefined ? Boolean(input.leaveToDirectDescendants) : true;
    var useCoupleAllowance = Boolean(input.useCoupleAllowance);
    var deathAge75Plus = input.deathAge75Plus !== undefined ? Boolean(input.deathAge75Plus) : true;
    var beneficiaryTaxRatePct = Math.max(0, Math.min(45, num(input.beneficiaryTaxRatePct, 40)));

    var multiplier = useCoupleAllowance ? 2 : 1;
    var baseNrb = ihtCfg.nrb_gbp * multiplier;
    var maxRnrb = leaveToDirectDescendants ? ihtCfg.rnrb_gbp * multiplier : 0;
    var taperThresh = ihtCfg.rnrb_taper_threshold_gbp;

    var rnrbPre = Math.max(0, maxRnrb - Math.max(0, nonPensionEstate - taperThresh) / 2);
    var allowancePre = baseNrb + rnrbPre;
    var taxablePre = Math.max(0, nonPensionEstate - allowancePre);
    var preApr2027Iht = taxablePre * ihtCfg.standard_rate;

    var totalEstate = nonPensionEstate + pensionPot;
    var rnrbPost = Math.max(0, maxRnrb - Math.max(0, totalEstate - taperThresh) / 2);
    var allowancePost = baseNrb + rnrbPost;
    var taxablePost = Math.max(0, totalEstate - allowancePost);
    var postApr2027Iht = taxablePost * ihtCfg.standard_rate;

    var extraIhtFromPension = Math.max(0, postApr2027Iht - preApr2027Iht);
    var rnrbLostFromPension = Math.max(0, rnrbPre - rnrbPost);
    var pensionNetOfIht = Math.max(0, pensionPot - extraIhtFromPension);
    var beneficiaryIncomeTax = deathAge75Plus ? pensionNetOfIht * (beneficiaryTaxRatePct / 100) : 0;
    var totalTaxOnPension = extraIhtFromPension + beneficiaryIncomeTax;
    var combinedPensionTaxRatePct = pensionPot > 0 ? (totalTaxOnPension / pensionPot) * 100 : 0;
    var netLegacyPostApr2027 = Math.max(0, totalEstate - postApr2027Iht - beneficiaryIncomeTax);
    var netLegacyPreApr2027 = Math.max(0, totalEstate - preApr2027Iht - (deathAge75Plus ? pensionPot * (beneficiaryTaxRatePct / 100) : 0));

    return {
      nonPensionEstate: round2(nonPensionEstate),
      pensionPot: round2(pensionPot),
      totalEstate: round2(totalEstate),
      rnrbPre: round2(rnrbPre),
      rnrbPost: round2(rnrbPost),
      rnrbLostFromPension: round2(rnrbLostFromPension),
      allowancePre: round2(allowancePre),
      allowancePost: round2(allowancePost),
      preApr2027Iht: round2(preApr2027Iht),
      postApr2027Iht: round2(postApr2027Iht),
      extraIhtFromPension: round2(extraIhtFromPension),
      beneficiaryIncomeTax: round2(beneficiaryIncomeTax),
      totalTaxOnPension: round2(totalTaxOnPension),
      combinedPensionTaxRatePct: round2(combinedPensionTaxRatePct),
      netLegacyPreApr2027: round2(netLegacyPreApr2027),
      netLegacyPostApr2027: round2(netLegacyPostApr2027),
      estateReductionFromApr2027: round2(Math.max(0, netLegacyPreApr2027 - netLegacyPostApr2027))
    };
  }

  function calcStudentLoanOverpay(input, rates) {
    var balance0 = Math.max(0, num(input.loanBalance, 0));
    var salary0 = Math.max(0, num(input.annualSalary, 0));
    var salaryGrowthPct = Math.max(0, Math.min(20, num(input.salaryGrowthPct, 3)));
    var interestRatePct = Math.max(0, Math.min(20, num(input.interestRatePct, 6.2)));
    var plan = (input.plan || "plan_2").toLowerCase();
    var yearsRemaining = Math.max(1, Math.min(45, Math.floor(num(input.yearsRemaining, plan === "plan_5" ? 40 : 30))));
    var monthlyOverpayment = Math.max(0, num(input.monthlyOverpayment, 0));
    var isaReturnPct = Math.max(0, Math.min(20, num(input.isaReturnPct, 5)));

    var sl26 = rates.student_loans["2026/27"];
    var sl27 = rates.student_loans["2027/28"];
    var isPg = plan === "postgrad";
    var rate = isPg ? sl26.pg_rate : sl26.ug_rate;
    var thresh26 = sl26[plan] !== undefined ? sl26[plan] : sl26.plan_2;
    var thresh27 = sl27[plan] !== undefined ? sl27[plan] : sl27.plan_2;

    function simulate(extraAnnual) {
      var bal = balance0;
      var sal = salary0;
      var totalPaid = 0;
      var yearsPaid = 0;
      for (var yr = 1; yr <= yearsRemaining; yr++) {
        if (bal <= 0.01) break;
        var thresh = yr === 1 ? thresh26 : thresh27;
        var interest = bal * (interestRatePct / 100);
        bal += interest;
        var mandatory = Math.max(0, sal - thresh) * rate;
        var payment = Math.min(bal, mandatory + extraAnnual);
        bal = Math.max(0, bal - payment);
        totalPaid += payment;
        yearsPaid = yr;
        sal = sal * (1 + salaryGrowthPct / 100);
      }
      return {
        totalPaid: round2(totalPaid),
        writtenOff: round2(bal),
        cleared: bal <= 0.01,
        yearsToClear: bal <= 0.01 ? yearsPaid : yearsRemaining
      };
    }

    var base = simulate(0);
    var over = simulate(monthlyOverpayment * 12);
    var extraPaidOut = Math.max(0, over.totalPaid - base.totalPaid);
    var netRepaymentSaving = round2(base.totalPaid - over.totalPaid);

    // Compound monthly overpayment in an ISA over the overpay horizon
    var isaBalance = 0;
    var monthlyIsaRate = (isaReturnPct / 100) / 12;
    var months = over.yearsToClear * 12;
    for (var m = 0; m < months; m++) {
      isaBalance = (isaBalance + monthlyOverpayment) * (1 + monthlyIsaRate);
    }
    var overpayWorthwhile = over.cleared && netRepaymentSaving > 0;

    return {
      plan: plan,
      threshold2026: thresh26,
      threshold2027: thresh27,
      loanBalance: round2(balance0),
      annualSalary: round2(salary0),
      monthlyOverpayment: round2(monthlyOverpayment),
      yearsRemaining: yearsRemaining,
      baselineTotalRepaid: base.totalPaid,
      baselineWrittenOff: base.writtenOff,
      baselineCleared: base.cleared,
      baselineYearsToClear: base.yearsToClear,
      overpayTotalRepaid: over.totalPaid,
      overpayWrittenOff: over.writtenOff,
      overpayCleared: over.cleared,
      overpayYearsToClear: over.yearsToClear,
      netRepaymentSaving: netRepaymentSaving,
      extraCashPutIn: round2(extraPaidOut),
      isaPotAlternative: round2(isaBalance),
      overpayWorthwhile: overpayWorthwhile
    };
  }

  function calcNetWorthIsaMortgage(input, rates) {
    var propertyValue = Math.max(0, num(input.propertyValue, 0));
    var mortgageBalance = Math.max(0, num(input.mortgageBalance, 0));
    var interestRatePct = Math.max(0, Math.min(25, num(input.interestRatePct, 4.5)));
    var remainingTermYears = Math.max(1, Math.min(45, Math.floor(num(input.remainingTermYears, 22))));
    var monthlyOverpayment = Math.max(0, num(input.monthlyOverpayment, 0));
    var cashIsaBalance = Math.max(0, num(input.cashIsaBalance, 0));
    var ssIsaBalance = Math.max(0, num(input.ssIsaBalance, 0));
    var isaUsed2026 = Math.max(0, num(input.isaUsed2026, 0));
    var pensionInvestments = Math.max(0, num(input.pensionInvestments, 0));
    var otherDebts = Math.max(0, num(input.otherDebts, 0));

    var isaLimit = (rates && rates.pensions_and_isa && rates.pensions_and_isa.isa_allowance_gbp) || 20000;
    var totalIsaBalance = cashIsaBalance + ssIsaBalance;
    var totalAssets = propertyValue + totalIsaBalance + pensionInvestments;
    var totalLiabilities = mortgageBalance + otherDebts;
    var totalNetWorth = totalAssets - totalLiabilities;
    var homeEquity = propertyValue - mortgageBalance;
    var homeEquityPct = propertyValue > 0 ? (homeEquity / propertyValue) * 100 : 0;
    var remainingIsaAllowance = Math.max(0, isaLimit - isaUsed2026);

    var nMonths = remainingTermYears * 12;
    var monthlyRate = (interestRatePct / 100) / 12;
    var baseMonthlyPayment = 0;
    if (mortgageBalance > 0) {
      if (monthlyRate === 0) {
        baseMonthlyPayment = mortgageBalance / nMonths;
      } else {
        var pow = Math.pow(1 + monthlyRate, nMonths);
        baseMonthlyPayment = mortgageBalance * (monthlyRate * pow) / (pow - 1);
      }
    }

    function simulateMortgage(extraMonthly) {
      if (mortgageBalance <= 0) {
        return { months: 0, totalInterest: 0, totalPaid: 0 };
      }
      var bal = mortgageBalance;
      var totalInt = 0;
      var totalPaid = 0;
      var months = 0;
      for (var m = 1; m <= nMonths; m++) {
        var interest = bal * monthlyRate;
        totalInt += interest;
        var pay = Math.min(bal + interest, baseMonthlyPayment + extraMonthly);
        bal = bal + interest - pay;
        totalPaid += pay;
        months = m;
        if (bal <= 0.005) break;
      }
      return {
        months: months,
        totalInterest: round2(totalInt),
        totalPaid: round2(totalPaid)
      };
    }

    var baseline = simulateMortgage(0);
    var withOverpay = simulateMortgage(monthlyOverpayment);
    var interestSaved = Math.max(0, baseline.totalInterest - withOverpay.totalInterest);
    var monthsCut = Math.max(0, baseline.months - withOverpay.months);

    return {
      propertyValue: round2(propertyValue),
      mortgageBalance: round2(mortgageBalance),
      totalAssets: round2(totalAssets),
      totalLiabilities: round2(totalLiabilities),
      totalNetWorth: round2(totalNetWorth),
      homeEquity: round2(homeEquity),
      homeEquityPct: round2(homeEquityPct),
      totalIsaBalance: round2(totalIsaBalance),
      isaAnnualLimit: isaLimit,
      isaUsed2026: round2(isaUsed2026),
      remainingIsaAllowance: round2(remainingIsaAllowance),
      baseMonthlyPayment: round2(baseMonthlyPayment),
      newMonthlyPayment: round2(mortgageBalance > 0 ? baseMonthlyPayment + monthlyOverpayment : 0),
      baselineMonths: baseline.months,
      overpayMonths: withOverpay.months,
      monthsCut: monthsCut,
      baselineInterest: baseline.totalInterest,
      overpayInterest: withOverpay.totalInterest,
      interestSaved: round2(interestSaved)
    };
  }

  function calcCisRefund(input, rates) {
    var grossInvoiced = Math.max(0, num(input.grossInvoiced, 0));
    var materialsCost = Math.min(grossInvoiced, Math.max(0, num(input.materialsCost, 0)));
    var cisStatus = input.cisStatus || "registered";
    var otherExpenses = Math.max(0, num(input.otherExpenses, 0));

    var cisCfg = (rates && rates.cis_construction) || {
      registered_deduction_rate: 0.2,
      unregistered_deduction_rate: 0.3,
      gross_payment_rate: 0.0
    };
    var cisRate = cisStatus === "unregistered"
      ? cisCfg.unregistered_deduction_rate
      : (cisStatus === "gross" ? cisCfg.gross_payment_rate : cisCfg.registered_deduction_rate);

    var netLabour = Math.max(0, grossInvoiced - materialsCost);
    var cisDeducted = netLabour * cisRate;
    var taxableProfit = Math.max(0, netLabour - otherExpenses);

    var itRes = calcIncomeTax(taxableProfit, rates, 0);
    var c4Res = calcClass4NI(taxableProfit, rates);
    var totalTaxAndNi = itRes.totalTax + c4Res.totalNI;
    var refundOrPayable = cisDeducted - totalTaxAndNi;
    var netCashKept = Math.max(0, grossInvoiced - materialsCost - otherExpenses - totalTaxAndNi);

    return {
      grossInvoiced: round2(grossInvoiced),
      materialsCost: round2(materialsCost),
      netLabour: round2(netLabour),
      cisStatus: cisStatus,
      cisRatePct: round2(cisRate * 100),
      cisDeducted: round2(cisDeducted),
      otherExpenses: round2(otherExpenses),
      taxableProfit: round2(taxableProfit),
      personalAllowance: itRes.personalAllowance,
      incomeTax: itRes.totalTax,
      class4NI: c4Res.totalNI,
      totalTaxAndNi: round2(totalTaxAndNi),
      refundOrPayable: round2(refundOrPayable),
      isRefund: refundOrPayable >= 0,
      netCashKept: round2(netCashKept)
    };
  }

  function calcIr35Umbrella(input, rates) {
    var dayRate = Math.max(0, num(input.dayRate, 0));
    var workingDays = Math.max(0, Math.min(365, num(input.workingDays, 220)));
    var umbrellaMarginWeekly = Math.max(0, num(input.umbrellaMarginWeekly, 25));
    var apprenticeshipLevy = input.apprenticeshipLevy !== undefined ? Boolean(input.apprenticeshipLevy) : true;
    var ltdExpensesAnnual = Math.max(0, num(input.ltdExpensesAnnual, 3000));
    var directorSalary = Math.max(0, num(input.directorSalary, rates.income_tax_ewni.personal_allowance_gbp));
    var soleDirector = input.soleDirector !== undefined ? Boolean(input.soleDirector) : true;

    var grossBilling = dayRate * workingDays;
    var annualMargin = Math.min(grossBilling, umbrellaMarginWeekly * 52);
    var assignmentRate = Math.max(0, grossBilling - annualMargin);

    var empCfg = rates.national_insurance.class_1_employer;
    var secThresh = empCfg.secondary_threshold_annual;
    var empRate = empCfg.rate;
    var levyRate = apprenticeshipLevy ? 0.005 : 0.0;

    var grossSalary = 0;
    if (assignmentRate <= secThresh * (1 + levyRate)) {
      grossSalary = assignmentRate / (1 + levyRate);
    } else {
      grossSalary = (assignmentRate + secThresh * empRate) / (1 + empRate + levyRate);
    }

    var employerNI = Math.max(0, grossSalary - secThresh) * empRate;
    var levy = grossSalary * levyRate;
    var umbTax = calcIncomeTax(grossSalary, rates, 0).totalTax;
    var umbNi = calcClass1NI(grossSalary, rates).totalNI;
    var umbrellaNetPay = Math.max(0, grossSalary - umbTax - umbNi);

    var ltdCompanyProfit = Math.max(0, grossBilling - ltdExpensesAnnual);
    var ltdRes = calcLtdDirector({
      companyProfit: ltdCompanyProfit,
      directorSalary: directorSalary,
      soleDirector: soleDirector,
      unpaidDla: 0
    }, rates);

    var outsideNetPay = ltdRes.netDirectorTakeHome;
    var outsideVsInsideDiff = round2(outsideNetPay - umbrellaNetPay);

    return {
      dayRate: round2(dayRate),
      workingDays: workingDays,
      grossBilling: round2(grossBilling),
      annualMargin: round2(annualMargin),
      assignmentRate: round2(assignmentRate),
      umbrellaGrossSalary: round2(grossSalary),
      umbrellaEmployerNI: round2(employerNI),
      apprenticeshipLevy: round2(levy),
      umbrellaIncomeTax: round2(umbTax),
      umbrellaEmployeeNI: round2(umbNi),
      umbrellaNetPay: round2(umbrellaNetPay),
      outsideCompanyProfit: round2(ltdCompanyProfit),
      outsideEmployerNI: ltdRes.employerNI,
      outsideCorpTax: ltdRes.corporationTax,
      outsidePersonalTax: round2(ltdRes.salaryIncomeTax + ltdRes.employeeNI + ltdRes.dividendTax),
      outsideNetPay: round2(outsideNetPay),
      outsideVsInsideDiff: outsideVsInsideDiff,
      outsideMonthlyDiff: round2(outsideVsInsideDiff / 12)
    };
  }

  return {
    round2: round2,
    calcPersonalAllowance: calcPersonalAllowance,
    calcIncomeTax: calcIncomeTax,
    calcClass1NI: calcClass1NI,
    calcClass4NI: calcClass4NI,
    calcCorporationTax: calcCorporationTax,
    calcStudentLoan: calcStudentLoan,
    calcTakeHome: calcTakeHome,
    calc100kTrap: calc100kTrap,
    calcLandlordSection24: calcLandlordSection24,
    calcSideHustle: calcSideHustle,
    calcLtdDirector: calcLtdDirector,
    calcFtbSdltLisa: calcFtbSdltLisa,
    calcPensionIht2027: calcPensionIht2027,
    calcStudentLoanOverpay: calcStudentLoanOverpay,
    calcNetWorthIsaMortgage: calcNetWorthIsaMortgage,
    calcCisRefund: calcCisRefund,
    calcIr35Umbrella: calcIr35Umbrella
  };
});
