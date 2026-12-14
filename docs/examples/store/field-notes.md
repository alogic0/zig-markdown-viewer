# Greenhouse sensors

Every second the probe takes a reading. The display shows the **average of the last three** to smooth out brief spikes.

~~~math
{\Large \mu = \frac{18 + 21 + 21}{3} = 20}
~~~

## From sensor to screen

```mermaid
flowchart LR
  A[Temperature probe] -->|samples| B[Moving average]
  B -->|20 °C| C[Wall display]
```

## Python example

```python
from statistics import mean

readings = [18, 21, 21]
print(f"{mean(readings):.1f} °C")
```
