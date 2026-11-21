/**
 * Pure logic and helpers for Life Focus OS.
 */

export interface Goal {
  id: string;
  title: string;
  horizon: '1 year' | '5 years' | '10 years' | 'Custom' | string;
  clarityStatement: string; // What + Where + When + How Much + How
  status: 'Active' | 'Paused' | 'Achieved';
  isPrimary?: boolean;
  createdAt: number;
}

export interface Milestone {
  id: string;
  goalId: string;
  title: string;
  type: 'Controllable Action' | 'Result';
  practical: boolean;
  definition: {
    what: string;
    where: string;
    when: string;
    howMuch: string;
  };
  totalSteps: number; // 1-50
  completedSteps: number;
  status: 'Active' | 'Completed';
}

export interface DeepTask {
  id: string;
  name: string;
  milestoneId: string;
  priority: 1 | 2 | 3;
  etf: number; // minutes
  atf: number; // minutes
  status: 'To Do' | 'In Progress' | 'Done';
}

export interface ShallowTask {
  id: string;
  name: string;
  category: 'Email' | 'Meeting' | 'Admin' | 'Errand' | 'Other';
  filters: string[]; // ['Minimize', 'Delegate', 'Batch', 'Limit', 'Say No']
  status: 'Done' | 'Skipped' | 'Delegated';
}

export interface StreakDayState {
  [dateStr: string]: 'full' | 'half' | 'empty' | 'vacation';
}

export const MAX_GOALS = 5;
export const MAX_ANTI_GOALS = 10;

/**
 * Validates if a new goal can be added
 */
export function canAddGoal(currentCount: number): boolean {
  return currentCount < MAX_GOALS;
}

/**
 * Marks exactly one goal as primary and unmarks all others
 */
export function setPrimaryGoal(goals: Goal[], targetGoalId: string): Goal[] {
  return goals.map((g) => ({
    ...g,
    isPrimary: g.id === targetGoalId,
  }));
}

/**
 * Returns the primary goal (or falls back to the first goal if none is explicitly marked)
 */
export function getPrimaryGoal(goals: Goal[]): Goal | null {
  if (!goals || goals.length === 0) return null;
  return goals.find((g) => g.isPrimary) || goals[0];
}

/**
 * Swaps / reorders goals from fromIndex to toIndex
 */
export function reorderGoals(goals: Goal[], fromIndex: number, toIndex: number): Goal[] {
  if (fromIndex < 0 || fromIndex >= goals.length || toIndex < 0 || toIndex >= goals.length) {
    return goals;
  }
  const result = [...goals];
  const [removed] = result.splice(fromIndex, 1);
  result.splice(toIndex, 0, removed);
  return result;
}

/**
 * Validates if an anti-goal can be added
 */
export function canAddAntiGoal(currentCount: number): boolean {
  return currentCount < MAX_ANTI_GOALS;
}

/**
 * Splits total minutes into { hours, minutes }
 */
export function minutesToHoursAndMins(totalMinutes: number): { hours: number; minutes: number } {
  const safe = Math.max(0, Number(totalMinutes) || 0);
  return {
    hours: Math.floor(safe / 60),
    minutes: Math.round(safe % 60),
  };
}

/**
 * Combines hours and minutes into total minutes
 */
export function hoursAndMinsToMinutes(hours: number, minutes: number): number {
  const h = Math.max(0, Number(hours) || 0);
  const m = Math.max(0, Number(minutes) || 0);
  return Math.round(h * 60 + m);
}

/**
 * Formats minutes into human-readable string (e.g. '2 hrs 30 mins', '1 hr', '45 mins')
 */
export function formatHoursAndMins(totalMinutes: number): string {
  const { hours, minutes } = minutesToHoursAndMins(totalMinutes);
  if (hours === 0) return `${minutes} min${minutes === 1 ? '' : 's'}`;
  if (minutes === 0) return `${hours} hr${hours === 1 ? '' : 's'}`;
  return `${hours} hr${hours === 1 ? '' : 's'} ${minutes} min${minutes === 1 ? '' : 's'}`;
}

/**
 * Computes deep task stats: total estimated minutes, actual minutes, and completion counts
 */
export function calculateDeepTaskStats(tasks: DeepTask[]): {
  totalEtf: number;
  totalAtf: number;
  completedCount: number;
  totalCount: number;
} {
  return tasks.reduce(
    (acc, task) => {
      acc.totalCount += 1;
      acc.totalEtf += Number(task.etf) || 0;
      acc.totalAtf += Number(task.atf) || 0;
      if (task.status === 'Done') acc.completedCount += 1;
      return acc;
    },
    { totalEtf: 0, totalAtf: 0, completedCount: 0, totalCount: 0 }
  );
}

/**
 * Calculates monthly streak stats given streak data and target year & month (1-indexed month)
 */
export function calculateMonthStreakStats(
  streakData: StreakDayState,
  year: number,
  month: number
): {
  fullCount: number;
  halfCount: number;
  emptyCount: number;
  vacationCount: number;
  totalDaysInMonth: number;
  completionRate: number;
} {
  const daysInMonth = new Date(year, month, 0).getDate();
  let fullCount = 0;
  let halfCount = 0;
  let vacationCount = 0;
  let emptyCount = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const state = streakData[dayStr];
    if (state === 'full') {
      fullCount++;
    } else if (state === 'half') {
      halfCount++;
    } else if (state === 'vacation') {
      vacationCount++;
    } else {
      emptyCount++;
    }
  }

  // Work days excluding vacation
  const workDays = daysInMonth - vacationCount;
  const effectiveProductive = fullCount + halfCount * 0.5;
  const completionRate = workDays > 0 ? Math.round((effectiveProductive / workDays) * 100) : 0;

  return {
    fullCount,
    halfCount,
    emptyCount,
    vacationCount,
    totalDaysInMonth: daysInMonth,
    completionRate,
  };
}

export interface NotToDoItem {
  id: string;
  behavior: string;
  category: 'Digital & Attention' | 'Work & Habits' | 'Energy & Health' | 'Mindset & Ego' | 'Relationships' | string;
  replacement: string;
  active: boolean;
}

/**
 * Validates import JSON object to ensure it has valid Life Focus OS structure
 */
export function validateImportData(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  const validKeys = [
    'lifefocusOS_sheet1',
    'lifefocusOS_sheet2',
    'lifefocusOS_sheet3',
    'lifefocusOS_sheet4_week',
    'lifefocusOS_sheet5_sessions',
    'lifefocusOS_sheet6_streak',
    'lifefocusOS_sheet7_antigoals',
    'lifefocusOS_sheet8_sacrifices',
    'lifefocusOS_sheet9_not_to_do',
  ];
  return validKeys.some((k) => k in obj);
}
