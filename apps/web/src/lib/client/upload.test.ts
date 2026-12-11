import { describe, expect, it, vi } from "vitest";
import {
  HttpError,
  InterruptedError,
  detectType,
  makeLimiter,
  stallWatchdog,
  withRetry,
} from "./upload.ts";

describe("detectType", () => {
  it("trusts a supported browser type", () => {
    expect(detectType("x.bin", "image/png")).toBe("image/png");
  });

  it("falls back to the extension when the browser doesn't know (HEIC on some browsers)", () => {
    expect(detectType("IMG_0001.HEIC", "")).toBe("image/heic");
  });

  it("accepts videos, by type or extension", () => {
    expect(detectType("clip.mov", "video/quicktime")).toBe("video/quicktime");
    expect(detectType("CLIP.MP4", "")).toBe("video/mp4");
  });

  it("rejects unknown files", () => {
    expect(detectType("notes.txt", "text/plain")).toBeNull();
    expect(detectType("song.mp3", "audio/mpeg")).toBeNull();
  });
});

describe("withRetry", () => {
  const sleep = vi.fn(async () => {});

  it("retries network failures, then succeeds", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        if (++calls < 3) throw new Error("Network error");
        return "ok";
      },
      { sleep },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(3);
  });

  it("doesn't retry a client error", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new HttpError(400, "bad");
        },
        { sleep },
      ),
    ).rejects.toThrow("bad");
    expect(calls).toBe(1);
  });

  it("gives up after the last attempt", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new HttpError(503, "down");
        },
        { attempts: 3, sleep },
      ),
    ).rejects.toThrow("down");
    expect(calls).toBe(3);
  });
});

describe("withRetry options", () => {
  const sleep = vi.fn(async () => {});

  it("reports each retry with the error and attempt number", async () => {
    const onRetry = vi.fn();
    let calls = 0;
    await withRetry(
      async () => {
        if (++calls < 3) throw new Error(`fail ${calls}`);
      },
      { sleep, onRetry },
    );
    expect(
      onRetry.mock.calls.map(([e, n]) => [(e as Error).message, n]),
    ).toEqual([
      ["fail 1", 1],
      ["fail 2", 2],
    ]);
  });

  it("retries free errors without using up attempts", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls++;
        if (calls <= 2) throw new InterruptedError();
        if (calls === 3) throw new Error("Network error");
        return "ok";
      },
      { sleep, attempts: 2, isFree: (e) => e instanceof InterruptedError },
    );
    expect(result).toBe("ok");
    expect(calls).toBe(4);
  });

  it("limits free retries", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw new InterruptedError();
        },
        { sleep, attempts: 1, isFree: () => true },
      ),
    ).rejects.toThrow("Interrupted");
    expect(calls).toBe(6);
  });
});

describe("stallWatchdog", () => {
  it("fires only after the given time passes with no progress", () => {
    vi.useFakeTimers();
    try {
      const onStall = vi.fn();
      const watchdog = stallWatchdog(1000, onStall);
      vi.advanceTimersByTime(900);
      watchdog.poke();
      vi.advanceTimersByTime(900);
      expect(onStall).not.toHaveBeenCalled();
      vi.advanceTimersByTime(100);
      expect(onStall).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("never fires once stopped", () => {
    vi.useFakeTimers();
    try {
      const onStall = vi.fn();
      stallWatchdog(1000, onStall).stop();
      vi.advanceTimersByTime(5000);
      expect(onStall).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("makeLimiter", () => {
  it("shares its slots between separate batches", async () => {
    const run = makeLimiter(2);
    let active = 0;
    let peak = 0;
    const task = (n: number) =>
      run(async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return n;
      });
    const first = [1, 2, 3].map(task);
    const second = [4, 5, 6].map(task);
    expect(await Promise.all([...first, ...second])).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(peak).toBe(2);
  });

  it("frees the slot when a task fails", async () => {
    const run = makeLimiter(1);
    await expect(run(() => Promise.reject(new Error("no")))).rejects.toThrow(
      "no",
    );
    expect(await run(async () => "next")).toBe("next");
  });
});
