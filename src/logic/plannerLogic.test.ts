import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAddGoal,
  canAddAntiGoal,
  setPrimaryGoal,
  getPrimaryGoal,
  reorderGoals,
  calculateDeepTaskStats,
  calculateMonthStreakStats,
  validateImportData,
  minutesToHoursAndMins,
  hoursAndMinsToMinutes,
  formatHoursAndMins,
  MAX_GOALS,
  MAX_ANTI_GOALS,
  DeepTask,
  Goal,
} from './plannerLogic';

test('goal limit enforcement (max 5)', () => {
  assert.equal(canAddGoal(0), true);
  assert.equal(canAddGoal(4), true);
  assert.equal(canAddGoal(5), false);
  assert.equal(canAddGoal(6), false);
  assert.equal(MAX_GOALS, 5);
});

test('primary goal selection marks exactly one goal as primary', () => {
  const goals: Goal[] = [
    {
      id: 'g1',
      title: 'Goal 1',
      horizon: '5 years',
      clarityStatement: 'Statement 1',
      status: 'Active',
      isPrimary: true,
      createdAt: 1000,
    },
    {
      id: 'g2',
      title: 'Goal 2',
      horizon: '1 year',
      clarityStatement: 'Statement 2',
      status: 'Active',
      isPrimary: false,
      createdAt: 2000,
    },
  ];

  assert.equal(getPrimaryGoal(goals)?.id, 'g1');

  const updated = setPrimaryGoal(goals, 'g2');
  assert.equal(updated.find((g) => g.id === 'g1')?.isPrimary, false);
  assert.equal(updated.find((g) => g.id === 'g2')?.isPrimary, true);
  assert.equal(getPrimaryGoal(updated)?.id, 'g2');
});

test('reorderGoals correctly swaps and reorders goal cards', () => {
  const goals: Goal[] = [
    { id: 'g1', title: 'Goal 1', horizon: '5 years', clarityStatement: '', status: 'Active', createdAt: 1 },
    { id: 'g2', title: 'Goal 2', horizon: '1 year', clarityStatement: '', status: 'Active', createdAt: 2 },
    { id: 'g3', title: 'Goal 3', horizon: '10 years', clarityStatement: '', status: 'Active', createdAt: 3 },
  ];

  const swapped = reorderGoals(goals, 0, 1);
  assert.equal(swapped[0].id, 'g2');
  assert.equal(swapped[1].id, 'g1');
  assert.equal(swapped[2].id, 'g3');

  const movedToEnd = reorderGoals(goals, 0, 2);
  assert.equal(movedToEnd[0].id, 'g2');
  assert.equal(movedToEnd[1].id, 'g3');
  assert.equal(movedToEnd[2].id, 'g1');
});

test('anti-goal limit enforcement (max 10)', () => {
  assert.equal(canAddAntiGoal(0), true);
  assert.equal(canAddAntiGoal(9), true);
  assert.equal(canAddAntiGoal(10), false);
  assert.equal(MAX_ANTI_GOALS, 10);
});

test('calculateDeepTaskStats correctly sums ETF and ATF', () => {
  const tasks: DeepTask[] = [
    {
      id: '1',
      name: 'Task 1',
      milestoneId: 'm1',
      priority: 3,
      etf: 90,
      atf: 110,
      status: 'Done',
    },
    {
      id: '2',
      name: 'Task 2',
      milestoneId: 'm1',
      priority: 2,
      etf: 45,
      atf: 40,
      status: 'In Progress',
    },
    {
      id: '3',
      name: 'Task 3',
      milestoneId: 'm2',
      priority: 1,
      etf: 30,
      atf: 0,
      status: 'To Do',
    },
  ];

  const stats = calculateDeepTaskStats(tasks);
  assert.equal(stats.totalEtf, 165);
  assert.equal(stats.totalAtf, 150);
  assert.equal(stats.completedCount, 1);
  assert.equal(stats.totalCount, 3);
});

test('calculateMonthStreakStats computes full, half, vacation, and completion rate', () => {
  const streak = {
    '2026-02-01': 'full' as const,
    '2026-02-02': 'full' as const,
    '2026-02-03': 'half' as const,
    '2026-02-04': 'vacation' as const,
  };

  const stats = calculateMonthStreakStats(streak, 2026, 2);
  assert.equal(stats.totalDaysInMonth, 28);
  assert.equal(stats.fullCount, 2);
  assert.equal(stats.halfCount, 1);
  assert.equal(stats.vacationCount, 1);
  assert.equal(stats.emptyCount, 24);
  assert.equal(stats.completionRate, 9);
});

test('validateImportData validates proper Life Focus OS backup structures', () => {
  assert.equal(validateImportData(null), false);
  assert.equal(validateImportData('invalid'), false);
  assert.equal(validateImportData({}), false);
  assert.equal(validateImportData({ randomKey: 123 }), false);
  assert.equal(validateImportData({ lifefocusOS_sheet1: [] }), true);
  assert.equal(validateImportData({ lifefocusOS_sheet2: [] }), true);
  assert.equal(validateImportData({ lifefocusOS_sheet9_not_to_do: [] }), true);
});

test('minutesToHoursAndMins and hoursAndMinsToMinutes convert correctly', () => {
  assert.deepEqual(minutesToHoursAndMins(150), { hours: 2, minutes: 30 });
  assert.deepEqual(minutesToHoursAndMins(60), { hours: 1, minutes: 0 });
  assert.deepEqual(minutesToHoursAndMins(45), { hours: 0, minutes: 45 });
  assert.deepEqual(minutesToHoursAndMins(0), { hours: 0, minutes: 0 });

  assert.equal(hoursAndMinsToMinutes(2, 30), 150);
  assert.equal(hoursAndMinsToMinutes(1, 0), 60);
  assert.equal(hoursAndMinsToMinutes(0, 45), 45);
});

test('formatHoursAndMins formats hours and minutes readably', () => {
  assert.equal(formatHoursAndMins(150), '2 hrs 30 mins');
  assert.equal(formatHoursAndMins(60), '1 hr');
  assert.equal(formatHoursAndMins(120), '2 hrs');
  assert.equal(formatHoursAndMins(45), '45 mins');
  assert.equal(formatHoursAndMins(1), '1 min');
  assert.equal(formatHoursAndMins(0), '0 mins');
});
