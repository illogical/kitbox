# KitBox · Future audio and settings plan

**Status:** Idea for later, not an implementation or deployment authorization. Basic sound playback is being developed separately; review its actual behavior before designing controls.

## Goal

Provide a volume slider for speaker feedback and alerts without keeping it on the main screen. Make it reachable with a click or tap, and provide a clear way to silence sound. Start with this concrete need and collect other settings ideas before deciding whether a separate settings screen is warranted.

## Possible direction

- Explore a gear-like entry point in the upper-right corner near the version number. A small panel or a separate settings screen are both options; choose after considering the available space and future settings.
- Keep the version number visible in its current location while rapid iteration makes at-a-glance build identification useful. Consider moving it into settings later, not as part of the initial control.
- Preserve existing navigation and touch targets, including the current version/diagnostics interaction; assess placement and accessibility on the physical display and in the preview.

## Questions for a future implementation

- Should one volume control cover both action feedback and alerts, or should they eventually be independent? How should mute interact with each?
- What safe initial level, adjustment range and feedback behavior work for the actual speaker? Avoid surprising or loud sound while adjusting; a muted setting must silence the sounds it controls.
- Should volume and mute survive reboot? Decide storage, defaults and failure behavior before implementing persistence.
- What additional controls justify a dedicated settings screen rather than a lightweight popover? Where should version and diagnostics live if the screen grows?

## Later validation

Once playback and the interaction design are established, test opening and closing the control, slider changes and silence using simulated audio, including navigation and existing touch targets. Separately approve firmware deployment and a supervised physical listening test at a quiet starting level; verify actual loudness and usability on the device. Do not treat simulated playback as evidence of physical speaker behavior.
