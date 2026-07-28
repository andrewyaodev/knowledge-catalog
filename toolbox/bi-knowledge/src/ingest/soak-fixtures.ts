/**
 * Deterministic fixture bank the soak corpus generator (`soak.ts`) draws
 * from to synthesize Markdown content without ever invoking a real Copilot
 * session. This is a runtime TypeScript mirror of
 * `tests/fixtures/ingest/recorded-responses.json` (kept as a committed,
 * human-readable reference copy of the same content): `tsconfig.json`'s
 * `rootDir: "src"` does not allow importing JSON from outside `src/`, so the
 * content actually consumed at runtime lives here instead.
 *
 * None of this text is read from the network or a live Copilot session --
 * every string below is fixed, reviewed, and safe (no secrets, no active
 * content, no words the safety/validation scanners in `safety.ts` or
 * `conversion.ts` would ever flag).
 */

/** One recorded "image conversion" scenario: the structured evidence Copilot would have recorded plus the Markdown narrative built from it. */
export interface SoakImageScenario {
  readonly kind: string;
  readonly visibleText: readonly string[];
  readonly nodes: readonly string[];
  readonly connections: ReadonlyArray<{ from: string; to: string; label: string | null }>;
  readonly groups: ReadonlyArray<{ name: string; members: readonly string[] }>;
  readonly narrative: string;
  /** Set only for scenarios whose `image_analysis` evidence alone would otherwise trip `validateConversionContent`'s "identifies nodes with no accounted relationships" rule. */
  readonly uncertainty?: string;
}

export const SOAK_TITLES: readonly string[] = [
  "Quarterly Revenue Summary",
  "Server Infrastructure Migration Plan",
  "Customer Support Ticket Trends",
  "Data Warehouse Schema Overview",
  "Employee Onboarding Checklist",
  "Vendor Contract Renewal Notes",
  "Marketing Campaign Retrospective",
  "Product Roadmap Q3",
  "Security Incident Postmortem",
  "Facilities Maintenance Log",
  "Sales Pipeline Review",
  "Compliance Audit Findings",
  "Network Topology Diagram Notes",
  "Release Train Schedule",
  "Warehouse Inventory Reconciliation",
  "Customer Satisfaction Survey Results",
  "Cloud Cost Optimization Report",
  "Team Retrospective Notes",
  "API Deprecation Timeline",
  "Training Curriculum Outline",
  "Regional Distribution Metrics",
  "Executive Offsite Agenda",
  "Backup Restore Drill Summary",
  "Supplier Performance Scorecard",
];

export const SOAK_PARAGRAPHS: readonly string[] = [
  "Quarterly revenue increased across every region as new subscription tiers attracted enterprise accounts. The finance team attributed the gain to renewed contracts and reduced churn among mid market customers. Forecasts for the next quarter remain cautiously optimistic given seasonal demand patterns.",
  "The infrastructure team completed the first stage of the server migration ahead of schedule. Legacy virtual machines were decommissioned once the replacement cluster passed every validation check. Remaining downstream services will move during the next maintenance window.",
  "Support ticket volume rose slightly during the release week but resolution time held steady. Most tickets concerned onboarding questions rather than product defects. The team plans to expand the knowledge base to reduce repeat questions.",
  "The data warehouse schema was reorganized to separate raw, cleaned, and aggregated layers. Analysts reported faster query times after the change. Documentation was updated so new hires can navigate the layers without assistance.",
  "New employees completed orientation sessions covering benefits, tooling, and reporting lines. Managers scheduled follow up check ins for the first thirty days. Feedback from the latest cohort was largely positive.",
  "The vendor contract renewal introduced updated service level commitments. Procurement negotiated a modest discount tied to multi year terms. Legal confirmed the revised terms align with existing policy.",
  "The marketing campaign retrospective highlighted strong engagement on social channels. Conversion rates varied widely between regions, prompting a deeper segmentation study. The team recommended reallocating budget toward the top performing channel.",
  "The product roadmap for the third quarter emphasizes reliability improvements over new features. Stakeholders agreed to defer two lower priority items to the following quarter. A revised timeline will be shared after leadership review.",
  "The security incident postmortem documented the timeline from detection through remediation. Root cause analysis pointed to a misconfigured access rule rather than external compromise. Preventive controls were added to catch similar misconfigurations earlier.",
  "Facilities logged routine maintenance across the building including elevator inspection and lighting replacement. No safety issues were identified during the walkthrough. The next inspection is scheduled for the following quarter.",
  "The sales pipeline review showed a healthy mix of new and renewal opportunities. Deal velocity improved after the introduction of a streamlined approval workflow. Leadership asked for continued tracking of the average deal cycle.",
  "The compliance audit findings noted minor documentation gaps but no material control failures. Remediation owners were assigned for each finding with target completion dates. A follow up review will confirm closure.",
  "The network topology notes describe the layout of core switches, edge routers, and redundant links. Recent capacity additions reduced peak utilization on the busiest segment. Future work will focus on further redundancy for the secondary site.",
  "The release train schedule lists upcoming deployment windows for each service team. Coordination meetings are held weekly to confirm readiness. Any team requesting a delay must notify the release manager in advance.",
  "Warehouse inventory reconciliation identified a small variance between recorded and physical counts. The discrepancy was traced to a labeling error during receiving. Process changes were introduced to prevent recurrence.",
  "The customer satisfaction survey results showed steady improvement over the previous period. Respondents praised faster response times but asked for clearer status updates. The team will pilot a new notification feature next quarter.",
  "The cloud cost optimization report identified several underutilized resources across environments. Rightsizing recommendations were implemented for the largest contributors. Projected savings will be reviewed again after the next billing cycle.",
  "The team retrospective surfaced both wins and friction points from the last sprint. Everyone agreed the revised planning format helped reduce mid sprint scope changes. Action items were assigned with clear owners and deadlines.",
  "The API deprecation timeline gives downstream teams a multi month window to migrate. Early adopters already validated the replacement endpoints in staging. A final reminder will go out one month before the cutover date.",
  "The training curriculum outline covers foundational skills before moving into advanced topics. Each module includes a short assessment to confirm understanding. Feedback from the pilot cohort will shape the next revision.",
  "Regional distribution metrics highlighted uneven demand across fulfillment centers. Two centers operated near capacity while others had room to spare. A rebalancing plan was proposed for the upcoming planning cycle.",
  "The executive offsite agenda includes strategy discussions, team building, and a planning workshop. Facilitators prepared pre reading material for every attendee. A summary will be distributed to the broader organization afterward.",
  "The backup restore drill completed within the target recovery window. Two minor configuration issues were identified and corrected immediately. The drill will be repeated on a quarterly cadence going forward.",
  "The supplier performance scorecard tracked on time delivery and quality metrics across the vendor list. Two suppliers fell below the agreed threshold and will receive a formal improvement plan. The remaining vendors met or exceeded expectations.",
];

/** Each group is five interchangeable words/phrases; near-duplicate pairs substitute `group[0]` for `group[1]` to differ by exactly one token. */
export const SOAK_SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["increased", "grew", "rose", "expanded", "climbed"],
  ["team", "group", "unit", "squad", "crew"],
  ["customer", "client", "account holder", "subscriber", "patron"],
  ["report", "summary", "overview", "writeup", "brief"],
  ["issue", "problem", "defect", "fault", "concern"],
  ["plan", "strategy", "roadmap", "blueprint", "outline"],
  ["review", "assessment", "evaluation", "audit", "appraisal"],
  ["notes", "remarks", "observations", "annotations", "commentary"],
  ["schedule", "timeline", "calendar", "agenda", "itinerary"],
  ["migration", "transition", "move", "cutover", "changeover"],
  ["completed", "finished", "concluded", "wrapped up", "closed out"],
  ["identified", "found", "detected", "spotted", "uncovered"],
  ["improved", "strengthened", "enhanced", "upgraded", "bolstered"],
  ["quarter", "period", "cycle", "term", "interval"],
  ["region", "territory", "area", "zone", "district"],
];

export const SOAK_IMAGE_SCENARIOS: readonly SoakImageScenario[] = [
  {
    kind: "flowchart-clear",
    visibleText: ["Start", "Validate Input", "Process Order", "End"],
    nodes: ["Start", "Validate Input", "Process Order", "End"],
    connections: [
      { from: "Start", to: "Validate Input", label: null },
      { from: "Validate Input", to: "Process Order", label: "valid" },
      { from: "Process Order", to: "End", label: null },
    ],
    groups: [],
    narrative:
      "The flow begins at Start, proceeds through input validation and order processing, and terminates at End.",
  },
  {
    kind: "flowchart-ambiguous",
    visibleText: ["Step A", "Step B"],
    nodes: ["Step A", "Step B"],
    connections: [],
    groups: [],
    narrative:
      "Two labeled steps appear in the diagram but no connecting arrow is visible between them.",
    uncertainty:
      "The relationship between Step A and Step B is not visually clear from the source image.",
  },
  {
    kind: "photo-plain",
    visibleText: ["Welcome to the Annual Conference"],
    nodes: [],
    connections: [],
    groups: [],
    narrative:
      "A conference welcome banner is shown against a plain background with no diagram elements.",
  },
  {
    kind: "grouped-diagram",
    visibleText: ["Team A", "Team B", "Shared Services"],
    nodes: ["Team A", "Team B", "Shared Services"],
    connections: [
      { from: "Team A", to: "Shared Services", label: null },
      { from: "Team B", to: "Shared Services", label: null },
    ],
    groups: [{ name: "Delivery Organization", members: ["Team A", "Team B"] }],
    narrative:
      "Two delivery teams both depend on a shared services group shown at the bottom of the diagram.",
  },
];
