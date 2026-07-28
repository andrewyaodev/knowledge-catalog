---
type: business-rule
title: TP&D Entitlement and Case Validation
description: A case must be evaluated for a valid partner entitlement, eligible
  workload and scenario, sufficient request information, and fit with the
  requested service type before fulfillment.
knowledge_id: partner-enablement:tpd-entitlement-case-validation
owner: Vivian Luo
last_reviewed: 2026-07-28
tags:
  - partner-enablement
  - tpd
  - entitlement
  - case
related:
  - partner-enablement:technical-presales-deployment-service
  - partner-enablement:tpd-case-lifecycle
sources:
  - source:d250a55d-dddf-4149-b6ce-bc7b5af8ff20
  - source:cc24aeb6-222f-424f-aab8-20ca76de4034
aliases:
  - TP&D case acceptance rule
---

# TP&D Entitlement and Case Validation

A TP&D case must pass business validation before technical fulfillment.

## Acceptance rule

The request can proceed only when the partner has a valid entitlement, the workload and scenario are eligible, the request contains enough information to understand its objective and scope, and the requested help fits the selected technical presales or deployment service type.

## Validation outcomes

- **Accept:** validation succeeds and the case can be assigned and matched.
- **Return for information:** required details are missing or unclear and can be supplemented.
- **Reject:** the entitlement, workload, scenario, or service fit is invalid.
- **Redirect:** the need is valid but belongs to another governed service boundary.

Internal team assignments are routing details, not case-validity rules. Program-specific benefits, advisory-hour amounts, and eligibility tables are time-sensitive reference data and should be used only after an accountable reviewer confirms their validity and effective date.
