# LIFT

A rooftop heist game set in real parts of London.

Every day there is a new job. A firm keeps something valuable in a vault on its roof. You start on the street, get up onto the rooftops, crack the vault and carry the loot to a pickup point somewhere else on the map. The streets are the same every day. The job is not.

The maps are built from real OpenStreetMap buildings, so the streets, the shapes of the buildings and their heights match the real place. The firms and the loot are made up. Government buildings, churches, palaces, schools, hospitals and landmarks are never used as a target or a pickup.

Maps so far: the Square Mile (City of London) and Westminster. Dubai and New York are planned.

The city is drawn to look like London on a clear late afternoon: brick, Portland stone and stucco fronts, shopfronts at street level, slate and lead roofs in the shapes OpenStreetMap records, pavements and kerbs, iron lamp posts, plane trees, the river, a real sky with clouds and soft shadows. Phones get a lighter version so they stay smooth, and Battery saver in the menu turns the shadows off.

## How to play

Open the game in any modern browser on a phone or a computer. There is nothing to install.

On a phone, your left thumb moves you and dragging on the right side turns the camera. Use the Jump and Grapple buttons on the right.

The round map in the top corner shows the real streets around you and turns with you, so the way you face is always up. The target building is teal, the pickup is gold and drones are red dots. Tap it to make it bigger and see further.

On a computer, use WASD or the arrow keys to move, drag the mouse to look, Space to jump, E or right click to grapple, and Esc to pause.

## Rules

The vault sits under the teal light. Stand in the ring on that roof for five seconds to crack it.

Then take the loot to the gold light.

To grapple, look at the edge of a roof. When a ring lights up on it, press Grapple and you zip straight up to that ledge.

The street next to the target has cameras, so going in from the street raises the alert. After you grab the loot the alert climbs on its own, faster when you are on the street and every time you grapple. Police drones come out at 32, 60 and 85 percent. If a drone catches you, or the alert reaches 100 percent, the job is over.

You get one star for finishing, one for beating the par time and one for keeping the alert under 50 percent.

Your best result for the day and your settings are saved in your browser.

## Building it yourself

You need Node.js.

```
npm install
npm run build
```

The finished game goes into the `dist` folder. To try it locally, serve that folder with any small web server, for example `python3 -m http.server` inside `dist`.

## Adding a map

1. Export the buildings for the area from overpass-turbo.eu as GeoJSON. Include building outlines, building parts, water and parks.
2. Turn the export into a map file. The box is the play area as south, west, north, east:

```
pip install shapely
python3 tools/build_city.py export.geojson public/maps/westminster.json --box 51.4955,-0.1425,51.5065,-0.1238
```

3. Add a line for it to `public/maps.json`. `waterSide` puts a river along that edge of the map (north, south, east or west):

```
{"id": "westminster", "name": "Westminster", "city": "London", "tagline": "A rooftop heist in the real Westminster.", "file": "maps/westminster.json", "waterSide": "east"}
```

Each map gets its own job every day and keeps its own best scores.

## Working on LIFT with Claude Code

These tools are made for Claude Code on your own computer. Run the commands inside the LIFT folder.

godogen gives Claude an engine guide (three.js, Godot and others) and an asset maker for images, sprites, 3D models and sounds. The asset maker needs an API key such as OPENAI_API_KEY, or an NVIDIA graphics card for the free local models.

```
npx skills add htdt/godogen
```

sprite-gen turns one picture into game sprites and clean transparent images, which suits icons and a title logo. It needs a ChatGPT (Codex) or Grok login, or an API key, to make images.

```
git clone https://github.com/aldegad/sprite-gen ~/.claude/skills/sprite-gen
pip install -e ~/.claude/skills/sprite-gen
```

Claude Code Game Studios is a separate project with skills for testing, tuning and growing a browser game. Clone it, open Claude Code inside it, then bring LIFT in with `/prototype --from <path to LIFT>`.

```
git clone https://github.com/Donchitos/Claude-Code-Game-Studios
```

godot-mcp lets Claude drive the Godot editor. It only helps if a game is built in Godot, so LIFT does not use it. It needs Godot installed.

```
claude mcp add godot -- npx @coding-solo/godot-mcp
```

## Putting it on Netlify

The `netlify.toml` file already tells Netlify to run the build and publish the `dist` folder. Connect the repository to a new Netlify site, or drag the `dist` folder onto the Netlify dashboard.

## Map data

Map data comes from OpenStreetMap and its contributors. The files in `public/maps` are made from that data and are available under the Open Database Licence (ODbL), the same as the original. See openstreetmap.org/copyright.

## The runner

The runner model and her animations (`public/assets/runner.glb` and `runner-anims.json`) are characters and motion from Adobe Mixamo, taken from the three.js examples and compressed for the web. Mixamo allows them to be used inside games and other projects, including commercial ones, but not to be handed out as files on their own. So keep them inside the game: do not offer them as a separate download or put them in an asset pack. To use your own character instead, export one from Mixamo with Idle, Walk and Run, and swap the two files.

## Made by

NV Games

Nishant Vatnal, linkedin.com/in/nishant-vatnal
