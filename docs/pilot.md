# Pilot controls

Open [Pilot](https://sd-gundam-studio.tomtang3.ai/?view=Pilot) or select **Pilot** in Viewer. Press **P** to switch modes. **Escape** returns to your paused clip.

| Control | Keyboard | On screen |
| --- | --- | --- |
| Move | WASD or arrow keys | Drag the stick |
| Take off or land | F | Fly or Land |
| Change set | 1–9 | Weapon menu |
| Draw or stow | E | Draw or Stow |
| Play an attack | Space | Fire or Slash |
| Choose left, right or both shields | Q | Shield menu |
| Guard | Hold Shift | Hold the shield button |
| Recenter and reset | R | Reset arrow |

On the ground, vertical input moves in depth. In flight, it changes altitude. Drag the scene to orbit. Hold the action button to repeat. Tapping it while stowed draws first. Guard takes priority and interrupts the current action. Release to return to the selected set. This is a single-model animation preview with no health or damage simulation.

Left and right refer to the model’s own arms. The initial view faces the model. Press **8** for the right hand with the left shield or **9** for the reverse. Press **1** for the pair. Choose the shield independently with **Q**. Stow with **E** to see the shield alone.

With a single rifle in the opposite hand, hold guard and press **Space** again to play the free arm’s animation. Guard interrupts the previous action. Both shields occupy both arms. Releasing guard or leaving the window clears any pending repeat.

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

Use the same ID and order in [the selector](../pilot/deck.html) and supply matching English text in [the dictionary](../publish/en.json). The [rig](../pilot/rig.js) composes the sampled pose with travel, flight and attachment changes. The [light layers](../pilot/optics.js) isolate effects for individual previews. Shader effects are drawn in the viewer.

Run `npm test` to check transitions, cancellation, input release, looping and translation coverage. Check the real scene for hand contact and timing after changing a window. A change to an authored pose also needs a matching model build.
