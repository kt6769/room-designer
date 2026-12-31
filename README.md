# Room Designer

Plan a room on your phone.

**Open the app:** https://kt6769.github.io/room-designer/

Add it to your home screen and it opens like any other app, with or without a signal.

## What it does

- **Sketch:** draw your rooms roughly with a finger. The app straightens the walls, then asks for the few lengths it cannot work out, one at a time.
- **Photos:** measure a room, its doors, windows and furniture from photos with a tape measure lying on the floor.
- **Furniture:** type a piece and its size, like `L shaped couch 110 wide by 85 deep by 34 tall`, and it lands in the room at that size. Drag it, turn it, flip it, resize it.
- **Saving:** the floor plan is kept on your device after every change. **More → Save** gives a DXF drawing for other plan and CAD apps, a picture, or a backup file.

Everything stays on your device. Nothing is sent anywhere.

## Working on it

```bash
npm install
npm run dev      # run it locally
npm test         # the tests
npm run deploy   # build and put it on GitHub Pages
```

## Credit

Built on [Arcada Planner v2](https://github.com/fedepaj/arcada-planner) by Federico Paglioni (MIT), itself inspired by the original [Arcada](https://github.com/mehanix/arcada). See [LICENSE](LICENSE).
