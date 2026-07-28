---
type: business-concept
title: Consumer Presales measurement model
description: Defines the interaction-to-order measurement funnel and the
  source-declared Consumer Presales metric meanings.
knowledge_id: consumer-presales:metrics
owner: Jack Constant
last_reviewed: 2026-07-28
tags:
  - consumer-presales
  - metrics
  - conversion
  - kpi
related:
  - consumer-presales:overview
  - consumer-presales:assisted-purchase
  - consumer-presales:pobo-rule
sources:
  - source:f9db7c98-8d32-4436-b61c-20f664b8a1de
  - source:fb7070b6-e447-4d46-8871-4611ed5cf837
aliases:
  - Consumer Presales KPI funnel
  - Consumer Presales KPI heatmap
---

# Consumer Presales measurement model

Consumer Presales performance is organized as a funnel from customer exposure and offered interactions through handled cases, sales prospects, assisted orders, revenue, and value outcomes.

## Funnel

`Impressions -> Offered (Queue) -> Handled -> Created Cases`

Created Cases split into **Sales Prospect** and **Non Sales Prospect**. Sales prospects feed two commercial paths:

- `Online Assisted Sales -> Online Assisted Revenue`
- `POBO Orders -> POBO Revenue`

These paths roll into **Total Orders**, with downstream **LTV**, **Total Revenue**, and **Total AOV** outcomes.

## Source-declared metric meanings

| Metric | Meaning |
| --- | --- |
| Offered (Queue) | Calls offered to vendor plus messaging offered to advocates. |
| Handled | Phone and chat cases handled by a human. |
| Avg. Handled Time | Phone-conversation duration or the time between first and last Live Engage message, measured in minutes. |
| Sales Prospect | Sales that the advocate believes are potential or future prospects where disposition is Sales or PreSales. |
| Service Level | Percentage of interactions or cases meeting a predefined service standard within a specified time frame. |
| Abandon Rate % | Percentage of inbound calls ended by the caller before reaching an agent or receiving service. |
| CSAT | Average 1-to-5 response to "How satisfied are you with this Microsoft Experience?" |
| 5 Scale Total Surveys | Count of surveys rated 1, 2, 3, 4, or 5. |
| POBO Orders | Total orders made through POBO sales. |
| POBO Revenue | Total revenue attributed to POBO sales. |
| Case Conversion Rate | Source-declared formula: Created Cases divided by Total Orders. |
| Sales Prospect Conversion | Source-declared formula: Sales Prospect divided by Total Orders. |

## Metric placement

- **Offered (Queue):** Service Level and Abandon Rate %.
- **Handled:** Avg. Handled Time.
- **Created Cases:** Case Creation Rate, No Contact Cases, No Contact %, Non Interactive Cases, Ghost Cases, and Escalation Count.
- **Sales Prospect:** Sales Prospect CSAT and Sales Prospect %.
- **Non Sales Prospect:** Non Sales Prospect % and Non Sales Prospect CSAT.
- **Online Assisted Sales:** AOV and LTV.
- **POBO Orders:** LTV, AOV, AOV Uplift, and AOV Assisted.

## Interpretation cautions

The source supplies formulas for Case Conversion Rate and Sales Prospect Conversion in numerator-over-total-orders order. Consumers should not silently invert or reinterpret those formulas without domain-owner review. The heatmap also uses SVA, CAI, APL, and CSDQ without defining them.
