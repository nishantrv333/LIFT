# LIFT 

Link - https://liftnv.netlify.app/  

A rooftop heist game set in the real City of London.

Every day there is a new job. A firm keeps something valuable in a vault on its roof. You start on the street, get up onto the rooftops, crack the vault and carry the loot to a pickup point somewhere else in the Square Mile. The streets are the same every day. The job is not.

The map is built from real OpenStreetMap buildings, so the streets, the shapes of the buildings and their heights match the real place. The firms and the loot are made up.

## How to play

Open the game in any modern browser on a phone or a computer. There is nothing to install.

On a phone, your left thumb moves you and dragging on the right side turns the camera. Use the Jump and Grapple buttons on the right.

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

To make the map for a different area, export the buildings from overpass-turbo.eu as GeoJSON and run:

```
pip install shapely
python3 tools/build_city.py export.geojson public/city.json
```

The play area box is set near the top of `tools/build_city.py`.

## Putting it on Netlify

The `netlify.toml` file already tells Netlify to run the build and publish the `dist` folder. Connect the repository to a new Netlify site, or drag the `dist` folder onto the Netlify dashboard.

## Map data

Map data comes from OpenStreetMap and its contributors. The file `public/city.json` is made from that data and is available under the Open Database Licence (ODbL), the same as the original. See openstreetmap.org/copyright.

## Made by

NV Games

Nishant Vatnal, linkedin.com/in/nishant-vatnal
