# Consumer Presales KPI HeatMap

## Visible text

### Title and controls

- Consumer Presales
- General
- Conv.
- Report Specific Definitions
- Sales Operations Report

### Input and channel labels

- Online Assisted Sales
- Online Assisted Revenue
- SVA
- CAI
- Bots
- Advocates
- Impressions
- Offered (Queue)
- Handled
- Created Cases

### Advocate quality metrics

- CSAT
- CSAT Response Count
- APL
- DSAT(%)
- CSDQ
- FCR %
- Help Resolved%

### Queue, handling, and case metrics

- Service Level
- Abandon Rate%
- Avg. Handled Time
- Case Creation Rate
- No Contact Cases
- No Contact %
- Non Interactive Cases
- Ghost Cases
- Escalation Count

### Prospect and sales metrics

- Sales Prospect
- Non Sales Prospect
- Sales Prospect CSAT
- Sales Prospect %
- Non Sales Prospect %
- Non Sales Prospect CSAT
- Online Assisted Sales
- Online Assisted Revenue
- POBO Orders
- POBO Revenue
- AOV
- LTV
- AOV Uplift
- AOV Assisted
- Total Orders
- LTV
- Total Revenue
- Total AOV

## Structured relationships

The central funnel is:

`Impressions -> Offered (Queue) -> Handled -> Created Cases`

Created Cases split into Sales Prospect and Non Sales Prospect. Sales Prospect feeds two commercial paths:

- `Sales Prospect -> Online Assisted Sales -> Online Assisted Revenue -> Total Orders`
- `Sales Prospect -> POBO Orders -> POBO Revenue -> Total Orders`

Total Orders branches to LTV, Total Revenue, and Total AOV.

Bots and Advocates are associated with Offered (Queue). SVA and CAI are associated with Bots. Advocate quality measures include CSAT, APL, CSDQ, CSAT Response Count, DSAT(%), FCR %, and Help Resolved%.

Service Level and Abandon Rate% qualify Offered (Queue). Avg. Handled Time qualifies Handled. Case Creation Rate, No Contact Cases, No Contact %, Non Interactive Cases, Ghost Cases, and Escalation Count qualify Created Cases.

Sales Prospect CSAT and Sales Prospect % qualify Sales Prospect. Non Sales Prospect % and Non Sales Prospect CSAT qualify Non Sales Prospect. AOV and LTV qualify Online Assisted Sales. LTV, AOV, AOV Uplift, and AOV Assisted qualify POBO Orders.

## Narrative

The heatmap presents Consumer Presales as a measurement funnel from customer impressions through offered and handled interactions to created cases. Cases are classified as sales or non-sales prospects. Sales prospects then connect to online-assisted and POBO order/revenue paths, which roll into total-order outcomes and downstream value measures.

The diagram places experience, queue, handling, case-quality, prospect, order, revenue, and value metrics beside the stage they qualify. It also distinguishes bot and advocate participation before the handled-interaction stage.

## Uncertainties

- The image does not define the abbreviations SVA, CAI, APL, or CSDQ.
- The dashed line from the upper "Online Assisted Sales" label toward Total Orders is visible, but its precise semantic meaning is not labeled.
- "General" and "Conv." appear to be view controls or tabs; the image does not explain their behavior.
