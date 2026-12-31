











(() => {
  'use strict';
  const R = (() => {
    function abs(a) {
        return a < 0n ? -a : a;
    }
    function gcd(a, b) {
        a = abs(a);
        b = abs(b);
        while (b !== 0n) {
            [a, b] = [b, a % b];
        }
        return a;
    }
    function rat(n, d = 1n) {
        let nn = BigInt(n);
        let dd = BigInt(d);
        if (dd === 0n)
            throw new RangeError('Division by zero');
        if (dd < 0n) {
            nn = -nn;
            dd = -dd;
        }
        const g = gcd(nn, dd) || 1n;
        return { n: nn / g, d: dd / g };
    }
    const ZERO = rat(0);
    const ONE = rat(1);
 
    function fromBp(bp) {
        return rat(bp, 10000n);
    }
    function add(a, b) {
        return rat(a.n * b.d + b.n * a.d, a.d * b.d);
    }
    function sub(a, b) {
        return rat(a.n * b.d - b.n * a.d, a.d * b.d);
    }
    function mul(a, b) {
        return rat(a.n * b.n, a.d * b.d);
    }
    function div(a, b) {
        if (b.n === 0n)
            throw new RangeError('Division by zero');
        return rat(a.n * b.d, a.d * b.n);
    }
    function cmp(a, b) {
        const l = a.n * b.d;
        const r = b.n * a.d;
        return l < r ? -1 : l > r ? 1 : 0;
    }
    const eq = (a, b) => cmp(a, b) === 0;
    const lt = (a, b) => cmp(a, b) < 0;
    const le = (a, b) => cmp(a, b) <= 0;
    const gt = (a, b) => cmp(a, b) > 0;
    const ge = (a, b) => cmp(a, b) >= 0;
    function max(a, b) {
        return ge(a, b) ? a : b;
    }
    function floor(a) {
        const q = a.n / a.d;
        return a.n < 0n && q * a.d !== a.n ? q - 1n : q;
    }
    function ceil(a) {
        const q = a.n / a.d;
        return a.n > 0n && q * a.d !== a.n ? q + 1n : q;
    }
 
    function roundHalf(a) {
        const r = floor(add(rat(abs(a.n), a.d), rat(1, 2)));
        return a.n < 0n ? -r : r;
    }
    function isInteger(a) {
        return a.d === 1n;
    }
 
    function product(values) {
        return values.reduce(mul, ONE);
    }

    return { rat, fromBp, add, sub, mul, div, cmp, eq, lt, le, gt, ge, max, floor, ceil, roundHalf, isInteger, product, ZERO, ONE };
  })();
  const { ONE, add, ceil, div, eq, fromBp, gt, isInteger, lt, mul, product, rat, roundHalf, sub, floor: floorOf } = R;


 
  const SALE = 'sale';







  const WHITESPACE = /[\s\u00a0\u202f]/g;




  function parseScaled(input, decimals) {
      let s = input.replace(WHITESPACE, '');
      if (s === '')
          return { ok: false, error: 'empty' };
      const negative = s.startsWith('-');
      if (negative)
          s = s.slice(1);
      const m = /^(\d*)(?:[.,](\d*))?$/.exec(s);
      if (!m || (m[1] === '' && (m[2] ?? '') === ''))
          return { ok: false, error: 'invalid' };
      const intPart = m[1] || '0';
      let frac = (m[2] ?? '').replace(/0+$/, '');
      if (frac.length > decimals)
          return { ok: false, error: 'tooManyDecimals' };
      frac = frac.padEnd(decimals, '0');
      const value = BigInt(intPart) * 10n ** BigInt(decimals) + BigInt(frac || '0');
      if (negative && value !== 0n)
          return { ok: false, error: 'negative' };
      return { ok: true, value };
  }
 
  const parseMoney = (s) => parseScaled(s, 2);
 
  const parsePercentBp = (s) => parseScaled(s, 2);
 
  const parseMultiplierBp = (s) => parseScaled(s, 4);
 
  function parseInteger(input) {
      const r = parseScaled(input, 0);
      if (!r.ok && r.error === 'tooManyDecimals')
          return { ok: false, error: 'invalid' };
      return r;
  }
  const SEPARATORS = {
      pl: { decimal: ',', group: '\u00a0', minGroupDigits: 5 },
      en: { decimal: '.', group: ',', minGroupDigits: 4 },
  };
  function groupDigits(digits, sep) {
      return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  }
  function formatScaled(value, decimals, opts) {
      const negative = value < 0n;
      const absValue = negative ? -value : value;
      const scale = 10n ** BigInt(decimals);
      let intPart = (absValue / scale).toString();
      let frac = decimals > 0 ? (absValue % scale).toString().padStart(decimals, '0') : '';
      if (opts.trim)
          frac = frac.replace(/0+$/, '');
      if (opts.groupSep !== undefined && intPart.length >= (opts.minGroupDigits ?? 4)) {
          intPart = groupDigits(intPart, opts.groupSep);
      }
      return (negative ? '-' : '') + intPart + (frac ? opts.decimalSep + frac : '');
  }
  function localeOpts(locale) {
      const s = SEPARATORS[locale];
      return { decimalSep: s.decimal, groupSep: s.group, minGroupDigits: s.minGroupDigits };
  }
 
  function formatMoney(gr, locale = 'pl') {
      return formatScaled(gr, 2, localeOpts(locale));
  }
 
  function formatMoneyRat(gr, locale = 'pl') {
      return formatMoney(roundHalf(gr), locale);
  }
 
  function formatPercent(fraction, locale = 'pl') {
      return formatScaled(roundHalf(mul(fraction, rat(10000))), 2, localeOpts(locale));
  }
 
  function formatBpInput(bp, locale = 'pl') {
      return formatScaled(BigInt(bp), 2, { decimalSep: SEPARATORS[locale].decimal, trim: true });
  }
 
  function formatMultiplierInput(bp, locale = 'pl') {
      return formatScaled(BigInt(bp), 4, { decimalSep: SEPARATORS[locale].decimal, trim: true });
  }
 
  function formatMoneyInput(gr, locale = 'pl') {
      const value = BigInt(gr);
      if (value % 100n === 0n)
          return (value / 100n).toString();
      return formatScaled(value, 2, { decimalSep: SEPARATORS[locale].decimal });
  }


  const MAX_COST_GR = 1000000000n;
  const MAX_QTY = 10000000n;
  const MAX_PERCENT_BP = 100_000;
  const USUAL_VAT_BP = [0, 500, 800, 2300];
  const isInt = (v) => Number.isSafeInteger(v);
  function discountIssues(bp, path) {
      if (!isInt(bp))
          return [{ level: 'error', code: 'invalidNumber', path }];
      if (bp < 0)
          return [{ level: 'error', code: 'discountNegative', path }];
      if (bp >= 10000)
          return [{ level: 'error', code: 'discountTooHigh', path }];
      return [];
  }
  function nonNegative(value, path, maxValue) {
      if (!isInt(value))
          return [{ level: 'error', code: 'invalidNumber', path }];
      if (value < 0)
          return [{ level: 'error', code: 'negativeValue', path }];
      if (value > maxValue)
          return [{ level: 'error', code: 'valueTooHigh', path }];
      return [];
  }




  function ladderIssues(steps, code) {
      const issues = [];
      for (let i = 1; i < steps.length; i++) {
          const prev = steps[i - 1];
          const cur = steps[i];
          const params = { a: prev.name, b: cur.name };
          if (cur.bp < prev.bp)
              issues.push({ level: 'error', code: `${code}Error`, params, path: cur.path });
          else if (cur.bp === prev.bp)
              issues.push({ level: 'warning', code: `${code}Equal`, params, path: cur.path });
      }
      return issues;
  }
  function validateConfig(config) {
      const maxMoney = Number(MAX_COST_GR);
      const issues = [
          ...nonNegative(config.handling.percentBp, 'handling.percentBp', MAX_PERCENT_BP),
          ...nonNegative(config.handling.fixedGr, 'handling.fixedGr', maxMoney),
          ...nonNegative(config.minProfit.percentBp, 'minProfit.percentBp', MAX_PERCENT_BP),
          ...nonNegative(config.minProfit.fixedGr, 'minProfit.fixedGr', maxMoney),
      ];
      issues.push(...nonNegative(config.fees.percentBp, 'fees.percentBp', 9999));

      if (isInt(config.fees.percentBp) && isInt(config.vatBp) && config.fees.percentBp * (10000 + config.vatBp) >= 10000 * 10000) {
          issues.push({ level: 'error', code: 'feeTooHigh', path: 'fees.percentBp' });
      }
      if (!isInt(config.vatBp) || config.vatBp < 0 || config.vatBp > 10000) {
          issues.push({ level: 'error', code: 'vatRange', path: 'vatBp' });
      }
      else if (!USUAL_VAT_BP.includes(config.vatBp)) {
          issues.push({ level: 'warning', code: 'vatUnusual', path: 'vatBp' });
      }

      const seen = new Set();
      config.packages.forEach((p, i) => {
          const path = `packages.${i}.qty`;
          if (!isInt(p.qty) || p.qty < 2 || p.qty > Number(MAX_QTY)) {
              issues.push({ level: 'error', code: 'tierQtyInvalid', path });
          }
          else if (seen.has(p.qty)) {
              issues.push({ level: 'error', code: 'tierDuplicate', params: { qty: p.qty }, path });
          }
          seen.add(p.qty);
          issues.push(...discountIssues(p.discountBp, `packages.${i}.discountBp`));
      });
      const byQty = config.packages.map((p, i) => ({ ...p, i })).sort((a, b) => a.qty - b.qty);
      issues.push(...ladderIssues(byQty.map((p) => ({ bp: p.discountBp, path: `packages.${p.i}.discountBp`, name: p.qty })), 'tierOrder'));

      if (config.customers.length === 0) {
          issues.push({ level: 'error', code: 'customerNone', path: 'customers' });
      }
      const ids = new Set();
      config.customers.forEach((c, i) => {
          const path = `customers.${i}.label`;
          if (ids.has(c.id))
              issues.push({ level: 'error', code: 'customerDuplicateId', path });
          ids.add(c.id);
          if (!c.label.pl.trim() || !c.label.en.trim())
              issues.push({ level: 'error', code: 'customerLabelEmpty', path });
          issues.push(...discountIssues(c.discountBp, `customers.${i}.discountBp`));
      });
      issues.push(...ladderIssues(config.customers.map((c, i) => ({ bp: c.discountBp, path: `customers.${i}.discountBp`, name: { text: c.label } })), 'customerOrder'));

      if (config.months.length === 0) {
          issues.push({ level: 'error', code: 'monthNone', path: 'months' });
      }
      const monthIds = new Set([SALE]);
      config.months.forEach((m, i) => {
          const path = `months.${i}.label`;
          if (monthIds.has(m.id))
              issues.push({ level: 'error', code: 'monthDuplicateId', path });
          monthIds.add(m.id);
          if (!m.label.pl.trim() || !m.label.en.trim())
              issues.push({ level: 'error', code: 'monthLabelEmpty', path });
          issues.push(...discountIssues(m.discountBp, `months.${i}.discountBp`));
      });
      config.calendar.forEach((m, i) => {
          if (!monthIds.has(m))
              issues.push({ level: 'error', code: 'calendarUnknown', path: `calendar.${i}` });
      });
      if (!isInt(config.sale.factorBp) || config.sale.factorBp <= 0 || config.sale.factorBp > MAX_PERCENT_BP) {
          issues.push({ level: 'error', code: 'saleFactorRange', path: 'sale.factorBp' });
      }
      return issues;
  }
  function validateInput(input) {
      const issues = [];
      if (input.costGr <= 0n)
          issues.push({ level: 'error', code: 'costNonPositive', path: 'input.costGr' });
      else if (input.costGr > MAX_COST_GR)
          issues.push({ level: 'error', code: 'valueTooHigh', path: 'input.costGr' });
      if (input.qty < 1n)
          issues.push({ level: 'error', code: 'qtyNonPositive', path: 'input.qty' });
      else if (input.qty > MAX_QTY)
          issues.push({ level: 'error', code: 'valueTooHigh', path: 'input.qty' });
      if (input.maxPriceGr !== undefined && input.maxPriceGr <= 0n) {
          issues.push({ level: 'error', code: 'maxPriceNonPositive', path: 'input.maxPriceGr' });
      }
      return issues;
  }
  const hasErrors = (issues) => issues.some((i) => i.level === 'error');


 
  const MAX_PRICE_GR = MAX_COST_GR;
  const rowKey = (qty, customerId, month) => `${qty}|${customerId}|${month}`;
 
  const amountKey = (qty, customerId) => `${qty}|${customerId}`;
 
  const multiplierOf = (discountBp) => sub(ONE, fromBp(discountBp));
  function monthDiscountBp(config, month) {
      return config.months.find((m) => m.id === month)?.discountBp ?? 0;
  }
 
  const monthIds = (config) => [...config.months.map((m) => m.id), SALE];
 
  function deepestBy(items, key) {
      return items.reduce((best, cur) => (key(cur) >= key(best) ? cur : best));
  }




  function baseForTarget(target, multiplier) {
      return floorOf(div(rat(target - 1n), multiplier)) + 1n;
  }
 
  function priceAtBase(row, base) {
      if (row.amountGr === undefined)
          return ceil(mul(rat(base), row.multiplier));
      return ceil(mul(rat(base), row.monthMultiplier)) - row.amountGr;
  }
 
  function baseForRow(row, target) {
      if (row.amountGr === undefined)
          return baseForTarget(target, row.multiplier);
      return baseForTarget(target + row.amountGr, row.monthMultiplier);
  }










  function shiftOverrides(row, target, overrides, list) {
      const { [row.key]: _dropped, ...rows } = overrides.rows;
      const isSale = row.month === SALE;

      if (list && target === unshiftedPrice(list, row)) {
          if (list.flex.requested)
              return { rows };
          const { base, saleBase, ...rest } = overrides;
          return isSale ? { ...rest, base, rows } : { ...rest, saleBase, rows };
      }
      if (!list?.flex.requested) {
          const base = baseForRow(row, target);
          return isSale ? { ...overrides, rows, saleBase: base } : { ...overrides, rows, base };
      }
      const shifted = isSale ? shiftFlexSale(row, target, overrides, rows, list) : shiftFlexRegular(row, target, overrides, rows, list);
      return shifted ?? { ...overrides, rows: { ...rows, [row.key]: target } };
  }
 
  function unshiftedPrice(list, row) {
      if (!list.flex.requested)
          return priceAtBase(row, row.month === SALE ? list.sale.baseCalculated : list.baseCalculated);
      const limit = list.input.maxPriceGr;
      const requested = limit !== undefined && limit < list.baseCalculated ? limit : list.baseCalculated;
      const floorGr = ceil(list.floor);
      return priceAtTop(list, row, requested < floorGr ? floorGr : requested);
  }




  function topForTarget(nominal, target, m, low, needed, mDeep) {
      if (nominal >= needed)
          return nominal;
      const pos = flexPosition(mDeep, m);
      if (pos.n === 0n)
          return undefined;

      const top = floorOf(add(low, div(sub(rat(target - 1n), low), pos))) + 1n;
      const lowest = ceil(low);
      return top < lowest ? lowest : top;
  }
 
  function lowForTarget(target, top, mDeep, m) {
      const pos = flexPosition(mDeep, m);
      if (eq(pos, ONE))
          return top;
      return floorOf(div(sub(rat(target - 1n), mul(rat(top), pos)), sub(ONE, pos))) + 1n;
  }
  function shiftFlexRegular(row, target, overrides, rows, list) {
      const { flexLow: _low, ...rest } = overrides;
      const limit = list.input.maxPriceGr;
      if (limit === undefined || target <= priceAtTop(list, row, limit)) {
          const nominal = baseForRow(row, target);
          const top = topForTarget(nominal, target, row.multiplier, list.floor, list.baseCalculated, list.deepest.multiplier);
          return { ...rest, rows, base: top ?? ceil(list.floor) };
      }

      return { ...rest, rows, base: limit, flexLow: lowForTarget(target, limit, list.deepest.multiplier, row.multiplier) };
  }
  function shiftFlexSale(row, target, overrides, rows, list) {
      const { flexSaleLow: _low, saleBase: _ignored, ...rest } = overrides;
      const limit = list.input.maxPriceGr;
      if (limit === undefined || target <= priceAtTop(list, row, limit)) {
          let saleTop = topForTarget(baseForRow(row, target), target, row.multiplier, list.sale.cost, list.sale.baseCalculated, list.sale.deepMultiplier) ??
              ceil(list.sale.cost);
          const saleFloor = ceil(list.sale.cost);
          if (saleTop < saleFloor)
              saleTop = saleFloor;
          if (gt(list.flex.saleRatio, ONE))
              return undefined;

          const base = baseForTarget(saleTop, list.flex.saleRatio);
          if (limit !== undefined && base > limit)
              return undefined;
          return { ...rest, rows, base };
      }
      const saleTop = linkedSaleTop(list, limit);
      return { ...rest, rows, base: limit, flexSaleLow: lowForTarget(target, saleTop, list.sale.deepMultiplier, row.multiplier) };
  }
 
  function linkedSaleTop(list, top) {
      const max = list.input.maxPriceGr;
      let saleTop = ceil(mul(rat(top), list.flex.saleRatio));
      if (max !== undefined && saleTop > max)
          saleTop = max;
      const saleFloor = ceil(list.sale.cost);
      return saleTop < saleFloor ? saleFloor : saleTop;
  }




  function priceAtTop(list, row, top) {
      if (row.month !== SALE) {
          return top >= list.baseCalculated
              ? priceAtBase(row, top)
              : ceil(spreadPrice(list.floor, top, list.deepest.multiplier, row.multiplier));
      }
      const saleTop = linkedSaleTop(list, top);
      return saleTop >= list.sale.baseCalculated
          ? priceAtBase(row, saleTop)
          : ceil(spreadPrice(list.sale.cost, saleTop, list.sale.deepMultiplier, row.multiplier));
  }
 
  function flexRange(list, row) {
      if (!list.flex.requested)
          return undefined;
      const isSale = row.month === SALE;
      const min = isSale ? ceil(list.sale.cost) : ceil(list.floor);
      const limit = list.input.maxPriceGr;
      if (limit === undefined)
          return { min };
      const max = isSale ? linkedSaleTop(list, limit < min ? min : limit) : limit;
      return { min, max: max < min ? min : max };
  }
 
  function clampToFlex(list, row, value) {
      const range = flexRange(list, row);
      if (!range)
          return { value };
      if (value < range.min)
          return { value: range.min, reason: 'min', range };
      if (range.max !== undefined && value > range.max)
          return { value: range.max, reason: 'max', range };
      return { value, range };
  }
 
  function unitForPackageTotal(totalGr, qty) {
      const unit = roundHalf(rat(totalGr, qty));
      return unit < 1n ? 1n : unit;
  }




  function spreadPrice(low, top, mDeep, m) {
      if (eq(mDeep, ONE))
          return rat(top);
      return add(low, mul(sub(rat(top), low), flexPosition(mDeep, m)));
  }
 
  function flexPosition(mDeep, m) {
      return eq(mDeep, ONE) ? ONE : div(sub(m, mDeep), sub(ONE, mDeep));
  }
  function calculate(input, config, overrides = { rows: {} }, options = {}) {
      const smart = options.smartUpdates ?? true;
      const flexible = options.flexible ?? false;
      const preIssues = [...validateInput(input), ...validateConfig(config)];
      if (hasErrors(preIssues))
          return { ok: false, issues: preIssues };
      const issues = [...preIssues];
      const c = rat(input.costGr);
      const vat = add(ONE, fromBp(config.vatBp));

      const handlingPercent = mul(c, fromBp(config.handling.percentBp));
      const fixedPerUnitExact = rat(config.handling.fixedGr, input.qty);
      const fixedPerUnit = ceil(fixedPerUnitExact);
      const unitCost = add(add(c, handlingPercent), rat(fixedPerUnit));


      const minProfit = add(mul(c, fromBp(config.minProfit.percentBp)), rat(config.minProfit.fixedGr));
      const feeRate = mul(fromBp(config.fees.percentBp), vat);
      const keep = sub(ONE, feeRate);
      const floor = div(add(unitCost, minProfit), keep);

      const tiers = [{ qty: 1n, discountBp: 0, implicit: true }];
      config.packages
          .map((p, i) => ({ ...p, i }))
          .sort((a, b) => a.qty - b.qty)
          .forEach((p) => {
          if (BigInt(p.qty) > input.qty) {
              issues.push({
                  level: 'warning',
                  code: 'tierExceedsQty',
                  params: { tier: p.qty, qty: input.qty.toString() },
                  path: `packages.${p.i}.qty`,
              });
          }
          else {
              tiers.push({ qty: BigInt(p.qty), discountBp: p.discountBp, implicit: false });
          }
      });
      if (tiers.length === 1)
          issues.push({ level: 'info', code: 'noTiers', params: { qty: input.qty.toString() } });

      const deepTier = deepestBy(tiers, (t) => t.discountBp);
      const deepCustomer = deepestBy(config.customers, (cu) => cu.discountBp);
      const deepMonth = deepestBy(config.months, (m) => m.discountBp).id;
      const deepMonthMultiplier = multiplierOf(monthDiscountBp(config, deepMonth));
      const percentDeep = product([multiplierOf(deepTier.discountBp), multiplierOf(deepCustomer.discountBp), deepMonthMultiplier]);
      const amounts = config.discountMode === 'amount'
          ? amountMatrix(config, tiers, floor, percentDeep, deepMonthMultiplier, options.amounts)
          : undefined;


      const baseExact = amounts ? div(add(floor, rat(amounts.max)), deepMonthMultiplier) : div(floor, percentDeep);
      const baseCalculated = ceil(baseExact);

      const deepMultiplier = amounts
          ? rat(ceil(mul(rat(baseCalculated), deepMonthMultiplier)) - amounts.max, baseCalculated)
          : percentDeep;
      if (baseCalculated > MAX_PRICE_GR) {
          return { ok: false, issues: [...issues, { level: 'error', code: 'outOfRange', path: 'input.costGr' }] };
      }


      const baseOverridden = overrides.base !== undefined && overrides.base > 0n && overrides.base !== baseCalculated;
      const base = baseOverridden ? overrides.base : baseCalculated;


      const saleCost = div(mul(unitCost, fromBp(config.sale.factorBp)), keep);
      const salePercentDeep = mul(multiplierOf(deepTier.discountBp), multiplierOf(deepCustomer.discountBp));
      const saleBaseExact = amounts ? add(saleCost, rat(amounts.max)) : div(saleCost, salePercentDeep);
      const saleBaseCalculated = ceil(saleBaseExact);
      const saleDeepMultiplier = amounts ? rat(saleBaseCalculated - amounts.max, saleBaseCalculated) : salePercentDeep;
      const saleBaseOverridden = overrides.saleBase !== undefined && overrides.saleBase > 0n && overrides.saleBase !== saleBaseCalculated;
      const saleBase = saleBaseOverridden ? overrides.saleBase : saleBaseCalculated;



      const max = input.maxPriceGr;
      const baseUsed = smart ? base : baseCalculated;
      const saleUsed = smart ? saleBase : saleBaseCalculated;
      const topOf = (used) => (max !== undefined && max < used ? max : used);


      const floorGr = ceil(floor);
      const requestedTop = topOf(baseUsed);
      const regularTop = flexible && requestedTop < floorGr ? floorGr : requestedTop;


      const saleRatio = div(rat(saleBaseCalculated), rat(baseCalculated));

      const linkedSaleTop = topOf(ceil(mul(rat(regularTop), saleRatio)));
      const saleFloor = ceil(saleCost);
      const saleTop = flexible ? (linkedSaleTop < saleFloor ? saleFloor : linkedSaleTop) : topOf(saleUsed);

      const raise = (low, override, top) => {
          if (!flexible || override === undefined || !gt(rat(override), low))
              return low;
          return gt(rat(override), rat(top)) ? rat(top) : rat(override);
      };
      const regularLow = raise(floor, overrides.flexLow, regularTop);
      const saleLow = raise(saleCost, overrides.flexSaleLow, saleTop);

      const atLeast = (a, b) => (a > b ? a : b);
      const regularNeeded = atLeast(ceil(div(regularLow, deepMultiplier)), baseCalculated);
      const saleNeeded = atLeast(ceil(div(saleLow, saleDeepMultiplier)), saleBaseCalculated);
      const canSpread = (top, needed, low) => top < needed && !lt(rat(top), low);
      const flexActive = flexible && canSpread(regularTop, regularNeeded, regularLow);
      const saleFlexActive = flexible && canSpread(saleTop, saleNeeded, saleLow);

      const rows = [];
      for (const tier of tiers) {
          for (const customer of config.customers) {
              for (const month of monthIds(config)) {
                  const isSale = month === SALE;
                  const monthMultiplier = isSale ? ONE : multiplierOf(monthDiscountBp(config, month));
                  const amountGr = amounts?.cells[amountKey(tier.qty, customer.id)].gr;
                  const calcBase = isSale ? saleBaseCalculated : baseCalculated;
                  const multiplier = amountGr === undefined
                      ? product([multiplierOf(tier.discountBp), multiplierOf(customer.discountBp), monthMultiplier])
                      : rat(ceil(mul(rat(calcBase), monthMultiplier)) - amountGr, calcBase);
                  const key = rowKey(tier.qty, customer.id, month);

                  const flexed = isSale ? saleFlexActive : flexActive;
                  const saleRef = flexible ? saleTop : saleUsed;
                  const refBase = flexed ? (isSale ? saleTop : regularTop) : isSale ? saleRef : baseUsed;
                  const exactNet = flexed
                      ? spreadPrice(isSale ? saleLow : regularLow, refBase, isSale ? saleDeepMultiplier : deepMultiplier, multiplier)
                      : amountGr === undefined
                          ? mul(rat(refBase), multiplier)
                          : rat(ceil(mul(rat(refBase), monthMultiplier)) - amountGr);
                  const calculatedNet = ceil(exactNet);
                  const overrideNet = overrides.rows[key];
                  const shownNet = overrideNet ?? calculatedNet;
                  const derivedNet = smart ? shownNet : calculatedNet;
                  const stale = !smart &&
                      (overrideNet !== undefined || (isSale && !flexible ? saleBaseOverridden : baseOverridden));
                  const threshold = isSale ? saleCost : floor;
                  const net = rat(shownNet);
                  let status;
                  let shortfall;
                  if (lt(net, threshold)) {
                      status = 'error';
                      shortfall = sub(threshold, net);
                  }
                  else if (overrideNet !== undefined)
                      status = 'override';
                  else if (isSale)
                      status = 'sale';
                  else if (eq(multiplier, deepMultiplier))
                      status = 'anchor';
                  else
                      status = 'ok';
                  const grossUnit = roundHalf(mul(rat(derivedNet), vat));
                  const netTotal = derivedNet * tier.qty;
                  const grossTotal = roundHalf(mul(rat(netTotal), vat));
                  const feeUnit = mul(rat(derivedNet), feeRate);
                  const profitUnit = sub(mul(rat(derivedNet), keep), unitCost);
                  rows.push({
                      key,
                      qty: tier.qty,
                      customerId: customer.id,
                      month,
                      multiplier,
                      monthMultiplier,
                      amountGr,
                      netUnit: shownNet,
                      calculatedNet,
                      grossUnit,
                      netTotal,
                      grossTotal,
                      grossNotDivisible: grossTotal !== grossUnit * tier.qty,
                      profitUnit,
                      profitTotal: mul(profitUnit, rat(tier.qty)),
                      profitPct: div(profitUnit, c),
                      marginPct: derivedNet > 0n ? div(profitUnit, rat(derivedNet)) : rat(0n),
                      nominalDiscount: sub(ONE, multiplier),
                      effectiveDiscount: sub(ONE, div(rat(derivedNet), rat(refBase))),
                      status,
                      overridden: overrideNet !== undefined,
                      stale,
                      shortfall,
                      aboveMax: max !== undefined && shownNet > max,
                      feeUnit,
                      flexed,
                  });
              }
          }
      }

      if (amounts)
          issues.push(...amountOrderIssues(config, tiers, amounts));
      if (amounts && !amounts.settled) {
          issues.push({
              level: 'warning',
              code: 'amountPeakUnsettled',
              params: { month: { text: config.months.find((m) => m.id === deepMonth).label } },
              path: `months.${config.months.findIndex((m) => m.id === deepMonth)}.discountBp`,
          });
      }
      if (gt(rat(fixedPerUnit), c)) {
          issues.push({
              level: 'warning',
              code: 'fixedHandlingDominates',
              params: { share: { pct: div(rat(fixedPerUnit), unitCost) }, perUnit: { money: fixedPerUnit } },
              path: 'input.qty',
          });
      }

      const retail = rows.find((r) => r.qty === 1n && r.customerId === config.customers[0].id && r.month === config.months[0].id);
      if (gt(retail.profitPct, ONE)) {
          issues.push({ level: 'info', code: 'retailProfitHigh', params: { pct: { pct: retail.profitPct } } });
      }
      if (config.sale.factorBp < 10000) {
          issues.push({
              level: 'warning',
              code: 'saleBelowCost',
              params: { loss: { moneyRat: sub(unitCost, mul(saleCost, keep)) } },
              path: 'sale.factorBp',
          });
      }
      const regularDeep = new Map(rows.filter((r) => r.month === deepMonth).map((r) => [`${r.qty}|${r.customerId}`, r.netUnit]));
      const saleAbove = rows.filter((r) => r.month === 'sale' && r.netUnit > (regularDeep.get(`${r.qty}|${r.customerId}`) ?? r.netUnit)).length;
      if (saleAbove > 0) {
          issues.push({ level: 'warning', code: 'saleAboveRegular', params: { count: saleAbove }, path: 'sale.factorBp' });
      }
      if (input.maxPriceGr !== undefined) {
          const max = { money: input.maxPriceGr };
          if (lt(rat(input.maxPriceGr), floor)) {
              issues.push({ level: 'warning', code: 'maxBelowFloor', params: { max, floor: { moneyRat: floor } }, path: 'input.maxPriceGr' });
          }
          const above = rows.filter((r) => r.aboveMax).length;
          if (above > 0) {
              issues.push({ level: 'warning', code: 'rowsAboveMax', params: { count: above, max }, path: 'input.maxPriceGr' });
          }
      }

      if (flexible && requestedTop <= floorGr && floorGr < baseCalculated) {
          issues.push({ level: 'info', code: 'flexAtMinimum', params: { floor: { money: floorGr } } });
      }
      if (flexActive && gt(regularLow, floor)) {
          issues.push({ level: 'info', code: 'flexLowRaised', params: { low: { moneyRat: regularLow }, max: { money: regularTop } } });
      }
      if (flexActive) {
          issues.push({
              level: 'info',
              code: 'flexActive',
              params: { base: { money: baseCalculated }, max: { money: regularTop } },
          });
      }
      if (saleFlexActive) {
          issues.push({ level: 'info', code: 'flexSaleActive', params: { max: { money: saleTop } } });
      }
      const errorRows = rows.filter((r) => r.status === 'error').length;
      if (errorRows > 0)
          issues.push({ level: 'error', code: 'rowsBelowFloor', params: { count: errorRows } });
      const staleRows = rows.filter((r) => r.stale).length;
      if (staleRows > 0)
          issues.push({ level: 'info', code: 'staleRows', params: { count: staleRows } });
      const list = {
          input,
          handlingPercent,
          fixedPerUnitExact,
          fixedPerUnit,
          unitCost,
          minProfit,
          floor,
          tiers,
          deepest: { tier: deepTier, customerId: deepCustomer.id, month: deepMonth, multiplier: deepMultiplier },
          baseExact,
          baseCalculated,
          base,
          baseGross: roundHalf(mul(rat(base), vat)),
          baseOverridden,
          sale: {
              cost: saleCost,
              deepMultiplier: saleDeepMultiplier,
              baseExact: saleBaseExact,
              baseCalculated: saleBaseCalculated,
              base: saleBase,
              baseOverridden: saleBaseOverridden,
          },
          amounts,
          fees: { rate: feeRate, keep },
          flex: {
              requested: flexible,
              active: flexActive,
              saleActive: saleFlexActive,
              top: regularTop,
              saleTop,
              saleRatio,
              low: regularLow,
              saleLow,
              lowRaised: flexible && gt(regularLow, floor),
              saleLowRaised: flexible && gt(saleLow, saleCost),
          },
          topPrice: flexActive ? regularTop : baseUsed,
          topPriceGross: roundHalf(mul(rat(flexActive ? regularTop : baseUsed), vat)),
          retailProfitPct: retail.profitPct,
          retailMarginPct: retail.marginPct,
          retailKey: retail.key,
          rows,
          issues,
      };
      return { ok: true, list };
  }











  function amountMatrix(config, tiers, floor, percentDeep, deepMonthMultiplier, manual = {}) {
      const refMonth = config.months.reduce((best, cur) => (cur.discountBp < best.discountBp ? cur : best)).id;
      const refMultiplier = multiplierOf(monthDiscountBp(config, refMonth));
      const discounts = tiers.flatMap((tier) => config.customers.map((customer) => ({
          key: amountKey(tier.qty, customer.id),
          discount: sub(ONE, mul(multiplierOf(tier.discountBp), multiplierOf(customer.discountBp))),
      })));
      const largest = discounts.reduce((m, { discount }) => (gt(discount, m) ? discount : m), rat(0n));

      const amountOf = (retail, discount) => floorOf(mul(rat(retail), discount));
      const percentBase = ceil(div(floor, percentDeep));
      const retailAt = (base) => ceil(mul(rat(base), refMultiplier));

      let settled = lt(mul(refMultiplier, largest), deepMonthMultiplier);
      let base = percentBase;
      for (let i = 0; settled; i++) {
          const next = ceil(div(add(floor, rat(amountOf(retailAt(base), largest))), deepMonthMultiplier));
          if (next === base)
              break;
          base = next;
          if (base > MAX_PRICE_GR || i === 10_000)
              settled = false;
      }
      const refRetail = retailAt(settled ? base : percentBase);
      const cells = {};
      let max = 0n;
      for (const { key, discount } of discounts) {
          const auto = amountOf(refRetail, discount);
          const own = manual[key];
          const isManual = own !== undefined && own >= 0n;
          const gr = isManual ? own : auto;
          cells[key] = { gr, auto, manual: isManual };
          if (gr > max)
              max = gr;
      }
      return { refMonth, refRetail, settled, cells, max };
  }
 
  function amountOrderIssues(config, tiers, amounts) {
      const issues = [];
      const gr = (qty, id) => amounts.cells[amountKey(qty, id)].gr;
      config.customers.forEach((customer, ci) => {
          tiers.forEach((tier, ti) => {
              const path = `amounts.${amountKey(tier.qty, customer.id)}`;
              const prevTier = tiers[ti - 1];
              if (prevTier && gr(tier.qty, customer.id) < gr(prevTier.qty, customer.id)) {
                  issues.push({
                      level: 'warning',
                      code: 'amountTierOrder',
                      params: { a: prevTier.qty.toString(), b: tier.qty.toString(), customer: { text: customer.label } },
                      path,
                  });
              }
              const prevCustomer = config.customers[ci - 1];
              if (prevCustomer && gr(tier.qty, customer.id) < gr(tier.qty, prevCustomer.id)) {
                  issues.push({
                      level: 'warning',
                      code: 'amountCustomerOrder',
                      params: { a: { text: prevCustomer.label }, b: { text: customer.label }, qty: tier.qty.toString() },
                      path,
                  });
              }
          });
      });
      return issues;
  }


  function monthRetail(list, config, month) {
      const key = rowKey(1n, config.customers[0].id, month);
      const retail = list.rows.find((r) => r.key === key);
      const belowTop = list.topPrice - retail.netUnit;
      return { month, net: retail.netUnit, gross: retail.grossUnit, belowTop, belowTopPct: rat(belowTop, list.topPrice) };
  }
  function retailDiscount(retail, netUnit, grossUnit) {
      const net = retail.net - netUnit;
      return { net, gross: grossUnit === undefined ? undefined : retail.gross - grossUnit, pct: rat(net, retail.net) };
  }








  function monthParam(config, id) {
      const def = config.months.find((m) => m.id === id);
      return def ? { text: def.label } : id;
  }
  function explainRow(list, row, config) {
      const isSale = row.month === 'sale';
      const steps = [
          { key: 'purchaseCost', value: { money: list.input.costGr } },
          {
              key: 'handlingPercent',
              value: { moneyRat: list.handlingPercent },
              params: { pct: { pct: fromBp(config.handling.percentBp) } },
          },
          {
              key: 'fixedHandling',
              value: { money: list.fixedPerUnit },
              params: { total: { money: BigInt(config.handling.fixedGr) }, qty: list.input.qty.toString() },
          },
      ];
      if (!isInteger(list.fixedPerUnitExact)) {
          steps.push({
              key: 'fixedRounded',
              note: true,
              value: { moneyPrecise: sub(rat(list.fixedPerUnit), list.fixedPerUnitExact) },
              params: { exact: { moneyRat: list.fixedPerUnitExact } },
          });
      }
      steps.push({ key: 'unitCost', value: { moneyRat: list.unitCost } });
      const hasFee = config.fees.percentBp > 0;
      const feeStep = {
          key: 'feeDivisor',
          value: { mult: list.fees.keep },
          params: { fee: { pct: fromBp(config.fees.percentBp) }, vat: { pct: fromBp(config.vatBp) } },
      };
      const flexTopStep = () => ({ key: 'flexTop', value: { money: isSale ? list.flex.saleTop : list.flex.top } });
      const amounts = list.amounts;
      const amountMaxStep = () => ({ key: 'amountMax', value: { money: amounts.max } });
      let refBase;
      if (isSale) {
          steps.push({ key: 'saleFactor', value: { pct: fromBp(config.sale.factorBp) } });
          if (hasFee)
              steps.push(feeStep);
          steps.push({ key: 'saleCost', value: { moneyRat: list.sale.cost } }, ...(amounts
              ? [amountMaxStep()]
              : [
                  { key: 'saleDeepMultiplier', value: { mult: list.sale.deepMultiplier } },
                  { key: 'saleBaseExact', value: { moneyPrecise: list.sale.baseExact } },
              ]), { key: list.sale.baseOverridden && !list.flex.requested ? 'saleBaseOverride' : 'saleBase', value: { money: list.flex.requested ? list.sale.baseCalculated : list.sale.base } });
          if (list.flex.requested) {

              steps.push({
                  key: 'flexSaleLinked',
                  value: { money: list.flex.saleTop },
                  params: { ratio: { pct: list.flex.saleRatio }, top: { money: list.flex.top } },
              });
              refBase = list.flex.saleTop;
          }
          else {
              refBase = row.stale ? list.sale.baseCalculated : list.sale.base;
          }
      }
      else {
          steps.push({
              key: 'minProfit',
              value: { moneyRat: list.minProfit },
              params: {
                  pct: { pct: fromBp(config.minProfit.percentBp) },
                  fixed: { money: BigInt(config.minProfit.fixedGr) },
              },
          }, ...(hasFee ? [feeStep] : []), { key: 'floor', value: { moneyRat: list.floor } }, ...(amounts
              ? [
                  amountMaxStep(),
                  {
                      key: 'amountDeepMonth',
                      value: { mult: multiplierOf(monthDiscountBp(config, list.deepest.month)) },
                      params: { month: monthParam(config, list.deepest.month) },
                  },
                  { key: 'amountBaseExact', value: { moneyPrecise: list.baseExact } },
              ]
              : [
                  {
                      key: 'deepMultiplier',
                      value: { mult: list.deepest.multiplier },
                      params: {
                          qty: list.deepest.tier.qty.toString(),
                          customer: { text: config.customers.find((cu) => cu.id === list.deepest.customerId).label },
                          month: monthParam(config, list.deepest.month),
                      },
                  },
                  { key: 'baseExact', value: { moneyPrecise: list.baseExact } },
              ]), { key: list.baseOverridden ? 'baseOverride' : 'base', value: { money: list.base } });
          if (row.flexed)
              steps.push(flexTopStep());
          refBase = row.stale ? list.baseCalculated : list.base;
      }
      const tier = list.tiers.find((t) => t.qty === row.qty);
      const customer = config.customers.find((cu) => cu.id === row.customerId);
      if (row.amountGr === undefined) {
          steps.push({ key: 'tierMultiplier', value: { mult: multiplierOf(tier.discountBp) }, params: { qty: row.qty.toString() } }, {
              key: 'customerMultiplier',
              value: { mult: multiplierOf(customer.discountBp) },
              params: { customer: { text: customer.label } },
          });
      }
      if (!isSale) {
          steps.push({
              key: 'monthMultiplier',
              value: { mult: multiplierOf(monthDiscountBp(config, row.month)) },
              params: { month: monthParam(config, row.month) },
          });
      }
      let netExact = mul(rat(refBase), row.multiplier);
      if (row.amountGr !== undefined) {

          const monthPrice = ceil(mul(rat(refBase), row.monthMultiplier));
          if (!row.flexed) {
              steps.push({ key: 'amountMonthPrice', value: { money: monthPrice } });
              netExact = rat(monthPrice - row.amountGr);
          }
          steps.push({
              key: amounts.cells[`${row.qty}|${row.customerId}`].manual ? 'amountManual' : 'amountAuto',
              value: { money: row.amountGr },
              params: { qty: row.qty.toString(), customer: { text: customer.label } },
          });
      }
      if (row.flexed) {
          const mDeep = isSale ? list.sale.deepMultiplier : list.deepest.multiplier;
          const low = isSale ? list.flex.saleLow : list.flex.low;
          if (isSale ? list.flex.saleLowRaised : list.flex.lowRaised)
              steps.push({ key: 'flexLow', value: { moneyRat: low } });
          netExact = spreadPrice(low, isSale ? list.flex.saleTop : list.flex.top, mDeep, row.multiplier);
          steps.push({ key: 'flexPosition', value: { pct: flexPosition(mDeep, row.multiplier) } });
      }
      steps.push({ key: 'netExact', value: { moneyPrecise: netExact } });
      if (row.overridden) {
          steps.push({ key: 'netOverride', value: { money: row.netUnit }, params: { calculated: { money: ceil(netExact) } } });
      }
      else {
          steps.push({ key: 'netUnit', value: { money: row.netUnit } });
      }
      if (row.stale)
          steps.push({ key: 'stale', note: true });
      steps.push({ key: 'grossUnit', value: { money: row.grossUnit }, params: { vat: { pct: fromBp(config.vatBp) } } }, { key: 'netTotal', value: { money: row.netTotal }, params: { qty: row.qty.toString() } }, { key: 'grossTotal', value: { money: row.grossTotal } });
      if (row.grossNotDivisible) {
          steps.push({
              key: 'grossNotDivisible',
              note: true,
              value: { money: row.grossUnit * row.qty },
              params: { diff: { money: row.grossUnit * row.qty - row.grossTotal } },
          });
      }
      if (hasFee) {
          steps.push({ key: 'feeUnit', value: { moneyRat: row.feeUnit }, params: { fee: { pct: fromBp(config.fees.percentBp) } } });
      }
      steps.push({
          key: 'profitUnit',
          value: { moneyRat: row.profitUnit },
          params: { pct: { pct: row.profitPct }, margin: { pct: row.marginPct } },
      });
      if (row.aboveMax && list.input.maxPriceGr !== undefined) {
          steps.push({
              key: 'aboveMax',
              note: true,
              value: { money: row.netUnit - list.input.maxPriceGr },
              params: { max: { money: list.input.maxPriceGr } },
          });
      }
      if (row.shortfall) {
          steps.push({
              key: isSale ? 'belowSale' : 'belowFloor',
              note: true,
              value: { moneyRat: row.shortfall },
              params: { threshold: { moneyRat: isSale ? list.sale.cost : list.floor } },
          });
      }
      return steps;
  }


  const DEFAULT_CONFIG_RAW = {
      schemaVersion: 4,
      handling: { percentBp: 1000, fixedGr: 50000 },
      minProfit: { percentBp: 1000, fixedGr: 0 },
      vatBp: 2300,
      fees: { percentBp: 0 },
      packages: [
          { qty: 50, discountBp: 200 },
          { qty: 100, discountBp: 400 },
          { qty: 200, discountBp: 600 },
          { qty: 300, discountBp: 800 },
      ],
      customers: [
          { id: 'retail', label: { pl: 'detaliczny', en: 'retail' }, discountBp: 0 },
          { id: 'w1', label: { pl: 'hurt 1', en: 'wholesale 1' }, discountBp: 500 },
          { id: 'w2', label: { pl: 'hurt 2', en: 'wholesale 2' }, discountBp: 800 },
          { id: 'w3', label: { pl: 'hurt 3', en: 'wholesale 3' }, discountBp: 1100 },
          { id: 'w4', label: { pl: 'klient indywidualny', en: 'individual customer' }, discountBp: 1400 },
      ],
      months: [
          { id: 'peak', label: { pl: 'Szczyt', en: 'Peak' }, discountBp: 0 },
          { id: 'pre1', label: { pl: 'Przedszczyt 1', en: 'Pre-peak 1' }, discountBp: 1000 },
          { id: 'pre2', label: { pl: 'Przedszczyt 2', en: 'Pre-peak 2' }, discountBp: 2000 },
          { id: 'pre3', label: { pl: 'Przedszczyt 3', en: 'Pre-peak 3' }, discountBp: 3000 },
      ],
      sale: { factorBp: 10000 },
      calendar: ['sale', 'sale', 'pre3', 'pre2', 'pre1', 'peak', 'sale', 'sale', 'pre3', 'pre2', 'pre1', 'peak'],
      discountMode: 'percent',
      ui: { discountInput: 'percent' },
  };
  function cloneConfig(config) {
      return JSON.parse(JSON.stringify(config));
  }

  const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const DEFAULT_CONFIG = deepFreeze(JSON.parse(JSON.stringify(DEFAULT_CONFIG_RAW)));


  const CURRENT_SCHEMA_VERSION = 4;



  function checkConfigShape(obj) {
    const errs = [];
    const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
    const at = (p) => p || '(root)';
    const strict = (v, p, keys) => {
      for (const k of Object.keys(v)) if (!keys.includes(k)) errs.push(`${at(p)}: Unrecognized key "${k}"`);
    };
    const int = (v, p) => {
      if (typeof v !== 'number' || Number.isNaN(v)) errs.push(`${at(p)}: Expected number`);
      else if (!Number.isInteger(v)) errs.push(`${at(p)}: Expected integer`);
    };
    const str = (v, p, min, max) => {
      if (typeof v !== 'string') errs.push(`${at(p)}: Expected string`);
      else if (v.length < min) errs.push(`${at(p)}: String must contain at least ${min} character(s)`);
      else if (v.length > max) errs.push(`${at(p)}: String must contain at most ${max} character(s)`);
    };
    const obj_ = (v, p, shape) => {
      if (!isObj(v)) { errs.push(`${at(p)}: Expected object`); return false; }
      const keys = Object.keys(shape);
      for (const k of keys) {
        const sub = p ? `${p}.${k}` : k;
        if (v[k] === undefined) errs.push(`${sub}: Required`);
        else shape[k](v[k], sub);
      }
      strict(v, p, keys);
      return true;
    };
    const arr = (v, p, item, min, max) => {
      if (!Array.isArray(v)) { errs.push(`${at(p)}: Expected array`); return; }
      if (min !== undefined && v.length < min) errs.push(`${at(p)}: Array must contain at least ${min} element(s)`);
      if (max !== undefined && v.length > max) errs.push(`${at(p)}: Array must contain at most ${max} element(s)`);
      v.forEach((x, i) => item(x, `${p}.${i}`));
    };
    const oneOf = (list) => (v, p) => {
      if (!list.includes(v)) errs.push(`${at(p)}: Invalid enum value. Expected ${list.map((x) => `'${x}'`).join(' | ')}`);
    };
    const labelled = (v, p) => obj_(v, p, {
      id: (x, q) => str(x, q, 1, 64),
      label: (x, q) => obj_(x, q, { pl: (y, r) => str(y, r, 0, 100), en: (y, r) => str(y, r, 0, 100) }),
      discountBp: int,
    });
    obj_(obj, '', {
      schemaVersion: (x, q) => { if (x !== 4) errs.push(`${q}: Invalid literal value, expected 4`); },
      handling: (x, q) => obj_(x, q, { percentBp: int, fixedGr: int }),
      minProfit: (x, q) => obj_(x, q, { percentBp: int, fixedGr: int }),
      vatBp: int,
      fees: (x, q) => obj_(x, q, { percentBp: int }),
      packages: (x, q) => arr(x, q, (y, r) => obj_(y, r, { qty: int, discountBp: int }), undefined, 50),
      customers: (x, q) => arr(x, q, labelled, undefined, 50),
      months: (x, q) => arr(x, q, labelled, undefined, 24),
      sale: (x, q) => obj_(x, q, { factorBp: int }),
      calendar: (x, q) => {
        arr(x, q, (y, r) => str(y, r, 1, 64));
        if (Array.isArray(x) && x.length !== 12) errs.push(`${q}: Array must contain exactly 12 element(s)`);
      },
      discountMode: oneOf(['percent', 'amount']),
      ui: (x, q) => obj_(x, q, { discountInput: oneOf(['percent', 'multiplier']) }),
    });
    return errs;
  }

  const V1_MONTH_LABELS = [
    ['peak', 'Szczyt', 'Peak'],
    ['pre1', 'Przedszczyt 1', 'Pre-peak 1'],
    ['pre2', 'Przedszczyt 2', 'Pre-peak 2'],
    ['pre3', 'Przedszczyt 3', 'Pre-peak 3'],
  ];

 
  const migrations = {

    1: (old) => {
      const months = old.months;
      const discounts = [months?.peakBp, ...(months?.prePeakBp ?? [])];
      return {
        ...old,
        months: V1_MONTH_LABELS.map(([id, pl, en], i) => ({ id, label: { pl, en }, discountBp: discounts[i] })),
      };
    },

    2: (old) => ({ ...old, fees: { percentBp: 0 } }),

    3: (old) => ({ ...old, discountMode: 'percent' }),
  };

 
  function parseConfigFile(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, error: 'notJson', details: [] };
    }
    if (typeof raw !== 'object' || raw === null || typeof raw.schemaVersion !== 'number') {
      return { ok: false, error: 'noVersion', details: [] };
    }
    let data = raw;
    const version = data.schemaVersion;
    if (version > CURRENT_SCHEMA_VERSION) {
      return { ok: false, error: 'newerVersion', details: [String(version)] };
    }
    for (let v = version; v < CURRENT_SCHEMA_VERSION; v++) {
      const migrate = migrations[v];
      if (!migrate) return { ok: false, error: 'invalid', details: [`schemaVersion ${version}`] };
      data = { ...migrate(data), schemaVersion: v + 1 };
    }
    const problems = checkConfigShape(data);
    if (problems.length) return { ok: false, error: 'invalid', details: problems };
    return {
      ok: true,
      config: data,
      ...(version < CURRENT_SCHEMA_VERSION ? { migratedFrom: version } : {}),
    };
  }

 
  function configKey(config) {
    const canonical = (v) =>
      Array.isArray(v)
        ? v.map(canonical)
        : v !== null && typeof v === 'object'
          ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]))
          : v;
    return JSON.stringify(canonical(config));
  }

  function serializeConfig(config) {
    return JSON.stringify(config, null, 2) + '\n';
  }


  const ISSUE_PL = {
    invalidNumber: "Wartość musi być całkowitą liczbą najmniejszej jednostki.",
    discountNegative: "Rabat nie może być ujemny (mnożnik powyżej 1).",
    discountTooHigh: "Rabat musi być mniejszy niż 100 % (mnożnik powyżej 0).",
    negativeValue: "Wartość nie może być ujemna.",
    valueTooHigh: "Wartość poza obsługiwanym zakresem.",
    vatRange: "VAT musi wynosić od 0 % do 100 %.",
    vatUnusual: "Nietypowa stawka VAT — w Polsce stawki to 0, 5, 8 i 23 %.",
    tierQtyInvalid: "Wielkość pakietu musi być liczbą całkowitą, co najmniej 2.",
    tierDuplicate: "Pakiet {{qty}} występuje dwa razy.",
    tierOrderError: "Pakiet {{b}} ma mniejszy rabat niż pakiet {{a}}.",
    tierOrderEqual: "Pakiety {{a}} i {{b}} mają ten sam rabat.",
    customerNone: "Dodaj co najmniej jeden rodzaj klienta.",
    customerDuplicateId: "Zduplikowany rodzaj klienta.",
    customerLabelEmpty: "Rodzaj klienta musi mieć nazwę w obu językach.",
    customerOrderError: "„{{b}}” ma mniejszy rabat niż „{{a}}” — ułóż klientów od najmniejszego do największego rabatu.",
    customerOrderEqual: "„{{a}}” i „{{b}}” mają ten sam rabat.",
    saleFactorRange: "Współczynnik wyprzedaży musi być większy od 0 i nie większy niż 1000 %.",
    costNonPositive: "Koszt zakupu musi być większy od 0.",
    qtyNonPositive: "Liczba sztuk musi wynosić co najmniej 1.",
    outOfRange: "Wyliczone ceny przekraczają 10 000 000 zł — sprawdź koszt zakupu i rabaty.",
    tierExceedsQty: "Pakiet {{tier}} jest większy niż liczba kupionych sztuk ({{qty}}) — pominięty.",
    noTiers: "Dla liczby {{qty}} szt. nie obowiązuje żaden rabat pakietowy.",
    fixedHandlingDominates: "Stałe koszty obsługi to {{perUnit}} na sztukę — {{share}} kosztu jednostkowego. Rozważ większą liczbę sztuk.",
    retailProfitHigh: "Narzut przy cenie bazowej to {{pct}}, bo najgłębsze rabaty muszą wciąż dać minimalny zysk.",
    saleBelowCost: "Wyprzedaż poniżej kosztu — najgłębsza kombinacja traci {{loss}} na sztuce.",
    saleAboveRegular: "Ceny wyprzedażowe ({{count}}) są wyższe niż ta sama kombinacja w najtańszym zwykłym miesiącu.",
    rowsBelowFloor: "Ceny poniżej minimum: {{count}}.",
    staleRows: "Wiersze nieprzeliczone po ręcznych zmianach: {{count}} (inteligentne aktualizacje wyłączone).",
    maxPriceNonPositive: "Cena maksymalna musi być większa od 0.",
    maxBelowFloor: "Cena maksymalna {{max}} jest niższa niż cena minimalna {{floor}} — żadna cena nie spełni obu warunków.",
    rowsAboveMax: "Ceny powyżej ceny maksymalnej {{max}}: {{count}}.",
    monthNone: "Dodaj co najmniej jeden rodzaj miesiąca.",
    monthDuplicateId: "Zduplikowany rodzaj miesiąca.",
    monthLabelEmpty: "Rodzaj miesiąca musi mieć nazwę w obu językach.",
    calendarUnknown: "Kalendarz wskazuje nieistniejący rodzaj miesiąca.",
    feeTooHigh: "Prowizja razem z VAT nie może pochłaniać 100 % ceny.",
    flexActive: "Elastyczny cennik: pełne rabaty wymagałyby ceny bazowej {{base}}, a najwyższa cena to {{max}} — ceny rozłożono między ceną minimalną a {{max}}.",
    flexSaleActive: "Elastyczny cennik: ceny wyprzedażowe rozłożono między minimum wyprzedaży a {{max}}.",
    flexAtMinimum: "Elastyczny cennik nie schodzi poniżej ceny minimalnej — najwyższa cena została podniesiona do {{floor}}, więc wszystkie zwykłe ceny są równe minimum.",
    flexLowRaised: "Elastyczny cennik: najniższa cena podniesiona do {{low}} (najwyższa {{max}}) — rabaty zmniejszono, aby edytowana cena się zmieściła.",
    amountPeakUnsettled: "Rabaty kwotowe liczone od szczytu nie mieszczą się w cenie miesiąca „{{month}}” — największy rabat byłby co najmniej tak duży jak cała jego cena. Kwoty wyliczono od ceny szczytu przy cenie bazowej trybu %, więc w szczycie są procentowo mniejsze niż w ustawieniach. Zmniejsz rabaty albo wpisz kwoty ręcznie.",
    amountTierOrder: "Rabat kwotowy pakietu {{b}} szt. jest mniejszy niż pakietu {{a}} szt. ({{customer}}) — większy pakiet będzie droższy za sztukę.",
    amountCustomerOrder: "„{{b}}” ma mniejszy rabat kwotowy niż „{{a}}” (pakiet {{qty}} szt.).",
  };

  const NBSP = '\u00a0';
  const moneyPl = (gr) => `${formatMoney(gr, 'pl')}${NBSP}zł`;
  function paramText(p) {
    if (typeof p === 'string' || typeof p === 'number') return String(p);
    if ('money' in p) return moneyPl(p.money);
    if ('moneyRat' in p) return moneyPl(roundHalf(p.moneyRat));
    if ('pct' in p) return `${formatPercent(p.pct, 'pl')}${NBSP}%`;
    if ('text' in p) return p.text.pl;
    return p.key;
  }
 
  function issueText(issue) {
    const tpl = ISSUE_PL[issue.code];
    if (tpl === undefined) return issue.code;
    const params = issue.params || {};
    return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in params ? paramText(params[k]) : m));
  }

  const api = { R: Object.assign({}, R), SALE, parseScaled, parseMoney, parsePercentBp, parseMultiplierBp, parseInteger, formatScaled, formatMoney, formatMoneyRat, formatPercent, formatBpInput, formatMultiplierInput, formatMoneyInput,
    MAX_COST_GR, MAX_QTY, MAX_PERCENT_BP, USUAL_VAT_BP, validateConfig, validateInput, hasErrors,
    MAX_PRICE_GR, rowKey, amountKey, multiplierOf, monthDiscountBp, monthIds, baseForTarget, priceAtBase, baseForRow, shiftOverrides, priceAtTop, flexRange, clampToFlex, unitForPackageTotal, spreadPrice, flexPosition, calculate,
    monthRetail, retailDiscount, explainRow,
    DEFAULT_CONFIG, cloneConfig, CURRENT_SCHEMA_VERSION, parseConfigFile, configKey, serializeConfig, checkConfigShape,
    ISSUE_PL, issueText };
  globalThis.OSA_PRICE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();














(() => {
  'use strict';
  const P = globalThis.OSA_PRICE || (typeof require === 'function' ? null : null);
  const R = P.R;
  const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

 
  const FIELDS = ['price', 'discount_price_level_1', 'discount_price_level_2', 'discount_price_level_3'];
  const FIELD_LABEL = { price: 'Cena sklepowa (detaliczna)', discount_price_level_1: 'Cena – poziom 1', discount_price_level_2: 'Cena – poziom 2', discount_price_level_3: 'Cena – poziom 3' };
  const DEFAULT_MAPPING = Object.freeze({ customers: Object.freeze({ retail: 'price', w1: 'discount_price_level_1', w2: 'discount_price_level_2', w3: 'discount_price_level_3', w4: '' }), levelBasis: 'gross' });
  const MAX_GR = 1e9;
  const MAX_ROWS = 2000;
  const MAX_PACKS = 20;
  const KEY_RE = /^\d{1,8}\|[^|\u0000-\u001f]{1,64}(\|[^|\u0000-\u001f]{1,64})?$/;
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
 
  const DEFAULT_SALE_DAY = 7;
  const isSaleDay = v => Number.isInteger(v) && v >= 1 && v <= 31;
  const defaultSaleDayOf = m => (m === 0 ? DEFAULT_SALE_DAY : 1);




  const saleDayAt = (spec, m) => (isSaleDay(spec) ? spec : (isObj(spec) && own(spec, String(m)) && isSaleDay(spec[String(m)]) ? spec[String(m)] : 1));
 
  function snapSale(snap) {
    if (!isObj(snap)) return 1;
    if (isObj(snap.saleDays)) { const o = {}; for (const k of Object.keys(snap.saleDays)) if (/^(?:[0-9]|1[01])$/.test(k) && isSaleDay(snap.saleDays[k])) o[k] = snap.saleDays[k]; return o; }
    return isSaleDay(snap.saleDay) ? snap.saleDay : 1;
  }

 
  function checkMapping(raw, config) {
    const errors = [], warnings = [];
    const src = isObj(raw) ? raw : {};
    for (const k of Object.keys(src)) if (!['customers', 'levelBasis', 'saleDay', 'saleDays', 'off'].includes(k)) errors.push('Nieznane pole mapowania: ' + String(k).slice(0, 40));
    const cust = isObj(src.customers) ? src.customers : {};
    const ids = (config.customers || []).map(c => c.id);
    for (const k of Object.keys(cust)) if (!ids.includes(k)) errors.push('Mapowanie wskazuje rodzaj klienta, którego nie ma w konfiguracji: ' + String(k).slice(0, 64));
    const out = {}, used = new Map();
    for (const c of config.customers || []) {
      const f = own(cust, c.id) ? cust[c.id] : '';
      if (f !== '' && !FIELDS.includes(f)) { errors.push('Rodzaj klienta „' + c.label.pl + '”: nieznane pole Selly.'); continue; }
      if (f !== '' && used.has(f)) errors.push('Pole Selly „' + FIELD_LABEL[f] + '” przypisano dwóm rodzajom klientów („' + used.get(f) + '” i „' + c.label.pl + '”).');
      if (f !== '') used.set(f, c.label.pl);
      out[c.id] = f;
    }
    const levelBasis = src.levelBasis === undefined ? 'gross' : src.levelBasis;
    if (levelBasis !== 'gross' && levelBasis !== 'net') errors.push('Ceny poziomów: dozwolone „brutto” albo „netto”.');


    let given = {};
    if (src.saleDays !== undefined) {
      if (!isObj(src.saleDays)) errors.push('Wyprzedaż od dnia: nieprawidłowy zapis dni startu.');
      else given = src.saleDays;
    } else if (src.saleDay !== undefined) given = { 0: src.saleDay };
    for (const k of Object.keys(given)) {
      if (!/^(?:[0-9]|1[01])$/.test(k)) errors.push('Wyprzedaż od dnia: nieznany miesiąc ' + String(k).slice(0, 8) + '.');
      else if (!isSaleDay(given[k])) errors.push('Wyprzedaż od dnia: podaj dzień miesiąca od 1 do 31.');
    }
    const saleDays = {};
    for (const x of saleStarts(config.calendar, {})) {
      const g = own(given, String(x.m)) ? given[String(x.m)] : undefined;
      saleDays[String(x.m)] = isSaleDay(g) ? g : (src.saleDays === undefined && src.saleDay !== undefined ? 1 : defaultSaleDayOf(x.m));
    }
    if (!used.has('price')) warnings.push('Żaden rodzaj klienta nie jest przypisany do ceny sklepowej — cena detaliczna w Selly nie będzie zmieniana.');
    const none = (config.customers || []).filter(c => out[c.id] === '');
    if (none.length) warnings.push('Bez pola w Selly (ceny nie zostaną zapisane): ' + none.map(c => c.label.pl).join(', ') + '.');

    let off = [];
    if (src.off !== undefined) {
      if (!Array.isArray(src.off) || src.off.length > 32 || src.off.some(x => typeof x !== 'string')) errors.push('Domyślnie wyłączone rodzaje klientów: nieprawidłowy zapis.');
      else off = ids.filter(id => src.off.includes(id));
    }
    return { ok: !errors.length, errors, warnings, mapping: { customers: out, levelBasis: levelBasis === 'net' ? 'net' : 'gross', saleDays, ...(off.length ? { off } : {}) } };
  }
 
  function defaultMapping(config) {
    const customers = {};
    (config.customers || []).forEach((c, i) => { customers[c.id] = own(DEFAULT_MAPPING.customers, c.id) ? DEFAULT_MAPPING.customers[c.id] : ''; if (i >= 0 && customers[c.id] === undefined) customers[c.id] = ''; });
    const r = checkMapping({ customers, levelBasis: 'gross' }, config);
    if (r.ok && Object.values(r.mapping.customers).some(Boolean)) return r.mapping;
    const seq = {};
    (config.customers || []).forEach((c, i) => { seq[c.id] = FIELDS[i] || ''; });
    return checkMapping({ customers: seq, levelBasis: 'gross' }, config).mapping;
  }

  const intIn = (v, min, max, what) => {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw fail(400, what + ': nieprawidłowa wartość.');
    return v;
  };
  const onlyKeys = (o, keys, what) => { for (const k of Object.keys(o)) if (!keys.includes(k)) throw fail(400, what + ': nieznane pole „' + String(k).slice(0, 40) + '”.'); };
  function keyMap(raw, what, min) {
    if (raw === undefined) return {};
    if (!isObj(raw)) throw fail(400, what + ': nieprawidłowy format.');
    const keys = Object.keys(raw);
    if (keys.length > MAX_ROWS) throw fail(400, what + ': za dużo pozycji.');
    const out = {};
    for (const k of keys) { if (!KEY_RE.test(k)) throw fail(400, what + ': nieprawidłowy klucz.'); out[k] = intIn(raw[k], min, MAX_GR, what); }
    return out;
  }





  function checkInputs(raw) {
    if (!isObj(raw)) throw fail(400, 'Brak danych kalkulacji.');
    onlyKeys(raw, ['costGr', 'qty', 'maxPriceGr', 'overrides', 'options', 'packages', 'off', 'skip'], 'Kalkulacja');
    const out = { costGr: intIn(raw.costGr, 1, MAX_GR, 'Koszt zakupu'), qty: intIn(raw.qty, 1, 1e7, 'Liczba') };
    if (raw.maxPriceGr !== undefined && raw.maxPriceGr !== null) out.maxPriceGr = intIn(raw.maxPriceGr, 1, MAX_GR, 'Cena maksymalna');
    const ov = raw.overrides === undefined ? {} : raw.overrides;
    if (!isObj(ov)) throw fail(400, 'Nadpisania: nieprawidłowy format.');
    onlyKeys(ov, ['base', 'saleBase', 'flexLow', 'flexSaleLow', 'rows'], 'Nadpisania');
    out.overrides = { rows: keyMap(ov.rows, 'Nadpisane ceny', 1) };
    for (const k of ['base', 'saleBase', 'flexLow', 'flexSaleLow']) if (ov[k] !== undefined && ov[k] !== null) out.overrides[k] = intIn(ov[k], 1, MAX_GR, 'Nadpisanie');
    const op = raw.options === undefined ? {} : raw.options;
    if (!isObj(op)) throw fail(400, 'Opcje: nieprawidłowy format.');
    onlyKeys(op, ['flexible', 'amounts'], 'Opcje');
    if (op.flexible !== undefined && typeof op.flexible !== 'boolean') throw fail(400, 'Opcje: nieprawidłowa wartość.');
    out.options = { flexible: op.flexible === true, amounts: keyMap(op.amounts, 'Rabaty kwotowe', 0) };

    if (raw.packages !== undefined && raw.packages !== null) {
      if (!Array.isArray(raw.packages) || raw.packages.length > MAX_PACKS) throw fail(400, 'Pakiety produktu: najwyżej ' + MAX_PACKS + ' progów.');
      out.packages = raw.packages.map(p => {
        if (!isObj(p)) throw fail(400, 'Pakiety produktu: nieprawidłowy format.');
        onlyKeys(p, ['qty', 'discountBp'], 'Pakiet');
        return { qty: intIn(p.qty, 2, Number(P.MAX_QTY), 'Próg pakietu (szt.)'), discountBp: intIn(p.discountBp, 0, 10000, 'Rabat pakietu') };
      });
    }

    if (raw.off !== undefined && raw.off !== null) {
      if (!Array.isArray(raw.off) || raw.off.length > 32 || raw.off.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x))) throw fail(400, 'Wyłączone rodzaje klientów: nieprawidłowy zapis.');
      out.off = [...new Set(raw.off)].sort();
    }

    if (raw.skip !== undefined && raw.skip !== null) {
      if (!Array.isArray(raw.skip) || raw.skip.length > 32 || raw.skip.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x))) throw fail(400, 'Rodzaje klientów pominięte w obliczeniach: nieprawidłowy zapis.');
      if (raw.skip.length) out.skip = [...new Set(raw.skip)].sort();
    }
    return out;
  }
 
  function packageIssues(config) {
    return P.validateConfig(config).filter(i => i.level === 'error' && /^packages/.test(String(i.path || ''))).map(i => P.issueText(i));
  }
 
  function toCore(s) {
    const big = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, BigInt(v)]));
    const input = { name: '', costGr: BigInt(s.costGr), qty: BigInt(s.qty) };
    if (s.maxPriceGr !== undefined) input.maxPriceGr = BigInt(s.maxPriceGr);
    const o = s.overrides || {}, overrides = { rows: big(o.rows) };
    for (const k of ['base', 'saleBase', 'flexLow', 'flexSaleLow']) if (o[k] !== undefined) overrides[k] = BigInt(o[k]);
    const options = { flexible: !!(s.options && s.options.flexible) };
    if (s.options && s.options.amounts && Object.keys(s.options.amounts).length) options.amounts = big(s.options.amounts);
    return { input, overrides, options, packages: Array.isArray(s.packages) ? s.packages.map(p => ({ ...p })) : null, off: Array.isArray(s.off) ? s.off.slice() : null, skip: Array.isArray(s.skip) ? s.skip.slice() : [] };
  }
 
  function fromCore(input, overrides, options, packages, off, skip) {
    const num = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, Number(v)]));
    const out = { costGr: Number(input.costGr), qty: Number(input.qty), overrides: { rows: num(overrides && overrides.rows) }, options: { flexible: !!(options && options.flexible), amounts: num(options && options.amounts) } };
    if (input.maxPriceGr !== undefined) out.maxPriceGr = Number(input.maxPriceGr);
    for (const k of ['base', 'saleBase', 'flexLow', 'flexSaleLow']) if (overrides && overrides[k] !== undefined) out.overrides[k] = Number(overrides[k]);
    if (Array.isArray(packages)) out.packages = packages.map(p => ({ qty: Number(p.qty), discountBp: Number(p.discountBp) }));
    if (Array.isArray(off)) out.off = [...new Set(off.map(String))].sort();
    if (Array.isArray(skip) && skip.length) out.skip = [...new Set(skip.map(String))].sort();
    return out;
  }








  function effectiveOverrides(overrides, list, keep) {
    const o = overrides || {}, rows = {};
    const calc = new Map((list.rows || []).map(r => [r.key, r.calculatedNet]));
    for (const k of Object.keys(o.rows || {})) if (calc.has(k) ? o.rows[k] !== calc.get(k) : (keep || []).includes(k.split('|')[1])) rows[k] = o.rows[k];
    const out = { rows };
    if (o.base !== undefined && list.baseOverridden) out.base = o.base;
    if (o.saleBase !== undefined && list.sale && list.sale.baseOverridden) out.saleBase = o.saleBase;
    if (o.flexLow !== undefined && list.flex && list.flex.requested && list.flex.lowRaised) out.flexLow = o.flexLow;
    if (o.flexSaleLow !== undefined && list.flex && list.flex.requested && list.flex.saleLowRaised) out.flexSaleLow = o.flexSaleLow;
    return out;
  }
 
  const countOverrides = o => Object.keys((o && o.rows) || {}).length + ['base', 'saleBase', 'flexLow', 'flexSaleLow'].filter(k => o && o[k] !== undefined).length;






  function overrideSummary(overrides, list, plain) {
    const o = overrides || {}, rows = (list && list.rows) || [];
    const before = new Map(((plain && plain.rows) || []).map(r => [r.key, r.netUnit]));
    const cells = rows.filter(r => before.has(r.key) && before.get(r.key) !== r.netUnit).length;
    const shift = (b, calc, on) => (on && typeof b === 'bigint' && typeof calc === 'bigint' ? Number(b - calc) : 0);
    return { entries: countOverrides(o), cells, total: rows.length, single: Object.keys(o.rows || {}).length,
      shiftGr: list ? shift(list.base, list.baseCalculated, list.baseOverridden) : 0,
      saleShiftGr: list && list.sale ? shift(list.sale.base, list.sale.baseCalculated, list.sale.baseOverridden) : 0,
      flex: o.flexLow !== undefined || o.flexSaleLow !== undefined };
  }
 
  function pruneInputs(inputs, list) {
    const c = toCore(inputs);
    return fromCore(c.input, effectiveOverrides(c.overrides, list, c.skip), c.options, c.packages, c.off, c.skip);
  }

 
  function vatBpOf(product) {
    const v = product && product.vat_rate;
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n * 100 : null;
  }
 
  function effectiveConfig(config, vatBp, packages, skip) {
    const c = P.cloneConfig(config);


    if (Array.isArray(skip) && skip.length) c.customers = c.customers.filter((x, i) => i === 0 || !skip.includes(x.id));
    if (vatBp !== null && vatBp !== undefined) c.vatBp = vatBp;
    if (Array.isArray(packages)) c.packages = packages.map(p => ({ qty: p.qty, discountBp: p.discountBp }));
    return c;
  }





 
  function tidyLabels(config) {
    const c = ((config && config.customers) || []).find(x => x.id === 'w4');
    if (c && c.label && c.label.pl === 'hurt 4') { c.label.pl = 'klient indywidualny'; if (c.label.en === 'wholesale 4') c.label.en = 'individual customer'; }
    return config;
  }
  function offIds(config, mapping, off) {
    const src = Array.isArray(off) ? off : (mapping && Array.isArray(mapping.off) ? mapping.off : []);
    return ((config && config.customers) || []).map(c => c.id).filter(id => src.includes(id));
  }
 
  function skipIds(config, mapping, off, skip) {
    const first = ((config && config.customers) || [])[0];
    return Array.isArray(skip) && skip.length ? offIds(config, mapping, off).filter(id => skip.includes(id) && !(first && first.id === id)) : [];
  }








  function productMapping(config, mapping, off, canClear) {
    const ids = offIds(config, mapping, off);
    if (!ids.length) return mapping;
    const customers = { ...mapping.customers }, levels = {}, retailOff = ids.some(id => mapping.customers[id] === 'price');
    for (const id of ids) { const f = customers[id]; customers[id] = ''; if (f && f !== 'price') levels[f] = id; }
    return { ...mapping, customers, clear: canClear === true ? levels : {}, kept: canClear === true ? {} : levels, off: ids, ...(retailOff ? { retailOff } : {}) };
  }

 
  function sellyGr(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = (typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(4) : '') : String(v)).trim();
    const m = /^(\d{1,10})(?:[.,](\d{1,6}))?$/.exec(s);
    if (!m) return null;
    const frac = (m[2] || '').padEnd(4, '0').slice(0, 4);
    if ((m[2] || '').slice(4).replace(/0/g, '') !== '') return null;
    const tenThousandths = BigInt(m[1]) * 10000n + BigInt(frac);
    return Number(R.roundHalf(R.rat(tenThousandths, 100n)));
  }
 
  const grToSelly = gr => Number((Math.trunc(gr / 100)) + '.' + String(gr % 100).padStart(2, '0'));

 
  function plParts(ms) {
    const t = new Date(ms);
    try {
      const o = {};
      for (const p of new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' }).formatToParts(t)) o[p.type] = Number(p.value);
      if (Number.isFinite(o.year) && Number.isFinite(o.month)) return { y: o.year, m: o.month - 1, d: o.day, h: o.hour % 24 };
    } catch (e) {  }
    return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours() };
  }
 
  function plMidnight(y, m, d) {
    const base = Date.UTC(y, m, d), want = new Date(base);
    for (const h of [1, 2, 0]) {
      const t = base - h * 3600e3, p = plParts(t);
      if (p.h === 0 && p.d === want.getUTCDate() && p.m === want.getUTCMonth()) return t;
    }
    return base - 3600e3;
  }
 
  const nextPlMidnight = ms => { const p = plParts(ms); return plMidnight(p.y, p.m, p.d + 1); };





  const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();


  const isSaleKind = id => id === P.SALE || /^wyp\d{0,2}$/.test(String(id || ''));
  const isSaleStart = (cal, m) => isSaleKind(cal[m]) && !isSaleKind(cal[(m + 11) % 12]);
 
  function startDayOf(cal, y, m, saleDay) {
    const sd = saleDayAt(saleDay, m);
    return isSaleStart(cal, m) ? Math.min(sd, daysIn(y, m)) : 1;
  }
 
  function kindOn(cal, y, m, d, saleDay) {
    return d < startDayOf(cal, y, m, saleDay) ? cal[(m + 11) % 12] : cal[m];
  }
 
  function monthOf(calendar, ids, ms, saleDay = 1) {
    const p = plParts(ms), id = kindOn(calendar || [], p.y, p.m, p.d, saleDay);
    return ids.includes(id) ? id : ids.find(x => x !== P.SALE) || ids[0];
  }
 
  function currentMonth(config, ms, saleDay = 1) {
    const p = plParts(ms), id = kindOn(config.calendar || [], p.y, p.m, p.d, saleDay);
    return P.monthIds(config).includes(id) ? id : config.months[0].id;
  }




  function nextChange(calendar, ms, saleDay = 1) {
    const cal = Array.isArray(calendar) ? calendar : [];
    if (cal.length !== 12) return null;
    const p = plParts(ms), cur = kindOn(cal, p.y, p.m, p.d, saleDay);
    for (let k = 0; k <= 12; k++) {
      const y = p.y + Math.floor((p.m + k) / 12), m = (p.m + k) % 12, s = startDayOf(cal, y, m, saleDay);
      for (const d of s > 1 ? [1, s] : [1]) {
        if (k === 0 && d <= p.d) continue;
        const id = kindOn(cal, y, m, d, saleDay);
        if (id !== cur) return { ms: plMidnight(y, m, d), month: id };
      }
    }
    return null;
  }
 
  function saleStarts(calendar, saleDay = 1) {
    const cal = Array.isArray(calendar) && calendar.length === 12 ? calendar : [];
    return cal.map((id, m) => (isSaleStart(cal, m) ? { m, day: Math.min(saleDayAt(saleDay, m), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m]) } : null)).filter(Boolean);
  }
 
  function saleStartText(calendar, saleDay = 1) {
    const s = saleStarts(calendar, saleDay);
    return s.length ? 'Wyprzedaż od ' + s.map(x => x.day + '.' + String(x.m + 1).padStart(2, '0')).join(' i ') : '';
  }
  const monthLabel = (config, id) => (id === P.SALE ? 'WYPRZEDAŻ' : ((config.months || []).find(m => m.id === id) || { label: { pl: id } }).label.pl);




  const normLabel = s => String(s == null ? '' : s).trim().toLocaleLowerCase('pl');
  const SALE_NAME = 'wyprzedaż';
 
  const isRegularSale = m => !!m && /^wyprzedaż($|[\s(])/.test(normLabel(m.label && m.label.pl));
 
  const saleReplaced = config => !((config && config.calendar) || []).includes(P.SALE) && ((config && config.months) || []).some(isRegularSale);
 
  const shownMonthIds = config => (saleReplaced(config) ? P.monthIds(config).filter(m => m !== P.SALE) : P.monthIds(config));
 
  const tabName = (config, id) => (id === P.SALE ? SALE_NAME : normLabel(monthLabel(config, id)));
 
  function periodNameIssues(config) {
    const seen = new Map(), out = [];
    for (const id of shownMonthIds(config)) {
      const n = tabName(config, id), i = (config.months || []).findIndex(m => m.id === id);
      if (!seen.has(n)) { seen.set(n, id); continue; }
      const other = seen.get(n), j = i >= 0 ? i : (config.months || []).findIndex(m => m.id === other);
      out.push({ path: 'months.' + Math.max(0, j) + '.label', text: 'Dwa typy okresów mają tę samą nazwę „' + (id === P.SALE || other === P.SALE ? 'Wyprzedaż' : monthLabel(config, id))
        + '”' + (id === P.SALE || other === P.SALE ? ' (zwykły okres i WYPRZEDAŻ od kosztu)' : '') + ' — w kalkulatorze byłyby dwie zakładki o tej samej nazwie. Zmień nazwę jednego okresu albo w kalendarzu użyj tylko jednej wyprzedaży.' });
    }
    return out;
  }





  function tidyPeriods(config, opts = {}) {
    const out = P.cloneConfig(config), changes = [];
    if (out.calendar.includes(P.SALE)) {
      const drop = out.months.filter(m => isRegularSale(m) && !out.calendar.includes(m.id));
      if (drop.length && drop.length < out.months.length) {
        out.months = out.months.filter(m => !drop.includes(m));
        changes.push('Usunięto nieużywany okres „' + drop.map(m => m.label.pl).join('”, „') + '” — kalendarz używa WYPRZEDAŻY od kosztu (jedna zakładka „Wyprzedaż”).');
      }
    }
    if (opts.rename) {
      const used = new Set(shownMonthIds(out).includes(P.SALE) ? [SALE_NAME] : []);
      for (const m of out.months) {
        let n = normLabel(m.label.pl);
        if (!used.has(n)) { used.add(n); continue; }
        const was = m.label.pl;
        let pl = n === SALE_NAME ? 'Wyprzedaż (% od szczytu)' : String(was).trim() + ' (2)';
        for (let k = 3; used.has(normLabel(pl)); k++) pl = String(was).trim() + ' (' + k + ')';
        m.label = { ...m.label, pl: pl.slice(0, 100) };
        used.add(normLabel(m.label.pl));
        changes.push('Okres „' + was + '” → „' + m.label.pl + '” (dwie zakładki nie mogą mieć tej samej nazwy).');
      }
    }
    return { config: out, changes };
  }
 
  function snapTidy(s) {
    if (!s || !s.months || !Array.isArray(s.calendar) || s.calendar.includes(P.SALE)) return s;
    const ids = Array.isArray(s.ids) ? s.ids : [], labels = Array.isArray(s.labels) ? s.labels : [];
    if (!ids.includes(P.SALE) && !s.months[P.SALE]) return s;
    if (!ids.some(id => id !== P.SALE && isRegularSale({ id, label: (labels.find(l => l && l.id === id) || {}).label }))) return s;
    const months = { ...s.months };
    delete months[P.SALE];
    return { ...s, ids: ids.filter(m => m !== P.SALE), months, below: Array.isArray(s.below) ? s.below.filter(m => m !== P.SALE) : s.below };
  }






  function targets(list, config, mapping, month) {
    if (!shownMonthIds(config).includes(month)) throw fail(400, 'Nieznany typ miesiąca.');
    const items = [];
    for (const c of config.customers) {
      const field = mapping.customers[c.id];
      if (!field) continue;
      const key = P.rowKey(1n, c.id, month);
      const row = list.rows.find(r => r.key === key);
      if (!row) throw fail(500, 'Brak wiersza cennika dla klienta.');
      const netGr = Number(row.netUnit), grossGr = Number(row.grossUnit);
      const valueGr = field !== 'price' && mapping.levelBasis === 'net' ? netGr : grossGr;
      items.push({ field, customerId: c.id, key, netGr, grossGr, valueGr, below: row.status === 'error', overridden: row.overridden });
    }

    for (const [field, customerId] of Object.entries(mapping.clear || {})) if (!items.some(i => i.field === field)) items.push({ field, customerId, key: '', netGr: 0, grossGr: 0, valueGr: 0, below: false, overridden: false, cleared: true });
    items.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    return { month, items,
      unsaved: { customers: config.customers.filter(c => !mapping.customers[c.id] && !(mapping.off || []).includes(c.id)).map(c => c.id), packages: list.tiers.filter(t => !t.implicit).map(t => Number(t.qty)), months: shownMonthIds(config).filter(m => m !== month) } };
  }
 
  function snapshot(list, config, mapping) {
    const months = {}, below = [];
    for (const m of shownMonthIds(config)) {
      const t = targets(list, config, mapping, m);
      months[m] = Object.fromEntries(t.items.filter(i => !i.cleared).map(i => [i.field, i.valueGr]));
      if (t.items.some(i => i.below)) below.push(m);
    }
    const off = Object.keys({ ...mapping.clear, ...mapping.kept }).sort();
    return { months, below, ...(off.length ? { off } : {}) };
  }





  function levelsAboveRetail(list, config, mapping, months, prices) {
    const out = [], gross = gr => (mapping.levelBasis === 'net' ? Math.round(gr * (10000 + config.vatBp) / 10000) : gr);
    for (const month of months) {
      const items = targets(list, config, mapping, month).items, shop = items.find(i => i.field === 'price');
      const retailGr = shop ? shop.grossGr : Number(prices && prices.price) || 0;
      if (!retailGr) continue;
      const levels = items.filter(i => i.field !== 'price' && !i.cleared).map(i => ({ field: i.field, customerId: i.customerId, levelGr: i.grossGr }))
        .concat(Object.entries(mapping.kept || {}).filter(([f]) => prices && prices[f]).map(([field, customerId]) => ({ field, customerId, levelGr: gross(prices[field]) })));
      for (const l of levels) if (l.levelGr > retailGr) out.push({ month, ...l, retailGr });
    }
    return out;
  }




  function safeDiscount(list, config, mapping, months, shopGr) {
    const first = config.customers[0], linked = Object.values(mapping.customers).includes('price'), floor = P.R.ceil(list.floor);
    let out = null;
    for (const month of months) {
      const row = list.rows.find(r => r.key === P.rowKey(1n, first.id, month));
      const net = linked || !shopGr ? row && row.netUnit : BigInt(Math.round(Number(shopGr) * 10000 / (10000 + config.vatBp)));
      if (!net || net <= 0n) continue;
      const bp = floor >= net ? 0 : Number((net - floor) * 10000n / net);
      if (!out || bp < out.bp) out = { bp, month };
    }
    return out;
  }
 
  function compare(items, product) {
    return items.map(i => { const current = sellyGr(product ? product[i.field] : null); return { field: i.field, current, target: i.valueGr, changed: i.cleared ? !!current : current !== i.valueGr, ...(i.cleared ? { cleared: true } : {}) }; });
  }
 
  function listStatus(snap, cfgVersion, snapCfgVersion, product, month) {
    if (!snap) return 'none';
    if (cfgVersion !== snapCfgVersion || !snap.months || !snap.months[month]) return 'stale';
    if ((snap.below || []).includes(month)) return 'below';
    const t = snap.months[month];
    if ((Array.isArray(snap.off) ? snap.off : []).some(f => FIELDS.includes(f) && sellyGr(product[f]) > 0)) return 'diff';
    return Object.keys(t).every(f => sellyGr(product[f]) === t[f]) ? 'match' : 'diff';
  }
 
  const pctText = bp => { const s = String(Math.trunc(bp / 100)), f = String(bp % 100).padStart(2, '0').replace(/0+$/, ''); return f ? s + ',' + f : s; };
 
  const divHalfUp = (a, b) => (2n * a + b) / (2n * b);







  function groupPlan(list, config, mapping, month, qtys) {
    if (!P.monthIds(config).includes(month)) throw fail(400, 'Nieznany typ miesiąca.');
    const want = new Set((Array.isArray(qtys) ? qtys : []).filter(q => Number.isSafeInteger(q) && q > 1).map(Number));
    const columns = config.customers.filter(c => mapping.customers[c.id]).map(c => ({ field: mapping.customers[c.id], customerId: c.id }))
      .sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));

    const retailCol = columns.find(c => c.field === 'price');
    if (retailCol) for (const f of Object.keys(mapping.clear || {})) if (!columns.some(c => c.field === f)) columns.push({ field: f, customerId: retailCol.customerId, basis: 'price' });

    for (const [f, cid] of Object.entries(mapping.kept || {})) if (!columns.some(c => c.field === f)) columns.push(config.customers.some(c => c.id === cid) || !retailCol ? { field: f, customerId: cid } : { field: f, customerId: retailCol.customerId, basis: 'price' });
    columns.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    const rowOf = (qty, cid) => {
      const r = list.rows.find(x => x.key === P.rowKey(BigInt(qty), cid, month));
      if (!r) throw fail(500, 'Brak wiersza cennika dla klienta.');
      return r;
    };
    const valueOf = (r, field) => BigInt(field !== 'price' && mapping.levelBasis === 'net' ? r.netUnit : r.grossUnit);
    const qs = list.tiers.filter(t => !t.implicit).map(t => Number(t.qty)).filter(q => want.has(q)).sort((a, b) => a - b);
    const rows = qs.map(qty => ({ qty, cells: columns.map(col => {
      const unit = valueOf(rowOf(1, col.customerId), col.basis || col.field), pack = valueOf(rowOf(qty, col.customerId), col.basis || col.field);
      let amount = unit - pack, pctBp = 0n;
      if (amount <= 0n || unit <= 0n) amount = 0n;
      else pctBp = divHalfUp(amount * 10000n, unit);
      const pctPrice = divHalfUp(unit * (10000n - pctBp), 10000n);
      return { field: col.field, unitGr: Number(unit), packGr: Number(pack), amountGr: Number(amount), pctBp: Number(pctBp), pctPriceGr: Number(pctPrice), pctDiffGr: Number(pctPrice - pack) };
    }) }));
    let name = '';
    if (rows.length) {
      const ci = Math.max(0, columns.findIndex(c => c.field === 'price'));
      name = 'Pakiety ' + rows.map(r => r.qty).join('/');
      if (columns.length) { const pct = 'Pakiety ' + rows.map(r => r.qty).join('/') + ' — ' + rows.map(r => pctText(r.cells[ci].pctBp)).join('/') + ' %'; if (pct.length <= 60) name = pct; }
      if (name.length > 60) name = name.slice(0, 59) + '…';
    }
    return { month, columns, rows, name };
  }





  function groupTiers(plan, mode) {
    const pct = mode === 'procent';
    return ((plan && plan.rows) || []).map(r => ({ min: r.qty, cells: Object.fromEntries(r.cells.filter(c => (pct ? c.pctBp : c.amountGr) > 0)
      .map(c => [c.field, { typ: pct ? 'procent' : 'kwota', val: ((pct ? c.pctBp : c.amountGr) / 100).toFixed(2) }])) }));
  }
 
  const tierSig = tiers => {
    const n = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0;
    return JSON.stringify((tiers || []).map(t => [n(t.min), Object.entries(t.cells || {}).map(([k, c]) => [k, n(c && c.val), n(c && c.val) ? c.typ : '']).filter(x => x[1]).sort()]).sort((a, b) => a[0] - b[0]));
  };
 
  function tiersEqual(a, b) {
    const n = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const sa = a.slice().sort((x, y) => n(x.min) - n(y.min)), sb = b.slice().sort((x, y) => n(x.min) - n(y.min));
    return sa.every((x, i) => {
      const y = sb[i];
      if (n(x.min) !== n(y.min)) return false;
      const keys = new Set([...Object.keys(x.cells || {}), ...Object.keys(y.cells || {})]);
      return [...keys].every(k => { const cx = (x.cells || {})[k], cy = (y.cells || {})[k], vx = cx ? n(cx.val) : 0, vy = cy ? n(cy.val) : 0;
        return vx === vy && (vx === 0 || cx.typ === cy.typ); });
    });
  }









  function packagesFromGroup(tiers, unitGr) {
    const n = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0;
    const notes = new Set(), packages = [], typs = new Set();
    let mode = '';
    for (const t of (Array.isArray(tiers) ? tiers : []).slice().sort((a, b) => n(a.min) - n(b.min))) {
      const q = n(t && t.min), cells = (t && t.cells) || {};
      if (q === 100 && !n(cells.price && cells.price.val)) continue;
      if (q % 100 || q < 200) { notes.add('nonint'); continue; }
      for (const c of Object.values(cells)) if (c && n(c.val)) typs.add(c.typ);
      const d = cells.price, dv = d ? n(d.val) : 0;
      let bp = 0;
      if (!dv) notes.add('nodetal');
      else if (d.typ === 'kwota') {
        if (!(Number(unitGr) > 0)) { notes.add('nounit'); continue; }
        bp = Math.round(dv * 10000 / Number(unitGr));
        if (dv * 10000 !== bp * Number(unitGr)) notes.add('approx');
      } else bp = dv;
      if (dv && !mode) mode = d.typ === 'procent' ? 'procent' : 'kwota';
      for (const k of FIELDS.filter(f => f !== 'price')) {
        const c = cells[k], v = c ? n(c.val) : 0;
        if (!v) continue;
        if (!dv || c.typ !== d.typ || (d.typ === 'procent' && Math.abs(v - dv) > 50)) notes.add('levels');
      }
      packages.push({ qty: q / 100, discountBp: Math.max(0, Math.min(10000, bp)) });
    }
    if (typs.size > 1) notes.add('mixed');
    if (!packages.length) notes.add('empty');
    return { packages, mode: mode || 'kwota', notes: [...notes] };
  }







  function fitGroupPackages(tiers, start, mode, ctx, SPAN = 15) {
    const n = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0;
    const want = (tiers || []).slice().sort((x, y) => n(x.min) - n(y.min));
    const qtys = start.map(p => p.qty);
    const score = pk => {
      const cfg = effectiveConfig(ctx.config, ctx.vatBp, pk, ctx.skip);
      if (packageIssues(cfg).length) return -1;
      let res; try { res = P.calculate(ctx.input, cfg, { rows: {} }, ctx.options || {}); } catch (e) { return -1; }
      if (!res || !res.ok) return -1;
      let t; try { t = groupTiers(groupPlan(res.list, cfg, ctx.mapping, ctx.month, qtys), mode); } catch (e) { return -1; }
      return t.filter(x => { const w = want.find(y => n(y.min) === n(x.min)); return w && tiersEqual([x], [w]); }).length;
    };
    let best = start.map(p => ({ ...p })), bs = score(best);
    for (const step of [100, 50, 25, 10, 5]) {
      if (bs === start.length) break;
      const pk = start.map(p => ({ ...p, discountBp: Math.min(10000, Math.round(p.discountBp / step) * step) })), sc = score(pk);
      if (sc > bs) { best = pk; bs = sc; }
    }
    for (let pass = 0; pass < 2 && bs < start.length && bs >= 0; pass++) {
      let improved = false;
      for (let i = 0; i < best.length && bs < start.length; i++) {
        const b0 = best[i].discountBp;
        for (let d = 1; d <= SPAN; d++) {
          let hit = false;
          for (const bp of [b0 + d, b0 - d]) {
            if (bp < 0 || bp > 10000) continue;
            const pk = best.map((p, k) => (k === i ? { ...p, discountBp: bp } : p)), sc = score(pk);
            if (sc > bs) { best = pk; bs = sc; hit = improved = true; break; }
          }
          if (hit) break;
        }
      }
      if (!improved) break;
    }
    return { packages: best, matched: Math.max(0, bs), total: start.length };
  }
 
  function groupName(plan, mode) {
    if (!plan || !plan.rows || !plan.rows.length) return '';

    const packs = plan.rows.map(r => r.qty).filter(q => q > 1);
    let name = 'OSA: ' + (mode === 'selly' ? (packs.length ? 'Pakiety ' + packs.join('/') + ' — hurt od detalu (zł)' : 'Hurt od detalu (zł)')
      : mode === 'procent' ? plan.name : kwotaName(plan));
    if (name.length > 60) name = name.slice(0, 59) + '…';
    return name;
  }



  function kwotaName(plan) {
    const qtys = plan.rows.map(r => r.qty).join('/'), old = 'Pakiety ' + qtys + ' (rabat zł)';
    const cols = (plan.rows[0] && plan.rows[0].cells) || [];
    const ci = Math.max(0, cols.findIndex(c => c.field === 'price'));
    const gr = plan.rows.map(r => Number((r.cells[ci] || {}).amountGr) || 0);
    if (!gr.some(v => v > 0)) return old;
    const full = v => (v / 100).toFixed(2).replace('.', ','), short = v => full(v).replace(/,?0+$/, '') || '0';
    const fits = s => ('OSA: ' + s).length <= 60;
    for (const f of [full, short]) { const s = 'Pakiety ' + qtys + ' (rabat ' + gr.map(f).join('/') + ' zł)'; if (fits(s)) return s; }
    for (let k = gr.length - 1; k >= 1; k--) { const s = 'Pakiety ' + qtys + ' (rabat ' + gr.slice(0, k).map(short).join('/') + '/… zł)'; if (fits(s)) return s; }
    return old;
  }








  const SELLY_HURT_TEXT = {
    noretail: 'Żaden rodzaj klienta nie ma pola „Cena sklepowa” — tryb Selly odejmuje kwoty hurtu od ceny sklepowej.',
    nolevels: 'Żaden rodzaj klienta nie ma pola ceny poziomu 1–3 — w trybie Selly nie ma czego ustawić dla hurtu.',
    sale: 'WYPRZEDAŻ liczona od kosztu: w jej okresie ceny hurtu z kalkulacji nie są stałą kwotą od detalu — Selly odejmie tę samą kwotę co w okresie odniesienia.',
    negative: 'Cena hurtu w kalkulacji jest wyższa niż detal — rabat ujemny nie istnieje w Selly, w tej komórce zapisze się 0 zł (cena = detal).',
  };





  function sellyHurt(list, config, mapping, qtys) {
    const issues = [], cal = (config.calendar || []).slice(0, 12), top = compatTop(config);
    const months = [...new Set(cal)].filter(m => m !== P.SALE);
    const ref = top || months[0] || P.monthIds(config)[0];
    const retail = config.customers.find(c => mapping.customers[c.id] === 'price');
    const columns = config.customers.filter(c => FIELDS.includes(mapping.customers[c.id])).map(c => ({ field: mapping.customers[c.id], customerId: c.id }))
      .sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    if (retail) for (const f of Object.keys({ ...mapping.clear, ...mapping.kept })) if (!columns.some(c => c.field === f)) columns.push({ field: f, customerId: retail.id });
    columns.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    if (!retail) issues.push({ code: 'noretail', text: SELLY_HURT_TEXT.noretail });
    if (!columns.some(c => c.field !== 'price')) issues.push({ code: 'nolevels', text: SELLY_HURT_TEXT.nolevels });
    if (cal.includes(P.SALE)) issues.push({ code: 'sale', text: SELLY_HURT_TEXT.sale });
    if (!retail) return { ref, refLabel: monthLabel(config, ref), columns, rows: [], tiers: [], gaps: [], maxDevGr: 0, issues, ok: false, exact: false };
    const want = new Set((Array.isArray(qtys) ? qtys : []).filter(q => Number.isSafeInteger(q) && q > 1).map(Number));
    const qs = [1, ...list.tiers.filter(t => !t.implicit).map(t => Number(t.qty)).filter(q => want.has(q)).sort((a, b) => a - b)];
    const gross = (qty, cid, m) => { const r = list.rows.find(x => x.key === P.rowKey(BigInt(qty), cid, m)); if (!r) throw fail(500, 'Brak wiersza cennika dla klienta.'); return Number(r.grossUnit); };
    const amountAt = (qty, col, m) => gross(1, retail.id, m) - gross(qty, col.customerId, m);
    const gaps = [];
    let maxDevGr = 0, negative = false;
    const rows = qs.map(qty => ({ qty, cells: columns.map(col => {
      let amountGr = amountAt(qty, col, ref);
      if (amountGr < 0) { negative = true; amountGr = 0; }
      let devGr = 0;
      for (const m of months) {
        if (m === ref) continue;
        const d = Math.abs(Math.max(0, amountAt(qty, col, m)) - amountGr);
        if (d > devGr) devGr = d;
        if (d > COMPAT.TOL_GR) gaps.push({ month: m, label: monthLabel(config, m), field: col.field, qty, diffGr: d });
      }
      if (devGr > maxDevGr) maxDevGr = devGr;
      return { field: col.field, amountGr, unitGr: gross(qty, col.customerId, ref), devGr };
    }) }));
    if (negative) issues.push({ code: 'negative', text: SELLY_HURT_TEXT.negative });
    if (gaps.length) issues.push({ code: 'gap', text: 'Różnica detal − hurt nie jest w każdym okresie taka sama (np. ' + gaps.slice().sort((a, b) => b.diffGr - a.diffGr).slice(0, 1).map(g => g.label + ': ' + FIELD_LABEL[g.field].toLowerCase() + (g.qty > 1 ? ' od ' + g.qty + ' szt.' : '') + ' o ' + (g.diffGr / 100).toFixed(2).replace('.', ',') + ' zł')[0]
      + ' względem okresu „' + monthLabel(config, ref) + '”). Selly odejmie jedną kwotę z okresu „' + monthLabel(config, ref) + '” — w pozostałych okresach hurt w sklepie będzie się różnił od kalkulacji. Żeby było dokładnie: rabaty klientów w zł (tryb kwotowy) albo tryb panelu (automat przełącza ceny poziomów).' });
    const tiers = rows.map(r => ({ min: r.qty, cells: Object.fromEntries(r.cells.filter(c => c.amountGr > 0).map(c => [c.field, { typ: 'kwota', val: (c.amountGr / 100).toFixed(2) }])) }))
      .filter(t => Object.keys(t.cells).length || t.min > 1);
    return { ref, refLabel: monthLabel(config, ref), columns, rows, tiers, gaps: gaps.sort((a, b) => b.diffGr - a.diffGr).slice(0, 8), maxDevGr,
      issues, ok: !issues.some(i => i.code === 'noretail' || i.code === 'nolevels'), exact: !gaps.length && !negative && !cal.includes(P.SALE) };
  }




  const COMPAT = Object.freeze({ PREFIX: 'OSA okresy: ', TOL_GR: 3, MAX_PRODUCTS: 150, HURT_NOTE: 'Ceny hurtowe (poziomy 1–3): automatyzacje Selly zmieniają tylko cenę sklepową. W trybie Selly hurtu produkt nie ma cen poziomów, a hurt to grupa rabatowa z kwotami od detalu — idzie sam za ceną sklepową; poza nim hurt przełącza automat panelu.' });
  const COMPAT_NAME_RE = /^OSA okresy: −\d{1,2}(,\d{1,2})?% od \d{1,2}\.\d{2}\.\d{4} do \d{1,2}\.\d{2}\.\d{4}$/;
 
  const compatOurs = name => COMPAT_NAME_RE.test(String(name || ''));
  const plDate = ms => { const p = plParts(ms); return p.d + '.' + String(p.m + 1).padStart(2, '0') + '.' + p.y; };
 
  const compatName = (pctBp, fromMs, toMs) => COMPAT.PREFIX + '−' + pctText(pctBp) + '% od ' + plDate(fromMs) + ' do ' + plDate(toMs - 1);
 
  function compatTop(config) {
    const cal = (config && config.calendar) || [];
    const used = ((config && config.months) || []).filter(m => cal.includes(m.id));
    return used.length ? used.reduce((b, m) => (m.discountBp < b.discountBp ? m : b)).id : null;
  }
 
  function compatPct(config, id, top = compatTop(config)) {
    const d = P.monthDiscountBp(config, id), t = P.monthDiscountBp(config, top);
    return t <= 0 ? d : Math.round(10000 - ((10000 - d) * 10000) / (10000 - t));
  }
 
  const compatPrice = (topGr, pctBp) => Math.floor((2 * topGr * (10000 - pctBp) + 10000) / 20000);





  function compatRuns(config, now, saleDay = 1) {
    const cal = (config.calendar || []).slice(0, 12), ids = P.monthIds(config), top = compatTop(config);
    const p0 = plParts(now), horizon = plMidnight(p0.y, p0.m + 12, 1);
    const pctOf = id => (top && id !== P.SALE ? compatPct(config, id, top) : 0);
    let t = now - 400 * 86400e3, cur = monthOf(cal, ids, t, saleDay), start = null;
    const runs = [];
    for (let i = 0; i < 40; i++) {
      const n = nextChange(cal, t, saleDay);
      if (!n) return { current: { month: monthOf(cal, ids, now, saleDay), fromMs: null, toMs: null, pctBp: pctOf(monthOf(cal, ids, now, saleDay)) }, future: [] };
      if (start != null) {

        const last = runs[runs.length - 1], pct = pctOf(cur);
        if (last && last.toMs === start && last.pctBp === pct) last.toMs = n.ms;
        else runs.push({ month: cur, fromMs: start, toMs: n.ms, pctBp: pct });
      }
      if (start != null && start >= horizon) break;
      start = n.ms; cur = n.month; t = n.ms;
    }
    const current = runs.find(r => r.fromMs <= now && now < r.toMs) || null;
    const future = runs.filter(r => r.fromMs > now && r.fromMs < horizon && r.pctBp > 0).map(r => ({ ...r, name: compatName(r.pctBp, r.fromMs, r.toMs) }));
    return { current: current ? { ...current, month: monthOf(cal, ids, now, saleDay) } : null, future };
  }





  function sellyCompat(config, ctx = {}) {
    const reasons = [], cal = (config && config.calendar) || [], top = compatTop(config);
    if (cal.includes(P.SALE)) reasons.push({ code: 'sale', text: 'WYPRZEDAŻ jest liczona od kosztu produktu (koszt × mnożnik), czyli dla każdego produktu to inna obniżka — Selly potrafi tylko obniżyć cenę o ten sam procent dla wszystkich produktów.' });
    if (!top) reasons.push({ code: 'top', text: 'W kalendarzu nie ma zwykłego okresu, od którego Selly mogłoby liczyć obniżki.' });
    const periods = top ? config.months.filter(m => cal.includes(m.id) && m.id !== top).map(m => ({ id: m.id, label: monthLabel(config, m.id), pctBp: compatPct(config, m.id, top) })) : [];
    const need = top && Number.isFinite(ctx.now) ? compatRuns(config, ctx.now, ctx.saleDay || 1).future.length : null;
    if (ctx.enabled === false) reasons.push({ code: 'off', text: 'Przełączanie okresów przez Selly nie jest włączone (włącza je administrator w Ustawieniach cennika).' });
    if (Number.isFinite(ctx.limit) && Number.isFinite(ctx.free) && need != null && need > ctx.free) {
      reasons.push({ code: 'slots', text: 'W „Automatyzacjach zmian cen” Selly brakuje miejsca: potrzeba ' + need + ', wolnych ' + Math.max(0, ctx.free) + ' (limit sklepu: ' + ctx.limit + ').' });
    }

    const hurtGroup = config && config.discountMode === 'amount' && !cal.includes(P.SALE)
      ? { ok: true, text: 'Hurt: rabaty klientów w zł — ta sama kwota od detalu we wszystkich okresach, więc grupa rabatowa Selly (tryb Selly hurtu) da dokładnie ceny z kalkulacji.' }
      : { ok: false, text: config && config.discountMode === 'amount' ? SELLY_HURT_TEXT.sale
        : 'Hurt: rabaty klientów w % — różnica detal − hurt zmienia się z okresem. W trybie Selly hurtu Selly odejmie jedną kwotę (z okresu szczytowego), więc w tańszych okresach hurt będzie trochę inny niż w kalkulacji. Dokładnie: rabaty w zł (Zaawansowane → tryb kwotowy) albo tryb panelu.' };
    return { ok: !reasons.length, mode: reasons.length ? 'automat' : 'selly', reasons, top, periods, need, hurt: 'automat', hurtNote: COMPAT.HURT_NOTE, hurtGroup };
  }





  function compatProduct(snap, config) {
    const top = compatTop(config), cal = (config.calendar || []).slice(0, 12);
    if (!snap || !isObj(snap.months) || !top) return { ok: false, why: 'data' };
    if (!Array.isArray(snap.calendar) || snap.calendar.join('|') !== cal.join('|')) return { ok: false, why: 'stale' };
    const topGr = snap.months[top] ? snap.months[top].price : null;
    if (!Number.isSafeInteger(topGr) || topGr <= 0) return { ok: false, why: 'data' };
    for (const id of new Set(cal)) {
      if (id === top) continue;
      const got = snap.months[id] ? snap.months[id].price : null;
      if (!Number.isSafeInteger(got)) return { ok: false, why: 'stale', month: id };
      if (Math.abs(got - compatPrice(topGr, compatPct(config, id, top))) > COMPAT.TOL_GR) return { ok: false, why: 'manual', month: id };
    }
    return { ok: true, why: '', topGr };
  }





  function compatConfig(config) {
    const out = P.cloneConfig(config), changes = [];
    if (!out.calendar.includes(P.SALE)) return { config: out, changes };
    const had = out.months.find(isRegularSale);
    if (had) {
      out.calendar = out.calendar.map(m => (m === P.SALE ? had.id : m));
      changes.push('WYPRZEDAŻ (koszt × ' + pctText(out.sale.factorBp) + ' %) → istniejący okres „' + had.label.pl + '”: −' + pctText(had.discountBp) + ' % od ceny szczytowej.');
      return { config: out, changes };
    }
    let id = 'wyp';
    for (let i = 2; out.months.some(m => m.id === id); i++) id = 'wyp' + i;
    const deep = out.months.reduce((b, m) => Math.max(b, m.discountBp), 0);
    let pl = 'Wyprzedaż';
    for (let k = 2; out.months.some(m => normLabel(m.label.pl) === normLabel(pl)); k++) pl = 'Wyprzedaż ' + k;
    out.months.push({ id, label: { pl, en: 'Sale' }, discountBp: deep });
    out.calendar = out.calendar.map(m => (m === P.SALE ? id : m));
    changes.push('WYPRZEDAŻ (koszt × ' + pctText(out.sale.factorBp) + ' %) → zwykły okres „Wyprzedaż”: −' + pctText(deep) + ' % od ceny szczytowej (procent zmienisz w rabatach okresów).');
    return { config: out, changes };
  }







  function sellyDefaultConfig() {
    const c = compatConfig(P.cloneConfig(P.DEFAULT_CONFIG)).config;
    c.discountMode = 'amount';
    return c;
  }
  const SELLY_DEFAULT_CONFIG = (() => { const f = o => { if (o && typeof o === 'object') { Object.values(o).forEach(f); Object.freeze(o); } return o; }; return f(sellyDefaultConfig()); })();

  const STATUS = {
    none: ['brak kalkulacji', 'Dla tego produktu nie zapisano jeszcze kalkulacji cen'],
    stale: ['do przeliczenia', 'Konfiguracja kalkulatora zmieniła się po zapisaniu tej kalkulacji — otwórz produkt, żeby przeliczyć'],
    below: ['poniżej progu', 'W kalkulacji jest cena poniżej minimalnego zysku (nadpisana ręcznie)'],
    match: ['zgodne', 'Ceny w Selly są takie same jak w kalkulacji dla bieżącego typu miesiąca'],
    diff: ['rozjazd', 'Ceny w Selly różnią się od kalkulacji dla bieżącego typu miesiąca'],
  };

  const api = { FIELDS, FIELD_LABEL, DEFAULT_MAPPING, MAX_GR, MAX_ROWS, MAX_PACKS, packageIssues, STATUS, checkMapping, defaultMapping, checkInputs, toCore, fromCore, effectiveOverrides, countOverrides, overrideSummary, pruneInputs, offIds, skipIds, levelsAboveRetail, safeDiscount, productMapping, tidyLabels, vatBpOf, effectiveConfig, sellyGr, grToSelly,
    currentMonth, monthOf, nextChange, saleStarts, saleStartText, saleDayAt, snapSale, DEFAULT_SALE_DAY, nextPlMidnight, plParts, monthLabel, targets, snapshot, compare, listStatus, groupPlan, groupTiers, tiersEqual, groupName, packagesFromGroup, fitGroupPackages,
    COMPAT, compatOurs, compatName, compatTop, compatPct, compatPrice, compatRuns, sellyCompat, compatProduct, compatConfig, sellyHurt, SELLY_DEFAULT_CONFIG, tierSig,
    isRegularSale, saleReplaced, shownMonthIds, periodNameIssues, tidyPeriods, snapTidy };
  globalThis.OSA_PRICE_SELLY = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

export const PRICE = globalThis.OSA_PRICE, PRICE_SELLY = globalThis.OSA_PRICE_SELLY;
//osa:h10dc10ad1137
