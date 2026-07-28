---
type: business-concept
title: Consumer Presales
description: Defines the Consumer Presales business boundary, participants,
  systems, and connection between customer interactions and assisted sales.
knowledge_id: consumer-presales:overview
owner: Jack Constant
last_reviewed: 2026-07-28
tags:
  - consumer-presales
  - assisted-sales
  - customer-interaction
related:
  - consumer-presales:metrics
  - consumer-presales:assisted-purchase
  - consumer-presales:escalation-transfer
  - consumer-presales:pobo-rule
sources:
  - source:f9db7c98-8d32-4436-b61c-20f664b8a1de
aliases:
  - Consumer Pre-Sales
  - LSS Presales
---

# Consumer Presales

Consumer Presales assists non-commercial customers who initiate phone or messaging conversations through Microsoft web properties such as Microsoft.com and Surface.com and want help purchasing Microsoft products.

## Participants and channels

- A **customer** initiates a phone or messaging interaction.
- An **advocate** greets the customer, identifies the need, records the interaction, and either routes the customer to support or assists with a purchase.
- **Bots** and advocates contribute to the offered interaction queue; handled interactions are the human-handled phone and chat cases.

## Core systems

- **Dynamics for Consumer (DfC)** is the CRM used to create and manage customer cases.
- **Microsoft Store Account (MSA)** identifies the customer for store purchases and is used to create and share assisted carts.
- When an existing MSA is found, the advocate links it to the DfC case.

## Core terms

- **Fortification** is the linkage of a DfC case to the MSA/order so the interaction and resulting purchase can be measured together.
- **Purchase On Behalf Of (POBO)** is the assisted purchase process in which the advocate prepares the cart but the customer enters payment details and completes payment.
- **Issue Resolution Classification (IRC)** records the action taken by the advocate to resolve the customer's issue.
- **Part B** fields in DfC provide additional interaction detail; the source identifies `UDPMLGCS.vwDimServiceRequestEntityCAPS` as the location of those details.

## Domain boundary

Consumer Presales covers the assisted interaction and purchase path. Technical and billing support needs are transferred to specialist teams. Unresolved website or shipment issues can leave the domain through external escalation.
