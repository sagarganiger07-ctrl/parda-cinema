# Parda Cinema

**Live: https://parda-cinema.vercel.app**

![The SMG hall, rendered in Blender](docs/smg-hall.jpg)

A 3D cinema booking demo. Three halls (SMG, Prism, Grand), three original films, 1,166 seats. Point at any seat to see a live view from it, or sit in it and look round.
Walk with W A S D or the on-screen pad. In a seat, the arrows move you to the next free one.
There is no server: occupancy is generated, bookings stay in the visitor's browser, and no payment is taken.

## Run

    npm install
    npm run dev      # http://localhost:5183
    npm run build    # static site in dist/, upload it to any web host
    npm test

## Change things

| What | Where |
|---|---|
| Films, synopses, show times, ticket colours | `src/films.js` |
| Seat classes, prices, seat plan | `src/layout.js` (changing seat positions needs a rebake) |
| Halls, seats, lights | `blender/hall.py`, `blender/seat.py` |
| Trailers | `blender/film.py` |

## Rebuild the 3D (Blender 5.3)

    node blender/dump_layout.mjs
    blender -b -P blender/seat.py -- <tmp>
    blender -b -P blender/hall.py -- prism build <tmp>
    blender -b -P blender/hall.py -- prism bake:house,neon,mood,scr0,scr1,scr2 <tmp>
    python blender/pack.py <tmp> prism
    blender -b -P blender/film.py -- orbit <frames> 0 240
    python blender/encode.py <frames> orbit

Repeat for `smg`, `grand`, `lamp` and `salt`. Python needs opencv-python, pillow and imageio-ffmpeg.

## How the light works

Blender bakes six separate light groups per hall: house, neon, mood, and the left, centre and right thirds of the screen.
The site samples the playing film and multiplies its colours into those bakes, so the picture lights the room with real bounced light.

## Credits

Typeface: Anek by Ek Type (SIL Open Font License). 3D: three.js (MIT). QR: qrcode-generator (MIT). Films, models and halls are original.
