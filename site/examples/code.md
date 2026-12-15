# Where is the moon?

Our model moon completes a full turn every
**8 hours**. Wrap the angle back to zero
at the start of each new orbit.

## Python

~~~python
def angle(hours):
    return (360 * hours / 8) % 360

print(angle(10))  # 90 degrees
~~~

## Zig

~~~zig
fn angle(hours: f64) f64 {
    return @mod(360.0 * hours / 8.0, 360.0);
}
~~~
