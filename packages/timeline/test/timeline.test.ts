// Ported from tzTime's TimelineTest, TimelineIteratorTest and the Timeline class docs.
// Pure date arithmetic with no running system to drive, so it runs in Node alone.
import { describe, expect, it } from 'vitest';
import { Timeline } from '../src/index';

const HOLIDAYS = [
  { month: 12, day: 25 },
  { month: 1, day: 1 },
  { month: 7, day: 4 },
  { year: 2011, month: 11, day: 24 },
];

describe('construction', () => {
  it('takes boundaries, a work-day string, and defaults the rest', () => {
    const tl = new Timeline({ startOn: '2011-01-01', endBefore: '2011-01-07' });
    expect(tl.startOn).toBe('2011-01-01');
    expect(tl.endBefore).toBe('2011-01-07');
    expect(tl.granularity).toBe('day');
    expect(tl.step).toBe(1);
    expect(tl.workDays).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
    expect(tl.holidays).toEqual([]);

    const spaced = new Timeline({
      startOn: '2011-01-01',
      endBefore: '2011-01-03',
      workDays: 'Monday ,Tuesday,Wednesday, Thursday,Saturday',
    });
    expect(spaced.workDays).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Saturday']);
  });

  it('refuses fewer than two of startOn, endBefore and limit, or a step that points the wrong way', () => {
    const base = { workDays: 'Monday,Wednesday,Thursday,Saturday', holidays: HOLIDAYS };
    expect(() => new Timeline({ ...base, startOn: '2011-01-01' })).toThrow(/two out of/);
    expect(() => new Timeline({ ...base, startOn: '2011-01-01', limit: 10, step: -1 })).toThrow(/two out of/);
    expect(() => new Timeline({ ...base })).toThrow(/granularity/);
    expect(() => new Timeline({ ...base, endBefore: '2011-01-10', limit: 10, step: 1 })).toThrow(/two out of/);
    expect(() => new Timeline({ startOn: '2011-01-01', endBefore: '2011-01-05', step: 0 })).toThrow(/step/);
    expect(() => new Timeline({ startOn: 'January', endBefore: '2011-01-05' })).toThrow(/granularity/);
    expect(() => new Timeline({ startOn: '2011-02-30', endBefore: '2011-03-05' })).toThrow();
  });

  it('lets granularity be finer or coarser than the boundaries', () => {
    const days = new Timeline({ startOn: '2012-01', endBefore: '2012-02', granularity: 'day', workDays: 'Monday,Tuesday,Wednesday,Thursday,Friday,Saturday,Sunday' });
    expect(days.ticks()).toHaveLength(31);
    const quarters = new Timeline({ startOn: '2011-10-01', endBefore: '2012-04-01', granularity: 'quarter' });
    expect(quarters.ticks()).toEqual(['2011Q4', '2012Q1']);
    const weeks = new Timeline({ startOn: '2010-11-30', endBefore: '2011-01-15', granularity: 'week' });
    expect(weeks.startOn).toBe('2010W48');
    expect(weeks.endBefore).toBe('2011W02');
    expect(weeks.ticks()).toHaveLength(6);
  });
});

describe('ticks', () => {
  it('includes startOn, excludes endBefore, and knocks out weekends and holidays', () => {
    expect(new Timeline({ startOn: '2011-01-03', endBefore: '2011-01-05' }).ticks()).toEqual(['2011-01-03', '2011-01-04']);
    const tl = new Timeline({
      startOn: '2011-01-02',
      endBefore: '2011-01-07',
      holidays: [{ month: 1, day: 1 }, '2011-01-05'],
    });
    expect(tl.ticks()).toEqual(['2011-01-03', '2011-01-04', '2011-01-06']);
    expect(new Timeline({ startOn: '2011-01-01', endBefore: '2011-01-01' }).ticks()).toEqual([]);
  });

  it('skips a holiday start and honors custom work days', () => {
    const tl = new Timeline({
      startOn: '2011-01-01',
      endBefore: '2011-01-10',
      workDays: 'Monday ,   Wednesday, Thursday ,Saturday',
      holidays: HOLIDAYS,
    });
    // 01-01 is a Saturday and a holiday; Sunday and Tuesday are not work days.
    expect(tl.ticks()).toEqual(['2011-01-03', '2011-01-05', '2011-01-06', '2011-01-08']);
  });

  it('gives the same ticks forward, backward, by limit from the start and by limit from the end', () => {
    const spec = {
      workDays: 'Monday ,   Wednesday, Thursday ,Saturday',
      holidays: HOLIDAYS,
    };
    const all = new Timeline({ ...spec, startOn: '2011-01-01', endBefore: '2011-01-10' }).ticks();
    expect(all).toHaveLength(4);
    expect(new Timeline({ ...spec, startOn: '2011-01-01', endBefore: '2011-01-10', step: -1 }).ticks()).toEqual(all);
    expect(new Timeline({ ...spec, startOn: '2011-01-01', limit: 4 }).ticks()).toEqual(all);
    const fromEnd = new Timeline({ ...spec, endBefore: '2011-01-10', limit: 4 });
    expect(fromEnd.step).toBe(-1);
    expect(fromEnd.ticks()).toEqual(all);
    expect(new Timeline({ ...spec, endBefore: '2011-01-10', limit: 2 }).ticks()).toEqual(all.slice(2));
  });

  it('takes every step-th tick that is not knocked out', () => {
    const tl = new Timeline({ startOn: '2011-01-03', endBefore: '2011-01-15', step: 2 });
    expect(tl.ticks()).toEqual(['2011-01-03', '2011-01-05', '2011-01-07', '2011-01-11', '2011-01-13']);
  });

  it('counts days across weeks, months and years', () => {
    const count = (startOn: string, endBefore: string) => new Timeline({ startOn, endBefore }).ticks().length;
    expect(count('2010-12-30', '2011-01-15')).toBe(12);
    expect(count('2011-01-15', '2011-02-15')).toBe(21);
    expect(count('2011-05-05', '2011-05-25')).toBe(14);
  });

  it('counts quarters and ISO weeks, with no knock-outs coarser than a day', () => {
    expect(new Timeline({ startOn: '2011Q1', endBefore: '2013Q3' }).ticks()).toHaveLength(10);
    const weeks = new Timeline({ startOn: '2008W52', endBefore: '2011W03' }).ticks();
    expect(weeks).toHaveLength(108); // 2009 has 53 ISO weeks
    expect(weeks[0]).toBe('2008W52');
    expect(weeks[1]).toBe('2009W01');
    expect(weeks.at(-1)).toBe('2011W02');
    expect(new Timeline({ startOn: '2011-11', endBefore: '2012-03' }).ticks()).toEqual(['2011-11', '2011-12', '2012-01', '2012-02']);
    expect(new Timeline({ startOn: '2010', endBefore: '2013' }).ticks()).toEqual(['2010', '2011', '2012']);
  });

  it('counts work days named by ISO week and day', () => {
    const tl = new Timeline({ startOn: '2008W52-3', endBefore: '2011W03-3', holidays: HOLIDAYS });
    expect(tl.ticks()).toHaveLength(107 * 5 + 3 + 2 - 4);
    expect(tl.ticks()[0]).toBe('2008W52-3');
  });
});

describe('work hours', () => {
  it('keeps only work hours on work days', () => {
    const tl = new Timeline({
      startOn: '2011-01-06T00',
      endBefore: '2011-01-11T00',
      workDayStartOn: { hour: 9, minute: 0 },
      workDayEndBefore: { hour: 11, minute: 0 },
    });
    expect(tl.ticks()).toEqual([
      '2011-01-06T09', '2011-01-06T10', '2011-01-07T09', '2011-01-07T10', '2011-01-10T09', '2011-01-10T10',
    ]);
  });

  it('counts hours within and across days', () => {
    const count = (c: ConstructorParameters<typeof Timeline>[0]) => new Timeline(c).ticks().length;
    expect(count({ startOn: '2011-01-03T14', endBefore: '2011-01-04T22', workDayStartOn: { hour: 9 }, workDayEndBefore: { hour: 17 } })).toBe(11);
    expect(count({ startOn: '2011-01-03T07', endBefore: '2011-01-04T23', workDayStartOn: { hour: 8 }, workDayEndBefore: { hour: 18 } })).toBe(20);
    expect(count({ startOn: '2011-12-30T01', endBefore: '2012-01-03T01' })).toBe(48);
    // Bounds on the half hour, ticks on the hour: 11 and 12 on each of three work days.
    expect(count({ startOn: '2012-02-01T05', endBefore: '2012-02-05T23', workDayStartOn: { hour: 10, minute: 30 }, workDayEndBefore: { hour: 12, minute: 30 } })).toBe(6);
  });

  it('spans midnight when the start is later than the end', () => {
    const tl = new Timeline({
      startOn: '2011-01-03T20',
      endBefore: '2011-01-04T08',
      workDayStartOn: { hour: 23 },
      workDayEndBefore: { hour: 8 },
    });
    // 23:00, then 00:00 through 07:00. tzTime left 23:00 out and counted 8.
    expect(tl.ticks()).toHaveLength(9);
    expect(tl.ticks()[0]).toBe('2011-01-03T23');
    expect(tl.ticks().at(-1)).toBe('2011-01-04T07');
  });

  it('counts minutes and milliseconds', () => {
    const count = (c: ConstructorParameters<typeof Timeline>[0]) => new Timeline(c).ticks().length;
    expect(count({ startOn: '2011-01-03T14:23', endBefore: '2011-01-04T22:23', workDayStartOn: { hour: 9, minute: 30 }, workDayEndBefore: { hour: 17, minute: 15 } })).toBe(11 * 60 + 2 * 15 - 30 - 23);
    expect(count({ startOn: '2012-01-17T12:00', endBefore: '2012-01-18T12:00' })).toBe(1440);
    expect(count({ startOn: '2012-01-20T12:00', endBefore: '2012-01-23T12:00' })).toBe(1440);
    expect(count({ startOn: '2011-01-03T14:23:45.900', endBefore: '2011-01-03T14:23:46.005' })).toBe(105);
    expect(count({ startOn: '2011-01-03T14:23:58', endBefore: '2011-01-03T14:24:03' })).toBe(5);
  });
});

describe('instants', () => {
  it('shifts each tick to the timezone, as ISO UTC strings', () => {
    const tl = new Timeline({ startOn: '2011-01-03', endBefore: '2011-01-05' });
    expect(tl.instants('America/New_York')).toEqual(['2011-01-03T05:00:00.000Z', '2011-01-04T05:00:00.000Z']);
    expect(tl.instants('UTC')).toEqual(['2011-01-03T00:00:00.000Z', '2011-01-04T00:00:00.000Z']);
  });

  it('follows daylight saving time', () => {
    const months = new Timeline({ startOn: '2026-02', endBefore: '2026-05' });
    expect(months.instants('America/New_York')).toEqual([
      '2026-02-01T05:00:00.000Z', '2026-03-01T05:00:00.000Z', '2026-04-01T04:00:00.000Z',
    ]);
    // 02:00 on 2026-03-08 does not exist in New York; the tick lands on 03:00 local.
    const hours = new Timeline({ startOn: '2026-03-08T01', endBefore: '2026-03-08T04', workDays: 'Sunday' });
    expect(hours.instants('America/New_York')).toEqual([
      '2026-03-08T06:00:00.000Z', '2026-03-08T07:00:00.000Z', '2026-03-08T07:00:00.000Z',
    ]);
  });
});

describe('periods', () => {
  it('pairs each label with the instants its period starts and ends', () => {
    const tl = new Timeline({ startOn: '2011-01-13', endBefore: '2011-01-18', holidays: ['2011-01-17'] });
    expect(tl.periods('America/Chicago')).toEqual([
      { label: '2011-01-13', startOn: '2011-01-13T06:00:00.000Z', endBefore: '2011-01-14T06:00:00.000Z' },
      // Friday runs through the weekend and Monday's holiday.
      { label: '2011-01-14', startOn: '2011-01-14T06:00:00.000Z', endBefore: '2011-01-18T06:00:00.000Z' },
    ]);
  });

  it('labels months and quarters, and is the same walking backward', () => {
    const months = new Timeline({ startOn: '2026-10', endBefore: '2026-12' });
    const expected = [
      { label: '2026-10', startOn: '2026-10-01T04:00:00.000Z', endBefore: '2026-11-01T04:00:00.000Z' },
      { label: '2026-11', startOn: '2026-11-01T04:00:00.000Z', endBefore: '2026-12-01T05:00:00.000Z' },
    ];
    expect(months.periods('America/New_York')).toEqual(expected);
    expect(new Timeline({ endBefore: '2026-12', limit: 2, granularity: 'month' }).periods('America/New_York')).toEqual(expected);
    expect(new Timeline({ startOn: '2026Q3', limit: 1 }).periods('UTC')).toEqual([
      { label: '2026Q3', startOn: '2026-07-01T00:00:00.000Z', endBefore: '2026-10-01T00:00:00.000Z' },
    ]);
  });
});

describe('timelines', () => {
  it('returns one Timeline per tick, each covering the knocked-out time after it', () => {
    const tl = new Timeline({ startOn: '2011-01-02', endBefore: '2011-01-07', holidays: [{ month: 1, day: 1 }, '2011-01-04'] });
    expect(tl.timelines().map((t) => `${t.startOn} to ${t.endBefore}`)).toEqual([
      '2011-01-03 to 2011-01-05', '2011-01-05 to 2011-01-06', '2011-01-06 to 2011-01-07',
    ]);
  });

  it('returns children at a finer granularity that keep the work hours', () => {
    const tl = new Timeline({
      startOn: '2011-01-06',
      endBefore: '2011-01-11',
      workDayStartOn: { hour: 9 },
      workDayEndBefore: { hour: 11 },
    });
    const children = tl.timelines('hour');
    expect(children.map((t) => [t.startOn, t.endBefore])).toEqual([
      ['2011-01-06T00', '2011-01-07T00'],
      ['2011-01-07T00', '2011-01-10T00'],
      ['2011-01-10T00', '2011-01-11T00'],
    ]);
    expect(children.map((t) => t.ticks())).toEqual([
      ['2011-01-06T09', '2011-01-06T10'],
      ['2011-01-07T09', '2011-01-07T10'],
      ['2011-01-10T09', '2011-01-10T10'],
    ]);
  });

  it('are the same walking backward', () => {
    const spec = { startOn: '2011-01-02', endBefore: '2011-01-07', holidays: ['2011-01-04'] };
    const forward = new Timeline(spec).timelines().map((t) => [t.startOn, t.endBefore]);
    expect(new Timeline({ ...spec, step: -1 }).timelines().map((t) => [t.startOn, t.endBefore])).toEqual(forward);
  });
});

describe('contains', () => {
  const tl = new Timeline({ startOn: '2011-01-02T00', endBefore: '2011-01-07T00', workDayStartOn: { hour: 9 }, workDayEndBefore: { hour: 17 } });

  it('compares a boundary string in the boundaries own terms', () => {
    expect(tl.contains('2011-01-02T00')).toBe(true);
    expect(tl.contains('2011-01-07T00')).toBe(false);
    expect(tl.contains('2011-01-06T23')).toBe(true);
    expect(tl.contains('2011-01-01')).toBe(false);
  });

  it('shifts the boundaries to a timezone to meet an instant', () => {
    // 3am UTC on 01-02 is still 01-01 in New York, and 3am UTC on 01-07 is still 01-06 there.
    expect(tl.contains('2011-01-02T03:00:00.000Z', 'America/New_York')).toBe(false);
    expect(tl.contains('2011-01-07T03:00:00.000Z', 'America/New_York')).toBe(true);
    expect(tl.contains('2011-01-07T05:00:00.000Z', 'America/New_York')).toBe(false);
    expect(new Timeline({ startOn: '2011-05', endBefore: '2011-07' }).contains('2011-06-15T12:00:00.000Z', 'America/New_York')).toBe(true);
  });

  it('is refused on a Timeline given by limit', () => {
    expect(() => new Timeline({ startOn: '2011-01-02', limit: 3 }).contains('2011-01-03')).toThrow(/limit/);
  });
});

describe('ticksThatIntersect', () => {
  const tl = new Timeline({ startOn: '2011-01-06T00', endBefore: '2011-01-11T00', workDayStartOn: { hour: 9 }, workDayEndBefore: { hour: 11 } });

  it('returns the instants inside a period given as instants', () => {
    const count = (a: string, b: string) => tl.ticksThatIntersect(a, b, 'America/New_York').length;
    expect(count('2010-01-01T00:00:00.000Z', '2010-01-10T00:00:00.000Z')).toBe(0);
    expect(count('2012-01-01T00:00:00.000Z', '2012-01-10T00:00:00.000Z')).toBe(0);
    expect(count('2011-01-01T00:00:00.000Z', '2012-01-01T00:00:00.000Z')).toBe(6);
    expect(count('2011-01-07T00:00:00.000Z', '2012-01-01T00:00:00.000Z')).toBe(4);
    expect(count('2011-01-07T00:00:00.000Z', '2011-01-08T00:00:00.000Z')).toBe(2);
    expect(tl.ticksThatIntersect('2011-01-07T00:00:00.000Z', '2011-01-08T00:00:00.000Z', 'America/New_York')).toEqual([
      '2011-01-07T14:00:00.000Z', '2011-01-07T15:00:00.000Z',
    ]);
    expect(() => tl.ticksThatIntersect('2011-01-07', '2011-01-08', 'America/New_York')).toThrow(/form/);
  });

  it('returns the ticks inside a period given as boundary strings', () => {
    const count = (a: string, b: string) => tl.ticksThatIntersect(a, b).length;
    expect(count('2010-01-01', '2010-01-10')).toBe(0);
    expect(count('2012-01-01', '2012-01-10')).toBe(0);
    expect(count('2011-01-01', '2012-01-01')).toBe(6);
    expect(count('2011-01-07', '2012-01-01')).toBe(4);
    expect(tl.ticksThatIntersect('2011-01-07', '2011-01-08')).toEqual(['2011-01-07T09', '2011-01-07T10']);
  });
});
