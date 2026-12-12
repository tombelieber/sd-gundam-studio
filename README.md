# Atelier 05 · WIP

I set out to build a mecha. Then I got distracted building a 3D studio to look at it. Making this with Astra 6.3 has been too much fun to keep to myself.

![Fold study running in the browser with orbit and frame controls](preview.png)

## Try the motion clock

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

This is my personal, unofficial experiment to show what I could build with Astra 6.3. No copyright infringement intended. I have no affiliation with or endorsement from the Gundam rights holders. Third-party names, designs and characters belong to their respective owners. The [MIT license](LICENSE) covers my original code and sample only. No franchise models, reference images or footage are included. Three.js has its [own license](THREE-LICENSE.txt).

[Tom Tang](https://tomtang3.ai) · [X](https://x.com/Tangwingho) · [Threads](https://www.threads.com/@tomtang3.ai)
