/**
 * How values are shown, in one place: rupees with Indian digit grouping, dates
 * as DD-MM-YYYY, times in Indian time whatever the computer is set to.
 *
 * Money arrives as text ("14999.00") and is added up in whole paise (bigint),
 * never as a decimal number, where 0.1 + 0.2 is not 0.3.
 */
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const whole = new Intl.NumberFormat('en-IN');

export function toPaise(money: string): bigint {
  const [r = '0', p = ''] = money.split('.');
  return BigInt(r) * 100n + BigInt(p.padEnd(2, '0').slice(0, 2));
}

export function fromPaise(paise: bigint): string {
  return `${paise / 100n}.${String(paise % 100n).padStart(2, '0')}`;
}

export const formatMoney = (money: string) => rupees.format(money as `${number}`);
export const formatNumber = (n: number) => whole.format(n);

/** "2026-12-23" -> "23-12-2026" */
export const formatDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('-');

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
export const formatDateTime = (iso: string) => clock.format(new Date(iso)).replaceAll('/', '-');

/** Today's date in India, "YYYY-MM-DD" (the form date inputs use). */
export const todayInIndia = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${formatNumber(n)} ${n === 1 ? one : many}`;

/** Text typed in a quantity box -> a whole number, or null if it is not one. */
export function parseQuantity(text: string): number | null {
  return /^\d{1,7}$/.test(text.trim()) ? Number(text) : null;
}
