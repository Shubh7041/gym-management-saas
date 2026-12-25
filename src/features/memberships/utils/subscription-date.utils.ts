export function calculateSubscriptionEndDate(
  startDate: string,
  durationDays: number,
): string {
  return addCalendarDays(startDate, durationDays - 1);
}

export function calculateRenewalStartDate(
  previousEndDate: string,
): string {
  const nextDay = addCalendarDays(previousEndDate, 1);
  const today = getTodayDateString();
  return nextDay < today ? today : nextDay;
}

export function getTodayDateString(): string {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addCalendarDays(dateString: string, days: number): string {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
