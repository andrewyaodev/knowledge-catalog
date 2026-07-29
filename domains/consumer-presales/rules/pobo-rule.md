---
type: business-rule
title: POBO payment-handling boundary
description: States the payment-handling and population rule that governs
  Consumer Presales assisted purchases and POBO reporting.
knowledge_id: consumer-presales:pobo-rule
owner: Jack Constant
last_reviewed: 2026-07-28
tags:
  - consumer-presales
  - pobo
  - payment
  - privacy
related:
  - consumer-presales:overview
  - consumer-presales:assisted-purchase
  - consumer-presales:metrics
sources:
  - source:f9db7c98-8d32-4436-b61c-20f664b8a1de
aliases:
  - POBO payment rule
---

# POBO payment-handling boundary

Consumer Presales advocates may assist with product selection and cart creation, but they do not directly handle the customer's payment information.

## Rule

- The advocate creates and shares the cart.
- The customer enters payment details and completes the purchase.
- The source states that all Consumer sales use the Purchase On Behalf Of (POBO) process.

## BI implication

**POBO Orders** and **POBO Revenue** represent the assisted-sales population governed by this process. The DfC case must be fortified to the MSA/order so the interaction and commercial outcome can be tracked together.

This rule should be reviewed before a model includes a Consumer sale that was not completed through the source-described POBO path.
