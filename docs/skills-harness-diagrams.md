# Audit examination as Claude Code skills: folder and harness diagrams

Diagrams of the Claude Code skills as the developer and evaluation tool (ADR 0003, superseding the Nov 17 skills-first design of ADR 0002): a thin command-line wrapper over the engine in `web/src/lib/engine`, which the web platform uses too. Terms follow `CONTEXT.md`. Rule throughout: the engine computes every amount; agents only map, classify, explain and draft (ADR 0001).

1. [Engagement folder](#1-engagement-folder)
2. [Harness files in the repo](#2-harness-files-in-the-repo)
3. [Agent harness structure](#3-agent-harness-structure)
4. ["Audit start" run sequence](#4-audit-start-run-sequence)
5. [Trade receivables rollforward check](#5-trade-receivables-rollforward-check)

---

## 1. Engagement folder

One folder per engagement, gitignored. The auditor uploads into `shared/` and the line-item folders. Agents write only the side files (after the auditor confirms) and scratch files in `drafts/`; the CLI writes runs, adjustments and the status page. Runs are never edited.

```mermaid
flowchart LR
    ENG["engagements/client-FYE/"]

    ENG --> SET["engagement.md<br/>year-end · framework · presentation unit ·<br/>performance materiality · clearly trivial ·<br/>fluctuation % and amount"]
    ENG --> SH["shared/"]
    ENG --> REV["revenue/<br/>(cycle)"]
    ENG --> SIDE["dispositions.json<br/>adjustments.json"]
    ENG --> ADJ["adjusted-statements.md / .xlsx<br/>(from the latest examined run)"]
    ENG --> DR["drafts/<br/>scan · preview · narratives"]
    ENG --> RUNS["runs/"]

    SH --> SH1["current-tb.xlsx<br/>prior-year-tb.xlsx"]
    SH --> SH2["journals/<br/>1 file or 12 monthly files"]
    SH --> SH3["client-statements.docx<br/>prior-year-statements.docx"]
    SH --> SH4["account-map.json · column-map.json<br/>(confirmed by auditor)"]

    REV --> AR["trade-receivables/<br/>(line item)"]
    REV --> RV["revenue/<br/>(line item)"]
    REV --> IL["impairment-loss/<br/>(line item, no files)"]

    AR --> AR1["aged-listing.xlsx<br/>schedule.xlsx (optional)<br/>provision-matrix.xlsx (optional)"]
    AR --> AR4["confirmations.json<br/>column-map.json"]
    RV --> RV1["schedule.xlsx (optional)"]

    RUNS --> RUN["run-id/"]
    RUN --> R1["flags.md"]
    RUN --> R2["workpapers.xlsx"]
    RUN --> R3["run.json<br/>result · files and hashes ·<br/>settings · preparation · narratives"]

    classDef auditor fill:#e8f0fe,stroke:#4a6fa5
    classDef agent fill:#fff4e5,stroke:#b7791f
    classDef immutable fill:#eeeeee,stroke:#777777
    class SET,SH1,SH2,SH3,AR1,RV1 auditor
    class SH4,AR4,SIDE,DR agent
    class R1,R2,R3 immutable
```

Legend: blue = uploaded or set by the auditor · amber = written after the auditor confirms (or scratch) · grey = run output, never edited.

---

## 2. Harness files in the repo

Where the skills, agents, CLI and engine live. Adding a cycle means adding its checks to the engine, its slots to the folder layout, one agent and its line-item skills; the orchestrator does not change.

```mermaid
flowchart LR
    CL[".claude/"]
    WEB["web/"]

    CL --> SK["skills/"]
    CL --> AG["agents/"]
    SK --> AS["audit-start/<br/>SKILL.md (orchestrator)<br/>references/engagement-folder.md"]
    SK --> TR["trade-receivables/<br/>SKILL.md (line-item skill)<br/>references/ifrs-rules.md · procedures.md"]
    SK --> RS["revenue/<br/>SKILL.md (line-item skill)"]
    SK --> IS["impairment-loss/<br/>SKILL.md (line-item skill)"]
    AG --> RCA["revenue-cycle.md<br/>(cycle agent)"]

    WEB --> CLI["scripts/audit-cli.ts<br/>scan · preview · run · status ·<br/>adjust · fixtures · check<br/>scripts/serve-status.mjs"]
    WEB --> FOL["src/lib/folder/<br/>folder → engine input · run records ·<br/>flags.md · status page · adjustments"]
    WEB --> ENGN["src/lib/engine/<br/>every check, the stop rule,<br/>statements, fixtures"]
    WEB --> XP["src/lib/export/workpapers.ts"]
    CLI --> FOL --> ENGN
    FOL --> XP
```

---

## 3. Agent harness structure

Who calls whom, and what each reads and writes. Agents never produce an amount: every number comes from the engine.

```mermaid
flowchart TB
    AUD(["Auditor"])

    subgraph ORCH["Orchestrator: audit-start skill (main conversation)"]
        O1["scan: missing files · file problems ·<br/>column and account mappings ·<br/>lines to classify"]
        O3["Batch judgments for the auditor"]
        O4["preview: the result a run would record"]
        O5["Narratives for items no cycle owns"]
        O6["run: permanent run record ·<br/>draft proposed adjustments · adjust"]
    end

    subgraph RC["Revenue cycle agent (subagent, own context, no commands)"]
        C1["classify: suggest categories"]
        C2["explain: narratives and judgments"]
        subgraph LIS["Line-item skills (judgment only)"]
            L1["Trade receivables"]
            L2["Revenue"]
            L3["Impairment loss"]
        end
    end

    subgraph CLI["CLI over the engine — every amount"]
        S1["Read files through<br/>column map + account map"]
        S2["Rollforwards · cross-checks ·<br/>provision matrix · candidates"]
        S3["Stop rule · statements ·<br/>flag ranking · fluctuations"]
    end

    FS[("Engagement folder")]

    AUD -->|"audit start"| O1
    O1 -->|"pending lines"| C1
    C1 --> LIS
    C1 -->|"suggestions"| O3
    O1 -->|"mappings"| O3
    O3 <-->|"confirm / change / defer"| AUD
    O3 -.->|"write column-map, account-map,<br/>confirmations"| FS
    O3 --> O4
    O4 -->|"preview"| C2
    C2 --> LIS
    C2 -->|"narratives (no amounts)"| O5 --> O6
    O6 -->|"outcome · flags"| AUD
    AUD -->|"accept / reject flags"| O6
    O1 & O4 & O6 --> CLI
    FS -.->|"read"| S1
    O6 -.->|"write runs/, adjustments.json,<br/>adjusted statements"| FS
```

---

## 4. "Audit start" run sequence

One run, from the auditor's command to adjusted statements.

```mermaid
sequenceDiagram
    autonumber
    actor A as Auditor
    participant O as Orchestrator (audit-start)
    participant F as Engagement folder
    participant E as CLI over the engine
    participant C as Revenue cycle agent

    A->>O: "audit start"
    O->>E: status --open --live
    O->>E: scan
    E->>F: Read engagement.md, files, side files
    E-->>O: Missing files, file problems, column proposals, accounts to map, lines to classify
    O-->>A: Missing files and problems (named)
    O-->>A: Column and account mappings (one batch)
    A->>O: Confirm or change
    O->>F: Save column-map.json, account-map.json
    O->>C: classify (scan file)
    C-->>O: Suggested categories with reasoning (no amounts)
    O-->>A: Lines to classify (one batch)
    A->>O: Confirm, change or defer
    O->>F: Save confirmations.json
    O->>E: preview
    E-->>O: The result a run would record
    O->>C: explain (preview file)
    C-->>O: Narratives and judgments, keyed by flag
    O->>E: run --narratives
    E->>F: Write runs/run-id (run.json, flags.md, workpapers.xlsx), status.html
    alt Any non-zero difference before the statements
        O-->>A: Stopped: every difference reported, statements not examined
    else Nothing differs
        O-->>A: Statements examined: statement differences, ranked judgement flags
    end
    A->>O: Accept or reject flags (reason for each rejection)
    O-->>A: Draft proposed adjustments (accounts suggested, amounts from the run)
    A->>O: Confirm adjustments
    O->>E: adjust add, adjust apply
    E->>F: adjustments.json, adjusted-statements.md and .xlsx
```

---

## 5. Trade receivables rollforward check

The check inside the engine's revenue cycle: last year's audited closing as the opening, the whole year's AR journal lines as movements, and the rebuilt closing compared with the client's closing balances.

```mermaid
flowchart TB
    PY["Prior-year audited TB<br/>closing AR + loss allowance"] --> OPEN["Opening balances"]
    SCHO["Schedule opening"] --> CHK0{"Schedule opening =<br/>PY audited closing?"}
    OPEN --> CHK0

    JE["Year's AR journal lines<br/>+ every line of their entries"] --> RULE{"Placed by rule?<br/>(other side of the entry)"}
    RULE -- yes --> MOV
    RULE -- no --> SKILL["Trade receivables skill<br/>suggests category"] --> CONF{"Auditor confirms"}
    CONF -- confirmed --> MOV
    CONF -- deferred --> UNC["Unclassified<br/>(flags say they rest on it)"] --> MOV

    subgraph MOV["Movements (engine)"]
        G["Gross AR<br/>+ credit sales − receipts − credit notes<br/>− write-offs ± FX ± reclassifications ± unclassified"]
        AL["Loss allowance<br/>+ impairment charge − reversals<br/>− write-offs used ± FX"]
    end

    OPEN --> MOV
    MOV --> RB["Rebuilt closing<br/>gross · allowance · net"]

    RB --> K1{"= schedule closing?"}
    RB --> K2{"= TB?"}
    RB --> K3{"Gross = aged listing total?"}
    RB --> K4{"Allowance = provision matrix<br/>re-performed?"}
    RB --> K5{"Net = statements?<br/>(after stop rule)"}

    K1 & K2 & K3 & K4 & K5 & CHK0 -- difference --> DC["Difference candidates (engine)<br/>single line · sign flip (2×) · transposition (÷9) ·<br/>lines missing from schedule or journals ·<br/>entries outside period · missing month ·<br/>unclassified lines · typed-over formula · opening"]
    DC --> NAR["Trade receivables skill writes narrative<br/>quoting entry numbers, or 'no explanation found'"]
    NAR --> FLAG["Flag: amount · source rows ·<br/>difference (stop rule) or judgement flag (ranked vs PM / CT)"]
```
