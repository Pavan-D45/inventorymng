/**
 * The shop is in India: "a day" means an Indian (IST, UTC+05:30) calendar day,
 * whatever the server's own clock or time zone says (docs/stage-01 Q1).
 * India has no daylight saving, so a fixed offset is exact.
 */
const IST = '+05:30';

/** First instant of the Indian calendar day "YYYY-MM-DD". */
export const istDayStart = (date: string) => new Date(`${date}T00:00:00.000${IST}`);

/** Last instant of the Indian calendar day "YYYY-MM-DD". */
export const istDayEnd = (date: string) => new Date(`${date}T23:59:59.999${IST}`);

/** Today's date in India, "YYYY-MM-DD". */
export const todayInIndia = (now: Date = new Date()) =>
  new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
