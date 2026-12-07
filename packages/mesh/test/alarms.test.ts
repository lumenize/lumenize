/**
 * Core tests for Alarms built-in service in @lumenize/mesh
 *
 * Note: Alarms is a built-in service on every MeshDO - no separate import needed.
 * Uses triggerAlarms() instead of flaky testing package alarm simulation.
 */
import { describe, test, expect, vi } from 'vitest';
import { env, runInDurableObject, runDurableObjectAlarm } from 'cloudflare:test';
import type { DelayedAlarm, CronAlarm, Schedule } from '../src/alarms';

describe('Alarms', () => {
  describe('One-time Scheduled Alarms', () => {
    test('schedules alarm for specific date', async () => {
      const stub = env.ALARM_TEST_DO.getByName('scheduled_date_test');

      const futureDate = new Date(Date.now() + 1000);
      const schedule = await stub.scheduleAlarm(futureDate, { task: 'test-task' });

      expect(schedule.type).toBe('scheduled');
      expect(schedule.time).toBe(Math.floor(futureDate.getTime() / 1000));
      expect(schedule.operationChain).toBeDefined();
      expect(schedule.operationChain.length).toBeGreaterThan(0);
    });

    test('executes scheduled alarm at specified time', async () => {
      const stub = env.ALARM_TEST_DO.getByName('scheduled_execute_test');

      const futureDate = new Date(Date.now() + 10000);
      const schedule = await stub.scheduleAlarm(futureDate, { task: 'execute-me' });

      // Manually trigger the next alarm using triggerAlarms
      const executedIds = await stub.triggerAlarms(1);
      expect(executedIds.length).toBe(1);
      expect(executedIds[0]).toBe(schedule.id);

      const executed = await stub.getExecutedAlarms() as Array<{ payload: any }>;
      expect(executed.length).toBe(1);
      expect(executed[0].payload).toEqual({ task: 'execute-me' });
    });

    test('an alarm its own handler re-arms under its own id survives the run', async () => {
      const stub = env.ALARM_TEST_DO.getByName('rearm_self_test');
      await stub.scheduleRearmingAlarm('poll');
      expect(await stub.triggerAlarms(1)).toEqual(['poll']);
      const after = await stub.getSchedule('poll');
      expect(after?.type).toBe('delayed');
      // The row is the re-arm's: firing it runs the handler the re-arm named.
      await stub.triggerAlarms(1);
      expect((await stub.getExecutedAlarms() as Array<{ payload: any }>).map((a) => a.payload)).toEqual(['rearming', 'rearmed']);
    });

    test('an alarm another call re-arms while the handler runs survives the run', async () => {
      const stub = env.ALARM_TEST_DO.getByName('rearm_concurrent_test');
      await stub.scheduleSlowAlarm('poll', 200);
      const firing = stub.triggerAlarms(1);
      await new Promise((r) => setTimeout(r, 50)); // the handler is now awaiting
      await stub.scheduleAlarmWithId('poll', 60, 'armed meanwhile');
      expect(await firing).toEqual(['poll']);
      expect((await stub.getSchedule('poll'))?.type).toBe('delayed');
    });

    test('removes one-time alarm after execution', async () => {
      const stub = env.ALARM_TEST_DO.getByName('scheduled_remove_test');

      const futureDate = new Date(Date.now() + 10000);
      const schedule = await stub.scheduleAlarm(futureDate, { task: 'remove-after' });

      // Verify alarm exists before execution
      const beforeExecution = await stub.getSchedule(schedule.id);
      expect(beforeExecution).toBeDefined();
      expect(beforeExecution?.type).toBe('scheduled');

      // Manually trigger the alarm
      await stub.triggerAlarms(1);

      // Verify alarm was removed after execution
      const afterExecution = await stub.getSchedule(schedule.id);
      expect(afterExecution).toBeUndefined();
    });
  });

  describe('Delayed Alarms', () => {
    test('schedules alarm with delay in seconds', async () => {
      const stub = env.ALARM_TEST_DO.getByName('delayed_test');

      const schedule = await stub.scheduleDelayedAlarm(5, { task: 'delayed-task' });

      expect(schedule.type).toBe('delayed');
      expect((schedule as DelayedAlarm).delayInSeconds).toBe(5);
      expect(schedule.operationChain).toBeDefined();
    });

    test('executes delayed alarm', async () => {
      const stub = env.ALARM_TEST_DO.getByName('delayed_execute_test');

      await stub.scheduleDelayedAlarm(10, { task: 'delayed-task' });

      const executedIds = await stub.triggerAlarms(1);
      expect(executedIds.length).toBe(1);

      const executed = await stub.getExecutedAlarms() as Array<{ payload: any }>;
      expect(executed.length).toBe(1);
      expect(executed[0].payload).toEqual({ task: 'delayed-task' });
    });
  });

  describe('Cron Alarms', () => {
    test('schedules recurring cron alarm', async () => {
      const stub = env.ALARM_TEST_DO.getByName('cron_test');

      const schedule = await stub.scheduleCronAlarm('* * * * *', { task: 'recurring' });

      expect(schedule.type).toBe('cron');
      expect((schedule as CronAlarm).cron).toBe('* * * * *');
      expect(schedule.operationChain).toBeDefined();
    });

    test('cron alarm is rescheduled after execution', async () => {
      const stub = env.ALARM_TEST_DO.getByName('cron_reschedule_test');

      const schedule = await stub.scheduleCronAlarm('* * * * *', { task: 'reschedule' });
      const originalTime = schedule.time;

      // Execute the cron alarm
      await stub.triggerAlarms(1);

      // Verify alarm was executed
      const executed = await stub.getExecutedAlarms() as Array<{ payload: any }>;
      expect(executed.length).toBe(1);
      expect(executed[0].payload).toEqual({ task: 'reschedule' });

      // Verify alarm still exists and was rescheduled
      const afterExecution = await stub.getSchedule(schedule.id);
      expect(afterExecution).toBeDefined();
      expect(afterExecution?.type).toBe('cron');
      expect((afterExecution as CronAlarm | undefined)?.cron).toBe('* * * * *');
      expect(afterExecution?.time).toBeGreaterThanOrEqual(originalTime);
    });
  });

  describe('Alarm Management', () => {
    test('retrieves schedule by ID', async () => {
      const stub = env.ALARM_TEST_DO.getByName('get_schedule_test');

      const futureDate = new Date(Date.now() + 5000);
      const schedule = await stub.scheduleAlarm(futureDate, { task: 'get-me' });

      const retrieved = await stub.getSchedule(schedule.id);
      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe(schedule.id);
      expect(retrieved?.type).toBe('scheduled');
    });

    test('returns undefined for non-existent schedule', async () => {
      const stub = env.ALARM_TEST_DO.getByName('get_missing_test');

      const retrieved = await stub.getSchedule('non-existent-id');
      expect(retrieved).toBeUndefined();
    });

    test('cancels scheduled alarm', async () => {
      const stub = env.ALARM_TEST_DO.getByName('cancel_test');

      const futureDate = new Date(Date.now() + 5000);
      const schedule = await stub.scheduleAlarm(futureDate, { task: 'cancel-me' });

      const cancelled = await stub.cancelSchedule(schedule.id);
      expect(cancelled).toBeDefined();
      expect(cancelled!.id).toBe(schedule.id);
      expect(cancelled!.operationChain).toBeDefined();

      const retrieved = await stub.getSchedule(schedule.id);
      expect(retrieved).toBeUndefined();
    });

    test('lists all schedules', async () => {
      const stub = env.ALARM_TEST_DO.getByName('list_all_test');

      // Deadlines are far enough in the future that none of these alarms can
      // fire during the test, even under CPU contention from parallel workers.
      const date1 = new Date(Date.now() + 60_000);
      const date2 = new Date(Date.now() + 61_000);

      await stub.scheduleAlarm(date1, { task: 'first' });
      await stub.scheduleAlarm(date2, { task: 'second' });
      await stub.scheduleDelayedAlarm(60, { task: 'third' });

      const schedules = await stub.getSchedules();
      expect(schedules.length).toBeGreaterThanOrEqual(3);
    });

    test('filters schedules by type', async () => {
      const stub = env.ALARM_TEST_DO.getByName('filter_type_test');

      await stub.scheduleAlarm(new Date(Date.now() + 1000), { task: 'scheduled' });
      await stub.scheduleDelayedAlarm(5, { task: 'delayed' });
      await stub.scheduleCronAlarm('* * * * *', { task: 'cron' });

      const scheduledOnly = await stub.getSchedules({ type: 'scheduled' });
      // TS2589 (excessively deep): comparing `Schedule` with a LumenizeDO stub's mapped return
      // type trips it the first time TypeScript does it, and the result is cached for every later
      // comparison, so it lands here because this file is checked first. If it moves, the
      // directive below goes unused and type-check fails: move it to the new site.
      // tasks/roadmap-backlog.md tracks the cause.
      // @ts-expect-error TS2589, explained above
      expect(scheduledOnly.every((s: Schedule) => s.type === 'scheduled')).toBe(true);

      const delayedOnly = await stub.getSchedules({ type: 'delayed' });
      expect(delayedOnly.every((s: Schedule) => s.type === 'delayed')).toBe(true);

      const cronOnly = await stub.getSchedules({ type: 'cron' });
      expect(cronOnly.every((s: Schedule) => s.type === 'cron')).toBe(true);
    });
  });

  describe('Multiple Alarms', () => {
    test('executes multiple alarms in order', async () => {
      const stub = env.ALARM_TEST_DO.getByName('multiple_order_test');

      // A minute out, so the runtime does not deliver them first: `triggerAlarms` with a count runs
      // the earliest jobs whatever their time.
      await stub.scheduleAlarm(new Date(Date.now() + 61_000), { order: 1 });
      await stub.scheduleAlarm(new Date(Date.now() + 62_000), { order: 2 });
      await stub.scheduleAlarm(new Date(Date.now() + 63_000), { order: 3 });

      // Trigger all alarms
      const executedIds = await stub.triggerAlarms(3);
      expect(executedIds.length).toBe(3);

      const executed = await stub.getExecutedAlarms() as Array<{ payload: any }>;
      expect(executed.length).toBe(3);
      expect(executed[0].payload.order).toBe(1);
      expect(executed[1].payload.order).toBe(2);
      expect(executed[2].payload.order).toBe(3);
    });

    test('triggerAlarms with explicit count respects limit', async () => {
      const stub = env.ALARM_TEST_DO.getByName('count_limit_test');

      // A minute out, as above, so the runtime does not deliver them first.
      await stub.scheduleAlarm(new Date(Date.now() + 61_000), { order: 1 });
      await stub.scheduleAlarm(new Date(Date.now() + 62_000), { order: 2 });
      await stub.scheduleAlarm(new Date(Date.now() + 63_000), { order: 3 });

      // Trigger only 2 alarms
      const executedIds = await stub.triggerAlarms(2);
      expect(executedIds.length).toBe(2);

      // Third alarm should still be in schedule
      const remaining = await stub.getSchedules();
      expect(remaining.length).toBe(1);
    });

    test('triggerAlarms returns empty array when no alarms exist', async () => {
      const stub = env.ALARM_TEST_DO.getByName('no_alarms_test');

      const executedIds = await stub.triggerAlarms();
      expect(executedIds.length).toBe(0);
    });

    // A job scheduled in the past races the runtime, which delivers a due job by itself (see Edge
    // Cases), so these are made due by moving the clock the test and the Durable Object both see. The
    // runtime's own alarm keeps real time and stays a minute out.
    test('triggerAlarms with no count runs every job already due and none still ahead', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const stub = env.ALARM_TEST_DO.getByName('default_count_test');
        const start = Date.now();
        const first = await stub.scheduleAlarm(new Date(start + 60_000), { order: 1 });
        const second = await stub.scheduleAlarm(new Date(start + 61_000), { order: 2 });
        const ahead = await stub.scheduleAlarm(new Date(start + 120_000), { order: 3 });

        // Nothing is due, so nothing runs: not even the earliest job.
        expect(await stub.triggerAlarms()).toEqual([]);

        vi.setSystemTime(start + 90_000);
        expect(await stub.triggerAlarms()).toEqual([first.id, second.id]);
        expect((await stub.getSchedules()).map((s: Schedule) => s.id)).toEqual([ahead.id]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Error Handling', () => {
    test('throws error for invalid schedule type', async () => {
      const stub = env.ALARM_TEST_DO.getByName('invalid_type_test');

      await expect(
        Promise.resolve(stub.scheduleAlarmWithInvalidType({ not: 'valid' }, { task: 'test' }))
      ).rejects.toThrow('Invalid schedule type');
    });

    test('handles callback errors during execution gracefully', async () => {
      const stub = env.ALARM_TEST_DO.getByName('throwing_callback_test');

      const past1 = new Date(Date.now() - 2000);
      const past2 = new Date(Date.now() - 1000);

      // First alarm will throw, second should still execute
      await stub.scheduleThrowingAlarm(past1, { task: 'throws' });
      await stub.scheduleAlarm(past2, { task: 'succeeds' });

      // Trigger both - system should handle the error and continue
      await stub.triggerAlarms(2);

      const executed = await stub.getExecutedAlarms() as Array<{ payload: any }>;
      expect(executed.some(e => e.payload.task === 'succeeds')).toBe(true);
    });

    test('handles invalid cron expression', async () => {
      const stub = env.ALARM_TEST_DO.getByName('invalid_cron_test');

      await expect(
        Promise.resolve(stub.scheduleCronAlarm('not a valid cron', { task: 'invalid' }))
      ).rejects.toThrow();
    });
  });

  describe('Edge Cases', () => {
    test('handles zero delay (immediate execution)', async () => {
      const stub = env.ALARM_TEST_DO.getByName('zero_delay_test');

      await stub.clearExecutedAlarms();

      // Schedule with 0 delay
      await stub.scheduleDelayedAlarm(0, { task: 'immediate' });

      // Trigger alarm
      const executed = await stub.triggerAlarms(1);
      expect(executed.length).toBe(1);

      const executedAlarms = await stub.getExecutedAlarms() as Array<{ payload: any }>;
      expect(executedAlarms.length).toBe(1);
      expect(executedAlarms[0].payload.task).toBe('immediate');
    });

    // The test above fires its job by hand, so it could not see that nothing set the Durable
    // Object's alarm. Here the runtime delivers it, and `triggerAlarms` is never called.
    test.each([
      ['a zero delay', 0],
      ['a Date already past', -5],
    ])('%s is delivered by the runtime, with no trigger', async (label, seconds) => {
      const stub = env.ALARM_TEST_DO.getByName(`delivered-${seconds}`);
      await stub.clearExecutedAlarms();
      if (seconds === 0) await stub.scheduleDelayedAlarm(0, { task: label });
      else await stub.scheduleAlarm(new Date(Date.now() + seconds * 1000), { task: label });
      // Delivery waits on the runtime's alarm, which contention slows (`testing.md`), so the test's
      // own budget is past the project's two seconds.
      await vi.waitFor(async () => {
        const executed = await stub.getExecutedAlarms() as Array<{ payload: any }>;
        expect(executed.map((a) => a.payload.task)).toEqual([label]);
      }, { timeout: 15_000, interval: 200 });
    }, 20_000);

    // Cloudflare promises an alarm runs when its time comes, not that it never comes early, and a job
    // is due once the clock reaches its whole second: an alarm delivered a millisecond short of that
    // second finds nothing due. `runDurableObjectAlarm` delivers the alarm now, a minute early.
    test('an alarm delivered before its job is due runs nothing, and stays armed for the job', async () => {
      const stub = env.ALARM_TEST_DO.getByName('early_delivery_test');
      await stub.clearExecutedAlarms();
      const schedule = await stub.scheduleDelayedAlarm(60, { task: 'not yet' });
      expect(await runDurableObjectAlarm(stub)).toBe(true);
      expect(await stub.getExecutedAlarms()).toEqual([]);
      expect((await stub.getSchedule(schedule.id))?.id).toBe(schedule.id);
      // MUTATION: arm the next alarm only after running a due job, and nothing is armed for it.
      const armedAt = await (runInDurableObject as any)(stub, (_i: unknown, ctx: DurableObjectState) => ctx.storage.getAlarm());
      expect(armedAt).toBe(schedule.time * 1000);
    });

    test('handles very large delay', async () => {
      const stub = env.ALARM_TEST_DO.getByName('large_delay_test');

      // Schedule with very large delay (1 year)
      const schedule = await stub.scheduleDelayedAlarm(31536000, { task: 'distant-future' });

      expect(schedule.id).toBeDefined();
      expect(schedule.type).toBe('delayed');
      expect((schedule as DelayedAlarm).delayInSeconds).toBe(31536000);
    });

    test('handles concurrent schedule operations', async () => {
      const stub = env.ALARM_TEST_DO.getByName('concurrent_test');

      const promises = [];
      for (let i = 0; i < 10; i++) {
        promises.push(stub.scheduleAlarm(new Date(Date.now() + (i + 1) * 1000), { task: `concurrent-${i}` }));
      }

      const schedules = await Promise.all(promises);
      expect(schedules.length).toBe(10);
      expect(schedules.every((s: Schedule) => s.id)).toBe(true);
    });
  });
});
