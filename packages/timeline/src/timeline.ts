/**
 * Timeline: the ticks of a chart's x-axis, with weekends, holidays and non-work hours knocked
 * out, and a timezone applied only at the end.
 *
 * A boundary is a string whose form says its granularity:
 *
 * | granularity   | example                     |
 * |---------------|-----------------------------|
 * | `year`        | `'2011'`                    |
 * | `quarter`     | `'2011Q3'`                  |
 * | `month`       | `'2011-01'`                 |
 * | `week`        | `'2011W03'` (ISO week)      |
 * | `week_day`    | `'2011W03-3'` (3 = Wed)     |
 * | `day`         | `'2011-01-03'`              |
 * | `hour`        | `'2011-01-03T08'`           |
 * | `minute`      | `'2011-01-03T08:15'`        |
 * | `second`      | `'2011-01-03T08:15:30'`     |
 * | `millisecond` | `'2011-01-03T08:15:30.250'` |
 *
 * A Timeline includes `startOn` and excludes `endBefore`, so one Timeline's `endBefore` is the
 * next one's `startOn` with no gap and no overlap.
 *
 * Boundaries carry no timezone. Christmas is a holiday in every timezone, and a sprint starts on
 * July 10th wherever you are. A timezone is given when the ticks are turned into instants
 * (`instants(tz)`), or when an instant is compared against the boundaries (`contains`,
 * `ticksThatIntersect`): the boundaries are shifted to the timezone, never the data.
 *
 * Inside, every tick is a `Temporal.PlainDateTime` at the start of its period, stepped by its
 * granularity's duration. This is the Temporal port of tzTime's `Timeline`; tzTime's `Time`
 * class has no counterpart here.
 */

export type Granularity =
  | 'year'
  | 'quarter'
  | 'month'
  | 'week'
  | 'week_day'
  | 'day'
  | 'hour'
  | 'minute'
  | 'second'
  | 'millisecond';

export type DayName =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

/** A holiday. Leave `year` off for one that falls on the same day every year. */
export interface Holiday {
  year?: number;
  month: number;
  day: number;
}

export interface TimeOfDay {
  hour: number;
  minute?: number;
}

export interface TimelineConfig {
  /**
   * The first tick, unless it is knocked out, in which case the first tick is the next one that
   * is not. Give two of `startOn`, `endBefore` and `limit`.
   */
  startOn?: string;
  /** The Timeline stops before this. */
  endBefore?: string;
  /** With `startOn`, the first `limit` ticks. With `endBefore`, the last `limit` ticks. */
  limit?: number;
  /**
   * The ticks' granularity. Defaults to the granularity of `startOn`, else of `endBefore`. It may
   * be finer or coarser than theirs: `{ startOn: '2012-01', endBefore: '2012-02',
   * granularity: 'day' }` is the days of January.
   */
  granularity?: Granularity;
  /** Take every `step`-th tick that is not knocked out. Default 1. */
  step?: number;
  /** Default Monday to Friday. Also accepted as one comma-separated string. */
  workDays?: DayName[] | string;
  /** Holiday objects and `'2011-01-04'` day strings, mixed freely. */
  holidays?: (Holiday | string)[];
  /**
   * Work hours, which apply when the granularity is `hour` or finer. `workDayEndBefore` is
   * exclusive: a shop that closes at 5pm has `{ hour: 17 }`. When the start is later than the
   * end, the shift spans midnight.
   */
  workDayStartOn?: TimeOfDay;
  workDayEndBefore?: TimeOfDay;
}

const DAY_NAMES: DayName[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

// Coarsest first; a granularity at or past 'week_day' can be knocked out.
const ORDER: Granularity[] = [
  'year',
  'quarter',
  'month',
  'week',
  'week_day',
  'day',
  'hour',
  'minute',
  'second',
  'millisecond',
];

const STEP: Record<Granularity, Temporal.DurationLike> = {
  year: { years: 1 },
  quarter: { months: 3 },
  month: { months: 1 },
  week: { weeks: 1 },
  week_day: { days: 1 },
  day: { days: 1 },
  hour: { hours: 1 },
  minute: { minutes: 1 },
  second: { seconds: 1 },
  millisecond: { milliseconds: 1 },
};

const FORMS: [Granularity, RegExp][] = [
  ['year', /^(\d{4})$/],
  ['quarter', /^(\d{4})Q([1-4])$/],
  ['month', /^(\d{4})-(\d{2})$/],
  ['week', /^(\d{4})W(\d{2})$/],
  ['week_day', /^(\d{4})W(\d{2})-([1-7])$/],
  ['day', /^(\d{4})-(\d{2})-(\d{2})$/],
  ['hour', /^(\d{4})-(\d{2})-(\d{2})T(\d{2})$/],
  ['minute', /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/],
  ['second', /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/],
  ['millisecond', /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})$/],
];

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** The Monday that starts an ISO week. January 4th is always in week 1. */
function mondayOfIsoWeek(year: number, week: number): Temporal.PlainDate {
  const jan4 = Temporal.PlainDate.from({ year, month: 1, day: 4 });
  return jan4.subtract({ days: jan4.dayOfWeek - 1 }).add({ weeks: week - 1 });
}

/** `'2011W03'` for the ISO week holding `at`. A week belongs to the year its Thursday is in. */
function isoWeek(at: Temporal.PlainDateTime): string {
  const thursday = at.add({ days: 4 - at.dayOfWeek });
  return `${pad(thursday.year, 4)}W${pad(Math.floor((thursday.dayOfYear - 1) / 7) + 1)}`;
}

/** Parse a boundary string into its granularity and the start of its period. */
export function parseTick(text: string): { granularity: Granularity; at: Temporal.PlainDateTime } {
  for (const [granularity, form] of FORMS) {
    const match = form.exec(text);
    if (!match) continue;
    const n = match.slice(1).map(Number);
    let date: Temporal.PlainDate;
    if (granularity === 'quarter') {
      date = Temporal.PlainDate.from({ year: n[0], month: (n[1] - 1) * 3 + 1, day: 1 });
    } else if (granularity === 'week' || granularity === 'week_day') {
      date = mondayOfIsoWeek(n[0], n[1]).add({ days: (n[2] ?? 1) - 1 });
    } else {
      date = Temporal.PlainDate.from(
        { year: n[0], month: n[1] ?? 1, day: n[2] ?? 1 },
        { overflow: 'reject' },
      );
    }
    const at = date.toPlainDateTime({
      hour: n[3] ?? 0,
      minute: n[4] ?? 0,
      second: n[5] ?? 0,
      millisecond: n[6] ?? 0,
    });
    return { granularity, at };
  }
  throw new Error(`Cannot tell the granularity of '${text}'.`);
}

/** The start of the period of `granularity` that holds `at`. */
function floor(at: Temporal.PlainDateTime, granularity: Granularity): Temporal.PlainDateTime {
  const midnight = at.with({ hour: 0, minute: 0, second: 0, millisecond: 0, microsecond: 0, nanosecond: 0 });
  switch (granularity) {
    case 'year':
      return midnight.with({ month: 1, day: 1 });
    case 'quarter':
      return midnight.with({ month: Math.floor((at.month - 1) / 3) * 3 + 1, day: 1 });
    case 'month':
      return midnight.with({ day: 1 });
    case 'week':
      return midnight.subtract({ days: at.dayOfWeek - 1 });
    case 'week_day':
    case 'day':
      return midnight;
    case 'hour':
      return at.round({ smallestUnit: 'hour', roundingMode: 'floor' });
    case 'minute':
      return at.round({ smallestUnit: 'minute', roundingMode: 'floor' });
    case 'second':
      return at.round({ smallestUnit: 'second', roundingMode: 'floor' });
    case 'millisecond':
      return at.round({ smallestUnit: 'millisecond', roundingMode: 'floor' });
  }
}

/** Write the start of a period as a boundary string of `granularity`. */
export function formatTick(at: Temporal.PlainDateTime, granularity: Granularity): string {
  const day = `${pad(at.year, 4)}-${pad(at.month)}-${pad(at.day)}`;
  switch (granularity) {
    case 'year':
      return pad(at.year, 4);
    case 'quarter':
      return `${pad(at.year, 4)}Q${Math.floor((at.month - 1) / 3) + 1}`;
    case 'month':
      return `${pad(at.year, 4)}-${pad(at.month)}`;
    case 'week':
      return isoWeek(at);
    case 'week_day':
      return `${isoWeek(at)}-${at.dayOfWeek}`;
    case 'day':
      return day;
    case 'hour':
      return `${day}T${pad(at.hour)}`;
    case 'minute':
      return `${day}T${pad(at.hour)}:${pad(at.minute)}`;
    case 'second':
      return `${day}T${pad(at.hour)}:${pad(at.minute)}:${pad(at.second)}`;
    case 'millisecond':
      return `${day}T${pad(at.hour)}:${pad(at.minute)}:${pad(at.second)}.${pad(at.millisecond, 3)}`;
  }
}

/** The instant a plain date-time begins in a timezone, as an ISO 8601 UTC string. */
function instantOf(at: Temporal.PlainDateTime, tz: string): string {
  return at.toZonedDateTime(tz).toInstant().toString({ fractionalSecondDigits: 3 });
}

const before = (a: Temporal.PlainDateTime, b: Temporal.PlainDateTime) =>
  Temporal.PlainDateTime.compare(a, b) < 0;

/** One tick of a Timeline as a span of real time. Both instants are ISO 8601 UTC strings. */
export interface Period {
  label: string;
  startOn: string;
  endBefore: string;
}

export class Timeline {
  readonly granularity: Granularity;
  /** Absent when the Timeline was given `endBefore` and `limit`. */
  readonly startOn?: string;
  /** Absent when the Timeline was given `startOn` and `limit`. */
  readonly endBefore?: string;
  readonly limit?: number;
  readonly step: number;
  readonly workDays: DayName[];
  readonly holidays: Holiday[];
  readonly workDayStartOn?: TimeOfDay;
  readonly workDayEndBefore?: TimeOfDay;

  readonly #start?: Temporal.PlainDateTime;
  readonly #end?: Temporal.PlainDateTime;
  readonly #workFrom: number;
  readonly #workUntil: number;
  #ticks?: Temporal.PlainDateTime[];
  #tickEnds?: Temporal.PlainDateTime[];

  constructor(config: TimelineConfig) {
    const start = config.startOn === undefined ? undefined : parseTick(config.startOn);
    const end = config.endBefore === undefined ? undefined : parseTick(config.endBefore);
    const granularity = config.granularity ?? start?.granularity ?? end?.granularity;
    if (!granularity) throw new Error('Cannot determine granularity for Timeline.');
    this.granularity = granularity;
    this.#start = start && floor(start.at, granularity);
    this.#end = end && floor(end.at, granularity);
    this.startOn = this.#start && formatTick(this.#start, granularity);
    this.endBefore = this.#end && formatTick(this.#end, granularity);
    this.limit = config.limit;

    const backward =
      (this.#start && this.#end && before(this.#end, this.#start)) ||
      (!this.#start && this.#end && config.limit !== undefined);
    this.step = config.step ?? (backward ? -1 : 1);
    if (!Number.isInteger(this.step) || this.step === 0) {
      throw new Error('step must be a whole number other than zero.');
    }
    const enough =
      (this.#start && this.#end) ||
      (this.#start && config.limit !== undefined && this.step > 0) ||
      (this.#end && config.limit !== undefined && this.step < 0);
    if (!enough) {
      throw new Error(
        'Must provide two out of "startOn", "endBefore", or "limit" and the sign of step must match.',
      );
    }

    const workDays =
      typeof config.workDays === 'string'
        ? config.workDays.split(',').map((s) => s.trim())
        : (config.workDays ?? DAY_NAMES.slice(0, 5));
    for (const name of workDays) {
      if (!DAY_NAMES.includes(name as DayName)) throw new Error(`'${name}' is not a day of the week.`);
    }
    this.workDays = workDays as DayName[];

    this.holidays = (config.holidays ?? []).map((holiday) => {
      if (typeof holiday !== 'string') return holiday;
      const { granularity: g, at } = parseTick(holiday);
      if (g !== 'day') throw new Error(`A holiday string names a day, as in '2011-01-04'. Got '${holiday}'.`);
      return { year: at.year, month: at.month, day: at.day };
    });

    this.workDayStartOn = config.workDayStartOn;
    this.workDayEndBefore = config.workDayEndBefore;
    const from = config.workDayStartOn;
    const until = config.workDayEndBefore;
    this.#workFrom = Math.max(0, from ? from.hour * 60 + (from.minute ?? 0) : 0);
    this.#workUntil = Math.min(24 * 60, until ? until.hour * 60 + (until.minute ?? 0) : 24 * 60);
  }

  /** True when a tick falls on a non-work day, a holiday, or outside work hours. */
  #knockedOut(at: Temporal.PlainDateTime): boolean {
    const rank = ORDER.indexOf(this.granularity);
    if (rank < ORDER.indexOf('week_day')) return false;
    if (!this.workDays.includes(DAY_NAMES[at.dayOfWeek - 1])) return true;
    for (const h of this.holidays) {
      if (h.month === at.month && h.day === at.day && (h.year === undefined || h.year === at.year)) {
        return true;
      }
    }
    if (rank >= ORDER.indexOf('hour')) {
      const minutes = at.hour * 60 + at.minute;
      if (this.#workFrom <= this.#workUntil) {
        if (minutes < this.#workFrom || minutes >= this.#workUntil) return true;
      } else if (minutes < this.#workFrom && minutes >= this.#workUntil) {
        return true; // a shift that spans midnight
      }
    }
    return false;
  }

  /** Walk the ticks once, in chronological order, with the moment each tick's period ends. */
  #walk(): void {
    if (this.#ticks) return;
    const forward = this.step > 0;
    const unit = STEP[this.granularity];
    const limit = this.limit ?? Infinity;
    const lo = this.#start && this.#end && before(this.#end, this.#start) ? this.#end : this.#start;
    const hi = lo === this.#start ? this.#end : this.#start;
    const inside = (at: Temporal.PlainDateTime) =>
      (!lo || !before(at, lo)) && (!hi || before(at, hi));
    const move = (at: Temporal.PlainDateTime) => (forward ? at.add(unit) : at.subtract(unit));
    const toValid = (at: Temporal.PlainDateTime) => {
      while (inside(at) && this.#knockedOut(at)) at = move(at);
      return at;
    };

    const ticks: Temporal.PlainDateTime[] = [];
    const others: Temporal.PlainDateTime[] = []; // where the walk stood after each tick
    let current = toValid(forward ? lo! : hi!.subtract(unit));
    while (inside(current) && ticks.length < limit) {
      ticks.push(current);
      for (let i = 0; i < Math.abs(this.step); i++) current = toValid(move(current));
      others.push(current);
    }

    if (forward) {
      this.#ticks = ticks;
      this.#tickEnds = others;
    } else {
      // Walking backward, a tick's period ends where the tick walked before it began.
      ticks.reverse();
      this.#ticks = ticks;
      this.#tickEnds = ticks.map((_, i) => ticks[i + 1] ?? hi!);
    }
  }

  /** The ticks as boundary strings of this Timeline's granularity, in chronological order. */
  ticks(): string[] {
    this.#walk();
    return this.#ticks!.map((at) => formatTick(at, this.granularity));
  }

  /**
   * The instant each tick begins in `tz`, as ISO 8601 UTC strings, in chronological order.
   * These compare as strings against stored timestamps.
   */
  instants(tz: string): string[] {
    this.#walk();
    return this.#ticks!.map((at) => instantOf(at, tz));
  }

  /**
   * Each tick as a period: its label, and the instants in `tz` at which it starts and ends.
   * A chart of what was true once each period was over reads its data at `endBefore` and puts
   * `label` on the axis. A period followed by knocked-out time runs through it, so a Friday's
   * period ends when Monday starts.
   */
  periods(tz: string): Period[] {
    this.#walk();
    return this.#ticks!.map((at, i) => ({
      label: formatTick(at, this.granularity),
      startOn: instantOf(at, tz),
      endBefore: instantOf(this.#tickEnds![i], tz),
    }));
  }

  /**
   * One Timeline per tick, running from that tick to the next. A tick that is followed by
   * knocked-out time covers it: with Tuesday a holiday, Monday's Timeline ends on Wednesday.
   * `childGranularity` is the granularity of the Timelines returned, by default this one's.
   */
  timelines(childGranularity: Granularity = this.granularity): Timeline[] {
    this.#walk();
    return this.#ticks!.map(
      (at, i) =>
        new Timeline({
          startOn: formatTick(floor(at, childGranularity), childGranularity),
          endBefore: formatTick(floor(this.#tickEnds![i], childGranularity), childGranularity),
          workDays: this.workDays,
          holidays: this.holidays,
          workDayStartOn: this.workDayStartOn,
          workDayEndBefore: this.workDayEndBefore,
        }),
    );
  }

  #bounds(method: string): [Temporal.PlainDateTime, Temporal.PlainDateTime] {
    if (!this.#start || !this.#end) {
      throw new Error(`Cannot call \`${method}()\` on Timelines specified with \`limit\`.`);
    }
    return before(this.#end, this.#start) ? [this.#end, this.#start] : [this.#start, this.#end];
  }

  /**
   * Whether a moment falls inside this Timeline's boundaries, knock-outs aside.
   *
   * Without `tz`, `moment` is a boundary string in the boundaries' own terms:
   * `contains('2011-01-06T23')`. With `tz`, `moment` is an instant such as
   * `'2011-01-07T03:00:00.000Z'`, and the boundaries are shifted to `tz` to meet it.
   */
  contains(moment: string, tz?: string): boolean {
    const [lo, hi] = this.#bounds('contains');
    if (tz === undefined) {
      const { at } = parseTick(moment);
      return !before(at, lo) && before(at, hi);
    }
    const instant = Temporal.Instant.from(moment);
    return (
      Temporal.Instant.compare(instant, lo.toZonedDateTime(tz).toInstant()) >= 0 &&
      Temporal.Instant.compare(instant, hi.toZonedDateTime(tz).toInstant()) < 0
    );
  }

  /**
   * The ticks that begin inside a period, which is how a record with a start and an end is
   * tagged with the ticks it covers.
   *
   * Without `tz`, the period is given as boundary strings and the ticks come back as boundary
   * strings. With `tz`, the period is given as ISO 8601 UTC instants and the ticks come back as
   * instants.
   */
  ticksThatIntersect(startOn: string, endBefore: string, tz?: string): string[] {
    this.#bounds('ticksThatIntersect');
    if (tz !== undefined) {
      const form = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
      if (!form.test(startOn) || !form.test(endBefore)) {
        throw new Error('With a timezone, startOn and endBefore must be in the form ####-##-##T##:##:##.###Z');
      }
      return this.instants(tz).filter((tick) => tick >= startOn && tick < endBefore);
    }
    const lo = parseTick(startOn).at;
    const hi = parseTick(endBefore).at;
    this.#walk();
    return this.#ticks!
      .filter((at) => !before(at, lo) && before(at, hi))
      .map((at) => formatTick(at, this.granularity));
  }
}
