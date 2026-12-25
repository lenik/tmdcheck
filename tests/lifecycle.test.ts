import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatLifecycle, parseSchedule, type Schedule } from "../web/src/schedule.ts";

function emptySchedule(): Schedule {
  return {
    raw: "",
    startDate: "",
    startTime: "",
    endDate: "",
    endTime: "",
    scheduledDate: "",
    scheduledTime: "",
    created: null,
    completion: null,
    cancelled: null,
  };
}

describe("lifecycle display", () => {
  it("parses completion from a task suffix", () => {
    const parsed = parseSchedule("- [x] v1.0.0 [ completion:: 2026-12-25 22:10 ]");
    assert.equal(parsed.schedule?.completion?.date, "2026-12-25");
    assert.equal(parsed.schedule?.completion?.time, "22:10");
  });

  it("shows completion in Schedule mode even when the task is not scheduled", () => {
    const schedule = emptySchedule();
    schedule.created = { date: "2026-12-01", time: "09:00" };
    schedule.completion = { date: "2026-12-25", time: "22:10" };
    assert.equal(formatLifecycle(schedule, "schedule"), "✓2026-12-25 22:10");
  });

  it("keeps created and completion together in All mode", () => {
    const schedule = emptySchedule();
    schedule.created = { date: "2026-12-01", time: "09:00" };
    schedule.completion = { date: "2026-12-25", time: "22:10" };
    assert.equal(formatLifecycle(schedule, "all"), "+2026-12-01 09:00 ✓2026-12-25 22:10");
  });
});
