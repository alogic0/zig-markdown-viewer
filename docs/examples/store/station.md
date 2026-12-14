# Weather station API

The display requests a fresh reading every **30 seconds**. The station returns the most recent sample from its local cache.

```mermaid
sequenceDiagram
  participant Display
  participant Station
  participant Cache
  Display->>Station: GET /readings/latest
  Station->>Cache: Find last sample
  Cache-->>Station: 20.4 °C
  Station-->>Display: 200 OK
```

## Example response

```json
{ "station": "greenhouse-01", "temperature": 20.4, "unit": "celsius" }
```

## Installation

### Connect the station

Place the station near the middle of the growing area. Keep the temperature probe out of direct sunlight.

### Configure the display

Pick a station name. Set the refresh interval to 30 seconds, then select a display unit.

## Sensor calibration

Set the test unit next to a reference meter for an hour. Record the values from both devices at the same time.

### Temperature sensor

| Time | Reading | Reference | Difference |
| -- | --: | --: | --: |
| 09:00 | 20.4 °C | 20.2 °C | +0.2 °C |
| 09:30 | 21.3 °C | 21.1 °C | +0.2 °C |
| 10:00 | 21.6 °C | 21.5 °C | +0.1 °C |

### Humidity sensor

Read both meters before the next watering cycle.

> [!NOTE]
> Wait for any mist to clear before taking the next sample.

### Check sensor drift

Compare the measurements with last month's readings. Watch for the difference growing over time.

## Troubleshooting

### Reset a sensor

Select the sensor in the station menu and choose **Reset**. The next reading should appear within 30 seconds.

### Restore the connection

Check that the display and station have the same network name.

## Release notes

Version 1.2 adds a timestamp to each stored sample.
