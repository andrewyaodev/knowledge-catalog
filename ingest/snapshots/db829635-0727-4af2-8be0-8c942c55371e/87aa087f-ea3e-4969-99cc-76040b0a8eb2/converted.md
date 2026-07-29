# Commercial Presales Hardware Funnel and Conversion Map

## Visible text

- Commercial Presales - Hardware
- General
- Conv.
- Net Conv. (Offered Queue)
- DS Conv. (Offered Queue)
- Net Conv. (Handled)
- DS Conv. (Handled)
- Net Conv. (Sales Prospects)
- DS Conv. (Sales Prospects)
- Created Date Wins
- Online Assisted Wins
- DS Committed SQOs
- DS Created Date Wins
- (DS + Online) Closed Date Wins
- DS Closed Date Wins
- Impression
- Offered(Queue)
- Handled
- Leads
- Sales Prospect
- Direct Sales
- Direct SQOs
- Fulfillment Leads
- Fulfillment SQOs
- Fulfillment Closed Date Wins
- TQL
- Infl. Created Date SQOs
- Infl. Closed Date Wins
- Closed Date Wins
- TQL Conv. (Sales Prospects)
- TQL Conv. (Handled)
- TQL Conv. (Offered Queue)

## Structured relationships

### Nodes

- Commercial Presales - Hardware
- General
- Conv.
- Net Conv. (Offered Queue)
- DS Conv. (Offered Queue)
- Net Conv. (Handled)
- DS Conv. (Handled)
- Net Conv. (Sales Prospects)
- DS Conv. (Sales Prospects)
- Created Date Wins
- Online Assisted Wins
- DS Committed SQOs
- DS Created Date Wins
- (DS + Online) Closed Date Wins
- DS Closed Date Wins
- Impression
- Offered(Queue)
- Handled
- Leads
- Sales Prospect
- Direct Sales
- Direct SQOs
- Fulfillment Leads
- Fulfillment SQOs
- Fulfillment Closed Date Wins
- TQL
- Infl. Created Date SQOs
- Infl. Closed Date Wins
- Closed Date Wins
- TQL Conv. (Sales Prospects)
- TQL Conv. (Handled)
- TQL Conv. (Offered Queue)

### Connections

| From | To | Label |
| --- | --- | --- |
| Impression | Offered(Queue) | flow arrow |
| Offered(Queue) | Handled | flow arrow |
| Handled | Leads | flow arrow |
| Leads | Sales Prospect | brace branch |
| Leads | Fulfillment Leads | brace branch |
| Leads | TQL | brace branch |
| Sales Prospect | Direct Sales | flow arrow |
| Direct Sales | Direct SQOs | flow arrow |
| Direct SQOs | DS Closed Date Wins | flow arrow |
| Fulfillment Leads | Fulfillment SQOs | flow arrow |
| Fulfillment SQOs | Fulfillment Closed Date Wins | flow arrow |
| TQL | Infl. Created Date SQOs | flow arrow |
| Infl. Created Date SQOs | Infl. Closed Date Wins | flow arrow |
| DS Closed Date Wins | Closed Date Wins | brace aggregation |
| Fulfillment Closed Date Wins | Closed Date Wins | brace aggregation |
| Infl. Closed Date Wins | Closed Date Wins | brace aggregation |
| Online Assisted Wins | Created Date Wins | combined contribution inferred from arrow and equation symbols |
| DS Created Date Wins | Created Date Wins | combined contribution inferred from arrow and equation symbols |
| Online Assisted Wins | (DS + Online) Closed Date Wins | combined contribution inferred from arrow and plus symbols |
| DS Closed Date Wins | (DS + Online) Closed Date Wins | combined contribution inferred from arrow and plus symbols |

### Groups

#### View controls

- General
- Conv.

#### Core funnel

- Impression
- Offered(Queue)
- Handled
- Leads

#### Direct-sales path

- Sales Prospect
- Direct Sales
- Direct SQOs
- DS Closed Date Wins

#### Fulfillment path

- Fulfillment Leads
- Fulfillment SQOs
- Fulfillment Closed Date Wins

#### Influenced path

- TQL
- Infl. Created Date SQOs
- Infl. Closed Date Wins

#### Aggregated outcome

- DS Closed Date Wins
- Fulfillment Closed Date Wins
- Infl. Closed Date Wins
- Closed Date Wins

#### Conversion callouts

- Net Conv. (Offered Queue)
- DS Conv. (Offered Queue)
- Net Conv. (Handled)
- DS Conv. (Handled)
- Net Conv. (Sales Prospects)
- DS Conv. (Sales Prospects)
- TQL Conv. (Sales Prospects)
- TQL Conv. (Handled)
- TQL Conv. (Offered Queue)

#### Date-win calculation area

- Created Date Wins
- Online Assisted Wins
- DS Committed SQOs
- DS Created Date Wins
- DS Closed Date Wins
- (DS + Online) Closed Date Wins

## Narrative

The diagram maps a Commercial Presales hardware funnel from Impression through Offered(Queue), Handled, and Leads. Leads fan into three color-coded paths. The direct-sales path runs through Sales Prospect, Direct Sales, and Direct SQOs to DS Closed Date Wins. The fulfillment path runs through Fulfillment Leads and Fulfillment SQOs to Fulfillment Closed Date Wins. The influenced path runs through TQL and Infl. Created Date SQOs to Infl. Closed Date Wins. A right-side brace visually aggregates the three closed-date win paths into Closed Date Wins.

White conversion callouts and thin guide lines span different funnel intervals for net, direct-sales, and TQL conversion views. A separate orange calculation area shows Created Date Wins, Online Assisted Wins, DS Committed SQOs, DS Created Date Wins, DS Closed Date Wins, and (DS + Online) Closed Date Wins, with arrows and arithmetic symbols indicating combinations. The upper-right “General” and “Conv.” labels appear as view controls or legend tabs.

## Warnings

- Several upper conversion guide lines and arithmetic symbols are unlabeled, so only visually clear funnel arrows and explicitly qualified inferred combinations are recorded as connections.

## Uncertainties

- The thin guide lines around the Net Conv., DS Conv., and TQL Conv. callouts have no arrowheads or formulas; their exact numerator, denominator, and endpoint semantics are not stated.
- The thick arrows and arithmetic symbols around Created Date Wins are stylized and partly overlap; combining Online Assisted Wins with DS Created Date Wins is inferred from their placement rather than an explicit formula.
- Combining Online Assisted Wins with DS Closed Date Wins into (DS + Online) Closed Date Wins is inferred from the plus sign and converging arrows.
- DS Committed SQOs appears in the calculation area without an unambiguous connector, so no direct relationship is asserted.
- The image does not explain the behavior or category meaning of the “General” and “Conv.” controls.
