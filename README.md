<!-- Made by BUSY Bar Emulator from catalog.json. Edit it freely: once you change it, it is yours and is not made again. -->

# Tank-Bar

Best-of-3 turn-based artillery duel for the BUSY Bar 72x16 front display. Aim with the rotary wheel, lock power with OK, and fire 9 distinct weapons (Shell, Big, Dirt, Sniper, Nuke, Scatter, Bouncer, Digger, and Roller) across procedural terrain with dynamic wind, supply crates, VS CPU (Easy/Normal/Hard), and VS 2 Player modes.

<img src="screenshots/front-20@8x.png" width="576" alt="Tank-Bar, the front display">
<img src="screenshots/front-19@8x.png" width="576" alt="Tank-Bar, the front display">
<img src="screenshots/back-1@8x.png" width="480" alt="Tank-Bar, the back display">

## How to use

- **Start**: Next weapon (hold: VS CPU / VS 2 Player)
- **Wheel turn**: Adjust aim angle
- **Wheel press**: Start power sweep / Fire (hold: difficulty)
- **Back**: Quit game

## Settings

Change them in the BUSY Bar's local web interface.

- **Game Mode**: Default: VS CPU.
- **CPU Difficulty**: Default: Normal.

## Build and install

```sh
npm ci
npm run build         # dist/app.bmwilliamsca.tank-bar.tgz
npm run app:install   # on a BUSY Bar connected over USB
```

Or open the folder in BUSY Bar Emulator and press Refresh.

## License

MIT: see [LICENSE](LICENSE).

Made for [BUSY Bar](https://busy.app).
