<p align="center"><a href="https://fzpkt.boryac.me/"><img src="docs/assets/readme/hero.webp" width="100%" alt="FZ Poket! A traveler and Caizong leap through a deck of Fuzhou cards"></a></p>

# FZ Poket!

**Explore Fuzhou, one card at a time.** A browser game that turns walks through Fuzhou into collectible cards and local trivia duels.

**[Play online ↗](https://fzpkt.boryac.me/)** · [简体中文](README.md) · English · [Screenshots](#gallery) · [Architecture](#architecture) · [Quick start](#start) · [Contributing](#contribute)

[![React 19](https://img.shields.io/badge/React-19-20242a?logo=react)](web/package.json)
[![Go](https://img.shields.io/badge/Go-1.27-087b91?logo=go&logoColor=white)](edge/go.mod)
[![Rust](https://img.shields.io/badge/Rust-stable-85482e?logo=rust)](engine/Cargo.toml)
[![AGPL v3](https://img.shields.io/badge/license-AGPL_v3-486532)](LICENSE)

Start with an egret’s flight over Fuzhou and light the lantern to open the first chapter. In the city, pick a landmark on the map and visit it in person. Back home, pack lunch for your roommate Caizong and wait for a postcard from his next trip. The game interface is in Simplified Chinese.

| [Cards](edge/internal/api/content/cards.json) | [Trivia](edge/internal/battle/content/questions.json) | [Travel regions](caizong/src/game/data.ts) | [Story](shared/story.json) | [UR events](docs/caizong-expansion/ur-bridge.md) |
| :---: | :---: | :---: | :---: | :---: |
| **63** cards | **600** questions · 6 topics | **13** regions | **5** acts | **5** hidden events |

## From streets to cards

| Explore on foot | Duel with your deck |
| --- | --- |
| [![Location visits and pack opening poster](docs/assets/readme/exploration.webp)](docs/assets/readme/exploration.webp) | [![Deck building and quiz battle poster](docs/assets/readme/battle.webp)](docs/assets/readme/battle.webp) |
| Read a landmark’s story and stay inside its geofence for the required time to earn a pack. Tear the seal and turn each card over to discover its art and history. | Choose cards for your team and challenge another player on local history, people, landmarks, living heritage, food and customs. |
| **Travels with Caizong** | **The lantern story** |
| [![Caizong’s courtyard and travel postcards poster](docs/assets/readme/companion.webp)](docs/assets/readme/companion.webp) | [![Egret and lantern poster](docs/assets/readme/story.webp)](docs/assets/readme/story.webp) |
| Sign in and open 养成 to grow vegetables, cook and pack a bag. Home upgrades expand the travel range. Specific UR cards unlock special encounters. | Rotate the lantern to choose a chapter, step into the illustrated scroll and replay completed chapters in full. |

> Location permission is required for visit rewards. Camera access is optional for souvenir photos. Cards enter your collection as soon as a pack opens, even if you leave during the reveal. You can open another pack from the results screen.

<a id="gallery"></a>

## Gameplay screenshots

From left to right, the map, card reveal, rare card inspection and battle setup. Select any image to enlarge it.

<p><a href="docs/assets/readme/screenshots/map.webp"><img src="docs/assets/readme/screenshots/map.webp" width="24%" alt="Map of Three Lanes and Seven Alleys"></a> <a href="docs/assets/readme/screenshots/reveal.webp"><img src="docs/assets/readme/screenshots/reveal.webp" width="24%" alt="Card reveal"></a> <a href="docs/assets/readme/screenshots/card.webp"><img src="docs/assets/readme/screenshots/card.webp" width="24%" alt="Waterside theater card"></a> <a href="docs/assets/readme/screenshots/quiz.webp"><img src="docs/assets/readme/screenshots/quiz.webp" width="24%" alt="Battle setup"></a></p>


<details>
<summary>View the story, travels and collection</summary>

<p><a href="docs/assets/readme/screenshots/lantern.webp"><img src="docs/assets/readme/screenshots/lantern.webp" width="49%" alt="Light the lantern"></a> <a href="docs/assets/readme/screenshots/chapter.webp"><img src="docs/assets/readme/screenshots/chapter.webp" width="49%" alt="Act I"></a></p>

<p><a href="docs/assets/readme/screenshots/home.webp"><img src="docs/assets/readme/screenshots/home.webp" width="49%" alt="Furnished home"></a> <a href="docs/assets/readme/screenshots/departure.webp"><img src="docs/assets/readme/screenshots/departure.webp" width="49%" alt="Setting off"></a></p>

<p><a href="docs/assets/readme/screenshots/yard.webp"><img src="docs/assets/readme/screenshots/yard.webp" width="32%" alt="Garden"></a> <a href="docs/assets/readme/screenshots/travel.webp"><img src="docs/assets/readme/screenshots/travel.webp" width="32%" alt="Travel map"></a> <a href="docs/assets/readme/screenshots/album.webp"><img src="docs/assets/readme/screenshots/album.webp" width="32%" alt="Postcard album"></a></p>


</details>

<details>
<summary>Collector poster</summary>

<p align="center"><img src="docs/assets/readme/poster.webp" width="440" alt="FZ Poket motorcycle poster"></p>

</details>

<a id="architecture"></a>

## Architecture

```mermaid
flowchart LR
    Web["React · TypeScript"] -->|iframe| CZ["Caizong · Canvas 2D"]
    Web -->|HTTP / SSE| Edge["Go · Edge"]
    CZ -->|HTTP| Edge
    Edge -->|HTTP| Engine["Rust · fz-service"]
    Edge --> DB[(SQLite)]
    Admin["Admin UI"] --> API["Admin server"]
    API -->|Internal API| Edge
```

| Module | Responsibility |
| --- | --- |
| [web](web/) · [assets3d](assets3d/) | React 19, TypeScript and Vite power the client. The story loads Three.js and React Three Fiber on demand, displaces mesh vertices with depth maps, pauses rendering offstage and falls back to 2D without WebGL. |
| [caizong](caizong/) | A same-origin iframe shares the player account. A Canvas 2D sprite atlas animates the character. Furniture, actors and touch targets share scene coordinates. |
| [edge](edge/) | Go serves the clients and handles sessions, battles and saves. A [single transaction](edge/internal/store/settle.go) awards the entire pack, rolls back failures and prevents duplicate grants on retries. |
| [engine](engine/) · [shared](shared/) | The Rust engine handles draws, pity rules and geofencing. Shared files include the [API contract](shared/openapi.yaml), [drop rates](shared/odds.json) and story configuration. |
| [admin-web](admin-web/) · [admin-server](admin-server/) | An independent admin service calls the internal Edge API. Edge owns writes to game data. |

<a id="start"></a>

## Quick start

Install Git, Node.js 24 with npm, Go 1.27 and stable Rust with Cargo to match CI. Run these commands on a trusted network.

```bash
git clone https://github.com/Boryac/fz-poket.git
cd fz-poket
npm ci
npm run lan -- --build
```

Open the [local game](http://localhost:8080/). The [launcher](scripts/serve-lan.mjs) builds both game clients and starts Go and Rust. The web server listens on `0.0.0.0:8080` and the engine on `127.0.0.1:8090`. Saves persist in `data/fz.db`. Press Ctrl+C to stop.

Mobile location and camera access require trusted HTTPS. For LAN testing use `npm run lan:https -- --build`. See the [development guide](docs/development.md) for certificate requirements.

<a id="contribute"></a>

## Development and contributions

```bash
npm run check
npm test
npm run test:caizong
go -C edge test ./...
cargo test --manifest-path engine/Cargo.toml --workspace
```

For [issues](https://github.com/Boryac/fz-poket/issues), include reproduction steps, device and browser versions. Describe the motivation and test results in your PR. Include portrait and landscape screenshots for UI changes. Redact accounts, precise locations and credentials.

- [Development and testing](docs/development.md) · [Scripts](scripts/) · [Contract and E2E tests](tests/)
- [Deployment](DEPLOY.md) · [Operations](docs/operations.md) · [Admin architecture](docs/admin-portal-architecture.md)
- [Shared economy](docs/economy-fusion.md) · [Companion module](caizong/README.md) · [Lantern rendering](docs/perf/lantern-cinema.md)
- [Dependency decisions](docs/dependency-decisions.md) · [Implementation notes and limitations](docs/prd-deviation.md)

## License

The project uses the [GNU AGPL v3](LICENSE). Check the applicable source and license notices before reusing fonts, illustrations, audio or third-party assets.
