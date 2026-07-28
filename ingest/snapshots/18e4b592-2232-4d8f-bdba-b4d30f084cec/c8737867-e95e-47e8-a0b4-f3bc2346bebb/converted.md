# Customer Journey Ads KPI Flow

## Visible text

- General
- Conv.
- Cloud AI
- SVA
- CAI
- Deflection Bot
- Bots
- CSDQ
- APL
- CSAI
- Advocates
- CSAT Response Rate
- NPS
- Resolution Rate
- FCR %
- Helped Resolve %
- Impression
- Click Through Rate
- Offered (Queue)
- Service Level
- Abandon Rate (Queue)
- Avg. Wait Time (Sec)
- Handled
- Avg. Handled Time
- Leads
- Abandon Rate (Disposition)
- Lead Creation %
- Sales Prospect CSAT
- Sales Prospect %
- Sales Prospect
- Non Sales Prospect
- Non Sales Prospect %
- Non Sales Prospect CSAT
- Attach Win Rate
- Attach Rate
- Attach SQOs
- Engage to Win
- Single Touch
- %TrialToPaid
- %Activation
- Azure Direct Sales
- Direct Sales Leads
- Direct SQO
- DS Wins
- DS Won Rev.
- TQL
- Feedback
- Feedback Completed %
- Infl. SQO
- Disqualified TQL
- Infl. Wins
- Infl. Won Rev.
- Partner
- Decline % (Partner)
- Open % (Partner)
- SLA (Hrs)
- 48hr SLA % (Partner)
- Internal Seller
- Infl. Disqual %
- Open % (Catcher)
- 48hr SLA % (Catcher)
- Success Rate (Offered)
- Success Rate (Handled)
- Closed Seats
- AOV
- LTV
- ROI
- Total Cost
- CCO Cost
- Non CCO Cost
- Report Specific Definitions
- Multi touch report
- Inbound Web Form

## Structured relationships

### Nodes

- Impression
- Offered (Queue)
- Handled
- Leads
- Sales Prospect
- Non Sales Prospect
- Direct Sales Leads
- Direct SQO
- DS Wins
- DS Won Rev.
- TQL
- Infl. SQO
- Disqualified TQL
- Infl. Wins
- Infl. Won Rev.
- Attach SQOs
- Engage to Win
- Single Touch
- Azure Direct Sales
- Partner
- Internal Seller
- Total Cost
- CCO Cost
- Non CCO Cost

### Connections

- Impression → Offered (Queue) — unlabeled arrow
- Offered (Queue) → Handled — unlabeled arrow
- Handled → Leads — unlabeled arrow
- Direct Sales Leads → Direct SQO — unlabeled arrow
- Direct SQO → DS Wins — unlabeled arrow into the direct-sales outcome pair
- Direct SQO → DS Won Rev. — unlabeled arrow into the direct-sales outcome pair
- TQL → Infl. SQO — unlabeled arrow
- TQL → Disqualified TQL — unlabeled downward branch
- Infl. SQO → Infl. Wins — unlabeled arrow into the influenced outcome pair
- Infl. SQO → Infl. Won Rev. — unlabeled arrow into the influenced outcome pair
- TQL → Partner — assignment branch inferred from the shared bracket
- TQL → Internal Seller — assignment branch inferred from the shared bracket
- Attach SQOs → Direct SQO — contribution inferred from the shared bracket
- Engage to Win → Direct SQO — contribution inferred from the shared bracket
- Single Touch → Direct SQO — contribution inferred from the shared bracket
- Azure Direct Sales → Direct SQO — contribution inferred from the shared bracket
- Total Cost → CCO Cost — unlabeled branch
- Total Cost → Non CCO Cost — unlabeled branch

### Groups

- Bots: Cloud AI; SVA; CAI; Deflection Bot
- Advocates: CSDQ; APL; CSAI
- CSAI measures: CSAT Response Rate; NPS; Resolution Rate; FCR %; Helped Resolve %
- Impression measures: Click Through Rate
- Queue measures: Service Level; Abandon Rate (Queue); Avg. Wait Time (Sec)
- Handling measures: Avg. Handled Time
- Lead measures: Abandon Rate (Disposition); Lead Creation %
- Prospect classification: Sales Prospect; Non Sales Prospect
- Sales Prospect measures: Sales Prospect CSAT; Sales Prospect %
- Non Sales Prospect measures: Non Sales Prospect %; Non Sales Prospect CSAT
- Attach SQO measures: Attach Win Rate; Attach Rate
- Azure Direct Sales measures: %TrialToPaid; %Activation
- Direct sales outcomes: DS Wins; DS Won Rev.
- TQL measures: Feedback; Feedback Completed %
- Influenced outcomes: Infl. Wins; Infl. Won Rev.
- Partner measures: Decline % (Partner); Open % (Partner); SLA (Hrs); 48hr SLA % (Partner)
- Internal Seller measures: Infl. Disqual %; Open % (Catcher); SLA (Hrs); 48hr SLA % (Catcher)
- Success measures: Success Rate (Offered); Success Rate (Handled)
- Business-value measures: Closed Seats; AOV; LTV; ROI
- Cost breakdown: CCO Cost; Non CCO Cost
- Report Specific Definitions: Multi touch report; Inbound Web Form
- Mode selector: General; Conv.

## Narrative

The diagram presents an advertising customer-journey measurement model. The central operational flow runs from an impression through queue offer, handling, and lead creation, with bot and advocate touchpoints feeding the queue and handling stages. Leads are classified as sales or non-sales prospects before the diagram presents direct-sales and influenced-sales tracks. The direct track moves from Direct Sales Leads to Direct SQO and direct wins or won revenue; the influenced track moves from TQL to Infl. SQO and influenced wins or won revenue. Surrounding metric clusters measure engagement, service performance, prospect quality, seller or partner handling, success, business value, and cost.

## Uncertainty

- The large unlabeled brace after Sales Prospect and Non Sales Prospect visually introduces the downstream area, but it does not unambiguously show which classification maps to Direct Sales Leads, TQL, or both.
- Several bracket-and-proximity relationships have no arrow labels. Connections described as “inferred” record the apparent layout rather than a stated semantic label.
- The Success Rate and business-value metric boxes are positioned beside the win outcomes without explicit connecting lines, so no specific source-to-metric connection is asserted.
