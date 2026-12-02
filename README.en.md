# overkill

[简体中文](README.md) · [Play online](https://baobao1996121.github.io/overkill/?lang=en)

Read a business request, build a flow that passes every test case, and see what you can trim. Ten puzzles start with reading a photo of a warranty form, add policy lookup, memory, restart recovery, and external APIs, then let you simplify an overbuilt design.

![Desktop canvas showing separate photo and PDF branches that join to produce a receipt](docs/v2-desktop.png)

## How to play

1. Choose a puzzle and read the request and its limits. Each progression puzzle highlights what changed.
2. Use **+** on the canvas to add a step. The **+** beside a block adds a branch. Choose whether to run all branches or pick one by condition. Use **Optional setup** if the flow needs memory across requests or must resume after a restart.
3. Check two approach cards to compare their costs, trade-offs, and test case results at that placement. Select a test case in the request to highlight the route it takes.
4. Select **Submit** to see which cases failed, which cost decides the ranking, and what would break if you removed a step. Expand a recommended design to preview it, then apply it if you like. Share a link, download a share card, or export an architecture brief.

The desktop canvas runs left to right. With a block focused, press Tab to add a step, Enter to add a branch, or `/` to search. On a phone, build from top to bottom, tap **+** to place a card, and hold its handle to drag it.

<details>
<summary>Mobile canvas</summary>

![Mobile canvas with a vertical flow and two branches](docs/v2-mobile.png)

</details>

## Six kinds of approaches

| Category | Example approaches |
| --- | --- |
| Input parsing | Extract selectable PDF text, read scanned images, preserve table layout |
| Models and routing | Apply explicit rules, return fixed fields, escalate hard requests to a stronger model |
| Knowledge | Look up a ticket by number, search for policy keywords, search by meaning |
| Memory | Keep the current conversation, save fields by account, extract preferences from history |
| Tools and execution | Call an API from code, let a model choose a tool, confirm and prevent duplicate writes |
| Runtime | Run a fixed flow, save checkpoints, resume work and waits after a restart |

Place approaches on the canvas. Open-source projects are listed under their approaches. A puzzle asks for a specific project when it affects scoring. Published metrics link to their evidence and verification date. Metrics without evidence show **Unmeasured**. In-game fees, capacity, and latency use the puzzle's simulated deployment.

## Scoring and recommendations

Every case must meet the capability, ordering, traffic, per-request budget, and P95 requirements. Once all cases pass, the puzzle compares costs in order. The default order is added stateful services, average request cost, P95 latency, and block count. The first difference decides the ranking. A passing design earns one star if removing a part reduces its cost, two stars if no single removal does, and three stars if it matches or beats the recommendation.

At build time, an offline search explores each puzzle's allowed designs using the same scoring function as player submissions. The **Proven optimal** label requires the search to finish. All tied designs are available. A player who submits a cheaper passing design earns the **Beat the recommendation** badge, and the puzzle's optimal label is suspended for the current page session.

![Results explain the cost behind the rating. Two comparison cards show the parameters and case outcomes for their current placement](docs/v2-results-and-compare.png)

## Contribute a puzzle or project

- Add the business facts, numeric limits, and five to eight weighted test cases to the [puzzle data](app/data/puzzles.v2.json). Include examples of an overbuilt design and one with a missing requirement. Supply both languages.
- Add the public repository, license, release, and verification sources to the [project data](app/data/projects.v2.json). Link the project from an entry in the [approach data](app/data/approaches.v2.json).
- Rerun the solver regressions and review whether the optimal designs and close alternatives make engineering sense. See the [contribution guide](CONTRIBUTING.md) for fields and the radar workflow.

## Run locally

Use Node.js 22.13 or later and npm.

```sh
cd app
npm ci
npm run dev
npm test
npm run build
```

Open the address printed in the terminal. Production builds use the `/overkill/` prefix.

[MIT License](LICENSE)
