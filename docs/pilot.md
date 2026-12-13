# Pilot controls

Open [Pilot](https://sd-gundam-studio.tomtang3.ai/?view=Pilot) or select **Pilot** in Viewer. Press **P** to switch modes. **Escape** returns to your paused clip.

| Control | Keyboard | On screen |
| --- | --- | --- |
| Move | WASD or arrow keys | Drag the stick |
| Take off or land | F | Fly or Land |
| Cycle through Main, Hands and Body | R | Set name and arrows |
| Select a slot | 1–4 | Numbered buttons or weapon menu |
| Draw or stow | E | Draw or Stow |
| Play an attack | Space | Fire or Slash |
| Choose left, right or both shields | Q | Shield menu |
| Guard | Hold Shift | Hold the shield button |
| Recenter and reset | Home | Reset arrow |

Drag the scene to orbit, even while holding Shift. On the ground, forward and back move in depth. In flight, they change altitude. Hold the action button to repeat. Tapping it while stowed draws first. Pilot previews a single model with no health or damage simulation.

## Switch sets while moving

| Set | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| Main | Pair | Link | Sabers | Burst |
| Hands | Right | Left | Pair | Burst |
| Body | Wings | Rails | Core | Burst |

Each set remembers its last slot until reset. Press **R** while moving to return to that slot. The weapon menu can jump straight to any of the nine actions. The shortcuts **5** through **9** jump to Rails, Core, Burst, Right and Left, respectively.

## Combine a single hand and shield

1. From the starting pose, press **R** to enter Hands. Press **1** for the right hand or **2** for the left. Left and right always refer to the model.
2. Hold **Shift** to raise the opposite shield. Press **Space** while guarding to play the free arm’s action. Use **Q** to switch between left, right and both shields. A shield occupies the corresponding arm.
3. Release **Shift**. Press **E** to stow, then hold **Shift** for the shield alone.

Guard interrupts an action and pauses an equipment change. A new selection made while guarding takes effect once both arms have lowered. Releasing guard or leaving the window clears any pending repeat.

## Define a set

Each entry in [sets](../pilot/control.mjs) names a Blender clip embedded in the scene. All times are in seconds.

| Field | Meaning |
| --- | --- |
| clip | Exact clip name, including case |
| ready | Sample to hold between actions |
| draw | Duration of a complete equipment transition |
| rate | Playback multiplier for the attack windows |
| hits | Ordered start and end pairs on the source clip. Successive actions alternate between windows |
| pair | Use the two-handed hip transfer from Arrival. The linked form continues through the joining gesture |
| hand | Optional model-side R or L. Single arms share one action window and mirror the local pose |

[Arm poses](../pilot/arms.js) control the raised cuff and the free hand independently. The opening 24% of a draw lets the hand approach the dock before the original transfer plays. The reverse keeps the accessory seated while the fingers clear it.

Assign each ID to a slot in [the set list](../pilot/loadout.mjs) and supply its icon and short name in [the control bar](../pilot/rack.js). Keep the same ID and order in [the selector](../pilot/deck.html) and supply matching English text in [the dictionary](../publish/en.json). The [rig](../pilot/rig.js) composes the sampled pose with travel, flight and attachment changes. The [light layers](../pilot/optics.js) isolate effects for individual previews. Shader effects are drawn in the viewer.

Run `npm test` to check transitions, cancellation, input release, looping and translation coverage. Check the real scene for hand contact and timing after changing a window. A change to an authored pose also needs a matching model build.
