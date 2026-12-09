"""Monotonic milliseconds for MicroPython time.ticks_ms() rollovers.
Period may vary by board; always use time.ticks_diff rather than assuming 32-bit ticks.
This never adjusts UTC time and cannot authorize any hardware output.
"""
class RolloverSafeClock:
    def __init__(self, ticks_ms, ticks_diff):
        self.read_ticks = ticks_ms
        self.diff_ticks = ticks_diff
        self.last_tick = ticks_ms()
        self.elapsed_ms = 0

    def __call__(self):
        current = self.read_ticks()
        delta = self.diff_ticks(current, self.last_tick)
        self.last_tick = current
        if delta < 0:
            # A clock anomaly/very long suspension should force control loop failsafe.
            raise RuntimeError("Monotonic tick jump / polling stalled")
        self.elapsed_ms += delta
        return self.elapsed_ms
