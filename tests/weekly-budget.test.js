import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyCategoryStats, categoryStats, monthTotals } from '../src/utils/calc.js';
import { reducer, emptyState } from '../src/services/reducer.js';
import { sumMoney } from '../src/utils/money.js';

const key = '2026-12';
function fresh() {
  return reducer(emptyState(), { type: 'START_MONTH', month: key, mode: 'sample' });
}
function weeks(s, monthKey = key) {
  const m = s.months[monthKey];
  return weeklyCategoryStats(m, monthKey, m.categories.find(c => c.id === 'tea-snacks'));
}
function add(s, id, day, amount, categoryId = 'tea-snacks', monthKey = key) {
  return reducer(s, { type: 'ADD_EXPENSE', month: monthKey, expense: {
    id, name: id, date: `${monthKey}-${String(day).padStart(2, '0')}`, amount, categoryId,
  } });
}

test('Tea & Snacks splits ₹600 into four independent ₹150 allocations without increasing monthly totals', () => {
  const s = fresh();
  assert.deepEqual(weeks(s).map(w => w.budget), [150, 150, 150, 150]);
  assert.deepEqual(weeks(s).map(w => w.remaining), [150, 150, 150, 150]);
  assert.equal(monthTotals(s.months[key]).allocated, 2000);
});

test('week boundaries cover all days, other categories are ignored and overspending stays in its week', () => {
  let s = fresh();
  for (const [i, day] of [1, 7, 8, 14, 15, 21, 22, 28, 29, 30, 31].entries()) {
    s = add(s, `expense-${i}`, day, day === 8 ? 160 : 10);
  }
  s = add(s, 'bus', 1, 100, 'travel');
  const w = weeks(s);
  assert.deepEqual(w.map(x => [x.startDay, x.endDay]), [[1, 7], [8, 14], [15, 21], [22, 31]]);
  assert.deepEqual(w.map(x => x.spent), [20, 170, 20, 50]);
  assert.deepEqual(w.map(x => x.remaining), [130, -20, 130, 100]);
  assert.equal(w[1].status, 'exceeded');
  assert.equal(sumMoney(w.map(x => x.spent)), categoryStats(s.months[key]).find(c => c.id === 'tea-snacks').spent);
});

test('add, edit date/amount/category, delete and undo recalculate weeks', () => {
  let s = add(fresh(), 'tea', 2, 15);
  assert.equal(weeks(s)[0].remaining, 135);
  s = reducer(s, { type: 'UPDATE_EXPENSE', month: key, id: 'tea', changes: { date: `${key}-09`, amount: 30 } });
  assert.deepEqual(weeks(s).map(w => w.spent), [0, 30, 0, 0]);
  s = reducer(s, { type: 'UPDATE_EXPENSE', month: key, id: 'tea', changes: { categoryId: 'travel' } });
  assert.equal(weeks(s)[1].spent, 0);
  s = reducer(s, { type: 'UPDATE_EXPENSE', month: key, id: 'tea', changes: { categoryId: 'tea-snacks' } });
  const expense = s.months[key].expenses[0];
  s = reducer(s, { type: 'DELETE_EXPENSE', month: key, id: 'tea' });
  assert.equal(weeks(s)[1].spent, 0);
  s = reducer(s, { type: 'ADD_EXPENSE', month: key, expense });
  assert.equal(weeks(s)[1].spent, 30);
});

test('budget changes split exact paise; zero budget can still be exceeded', () => {
  let s = fresh();
  s = reducer(s, { type: 'UPDATE_CATEGORY', month: key, id: 'tea-snacks', changes: { budget: 600.03 } });
  assert.deepEqual(weeks(s).map(w => w.budget), [150.01, 150.01, 150.01, 150]);
  assert.equal(sumMoney(weeks(s).map(w => w.budget)), 600.03);
  s = reducer(s, { type: 'UPDATE_CATEGORY', month: key, id: 'tea-snacks', changes: { budget: 0 } });
  s = add(s, 'tea', 1, 15);
  assert.equal(weeks(s)[0].status, 'exceeded');
  assert.equal(weeks(s)[0].remaining, -15);
});

test('copied months start fresh; February including leap day is fully covered', () => {
  let s = add(fresh(), 'tea', 1, 15);
  s = reducer(s, { type: 'START_MONTH', month: '2027-02', mode: 'copy', from: key });
  assert.deepEqual(weeks(s, '2027-02').map(w => w.spent), [0, 0, 0, 0]);
  assert.equal(weeks(s, '2027-02')[3].endDay, 28);
  assert.equal(weeks(s)[0].spent, 15);
  s = reducer(s, { type: 'START_MONTH', month: '2028-02', mode: 'copy', from: key });
  s = add(s, 'leap-day', 29, 25, 'tea-snacks', '2028-02');
  assert.equal(weeks(s, '2028-02')[3].endDay, 29);
  assert.equal(weeks(s, '2028-02')[3].spent, 25);
});
