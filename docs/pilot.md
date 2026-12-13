# Pilot controls

Open [Pilot](https://sd-gundam-studio.tomtang3.ai/?view=Pilot) or select **Pilot** in Viewer. Press **P** to switch modes. **Escape** returns to your paused clip.

| Control | Keyboard | On screen |
| --- | --- | --- |
| Move | WASD or arrow keys | Drag the stick |
| Take off or land | F | Fly or Land |
| Change set | 1–7 | Weapon menu |
| Draw or stow | E | Draw or Stow |
| Play an attack | Space | Fire or Slash |
| Guard | Hold Shift | Hold the shield button |
| Recenter and reset | R | Reset arrow |

On the ground, vertical input moves in depth. In flight, it changes altitude. Drag the scene to orbit. Hold the action button to repeat. Tapping it while stowed draws first. Guard takes priority and interrupts the current action. Release to return to the selected set. This is a single-model animation preview with no health or damage simulation.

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

Use the same ID and order in [the selector](../pilot/deck.html) and supply matching English text in [the dictionary](../publish/en.json). The [rig](../pilot/rig.js) composes the sampled pose with travel, flight and attachment changes. The [light layers](../pilot/optics.js) isolate effects for individual previews. Shader effects are drawn in the viewer.

Run `npm test` to check transitions, cancellation, input release, looping and translation coverage. Check the real scene for hand contact and timing after changing a window. A change to an authored pose also needs a matching model build.
