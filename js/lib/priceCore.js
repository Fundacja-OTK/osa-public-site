// WYGENEROWANE z shared/priceCore.js i shared/priceSelly.js przez scripts/sync-parser.sh — nie edytuj ręcznie.

/**
 * Panel OSA — rdzeń obliczeń cennika (kalkulator cen: pakiety x klienci x miesiące, wyprzedaż, opłaty, tryb kwotowy, elastyczny cennik).
 * Port 1:1 z TypeScript do zwykłego JS: https://github.com/Virtover/otk-price-helper (commit 066bb32, wersja 0.6.1; `src/core` + `src/config`).
 * Repozytorium źródłowe nie ma pliku LICENSE. Algorytm bez zmian: wyłącznie BigInt i ułamki (Rat), zero liczb zmiennoprzecinkowych w rachunkach.
 * Zgodność pilnuje tests/unit/priceCore.test.js na złotych wektorach z oryginału (tests/unit/fixtures/priceVectors.json;
 * generator: tests/unit/fixtures/genPriceVectors.ts.txt).
 * Źródło: shared/priceCore.js; kopie generuje scripts/sync-parser.sh — nie edytuj ich ręcznie:
 *   panel/worker/src/lib/priceCore.js (moduł ES, Worker)   panel/app/js/lib/priceCore.js (moduł ES, przeglądarka)
 * Kwoty w groszach (BigInt), procenty i mnożniki w punktach bazowych (liczby całkowite). Wejście: calculate(input, config, overrides, options).
 */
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
    /** Basis points (1 bp = 0.01 %) as a fraction: 250 bp → 1/40. */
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
    /** Commercial rounding: half away from zero (0.005 → 0.01, −0.005 → −0.01). */
    function roundHalf(a) {
        const r = floor(add(rat(abs(a.n), a.d), rat(1, 2)));
        return a.n < 0n ? -r : r;
    }
    function isInteger(a) {
        return a.d === 1n;
    }
    /** Product of a list of fractions (1 for an empty list). */
    function product(values) {
        return values.reduce(mul, ONE);
    }

    return { rat, fromBp, add, sub, mul, div, cmp, eq, lt, le, gt, ge, max, floor, ceil, roundHalf, isInteger, product, ZERO, ONE };
  })();
  const { ONE, add, ceil, div, eq, fromBp, gt, isInteger, lt, mul, product, rat, roundHalf, sub, floor: floorOf } = R;

  // ───────── types ─────────
  /** The sale month type is built in: it is priced from cost, not from the base price. */
  const SALE = 'sale';

  // ───────── money ─────────
  /**
   * Parsing and formatting of fixed-point decimals (money in grosze, percents in
   * basis points, multipliers in 1/10000). All conversions are exact.
   */

  const WHITESPACE = /[\s\u00a0\u202f]/g;
  /**
   * Parses "1 234,5" / "1234.50" into an integer scaled by 10^decimals.
   * Both decimal separators are accepted regardless of UI language.
   */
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
  /** "12,50" → 1250 grosze. */
  const parseMoney = (s) => parseScaled(s, 2);
  /** "2,5" (%) → 250 bp. */
  const parsePercentBp = (s) => parseScaled(s, 2);
  /** "0,95" (×) → 9500 bp. */
  const parseMultiplierBp = (s) => parseScaled(s, 4);
  /** Parses a whole number ("1 000" → 1000). */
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
  /** 123450 grosze → "1 234,50" (pl) / "1,234.50" (en). */
  function formatMoney(gr, locale = 'pl') {
      return formatScaled(gr, 2, localeOpts(locale));
  }
  /** Exact amount in PLN (Rat of grosze) rounded half-up to the grosz for display. */
  function formatMoneyRat(gr, locale = 'pl') {
      return formatMoney(roundHalf(gr), locale);
  }
  /** Fraction → percent with 2 decimals: 1/8 → "12,50". */
  function formatPercent(fraction, locale = 'pl') {
      return formatScaled(roundHalf(mul(fraction, rat(10000))), 2, localeOpts(locale));
  }
  /** Basis points for an input field, minimal decimals: 250 → "2,5". */
  function formatBpInput(bp, locale = 'pl') {
      return formatScaled(BigInt(bp), 2, { decimalSep: SEPARATORS[locale].decimal, trim: true });
  }
  /** Multiplier basis points for an input field: 9500 → "0,95". */
  function formatMultiplierInput(bp, locale = 'pl') {
      return formatScaled(BigInt(bp), 4, { decimalSep: SEPARATORS[locale].decimal, trim: true });
  }
  /** Grosze for an input field: 50000 → "500", 1250 → "12,50". */
  function formatMoneyInput(gr, locale = 'pl') {
      const value = BigInt(gr);
      if (value % 100n === 0n)
          return (value / 100n).toString();
      return formatScaled(value, 2, { decimalSep: SEPARATORS[locale].decimal });
  }

  // ───────── validate ─────────
  const MAX_COST_GR = 1000000000n; // 10 000 000 PLN
  const MAX_QTY = 10000000n;
  const MAX_PERCENT_BP = 100_000; // 1000 %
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
  /**
   * A discount ladder must not decrease from one step to the next.
   * Decrease → `<code>Error`, equal neighbours → `<code>Equal` warning.
   */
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
      // The fee is a share of the gross price; it must leave something of the net price.
      if (isInt(config.fees.percentBp) && isInt(config.vatBp) && config.fees.percentBp * (10000 + config.vatBp) >= 10000 * 10000) {
          issues.push({ level: 'error', code: 'feeTooHigh', path: 'fees.percentBp' });
      }
      if (!isInt(config.vatBp) || config.vatBp < 0 || config.vatBp > 10000) {
          issues.push({ level: 'error', code: 'vatRange', path: 'vatBp' });
      }
      else if (!USUAL_VAT_BP.includes(config.vatBp)) {
          issues.push({ level: 'warning', code: 'vatUnusual', path: 'vatBp' });
      }
      // Package tiers: valid quantities, no duplicates, discount grows with quantity.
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
      // Customer types: listed from smallest to largest discount.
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
      // Month types: free names and order (several peaks may share a discount), unique ids.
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

  // ───────── pricing ─────────
  /** Largest supported unit price: 10 000 000 PLN. */
  const MAX_PRICE_GR = MAX_COST_GR;
  const rowKey = (qty, customerId, month) => `${qty}|${customerId}|${month}`;
  /** Key of a package × customer cell of the amount matrix. */
  const amountKey = (qty, customerId) => `${qty}|${customerId}`;
  /** Discount in bp → price multiplier (500 bp → 0.95). */
  const multiplierOf = (discountBp) => sub(ONE, fromBp(discountBp));
  function monthDiscountBp(config, month) {
      return config.months.find((m) => m.id === month)?.discountBp ?? 0;
  }
  /** Regular month type ids followed by the sale type, in display order. */
  const monthIds = (config) => [...config.months.map((m) => m.id), SALE];
  /** Element with the largest key; on ties the last one wins (deeper in the ladder). */
  function deepestBy(items, key) {
      return items.reduce((best, cur) => (key(cur) >= key(best) ? cur : best));
  }
  /**
   * Smallest base B (grosze) for which ⌈B · m⌉ equals the target exactly.
   * Every integer target is reachable because m ≤ 1 makes ⌈B · m⌉ grow by at most 1 per step.
   */
  function baseForTarget(target, multiplier) {
      return floorOf(div(rat(target - 1n), multiplier)) + 1n;
  }
  /** Price of a row at a base (regular or sale) without flexibility. */
  function priceAtBase(row, base) {
      if (row.amountGr === undefined)
          return ceil(mul(rat(base), row.multiplier));
      return ceil(mul(rat(base), row.monthMultiplier)) - row.amountGr;
  }
  /** Smallest base (regular or sale) that puts a row exactly on the target without flexibility. */
  function baseForRow(row, target) {
      if (row.amountGr === undefined)
          return baseForTarget(target, row.multiplier);
      return baseForTarget(target + row.amountGr, row.monthMultiplier);
  }
  /**
   * Overrides that move a row to the target price by shifting its base, so all
   * other rows sharing that base follow according to their discounts. Sale rows
   * shift the sale base; regular rows shift B. The row's own manual edit is dropped.
   *
   * With the flexible price list on (pass the current list) the edit stays inside the row's
   * flexible range and lands exactly on the target: below what the price limit allows with full
   * discounts it moves the top price; above it, it keeps the top at the limit and raises the bottom
   * of the spread (discounts shrink further). Unreachable targets fall back to this row only.
   */
  function shiftOverrides(row, target, overrides, list) {
      const { [row.key]: _dropped, ...rows } = overrides.rows;
      const isSale = row.month === SALE;
      // Back at the price without any shift: remove the shift, so nothing shows as edited.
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
  /** The row's price with no shift of the base (flexible mode: no shift of the top or the bottom either). */
  function unshiftedPrice(list, row) {
      if (!list.flex.requested)
          return priceAtBase(row, row.month === SALE ? list.sale.baseCalculated : list.baseCalculated);
      const limit = list.input.maxPriceGr;
      const requested = limit !== undefined && limit < list.baseCalculated ? limit : list.baseCalculated;
      const floorGr = ceil(list.floor);
      return priceAtTop(list, row, requested < floorGr ? floorGr : requested);
  }
  /**
   * Top price that puts a row on the target, with the spread bottom at `low`; undefined for the deepest row.
   * `nominal` is the base that reaches the target without flexibility.
   */
  function topForTarget(nominal, target, m, low, needed, mDeep) {
      if (nominal >= needed)
          return nominal;
      const pos = flexPosition(mDeep, m);
      if (pos.n === 0n)
          return undefined;
      // Smallest top T with ⌈low + (T − low) · pos⌉ = target (pos ≤ 1, so every target is reachable).
      const top = floorOf(add(low, div(sub(rat(target - 1n), low), pos))) + 1n;
      const lowest = ceil(low);
      return top < lowest ? lowest : top;
  }
  /** Spread bottom L (top fixed) that puts a row on the target: smallest L with ⌈L + (top − L) · pos⌉ = target. */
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
      // Above what the limit allows with full discounts: top stays at the limit, the bottom rises.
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
          // Regular base whose linked sale top is exactly saleTop.
          const base = baseForTarget(saleTop, list.flex.saleRatio);
          if (limit !== undefined && base > limit)
              return undefined;
          return { ...rest, rows, base };
      }
      const saleTop = linkedSaleTop(list, limit);
      return { ...rest, rows, base: limit, flexSaleLow: lowForTarget(target, saleTop, list.sale.deepMultiplier, row.multiplier) };
  }
  /** Sale top linked to a regular top: same ratio as without flexibility, within [sale minimum, limit]. */
  function linkedSaleTop(list, top) {
      const max = list.input.maxPriceGr;
      let saleTop = ceil(mul(rat(top), list.flex.saleRatio));
      if (max !== undefined && saleTop > max)
          saleTop = max;
      const saleFloor = ceil(list.sale.cost);
      return saleTop < saleFloor ? saleFloor : saleTop;
  }
  /**
   * Flexible mode: the price this row gets when the regular top price is `top` and the spread
   * bottom is the minimum (same rules as the engine; sale rows linked).
   */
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
  /** Allowed price range of a row in flexible mode, or undefined when flexible mode is off. */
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
  /** Clamps a requested price into the row's flexible range. */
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
  /** Unit price for a requested package total: the nearest amount divisible by the quantity. */
  function unitForPackageTotal(totalGr, qty) {
      const unit = roundHalf(rat(totalGr, qty));
      return unit < 1n ? 1n : unit;
  }
  /**
   * Flexible pricing: the price at nominal multiplier m placed linearly between `low`
   * (the deepest multiplier mDeep) and `top` (no discount). Exact; caller rounds up.
   */
  function spreadPrice(low, top, mDeep, m) {
      if (eq(mDeep, ONE))
          return rat(top);
      return add(low, mul(sub(rat(top), low), flexPosition(mDeep, m)));
  }
  /** Position of multiplier m between the deepest combination (0) and no discount (1). */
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
      // 1. Unit cost K = c·(1+h) + ⌈H/N⌉ — fixed handling covers the whole purchased volume.
      const handlingPercent = mul(c, fromBp(config.handling.percentBp));
      const fixedPerUnitExact = rat(config.handling.fixedGr, input.qty);
      const fixedPerUnit = ceil(fixedPerUnitExact);
      const unitCost = add(add(c, handlingPercent), rat(fixedPerUnit));
      // 2. Floor F = (K + c·p% + P) / (1 − fee·(1+VAT)): the fee is a share of the gross selling price,
      //    so the shop keeps `keep` of every net złoty and the floor must cover cost + profit after fees.
      const minProfit = add(mul(c, fromBp(config.minProfit.percentBp)), rat(config.minProfit.fixedGr));
      const feeRate = mul(fromBp(config.fees.percentBp), vat);
      const keep = sub(ONE, feeRate);
      const floor = div(add(unitCost, minProfit), keep);
      // 3. Eligible tiers: implicit single unit + tiers not larger than the purchased quantity.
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
      // 4. Deepest regular combination → base price B = ⌈F / M_deep⌉.
      const deepTier = deepestBy(tiers, (t) => t.discountBp);
      const deepCustomer = deepestBy(config.customers, (cu) => cu.discountBp);
      const deepMonth = deepestBy(config.months, (m) => m.discountBp).id;
      const deepMonthMultiplier = multiplierOf(monthDiscountBp(config, deepMonth));
      const percentDeep = product([multiplierOf(deepTier.discountBp), multiplierOf(deepCustomer.discountBp), deepMonthMultiplier]);
      const amounts = config.discountMode === 'amount'
          ? amountMatrix(config, tiers, floor, percentDeep, deepMonthMultiplier, options.amounts)
          : undefined;
      // Amount mode: B = ⌈(F + largest amount) / cheapest month multiplier⌉ — the cheapest month's price
      // minus the largest amount still reaches the minimum.
      const baseExact = amounts ? div(add(floor, rat(amounts.max)), deepMonthMultiplier) : div(floor, percentDeep);
      const baseCalculated = ceil(baseExact);
      // Amount mode: the deepest row's price at the calculated base, as a share of that base.
      const deepMultiplier = amounts
          ? rat(ceil(mul(rat(baseCalculated), deepMonthMultiplier)) - amounts.max, baseCalculated)
          : percentDeep;
      if (baseCalculated > MAX_PRICE_GR) {
          return { ok: false, issues: [...issues, { level: 'error', code: 'outOfRange', path: 'input.costGr' }] };
      }
      // A base of 0 or less is meaningless (and would divide by zero): ignore it.
      // A base set to exactly the calculated one is not an edit.
      const baseOverridden = overrides.base !== undefined && overrides.base > 0n && overrides.base !== baseCalculated;
      const base = baseOverridden ? overrides.base : baseCalculated;
      // 5. Sale: deepest package × customer combination priced at s·K (after fees).
      //    Amount mode: the sale base is that minimum plus the largest amount.
      const saleCost = div(mul(unitCost, fromBp(config.sale.factorBp)), keep);
      const salePercentDeep = mul(multiplierOf(deepTier.discountBp), multiplierOf(deepCustomer.discountBp));
      const saleBaseExact = amounts ? add(saleCost, rat(amounts.max)) : div(saleCost, salePercentDeep);
      const saleBaseCalculated = ceil(saleBaseExact);
      const saleDeepMultiplier = amounts ? rat(saleBaseCalculated - amounts.max, saleBaseCalculated) : salePercentDeep;
      const saleBaseOverridden = overrides.saleBase !== undefined && overrides.saleBase > 0n && overrides.saleBase !== saleBaseCalculated;
      const saleBase = saleBaseOverridden ? overrides.saleBase : saleBaseCalculated;
      // 6. Flexible mode. The top price is the lower of the price limit and the base actually used
      //    (a manually lowered base counts too). When it is below the base the full discounts need,
      //    prices are spread between the floor and that top — if the top still allows the floor.
      const max = input.maxPriceGr;
      const baseUsed = smart ? base : baseCalculated;
      const saleUsed = smart ? saleBase : saleBaseCalculated;
      const topOf = (used) => (max !== undefined && max < used ? max : used);
      // Flexible mode keeps prices between the minimum and the top: a top below the minimum
      // (lowered base or limit) is raised to the minimum, so every regular price sits at the minimum.
      const floorGr = ceil(floor);
      const requestedTop = topOf(baseUsed);
      const regularTop = flexible && requestedTop < floorGr ? floorGr : requestedTop;
      // In flexible mode sale prices are linked to regular ones: the sale top keeps the same ratio to
      // the regular top as without flexibility (B_sale / B), so a change of one moves the other.
      const saleRatio = div(rat(saleBaseCalculated), rat(baseCalculated));
      // The linked sale top never goes below the sale price itself (cost × sale factor after fees).
      const linkedSaleTop = topOf(ceil(mul(rat(regularTop), saleRatio)));
      const saleFloor = ceil(saleCost);
      const saleTop = flexible ? (linkedSaleTop < saleFloor ? saleFloor : linkedSaleTop) : topOf(saleUsed);
      // Bottom of the spread: the minimum, unless an edit pushed a discounted row up towards the limit.
      const raise = (low, override, top) => {
          if (!flexible || override === undefined || !gt(rat(override), low))
              return low;
          return gt(rat(override), rat(top)) ? rat(top) : rat(override);
      };
      const regularLow = raise(floor, overrides.flexLow, regularTop);
      const saleLow = raise(saleCost, overrides.flexSaleLow, saleTop);
      // The calculated base never needs flexibility (amount mode: the linear estimate alone may be lower).
      const atLeast = (a, b) => (a > b ? a : b);
      const regularNeeded = atLeast(ceil(div(regularLow, deepMultiplier)), baseCalculated);
      const saleNeeded = atLeast(ceil(div(saleLow, saleDeepMultiplier)), saleBaseCalculated);
      const canSpread = (top, needed, low) => top < needed && !lt(rat(top), low);
      const flexActive = flexible && canSpread(regularTop, regularNeeded, regularLow);
      const saleFlexActive = flexible && canSpread(saleTop, saleNeeded, saleLow);
      // 7. Rows.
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
                  // With smart updates off the derived columns keep their pre-edit values.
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
      // 8. Result-level feedback.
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
      // Reference row: single unit, first customer type, first month type (normally the peak).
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
      // The requested top (lowered base or limit) is at or below the minimum: everything regular sits there.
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
  /**
   * Amount mode (§5.4): one PLN amount per package × customer. Generated amounts apply the configured
   * package and customer discounts to the peak month's retail price (the dearest regular month), so in
   * the peak they equal the % discounts and in cheaper months they are a larger share of the price.
   * The peak price depends on the base and the base on the largest amount, so the reference price is
   * found by iterating from the percent-mode base until the base stops changing (it only rises).
   * When the largest discount at the peak price is as large as the cheapest month's price no base
   * settles (`settled: false`); the reference is then the peak price at the percent-mode base.
   * Either way the base is derived from the final amounts, so the minimum always holds.
   * Manual amounts (≥ 0) replace generated ones cell by cell; they do not move the reference price.
   */
  function amountMatrix(config, tiers, floor, percentDeep, deepMonthMultiplier, manual = {}) {
      const refMonth = config.months.reduce((best, cur) => (cur.discountBp < best.discountBp ? cur : best)).id;
      const refMultiplier = multiplierOf(monthDiscountBp(config, refMonth));
      const discounts = tiers.flatMap((tier) => config.customers.map((customer) => ({
          key: amountKey(tier.qty, customer.id),
          discount: sub(ONE, mul(multiplierOf(tier.discountBp), multiplierOf(customer.discountBp))),
      })));
      const largest = discounts.reduce((m, { discount }) => (gt(discount, m) ? discount : m), rat(0n));
      // Rounded down: a generated amount never exceeds the % discount (so the largest one comes from `largest`).
      const amountOf = (retail, discount) => floorOf(mul(rat(retail), discount));
      const percentBase = ceil(div(floor, percentDeep));
      const retailAt = (base) => ceil(mul(rat(base), refMultiplier));
      // Each step multiplies the remaining gap by m_peak · largest / m_cheapest; at 1 or more it never closes.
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
  /** Amounts that shrink towards a larger package or a later customer type (warning: the price rises there). */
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

  // ───────── retail ─────────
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

  // ───────── explain ─────────
  /**
   * "Why this price?" — step-by-step derivation of one row (SPEC.md §6.3).
   * Steps are data; the UI translates `key` (under "breakdown.") and formats `value`.
   */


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
              // Linked to the regular top price.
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
          // Amount mode: the month's price minus this package × customer amount (same in every month).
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

  // ───────── config/defaults ─────────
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

  // ───────── config/schema + io ─────────
  const CURRENT_SCHEMA_VERSION = 4;

  // Ręczna, ścisła walidacja strukturalna równoważna schematowi zod z oryginału (.strict(): nieznane klucze = błąd).
  // Zwraca tablicę komunikatów; pusta = kształt poprawny. Zakresy i kolejność sprawdza validateConfig.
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

  /** migrations[v] upgrades a v-file to v+1. */
  const migrations = {
    // v1 → v2: fixed peak + 3 pre-peak discounts become an editable list of month types (same ids).
    1: (old) => {
      const months = old.months;
      const discounts = [months?.peakBp, ...(months?.prePeakBp ?? [])];
      return {
        ...old,
        months: V1_MONTH_LABELS.map(([id, pl, en], i) => ({ id, label: { pl, en }, discountBp: discounts[i] })),
      };
    },
    // v2 → v3: price-proportional fees, none by default.
    2: (old) => ({ ...old, fees: { percentBp: 0 } }),
    // v3 → v4: discounts in PLN amounts are optional; existing files keep % discounts.
    3: (old) => ({ ...old, discountMode: 'percent' }),
  };

  /** Parses a config file. Never returns a partially applied config. */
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

  /** Canonical form for comparing configs: key order does not matter. */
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

  // ───────── komunikaty (issues.* z pl.json oryginału) ─────────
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
  /** Polski komunikat ostrzeżenia / błędu; nieznany kod → sam kod. */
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

/**
 * Panel OSA — „Ustalanie cen”: most między kalkulatorem (shared/priceCore.js) a cenami produktu w Selly. Czysta logika, bez wejścia/wyjścia.
 * Źródło: shared/priceSelly.js; kopie generuje scripts/sync-parser.sh razem z rdzeniem (panel/worker/src/lib/priceCore.js, panel/app/js/lib/priceCore.js).
 * Ten sam kod liczy ceny docelowe w przeglądarce (podgląd) i w Workerze (kontrola przed zapisem) — serwer nie ufa liczbom z przeglądarki.
 *
 * Co Selly przechowuje dla produktu (REST PUT /api/products/{id}, shared/failover.js PRODUCT_FIELDS):
 *   price                       — cena sklepowa BRUTTO (klient detaliczny), w złotych z groszami
 *   discount_price_level_1..3   — ceny poziomów cenowych 1–3 (klient hurtowy); brutto jak `price` (mapping.levelBasis: 'gross'; 'net' gdyby Selly trzymało netto)
 *   vat_rate                    — stawka VAT produktu w % (kalkulator liczy brutto tą stawką, nie stawką z konfiguracji)
 * Czego Selly NIE przechowuje: cen pakiet × klient (rabaty ilościowe to wspólna grupa rabatowa „wg ilości”, osobny ekran), piątego rodzaju klienta,
 * cen dla innych typów miesiąca niż bieżący (jedna aktualna cena). Te pozycje funkcja targets() zwraca w `unsaved`.
 * Kwoty: grosze jako liczby całkowite (JSON) ↔ BigInt w rdzeniu. Testy: tests/unit/priceSelly.test.js.
 */
(() => {
  'use strict';
  const P = globalThis.OSA_PRICE || (typeof require === 'function' ? null : null);
  const R = P.R;
  const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

  /** Pola cen produktu w Selly, do których wolno pisać z kalkulatora (allowlista; kolejność = kolejność w podglądzie). */
  const FIELDS = ['price', 'discount_price_level_1', 'discount_price_level_2', 'discount_price_level_3'];
  const FIELD_LABEL = { price: 'Cena sklepowa (detaliczna)', discount_price_level_1: 'Cena – poziom 1', discount_price_level_2: 'Cena – poziom 2', discount_price_level_3: 'Cena – poziom 3' };
  const DEFAULT_MAPPING = Object.freeze({ customers: Object.freeze({ retail: 'price', w1: 'discount_price_level_1', w2: 'discount_price_level_2', w3: 'discount_price_level_3', w4: '' }), levelBasis: 'gross' });
  const MAX_GR = 1e9;           // 10 000 000 zł — jak MAX_COST_GR rdzenia
  const MAX_ROWS = 2000;
  const MAX_PACKS = 20;          // progi pakietów własnych produktu        // nadpisania wierszy (pakiety × klienci × miesiące: najwyżej 51 × 50 × 25, w praktyce 125)
  const KEY_RE = /^\d{1,8}\|[^|\u0000-\u001f]{1,64}(\|[^|\u0000-\u001f]{1,64})?$/;
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  /** Domyślny dzień rozpoczęcia wyprzedaży po szczycie w styczniu: 7 (szczyt obejmuje Orszak Trzech Króli 6.01); w pozostałych miesiącach 1. */
  const DEFAULT_SALE_DAY = 7;
  const isSaleDay = v => Number.isInteger(v) && v >= 1 && v <= 31;
  const defaultSaleDayOf = m => (m === 0 ? DEFAULT_SALE_DAY : 1);
  /**
   * „Specyfikacja dni startu wyprzedaży” (parametr saleDay funkcji kalendarza): liczba 1–31 = ten sam dzień przy każdym przejściu (zatwierdzone migawki
   * sprzed podziału na miesiące: snap.saleDay), albo obiekt { "<miesiąc 0–11>": dzień } (mapping.saleDays, snap.saleDays; brak miesiąca = 1).
   */
  const saleDayAt = (spec, m) => (isSaleDay(spec) ? spec : (isObj(spec) && own(spec, String(m)) && isSaleDay(spec[String(m)]) ? spec[String(m)] : 1));
  /** Dni startu z migawki: saleDays (obiekt) albo stare saleDay (liczba); brak = 1 (harmonogram założony z granicami 1. dnia miesiąca). */
  function snapSale(snap) {
    if (!isObj(snap)) return 1;
    if (isObj(snap.saleDays)) { const o = {}; for (const k of Object.keys(snap.saleDays)) if (/^(?:[0-9]|1[01])$/.test(k) && isSaleDay(snap.saleDays[k])) o[k] = snap.saleDays[k]; return o; }
    return isSaleDay(snap.saleDay) ? snap.saleDay : 1;
  }

  /** Mapowanie rodzajów klientów kalkulatora na pola Selly: tylko znane pola, każde najwyżej raz, klucze = identyfikatory klientów z konfiguracji. */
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
    // dni startu wyprzedaży osobno dla każdego przejścia na wyprzedaż (styczeń domyślnie 7 = po Orszaku Trzech Króli 6.01, reszta 1);
    // stare profile: saleDay (liczba) → styczeń; brak = domyślne. W wyniku tylko miesiące, w których kalendarz przechodzi na wyprzedaż.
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
    // rodzaje klientów domyślnie WYŁĄCZONE w kalkulacjach tego profilu (produkt może je włączyć: inputs.off); pole tylko, gdy coś jest wyłączone
    let off = [];
    if (src.off !== undefined) {
      if (!Array.isArray(src.off) || src.off.length > 32 || src.off.some(x => typeof x !== 'string')) errors.push('Domyślnie wyłączone rodzaje klientów: nieprawidłowy zapis.');
      else off = ids.filter(id => src.off.includes(id));
    }
    return { ok: !errors.length, errors, warnings, mapping: { customers: out, levelBasis: levelBasis === 'net' ? 'net' : 'gross', saleDays, ...(off.length ? { off } : {}) } };
  }
  /** Domyślne mapowanie dopasowane do konfiguracji: klienci w kolejności → cena sklepowa, poziomy 1–3; kolejni bez pola. */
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

  /**
   * Wejścia produktu od przeglądarki → postać zapisywana w D1 (same liczby całkowite, allowlista pól; nieznane pola = błąd 400).
   * { costGr, qty, maxPriceGr?, overrides?: { base?, saleBase?, flexLow?, flexSaleLow?, rows? }, options?: { flexible?, amounts? } }
   */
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
    // pakiety własne produktu (zamiast pakietów profilu): ≤ MAX_PACKS progów { qty, discountBp }; reguły kolejności sprawdza packageIssues (validateConfig rdzenia)
    if (raw.packages !== undefined && raw.packages !== null) {
      if (!Array.isArray(raw.packages) || raw.packages.length > MAX_PACKS) throw fail(400, 'Pakiety produktu: najwyżej ' + MAX_PACKS + ' progów.');
      out.packages = raw.packages.map(p => {
        if (!isObj(p)) throw fail(400, 'Pakiety produktu: nieprawidłowy format.');
        onlyKeys(p, ['qty', 'discountBp'], 'Pakiet');
        return { qty: intIn(p.qty, 2, Number(P.MAX_QTY), 'Próg pakietu (szt.)'), discountBp: intIn(p.discountBp, 0, 10000, 'Rabat pakietu') };
      });
    }
    // rodzaje klientów wyłączone DLA TEGO PRODUKTU (identyfikatory z konfiguracji; brak pola = domyślne z profilu, [] = wszystkie włączone)
    if (raw.off !== undefined && raw.off !== null) {
      if (!Array.isArray(raw.off) || raw.off.length > 32 || raw.off.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x))) throw fail(400, 'Wyłączone rodzaje klientów: nieprawidłowy zapis.');
      out.off = [...new Set(raw.off)].sort();
    }
    // skip: wyłączone rodzaje pominięte TAKŻE w obliczeniach (opcja zaawansowana — zmienia ceny pozostałych); samo off cen nie zmienia
    if (raw.skip !== undefined && raw.skip !== null) {
      if (!Array.isArray(raw.skip) || raw.skip.length > 32 || raw.skip.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x))) throw fail(400, 'Rodzaje klientów pominięte w obliczeniach: nieprawidłowy zapis.');
      if (raw.skip.length) out.skip = [...new Set(raw.skip)].sort();
    }
    return out;
  }
  /** Błędy pakietów (reguły rdzenia jak w profilu: progi ≥ 2, bez powtórzeń, rabat nie maleje z ilością) — teksty. */
  function packageIssues(config) {
    return P.validateConfig(config).filter(i => i.level === 'error' && /^packages/.test(String(i.path || ''))).map(i => P.issueText(i));
  }
  /** Postać z D1 / JSON → argumenty rdzenia (BigInt). */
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
  /** Rdzeń (BigInt) → postać JSON (do wysłania / D1). Wartości poza zakresem liczby całkowitej nie wystąpią (limit 1e9 gr). */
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

  /**
   * Nadpisania, które NAPRAWDĘ zmieniają cennik (postać rdzenia, BigInt; list = wynik P.calculate dla tych nadpisań).
   * Nadpisanie równe wartości wyliczonej nie jest zmianą: cena kombinacji równa wyliczonej, baza równa bazie wyliczonej (albo ≤ 0),
   * dolna granica elastycznego cennika, która niczego nie podnosi (albo przy wyłączonym elastycznym cenniku), wiersz spoza cennika.
   * keep: identyfikatory rodzajów pominiętych w obliczeniach — ich ręczne ceny zostają (wrócą po ponownym włączeniu).
   * Usunięcie takich wpisów nie zmienia żadnej ceny — znika tylko fałszywe „ręczne zmiany: 1”.
   */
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
  /** Liczba ręcznych zmian (wpisów nadpisań). */
  const countOverrides = o => Object.keys((o && o.rows) || {}).length + ['base', 'saleBase', 'flexLow', 'flexSaleLow'].filter(k => o && o[k] !== undefined).length;
  /**
   * Ręczne zmiany tak, jak je rozumie użytkownik: ile cen cennika różni się od cennika bez zmian (plain = calculate bez nadpisań, te same opcje),
   * ile wpisano pojedynczo, o ile przesunięto cenę bazową (netto, grosze; zwykłe okresy / wyprzedaż) i czy podniesiono dół elastycznego cennika.
   * Jedna edycja w trybie domyślnym przesuwa cały cennik (jedno nadpisanie bazy, wiele zmienionych cen) — licznik wpisów (countOverrides) tego nie pokazuje.
   * → { entries, cells, total, single, shiftGr, saleShiftGr, flex }
   */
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
  /** Kalkulacja do zapisu (postać JSON z checkInputs) bez nadpisań, które niczego nie zmieniają. */
  function pruneInputs(inputs, list) {
    const c = toCore(inputs);
    return fromCore(c.input, effectiveOverrides(c.overrides, list, c.skip), c.options, c.packages, c.off, c.skip);
  }

  /** Stawka VAT produktu z Selly (procent, liczba całkowita 0–100) → punkty bazowe; null, gdy brak albo nietypowa (np. ułamek). */
  function vatBpOf(product) {
    const v = product && product.vat_rate;
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n * 100 : null;
  }
  /** Konfiguracja zespołu ze stawką VAT produktu (brutto w Selly musi być policzone stawką, którą Selly ma przy produkcie). */
  function effectiveConfig(config, vatBp, packages, skip) {
    const c = P.cloneConfig(config);
    // Wyłączenie rodzaju dla produktu (inputs.off) NIE zmienia obliczeń: cena bazowa liczy się z pełnej listy, a wyłączone znikają dopiero z widoku i zapisu.
    // Tylko `skip` (skipIds — osobna opcja zaawansowana) usuwa rodzaj z obliczeń; pierwszy (detaliczny) zostaje zawsze.
    if (Array.isArray(skip) && skip.length) c.customers = c.customers.filter((x, i) => i === 0 || !skip.includes(x.id));
    if (vatBp !== null && vatBp !== undefined) c.vatBp = vatBp;
    if (Array.isArray(packages)) c.packages = packages.map(p => ({ qty: p.qty, discountBp: p.discountBp }));   // pakiety własne produktu zamiast szablonu profilu
    return c;
  }

  /**
   * Rodzaje klientów wyłączone w kalkulacji produktu → identyfikatory (w kolejności konfiguracji). off = wybór produktu (inputs.off: tablica, także pusta);
   * brak (null / undefined) = domyślne z profilu (mapping.off). Nieznane identyfikatory są pomijane (profil mógł się zmienić).
   */
  /** Profile zapisane przed 2026-12-22: rodzaj „hurt 4” (id w4) to klient z indywidualnym rabatem w Selly — nowa nazwa tylko, gdy etykieta jest wciąż domyślna. */
  function tidyLabels(config) {
    const c = ((config && config.customers) || []).find(x => x.id === 'w4');
    if (c && c.label && c.label.pl === 'hurt 4') { c.label.pl = 'klient indywidualny'; if (c.label.en === 'wholesale 4') c.label.en = 'individual customer'; }
    return config;
  }
  function offIds(config, mapping, off) {
    const src = Array.isArray(off) ? off : (mapping && Array.isArray(mapping.off) ? mapping.off : []);
    return ((config && config.customers) || []).map(c => c.id).filter(id => src.includes(id));
  }
  /** Rodzaje pominięte także w obliczeniach: podzbiór wyłączonych (offIds), bez pierwszego (detalicznego). */
  function skipIds(config, mapping, off, skip) {
    const first = ((config && config.customers) || [])[0];
    return Array.isArray(skip) && skip.length ? offIds(config, mapping, off).filter(id => skip.includes(id) && !(first && first.id === id)) : [];
  }
  /**
   * Mapowanie na pola Selly DLA PRODUKTU: rodzaj wyłączony nie ma pola (nic się dla niego nie zapisuje), a pole poziomu cen wyłączonego rodzaju trafia do
   * `clear` ({ pole: id rodzaju }) — zapis je opróżnia (poziom bez własnej ceny = klient płaci cenę sklepową). Ceny sklepowej zapis nigdy nie opróżnia:
   * wyłączony rodzaj z polem „Cena sklepowa” = cena sklepowa w Selly zostaje bez zmian. Bez wyłączeń zwraca to samo mapowanie.
   * canClear (domyślnie NIE): opróżnienie = zapis 0, a to, że 0 znaczy „cena sklepowa”, potwierdza dopiero sprawdzenie na produkcie testowym (bramka trybu
   * Selly hurtu). Bez zgody pola trafiają do `kept` ({ pole: id rodzaju }) — zapis ich NIE dotyka, poziom w Selly zostaje bez zmian.
   */
  // retailOff: rodzaj z polem „Cena sklepowa” wyłączony → grupy rabatowej nie zapisujemy (plan nie miałby kolumny detalu = klient detaliczny straciłby rabat za ilość)
  function productMapping(config, mapping, off, canClear) {
    const ids = offIds(config, mapping, off);
    if (!ids.length) return mapping;
    const customers = { ...mapping.customers }, levels = {}, retailOff = ids.some(id => mapping.customers[id] === 'price');
    for (const id of ids) { const f = customers[id]; customers[id] = ''; if (f && f !== 'price') levels[f] = id; }
    return { ...mapping, customers, clear: canClear === true ? levels : {}, kept: canClear === true ? {} : levels, off: ids, ...(retailOff ? { retailOff } : {}) };
  }

  /** Kwota z Selly (liczba albo tekst „12.50” / „12,50”) → grosze; null = brak / nieczytelna; 0 = „bez osobnej ceny”. Bez liczb zmiennoprzecinkowych. */
  function sellyGr(v) {
    if (v === null || v === undefined || v === '') return null;
    const s = (typeof v === 'number' ? (Number.isFinite(v) ? v.toFixed(4) : '') : String(v)).trim();
    const m = /^(\d{1,10})(?:[.,](\d{1,6}))?$/.exec(s);
    if (!m) return null;
    const frac = (m[2] || '').padEnd(4, '0').slice(0, 4);
    if ((m[2] || '').slice(4).replace(/0/g, '') !== '') return null;                 // więcej niż 4 miejsca znaczące — nie zgadujemy
    const tenThousandths = BigInt(m[1]) * 10000n + BigInt(frac);
    return Number(R.roundHalf(R.rat(tenThousandths, 100n)));                          // do grosza, połówki w górę
  }
  /** Grosze → liczba dla Selly (złote z dwoma miejscami; JSON zapisze ją dokładnie, np. 27.76). */
  const grToSelly = gr => Number((Math.trunc(gr / 100)) + '.' + String(gr % 100).padStart(2, '0'));

  /** Data i godzina w czasie polskim: { y, m (0–11), d, h }; bez danych stref — UTC. */
  function plParts(ms) {
    const t = new Date(ms);
    try {
      const o = {};
      for (const p of new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Warsaw', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' }).formatToParts(t)) o[p.type] = Number(p.value);
      if (Number.isFinite(o.year) && Number.isFinite(o.month)) return { y: o.year, m: o.month - 1, d: o.day, h: o.hour % 24 };
    } catch (e) { /* brak danych stref */ }
    return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours() };
  }
  /** 00:00 czasu polskiego danego dnia (rok, miesiąc 0–11 — może wyjść poza zakres, dzień) → ms. CET = UTC+1, CEST = UTC+2. */
  function plMidnight(y, m, d) {
    const base = Date.UTC(y, m, d), want = new Date(base);
    for (const h of [1, 2, 0]) {
      const t = base - h * 3600e3, p = plParts(t);
      if (p.h === 0 && p.d === want.getUTCDate() && p.m === want.getUTCMonth()) return t;
    }
    return base - 3600e3;
  }
  /** Następna północ czasu polskiego po chwili ms (ponowienie automatu „jutro”). */
  const nextPlMidnight = ms => { const p = plParts(ms); return plMidnight(p.y, p.m, p.d + 1); };
  /**
   * Granice okresów: zwykle 1. dnia miesiąca; wyjątek — miesiąc, w którym zaczyna się wyprzedaż (kalendarz: poprzedni miesiąc nie jest
   * wyprzedażą), zaczyna się dnia saleDay (1–31, przycięty do długości miesiąca); dni przed nim należą jeszcze do okresu poprzedniego miesiąca.
   * saleDay = 1 → dawne zachowanie (same pierwsze dni miesięcy). Profil: mapping.saleDays (dzień osobno dla każdego przejścia); zatwierdzona migawka: snap.saleDays albo stare snap.saleDay (brak = 1).
   */
  const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  // „Wyprzedaż” to WYPRZEDAŻ od kosztu (P.SALE) albo zwykły okres „Wyprzedaż” z procentem od szczytu, którym compatConfig zastępuje ją w ustawieniach zgodnych
  // z Selly (id 'wyp', 'wyp2', …) — dzień startu (np. 7.01: szczyt obejmuje Orszak Trzech Króli 6.01) obowiązuje tak samo (2026-12-21, „Domyślny” zgodny z Selly)
  const isSaleKind = id => id === P.SALE || /^wyp\d{0,2}$/.test(String(id || ''));
  const isSaleStart = (cal, m) => isSaleKind(cal[m]) && !isSaleKind(cal[(m + 11) % 12]);
  /** Dzień miesiąca (y, m 0–11), od którego obowiązuje typ z kalendarza (1 albo dzień startu wyprzedaży). */
  function startDayOf(cal, y, m, saleDay) {
    const sd = saleDayAt(saleDay, m);
    return isSaleStart(cal, m) ? Math.min(sd, daysIn(y, m)) : 1;
  }
  /** Identyfikator typu z kalendarza dla dnia (y, m 0–11, d) — bez sprawdzania, czy typ istnieje. */
  function kindOn(cal, y, m, d, saleDay) {
    return d < startDayOf(cal, y, m, saleDay) ? cal[(m + 11) % 12] : cal[m];
  }
  /** Typ wg kalendarza (12 pozycji) w chwili ms (czas polski); ids = dozwolone typy (inne → pierwszy zwykły). */
  function monthOf(calendar, ids, ms, saleDay = 1) {
    const p = plParts(ms), id = kindOn(calendar || [], p.y, p.m, p.d, saleDay);
    return ids.includes(id) ? id : ids.find(x => x !== P.SALE) || ids[0];
  }
  /** Typ miesiąca dla daty (kalendarz konfiguracji; czas polski; saleDay — mapping.saleDay profilu). */
  function currentMonth(config, ms, saleDay = 1) {
    const p = plParts(ms), id = kindOn(config.calendar || [], p.y, p.m, p.d, saleDay);
    return P.monthIds(config).includes(id) ? id : config.months[0].id;
  }
  /**
   * Najbliższa zmiana typu wg kalendarza po chwili ms → { ms (00:00 czasu PL dnia zmiany), month } albo null (cały rok jeden typ).
   * Ten sam wynik w przeglądarce (zdanie „Najbliższa zmiana”) i w Workerze (termin kontroli — price_products.auto_next_ms, harmonogram w Selly).
   */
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
  /** Miesiące, w których zaczyna się wyprzedaż, z dniem startu (saleDay: liczba albo { miesiąc: dzień }) → [{ m (0–11), day }] (etykiety „Wyprzedaż od 7.01”). Dzień bez przycięcia do roku. */
  function saleStarts(calendar, saleDay = 1) {
    const cal = Array.isArray(calendar) && calendar.length === 12 ? calendar : [];
    return cal.map((id, m) => (isSaleStart(cal, m) ? { m, day: Math.min(saleDayAt(saleDay, m), [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m]) } : null)).filter(Boolean);
  }
  /** „Wyprzedaż od 7.01” / „Wyprzedaż od 7.01 i 7.07”; '' gdy w kalendarzu nie ma wyprzedaży po innym okresie. */
  function saleStartText(calendar, saleDay = 1) {
    const s = saleStarts(calendar, saleDay);
    return s.length ? 'Wyprzedaż od ' + s.map(x => x.day + '.' + String(x.m + 1).padStart(2, '0')).join(' i ') : '';
  }
  const monthLabel = (config, id) => (id === P.SALE ? 'WYPRZEDAŻ' : ((config.months || []).find(m => m.id === id) || { label: { pl: id } }).label.pl);
  // ─── Jedna „Wyprzedaż” w każdym profilu (2026-12-21: dwie zakładki „Wyprzedaż” z różnymi cenami) ─────────────────────────────────────
  // Rdzeń (P.monthIds) zawsze liczy WYPRZEDAŻ od kosztu (P.SALE) — port 1:1. W ustawieniach zgodnych z Selly (compatConfig, wbudowany „Domyślny”) jej rolę
  // pełni zwykły okres „Wyprzedaż” (−X % od szczytu), a kalendarz WYPRZEDAŻY od kosztu nie używa → nie pokazujemy jej jako zakładki, nie zapisujemy w migawkach
  // (automat, hurt) i nie przyjmujemy jako okresu zapisu. Odwrotnie: profil, którego kalendarz używa WYPRZEDAŻY od kosztu, nie ma dodatkowego zwykłego „Wyprzedaż”.
  const normLabel = s => String(s == null ? '' : s).trim().toLocaleLowerCase('pl');
  const SALE_NAME = 'wyprzedaż';
  /** Czy zwykły okres pełni rolę wyprzedaży — po nazwie: „Wyprzedaż”, „Wyprzedaż 2”, „Wyprzedaż (% od szczytu)” (compatConfig, tidyPeriods). */
  const isRegularSale = m => !!m && /^wyprzedaż($|[\s(])/.test(normLabel(m.label && m.label.pl));
  /** Czy WYPRZEDAŻ od kosztu jest zastąpiona zwykłym okresem (kalendarz jej nie używa, a jest zwykły okres „Wyprzedaż”). */
  const saleReplaced = config => !((config && config.calendar) || []).includes(P.SALE) && ((config && config.months) || []).some(isRegularSale);
  /** Typy okresów widoczne w kalkulatorze i zapisywane (zakładki, migawki, okres zapisu) — P.monthIds bez zastąpionej WYPRZEDAŻY od kosztu. */
  const shownMonthIds = config => (saleReplaced(config) ? P.monthIds(config).filter(m => m !== P.SALE) : P.monthIds(config));
  /** Nazwa zakładki do porównań (WYPRZEDAŻ od kosztu = „Wyprzedaż”). */
  const tabName = (config, id) => (id === P.SALE ? SALE_NAME : normLabel(monthLabel(config, id)));
  /** Zakładki o tej samej nazwie (bez wielkości liter) → [{ path, text }] (błąd zapisu ustawień). */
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
  /**
   * Porządki w okresach (wczytanie zapisanego profilu, zapis ustawień): 1) kalendarz używa WYPRZEDAŻY od kosztu → zwykłe okresy „Wyprzedaż” nieużyte w kalendarzu
   * znikają (pozostałość po compatConfig); 2) rename: true (migracja zapisanych profili) — powtórzone nazwy zakładek dostają dopisek (zwykły okres „Wyprzedaż”
   * obok WYPRZEDAŻY od kosztu → „Wyprzedaż (% od szczytu)”, inne → „Nazwa (2)”). → { config (kopia), changes: [zdanie] }
   */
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
  /** Migawka (price:save) sprzed poprawki: WYPRZEDAŻ od kosztu zastąpiona zwykłym okresem (kalendarz jej nie używa) → bez niej w ids / months / below. */
  function snapTidy(s) {
    if (!s || !s.months || !Array.isArray(s.calendar) || s.calendar.includes(P.SALE)) return s;
    const ids = Array.isArray(s.ids) ? s.ids : [], labels = Array.isArray(s.labels) ? s.labels : [];
    if (!ids.includes(P.SALE) && !s.months[P.SALE]) return s;
    if (!ids.some(id => id !== P.SALE && isRegularSale({ id, label: (labels.find(l => l && l.id === id) || {}).label }))) return s;
    const months = { ...s.months };
    delete months[P.SALE];
    return { ...s, ids: ids.filter(m => m !== P.SALE), months, below: Array.isArray(s.below) ? s.below.filter(m => m !== P.SALE) : s.below };
  }

  /**
   * Ceny docelowe dla Selly z policzonego cennika: wiersze „1 szt.” × rodzaj klienta z przypisanym polem, w wybranym typie miesiąca.
   * → { month, items: [{ field, customerId, key, netGr, grossGr, valueGr, below, overridden }], unsaved: { customers: [id], packages: [qty], months: [id] } }
   * valueGr = wartość wpisywana do pola Selly (brutto; dla poziomów netto, gdy mapping.levelBasis = 'net').
   */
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
    // poziomy cen rodzajów wyłączonych dla produktu (productMapping → clear): zapis je opróżnia (0 = poziom bez własnej ceny → klient płaci cenę sklepową)
    for (const [field, customerId] of Object.entries(mapping.clear || {})) if (!items.some(i => i.field === field)) items.push({ field, customerId, key: '', netGr: 0, grossGr: 0, valueGr: 0, below: false, overridden: false, cleared: true });
    items.sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    return { month, items,
      unsaved: { customers: config.customers.filter(c => !mapping.customers[c.id] && !(mapping.off || []).includes(c.id)).map(c => c.id), packages: list.tiers.filter(t => !t.implicit).map(t => Number(t.qty)), months: shownMonthIds(config).filter(m => m !== month) } };
  }
  /** Migawka do listy „Ustalanie cen”: ceny docelowe każdego typu miesiąca (pole → grosze) i miesiące z ceną poniżej progu. */
  function snapshot(list, config, mapping) {
    const months = {}, below = [];
    for (const m of shownMonthIds(config)) {
      const t = targets(list, config, mapping, m);
      months[m] = Object.fromEntries(t.items.filter(i => !i.cleared).map(i => [i.field, i.valueGr]));   // opróżnione poziomy nie należą do planu okresów (automat ich nie wpisuje)
      if (t.items.some(i => i.below)) below.push(m);
    }
    const off = Object.keys({ ...mapping.clear, ...mapping.kept }).sort();   // poziomy wyłączonych rodzajów: powinny być puste (listStatus); automat czyta tylko months
    return { months, below, ...(off.length ? { off } : {}) };
  }
  /**
   * Ceny hurtowe wyższe od ceny sklepowej, którą klient zobaczy w Selly (brutto, 1 szt.) — w podanych okresach. Cena sklepowa: z kalkulacji, a gdy detal nie ma pola
   * (wyłączony) — obecna w Selly (zostaje we wszystkich okresach). Poziomy: z kalkulacji; wyłączone i nieopróżniane (mapping.kept) — obecna cena w Selly.
   * prices: ceny produktu w Selly w groszach { pole: grosze }. → [{ month, field, customerId, levelGr, retailGr }]
   */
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
  /**
   * Najwyższy rabat od ceny detalicznej (1 szt.), przy którym cena nie spada poniżej ceny minimalnej — w NAJGORSZYM z podanych okresów.
   * Detal bez pola Selly (wyłączony): liczy się cena, która zostaje w sklepie (shopGr, brutto), taka sama w każdym okresie. → { bp (w dół), month } | null
   */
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
  /** Porównanie cen docelowych z produktem z Selly: → [{ field, current (grosze | null), target, changed }]. */
  function compare(items, product) {
    return items.map(i => { const current = sellyGr(product ? product[i.field] : null); return { field: i.field, current, target: i.valueGr, changed: i.cleared ? !!current : current !== i.valueGr, ...(i.cleared ? { cleared: true } : {}) }; });   // poziom do opróżnienia: brak / 0 w Selly = zgodny
  }
  /** Status na liście: none (brak kalkulacji) | stale (konfiguracja zmieniona po kalkulacji) | below | match | diff. */
  function listStatus(snap, cfgVersion, snapCfgVersion, product, month) {
    if (!snap) return 'none';
    if (cfgVersion !== snapCfgVersion || !snap.months || !snap.months[month]) return 'stale';
    if ((snap.below || []).includes(month)) return 'below';
    const t = snap.months[month];
    if ((Array.isArray(snap.off) ? snap.off : []).some(f => FIELDS.includes(f) && sellyGr(product[f]) > 0)) return 'diff';   // wyłączony rodzaj ma nadal cenę w Selly
    return Object.keys(t).every(f => sellyGr(product[f]) === t[f]) ? 'match' : 'diff';
  }
  /** Procent (punkty bazowe) → tekst „5”, „7,5”, „12,25” (bez zbędnych zer). */
  const pctText = bp => { const s = String(Math.trunc(bp / 100)), f = String(bp % 100).padStart(2, '0').replace(/0+$/, ''); return f ? s + ',' + f : s; };
  /** Zaokrąglenie a / b do liczby całkowitej, połówki w górę (a ≥ 0, b > 0; BigInt). */
  const divHalfUp = (a, b) => (2n * a + b) / (2n * b);
  /**
   * Plan grupy rabatowej Selly „wg ilości” z policzonego cennika (TYLKO podgląd — zapisu grupy nie ma: pola formularza Selly niezweryfikowane,
   * docs/verification.md „pakiety a grupa rabatowa”). Dla każdego wybranego progu (qtys) i klienta z polem Selly: cena 1 szt., cena za sztukę w progu,
   * rabat kwotowy i procentowy (do 0,01 %) oraz cena, jaką dałby rabat procentowy, i jej różnica względem ceny progu. Kwoty w groszach (liczby całkowite),
   * w podstawie pola (brutto; netto dla poziomów, gdy mapping.levelBasis = 'net' — jak targets()).
   * → { month, columns: [{ field, customerId }], rows: [{ qty, cells: [{ field, unitGr, packGr, amountGr, pctBp, pctPriceGr, pctDiffGr }] }], name }
   */
  function groupPlan(list, config, mapping, month, qtys) {
    if (!P.monthIds(config).includes(month)) throw fail(400, 'Nieznany typ miesiąca.');
    const want = new Set((Array.isArray(qtys) ? qtys : []).filter(q => Number.isSafeInteger(q) && q > 1).map(Number));
    const columns = config.customers.filter(c => mapping.customers[c.id]).map(c => ({ field: mapping.customers[c.id], customerId: c.id }))
      .sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    // poziom opróżniony (rodzaj wyłączony dla produktu): klient z tym poziomem płaci cenę sklepową → dostaje te same rabaty za ilość co detal (od ceny brutto)
    const retailCol = columns.find(c => c.field === 'price');
    if (retailCol) for (const f of Object.keys(mapping.clear || {})) if (!columns.some(c => c.field === f)) columns.push({ field: f, customerId: retailCol.customerId, basis: 'price' });
    // poziom wyłączony, ale zostawiony w Selly (kept): kolumna jak dotąd, z własnych cen rodzaju — wyłączenie nie zmienia jego rabatów za ilość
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
  /**
   * Progi grupy rabatowej do zapisu w Selly z planu groupPlan: mode 'kwota' = rabat kwotowy na sztuce (cena końcowa = kalkulacja co do grosza,
   * jeśli Selly odejmuje go od tej samej ceny — do potwierdzenia sondą), 'procent' = rabat % do 0,01 (różnica groszowa pctDiffGr widoczna w planie).
   * → [{ min, cells: { field: { typ, val } } }] (val w zł / % jako tekst z kropką; komórki z zerowym rabatem pominięte).
   */
  function groupTiers(plan, mode) {
    const pct = mode === 'procent';
    return ((plan && plan.rows) || []).map(r => ({ min: r.qty, cells: Object.fromEntries(r.cells.filter(c => (pct ? c.pctBp : c.amountGr) > 0)
      .map(c => [c.field, { typ: pct ? 'procent' : 'kwota', val: ((pct ? c.pctBp : c.amountGr) / 100).toFixed(2) }])) }));
  }
  /** Odcisk progów (kolejność bez znaczenia, rabat 0 pominięty) — podgląd = zapis (price:groupSave expectSig) i rejestr grup panelu (modules/priceGroups.js). */
  const tierSig = tiers => {
    const n = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0;
    return JSON.stringify((tiers || []).map(t => [n(t.min), Object.entries(t.cells || {}).map(([k, c]) => [k, n(c && c.val), n(c && c.val) ? c.typ : '']).filter(x => x[1]).sort()]).sort((a, b) => a[0] - b[0]));
  };
  /** Czy progi są identyczne (próg, typ i wartość w każdej kolumnie; brak komórki = rabat 0). Wartości z Selly mogą mieć przecinek. */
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
  /**
   * Progi grupy rabatowej Selly → pakiety kalkulatora („Wczytaj gotową grupę…”): pakiet = { qty, discountBp } — rabat % od ceny 1 szt., JEDEN dla wszystkich
   * rodzajów klientów. Rabat wyznacza kolumna detalu (price): procent → wprost (setne %), kwota → % od ceny 1 szt. detalu (unitGr, grosze; do 0,01 %).
   * Kalkulator nie wyrazi 1:1 grupy z innymi rabatami poziomów 1–3 niż detal ani kwot niebędących dokładnym % — dokładną zgodność sprawdza
   * tiersEqual(planu po wczytaniu, progi grupy); notes tylko tłumaczą rozbieżność:
   *   levels — poziomy 1–3 mają inny rodzaj / wartość rabatu niż detal; mixed — procent i kwota naraz; approx — kwota przeliczona na %;
   *   nonint — próg nie jest liczbą całkowitą ≥ 2 (pominięty); nodetal — próg bez rabatu detalu (0 %); nounit — brak ceny 1 szt. do przeliczenia kwoty; empty — brak progów.
   * → { packages (rosnąco), mode: 'kwota' | 'procent' (rodzaj rabatu detalu), notes: [kody] }
   */
  function packagesFromGroup(tiers, unitGr) {
    const n = v => Math.round(Number(String(v == null ? '' : v).replace(',', '.')) * 100) || 0;   // grosze / setne %
    const notes = new Set(), packages = [], typs = new Set();
    let mode = '';
    for (const t of (Array.isArray(tiers) ? tiers : []).slice().sort((a, b) => n(a.min) - n(b.min))) {
      const q = n(t && t.min), cells = (t && t.cells) || {};
      if (q === 100 && !n(cells.price && cells.price.val)) continue;   // wiersz „od 1 szt.” trybu Selly hurtu (kwoty poziomów od detalu, sellyHurt) — to nie pakiet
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
        if (!dv || c.typ !== d.typ || (d.typ === 'procent' && Math.abs(v - dv) > 50)) notes.add('levels');   // ±0,5 pkt % — zaokrąglenia cen poziomów, nie inny rabat
      }
      packages.push({ qty: q / 100, discountBp: Math.max(0, Math.min(10000, bp)) });
    }
    if (typs.size > 1) notes.add('mixed');
    if (!packages.length) notes.add('empty');
    return { packages, mode: mode || 'kwota', notes: [...notes] };
  }
  /**
   * Dopasowanie pakietów do progów grupy: rabat z packagesFromGroup to przybliżenie (grupę panel liczył od ZAOKRĄGLONYCH cen kalkulatora, a rabaty
   * pakietów są ze sobą powiązane — zmiana jednego przesuwa ceny poziomów w innych progach). Najpierw „okrągłe” warianty całego zestawu (rabaty
   * zaokrąglone do 1 / 0,5 / 0,25 / 0,1 / 0,05 %), potem poprawki pojedynczych rabatów (±SPAN setnych %, 2 przejścia), dopóki rośnie liczba progów
   * identycznych z grupą (groupPlan / groupTiers w tym samym rodzaju rabatu, tiersEqual). Reguły pakietów (packageIssues) muszą przejść.
   * ctx: { config, vatBp, mapping, month, input, options, skip } (jak recalc() kalkulatora, bez ręcznych zmian cen). → { packages, matched, total }
   */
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
  /** Czytelna nazwa nowej grupy (≤ 60 znaków): „OSA: ” + z planu; w trybie kwotowym z dopiskiem „zł”; tryb Selly hurtu (sellyHurt) — „hurt od detalu”. */
  function groupName(plan, mode) {
    if (!plan || !plan.rows || !plan.rows.length) return '';
    // prefiks „OSA: ” = grupa utworzona przez panel (cykl życia: modules/priceGroups.js target 'auto' — usuwana, gdy nikt jej nie używa)
    const packs = plan.rows.map(r => r.qty).filter(q => q > 1);
    let name = 'OSA: ' + (mode === 'selly' ? (packs.length ? 'Pakiety ' + packs.join('/') + ' — hurt od detalu (zł)' : 'Hurt od detalu (zł)')
      : mode === 'procent' ? plan.name : kwotaName(plan));
    if (name.length > 60) name = name.slice(0, 59) + '…';
    return name;
  }
  /** Nazwa grupy kwotowej z kwotami rabatu detalu (zł na sztuce): „Pakiety 50/100/200 (rabat 0,40/0,80/1,20 zł)” — czytelna na liście grup
   *  i w „Wczytaj gotową grupę…” (dawniej „Pakiety 50/100 (rabat zł) #2…#12” — nazwy różniły się tylko numerem). Te same znaki co dawna nazwa
   *  (sprawdzona w Selly); ≤ 60 znaków (pole nazwy grupy): kwoty bez zbędnych zer, potem skrócona lista kwot („…”), na końcu dawna postać. */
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
  // ─── Tryb Selly hurtu (decyzja właściciela 2026-12-21, wzór: produkt 8928 + grupa rabatowa 14 „Rabaty wg ilości”) ───────────────────────
  // Produkt NIE ma cen poziomów 1–3 (puste), a jego grupa rabatowa „wg ilości” ma RABATY KWOTOWE liczone OD CENY SKLEPOWEJ (detalu): wiersz „od 1 szt.”
  // (detal 0, poziomy 1–3 = detal − cena poziomu) + progi pakietów (każda kolumna = detal 1 szt. − cena za sztukę klienta w progu). Cena hurtowa w sklepie =
  // AKTUALNY detal − kwota, więc idzie za automatyzacjami detalu („jedna macierz dla wszystkich okresów”) — panel nie przełącza hurtu.
  // Okres odniesienia kwot: okres szczytowy (compatTop — ta sama cena, którą produkt trzyma w Selly w trybie Selly, i od której liczą się automatyzacje).
  // Konfiguracja jest „wyrażalna w Selly”, gdy w każdym okresie kalendarza różnica detal − hurt jest ta sama (± COMPAT.TOL_GR) — tak liczy tryb kwotowy
  // rabatów kalkulatora (discountMode 'amount': jedna kwota na pakiet × klienta we wszystkich okresach). Rabaty procentowe dają w każdym okresie inną
  // różnicę → Selly i tak odejmie JEDNĄ kwotę (z okresu odniesienia), więc w innych okresach hurt różni się od kalkulacji (issues 'gap').
  const SELLY_HURT_TEXT = {
    noretail: 'Żaden rodzaj klienta nie ma pola „Cena sklepowa” — tryb Selly odejmuje kwoty hurtu od ceny sklepowej.',
    nolevels: 'Żaden rodzaj klienta nie ma pola ceny poziomu 1–3 — w trybie Selly nie ma czego ustawić dla hurtu.',
    sale: 'WYPRZEDAŻ liczona od kosztu: w jej okresie ceny hurtu z kalkulacji nie są stałą kwotą od detalu — Selly odejmie tę samą kwotę co w okresie odniesienia.',
    negative: 'Cena hurtu w kalkulacji jest wyższa niż detal — rabat ujemny nie istnieje w Selly, w tej komórce zapisze się 0 zł (cena = detal).',
  };
  /**
   * Macierz grupy rabatowej trybu Selly z policzonego cennika. qtys — progi pakietów do zapisu (jak groupPlan; > 1 szt.). Kwoty BRUTTO (od ceny sklepowej).
   * → { ref, refLabel, columns: [{ field, customerId }], rows: [{ qty, cells: [{ field, amountGr, unitGr, devGr }] }], tiers (format groupTiers, kwota, z wierszem 1 szt.),
   *     gaps: [{ month, label, field, qty, diffGr }] (≤ 8, największe), maxDevGr, issues: [{ code, text }], ok (false tylko przy noretail / nolevels), exact (bez różnic > TOL) }
   */
  function sellyHurt(list, config, mapping, qtys) {
    const issues = [], cal = (config.calendar || []).slice(0, 12), top = compatTop(config);
    const months = [...new Set(cal)].filter(m => m !== P.SALE);
    const ref = top || months[0] || P.monthIds(config)[0];
    const retail = config.customers.find(c => mapping.customers[c.id] === 'price');
    const columns = config.customers.filter(c => FIELDS.includes(mapping.customers[c.id])).map(c => ({ field: mapping.customers[c.id], customerId: c.id }))
      .sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field));
    if (retail) for (const f of Object.keys({ ...mapping.clear, ...mapping.kept })) if (!columns.some(c => c.field === f)) columns.push({ field: f, customerId: retail.id });   // poziom wyłączony dla produktu = jak detal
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
  // ─── Zgodność ustawień kalkulatora z „Automatyzacjami zmian cen” Selly (tryb „nakładka”: okresy przełącza samo Selly) ───────────────
  // Selly (sonda priceautoprobe 2026-12-09): rekord automatyzacji ma JEDNĄ zmianę (procent albo kwota) ceny sklepowej dla listy produktów,
  // bez pól poziomów cen 1–3 → hurt (poziomy) ZAWSZE przełącza automat panelu. Limit rekordów na sklep (~20). Po końcu automatyzacji wraca cena
  // sprzed niej → produkt trzyma cenę okresu szczytowego, każdy inny okres = jedna automatyzacja „−X %” wspólna dla wszystkich produktów.
  const COMPAT = Object.freeze({ PREFIX: 'OSA okresy: ', TOL_GR: 3, MAX_PRODUCTS: 150, HURT_NOTE: 'Ceny hurtowe (poziomy 1–3): automatyzacje Selly zmieniają tylko cenę sklepową. W trybie Selly hurtu produkt nie ma cen poziomów, a hurt to grupa rabatowa z kwotami od detalu — idzie sam za ceną sklepową; poza nim hurt przełącza automat panelu.' });
  const COMPAT_NAME_RE = /^OSA okresy: −\d{1,2}(,\d{1,2})?% od \d{1,2}\.\d{2}\.\d{4} do \d{1,2}\.\d{2}\.\d{4}$/;
  /** Czy nazwa automatyzacji w Selly należy do panelu (tryb zgodny z Selly) — jedyne rekordy, które panel tworzy / usuwa. */
  const compatOurs = name => COMPAT_NAME_RE.test(String(name || ''));
  const plDate = ms => { const p = plParts(ms); return p.d + '.' + String(p.m + 1).padStart(2, '0') + '.' + p.y; };
  /** Nazwa automatyzacji okresu: procent obniżki + pierwszy i ostatni dzień (toMs = koniec wyłączny). Te same okresy różnych profili dzielą rekord. */
  const compatName = (pctBp, fromMs, toMs) => COMPAT.PREFIX + '−' + pctText(pctBp) + '% od ' + plDate(fromMs) + ' do ' + plDate(toMs - 1);
  /** Okres szczytowy = najmniejsza obniżka wśród typów użytych w kalendarzu (remis → pierwszy na liście typów); null, gdy kalendarz to sama wyprzedaż. */
  function compatTop(config) {
    const cal = (config && config.calendar) || [];
    const used = ((config && config.months) || []).filter(m => cal.includes(m.id));
    return used.length ? used.reduce((b, m) => (m.discountBp < b.discountBp ? m : b)).id : null;
  }
  /** Obniżka okresu względem ceny szczytowej, w punktach bazowych (szczyt 0 % → po prostu rabat okresu). */
  function compatPct(config, id, top = compatTop(config)) {
    const d = P.monthDiscountBp(config, id), t = P.monthDiscountBp(config, top);
    return t <= 0 ? d : Math.round(10000 - ((10000 - d) * 10000) / (10000 - t));
  }
  /** Cena okresu tak, jak policzy ją Selly: cena szczytowa × (1 − procent), zaokrąglenie do grosza (połówki w górę). */
  const compatPrice = (topGr, pctBp) => Math.floor((2 * topGr * (10000 - pctBp) + 10000) / 20000);
  /**
   * Odcinki kalendarza (kolejne miesiące tego samego typu) od bieżącego do 12 miesięcy naprzód, z prawdziwymi granicami (start nie zależy od dnia wywołania).
   * → { current: { month, fromMs, toMs, pctBp } | null, future: [{ month, fromMs, toMs (wyłączny), pctBp, name }] } — future: tylko okresy tańsze od szczytu
   * zaczynające się po `now` (każdy = jedna automatyzacja Selly). Kalendarz bez zmian przez cały rok → current bez dat, future puste.
   */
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
        // sąsiednie okresy z tą samą obniżką = jedna automatyzacja (mniej rekordów w Selly); łączenie nie zależy od `now` → nazwy stałe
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
  /**
   * Czy tę konfigurację kalkulatora da się wykonać samym Selly (jedna automatyzacja procentowa na okres, wspólna dla wszystkich produktów).
   * ctx (opcjonalny, zna go serwer): { now, enabled (tryb włączony przez administratora), limit, free (wolne rekordy automatyzacji w Selly) }.
   * → { ok, mode: 'selly' | 'automat', reasons: [{ code, text }], top, periods: [{ id, label, pctBp }], need (rekordów na 12 mies. | null), hurt: 'automat', hurtNote }
   */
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
    // hurt w trybie Selly (sellyHurt): dokładny tylko przy rabatach klientów w zł (jedna kwota od detalu we wszystkich okresach) i bez wyprzedaży od kosztu
    const hurtGroup = config && config.discountMode === 'amount' && !cal.includes(P.SALE)
      ? { ok: true, text: 'Hurt: rabaty klientów w zł — ta sama kwota od detalu we wszystkich okresach, więc grupa rabatowa Selly (tryb Selly hurtu) da dokładnie ceny z kalkulacji.' }
      : { ok: false, text: config && config.discountMode === 'amount' ? SELLY_HURT_TEXT.sale
        : 'Hurt: rabaty klientów w % — różnica detal − hurt zmienia się z okresem. W trybie Selly hurtu Selly odejmie jedną kwotę (z okresu szczytowego), więc w tańszych okresach hurt będzie trochę inny niż w kalkulacji. Dokładnie: rabaty w zł (Zaawansowane → tryb kwotowy) albo tryb panelu.' };
    return { ok: !reasons.length, mode: reasons.length ? 'automat' : 'selly', reasons, top, periods, need, hurt: 'automat', hurtNote: COMPAT.HURT_NOTE, hurtGroup };
  }
  /**
   * Czy zatwierdzone ceny produktu (migawka price:save) da się uzyskać procentem od ceny szczytowej — z dokładnością do COMPAT.TOL_GR groszy
   * (Selly liczy procent od ceny brutto, kalkulator zaokrągla netto w górę). Ceny ręczne, limit ceny, stara migawka → false (produkt zostaje przy automacie).
   * → { ok, why: '' | 'stale' | 'data' | 'manual', month?, topGr? }
   */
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
  /**
   * Ustawienia zgodne z Selly: wyprzedaż „od kosztu” zamieniona na zwykły okres „Wyprzedaż” z obniżką procentową od ceny szczytowej — domyślnie tak głęboką
   * jak najtańszy zwykły okres (ceny pozostałych okresów się nie zmieniają; procent można potem zmienić jak każdy rabat okresu).
   * → { config (kopia; ta sama treść, gdy nic do zmiany), changes: [zdanie] }
   */
  function compatConfig(config) {
    const out = P.cloneConfig(config), changes = [];
    if (!out.calendar.includes(P.SALE)) return { config: out, changes };
    const had = out.months.find(isRegularSale);   // jest już zwykły „Wyprzedaż” → ten sam okres (bez drugiej zakładki o tej nazwie)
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

  /**
   * „Domyślne ustawienia cennika” zgodne z Selly (wbudowany profil „Domyślny”, modules/priceHelper.js; „Przywróć domyślne” w ustawieniach): ustawienia fabryczne
   * kalkulatora (P.DEFAULT_CONFIG — port 1:1, bez zmian), w których 1) wyprzedaż od kosztu = zwykły okres „Wyprzedaż” z procentem od szczytu (compatConfig —
   * okresy detalu to same zmiany procentowe, wykonalne „Automatyzacjami zmian cen”), 2) rabaty klientów i pakietów w zł (discountMode 'amount' — kwoty
   * liczone z tych samych procentów w szczycie, w każdym okresie ta sama kwota od detalu → grupa rabatowa trybu Selly hurtu bez ostrzeżeń).
   */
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
