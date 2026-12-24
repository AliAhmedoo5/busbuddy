# BusBuddy

Karachi real-time public transit sensing, commuter decision, and fleet operations domain. It eliminates the transit cold-start blindspot by pairing privacy-first on-bus doorway counting with zero-cold-start corridor schedules and actionable ride comparisons.

## Language

### Edge Sensing

**Edge Sensor**:
An on-bus camera and motion unit mounted at a bus doorway that counts **Doorway Crossings** and reports live **Occupancy**, position, and speed without transmitting video.
_Avoid_: camera unit, tracker, node, device

**Doorway Crossing**:
A single passenger movement across a bus doorway threshold, recorded as boarding (+1) or alighting (-1) to update **Occupancy**.
_Avoid_: pass, swipe, trigger, event

**Occupancy**:
The live number of passengers currently aboard a bus, derived from cumulative boarding and alighting **Doorway Crossings** and bounded by vehicle capacity.
_Avoid_: headcount, load, passenger count, crowd count

**Crowd Tier**:
One of four seat-anchored comfort classifications (`Seats Free`, `Standing Room`, `Crowded`, `Packed / Overloaded`) calculated from a bus's **Occupancy** relative to its seated and standing capacities.
_Avoid_: crowd rate, status, fullness level

**Telemetry Packet**:
A compact, video-free status report emitted periodically by an **Edge Sensor** carrying bus identity, location, speed, **Doorway Crossing** totals, and **Occupancy**.
_Avoid_: payload, ping, frame, log

### Transit Network & Commuter Decisions

**Corridor**:
A named, bidirectional Karachi public transit route (such as Green Line BRT or Peoples Bus Service R2) consisting of ordered stops, official fare slabs, and headway norms.
_Avoid_: line, bus path, track

**Feeder Leg**:
A first-mile or last-mile walking or local rickshaw segment connecting an off-corridor Karachi landmark (such as Naya Nazimabad or Zaitoon Ashraf IT Park) to its nearest **Corridor** stop.
_Avoid_: connector, gap, bridge

**Verdict**:
An actionable commuter recommendation (`WAIT`, `BORDERLINE`, or `SWITCH`) comparing live bus arrival time, **Crowd Tier**, and total fare (including any **Feeder Leg**) against a fair-fare direct rickshaw.
_Avoid_: recommendation, decision, advice

### Fleet Operations & Pairing

**Fleet Alert**:
An automated operational exception surfaced in the control room—specifically Overcrowding, Bus Bunching (same **Corridor** and direction), or Stale Sensor—paired with a concrete dispatcher action.
_Avoid_: warning, alarm, notification

**Pairing Room**:
A short-lived isolated session scope that links a paired mobile **Edge Sensor** to a viewer's commuter and control screens without interfering with other visitors.
_Avoid_: channel, workspace, tenant
