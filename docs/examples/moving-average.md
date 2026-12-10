# Smoothing a sensor reading

A temperature probe reports once per second. A moving average smooths brief
spikes. If the last three readings were 18, 21, and 21 °C, the display shows 20 °C.

~~~math
{\Large \mu = \frac{18 + 21 + 21}{3} = 20}
~~~

## Data flow

```mermaid
flowchart LR
  A[Probe] -->|3 readings| B[Mean]
```

## Implementation

```zig
fn mean(samples: [3]f32) f32 {
    return (samples[0] + samples[1] + samples[2]) / 3;
}
```
