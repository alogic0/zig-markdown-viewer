# Mapping an orbit

Follow a telescope image from the camera
to a chart of the moon's path.

~~~mermaid
flowchart LR
  A[Camera] --> B[Image]
  B --> C[Archive]
  B --> D[Orbit plot]
~~~

## Capturing a frame

~~~mermaid
sequenceDiagram
  participant Observer
  participant Telescope
  Observer->>Telescope: Take an exposure
  Telescope-->>Observer: Image and timestamp
~~~
