# overkill

[简体中文](README.md) · [Play online](https://baobao1996121.github.io/overkill/)

Snap together agents and workflows, then find the smallest architecture that works across nine business challenges.

> Keep it simple. If three blocks do the job, leave the other nine in the box.

| Build mode | Challenge clear |
| --- | --- |
| ![Two-source RAG in Build mode](docs/build-mode.png) | ![Three-star clear in Challenge mode](docs/challenge-clear.png) |

<details>
<summary>View a sample share card</summary>

![An overkill share card with the architecture, score, and a QR code](docs/share-card.png)

</details>

## How to play

1. Pick any level on the map. All nine are open, covering cited answers, refund approval, parallel retrieval, long-term memory, read-only SQL, delegated research, human handoff, code review, and a fixed CSV conversion.
2. In Build mode, drag a block onto the track or pick it up with the plus button, then choose a landing spot. On a phone, tap the block in the bottom drawer. Connections and scores update as you build. Ask for a hint or apply the smallest suggested build and undo it to compare.
3. In Challenge mode, build first and press **Grade**. Aim to meet the hard requirements with as few blocks as possible. The map keeps your best star rating for each level in this browser.
4. Import Markdown, TXT, CSV, text PDFs, screenshots, or pasted text to make a level. Review the extracted rules before using them. Export your build as Markdown, a PNG card, or a share link that reconstructs the architecture. Shared custom levels include the name and scoring rules. Source excerpts stay in the browser.

## Why simpler wins

Start with what the business actually needs. When two designs deliver the same verifiable result, choose the one that's easier to understand and debug. It's the architecture equivalent of comparing time and space complexity when two algorithms solve the same problem. Here, the cost is the blocks and attachments you have to maintain.

## How scoring works

- **Hard requirements** must all be satisfied to clear the level. A hard conflict or exceeding the challenge budget sets the total to zero. Missing requirements and unresolved evidence also prevent a clear.
- **Path checks** follow reachable execution paths and verify that each target has its required prerequisites. Every refund path, for example, must pass approval. Some levels also check parallel joins, delegated roles, or access to memory.
- **Match range** starts at the share of requirement weight proven satisfied. The upper bound adds unverified weight. The lower bound is the total score unless a zero-score rule applies.
- **Evidence confidence** is the share of weight with firm evidence of satisfaction or conflict. The scorecard shows confidence alongside match.
- **Complexity** counts blocks and each attachment on an agent. Ties favor fewer components, then lower complexity. A clear earns three stars at a known minimum, two at one point over, and one beyond that. A cleared custom level with no proven minimum earns one star.

## Adding blocks or levels

- Add blocks to the [catalog](app/data/catalog.json), including capabilities, allowed placements, use cases, and official evidence. Add an English display name if the original is Chinese.
- Add level rules, a complexity budget, two passing builds, and counterexamples for overengineering and bypassing a hard constraint in [level data](app/data/levels.json).
- The component radar proposes release and star updates and includes a weekly candidate list for human review. See the [contribution guide](CONTRIBUTING.md) for fields, checks, and dry-run instructions.

## Run locally

Use Node.js 22 and npm.

```sh
cd app
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Use the URL printed in the terminal. Production builds are served under `/overkill/`.

## Roadmap

- Add business challenges and architecture counterexamples with more real-world constraints.
- Expand Word, PowerPoint, and Feishu Docs imports and make complex rules easier to review.
- Make it easier to compare designs and contribute shareable custom levels.

[MIT License](LICENSE)
