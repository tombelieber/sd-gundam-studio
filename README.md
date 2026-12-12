# Atelier 05 · My Gundam Studio (WIP)

[![Strike Freedom in the 3D viewer at 3.17 seconds](studio/aurora.jpg)](https://sd-gundam-studio.tomtang3.ai/)

**[Open the interactive studio](https://sd-gundam-studio.tomtang3.ai/) · [▶ Watch the 44.7s reel](https://tomtang3.ai/images/atelier-05/reel.mp4) · [Five videos and the build journal](JOURNAL.md)**

I wanted to build a Gundam. Then I spent my time building a studio just to watch Strike Freedom spread its wings. Making this with Astra 6.3 has been ridiculously fun.

Open the viewer, press Play, then switch to Parts or Wings. Use **繁中** to switch from US English to Hong Kong Chinese, or **⋯** for installation and theme options. No login. After a view finishes loading, you can revisit it offline while your browser retains the cache.

The repository contains frontend code and a standalone example. The hosted viewer loads model data in your browser. My Blender source files are private.

### From a whole scene to a single part

![Strike Freedom in a second pose with the playback controls visible](studio/pose.jpg)

In the parts workshop I can isolate the head and pull the assembly apart. Here the separation slider is at 42%.

![Head assembly and parts list](studio/kit.jpg)

I can also hide the rest of the body, turn the wings around and check the glow one frame at a time.

![Wing studio at 2.4 seconds with the motion controls visible](studio/wing.jpg)

[Read the build notes](https://tomtang3.ai/blog/atelier-05/)

## Try the motion clock without the model

With Node 22.18+ and npm, run the following from the checkout.

```sh
npm ci
npm test
npm run build
```

Open **dist/index.html** in a WebGL2 browser. Drag to orbit, scrub to 2.4 seconds and step forward or back by 1/60 s. Switch to Boost to see alternating panels tilt. The original radial sculpture uses the same [pose function](wing/score.js) as the wing studio.

## Inside the studio

| Source | What to explore |
| --- | --- |
| [Viewer](render.js) | Camera cuts, clip playback and joint inspection |
| [Parts workshop](kit/app.js) | Part selection and assembly views |
| [Wing studio](wing/app.js) | Motion cues, slow playback and frame stepping |

These three frontends compile alongside the demo. They are a source snapshot of my work in progress. They need a specific rig, named parts and generated manifests to run. A generic GLB won’t work. Only the fold study runs out of the box.

For a compatible local pipeline, the optional packers read from ignored `output/`. Run `node pack.cjs` with Freedom.glb, Cues.json and posters, or `node kit/package.cjs` and `node wing/package.cjs` with Kit.glb and Parts.json. Keep packed HTML private if it contains assets you cannot share. The reference gallery is disabled in this edition.

## Fan project disclaimer

This is my personal, unofficial experiment to show what I could build with Astra 6.3. No copyright infringement intended. I have no affiliation with or endorsement from the Gundam rights holders. Third-party names, designs and characters belong to their respective owners. The [MIT license](LICENSE) covers my original code and sample only. The screenshots and linked recordings document my fan project and are outside the MIT license. The license excludes the hosted model data. Blender files and third-party references stay private. Three.js has its [own license](THREE-LICENSE.txt).

[Tom Tang](https://tomtang3.ai) · [X](https://x.com/Tangwingho) · [Threads](https://www.threads.com/@tomtang3.ai)
