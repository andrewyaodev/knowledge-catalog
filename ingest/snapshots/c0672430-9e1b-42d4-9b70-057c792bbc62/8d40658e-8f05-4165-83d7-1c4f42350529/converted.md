# Copilot Customer Journey Measurement Framework

## Visible text

- Customers hear about the brand through personal recommendations
- Customer tries to find help
- Initial BOT interaction begins
- AI hands over to a human support
- Issue handled by support engineer
- Capture feedback and improve
- Indicator of trust in Copilot, Ease of access & finding help
- Ease of start of a Copilot conversation, reaction time, navigation
- Quantification of Copilot effectiveness, % of self-serve resolutions, cost avoidance
- Signals training opportunities, scope for more self-serve content, systemic issues
- Issues resolved at the first attempt AI vs. human separately, qualitative feedback provides context and emotional lens alongside data
- 01
- Discovery & Access
- Active Users # and % (W/MAU)
- Conversations #
- Avg. conversations per User
- Repeated Users (30 days) # and %
- 02
- Copilot Entry
- First Token Render
- Last Token Render
- Handoff time
- Drop Rate
- 03
- Copilot Engagement
- Turns #
- Avg. turns per conversation #
- Avg. turns per user #
- Red/Green Bucket
- Successful Session Rate (SSR)
- Successful Sessions (SS) #
- 04
- Escalation & Handoff to Human
- Escalations #
- Escalation Rate per conv. %
- Avg. Escalation Rate per User
- ASTS**
- Escalations # & %
- Current Open Days
- Escalation # & % by Issue Type/Queue
- Chat Offered #
- Chat Accepted/Handled #
- SL Chat %
- Chat Abandoned %
- Shor Abandoned %
- Misroutes %
- Issue Type/SAP tree
- Ghost chats
- 05
- Resolution & Prevention
- Net Impact Rate %
- Net Impact Score
- User (Dis)Satisfaction Rate
- Customer Verbatim in 👎
- VOC
- CSAT/5-star avg.
- DSAT/1-2 scores avg.
- Sentiment Score
- Resolved Rate
- Resolved in 24h
- Achieve More %
- Achieve More CSAT
- Voice 360**
- digital
- human

## Structured relationships

### Nodes

- 01 Discovery & Access
- 02 Copilot Entry
- 03 Copilot Engagement
- 04 Escalation & Handoff to Human
- 05 Resolution & Prevention

### Connections

- 01 Discovery & Access → 02 Copilot Entry — journey sequence
- 02 Copilot Entry → 03 Copilot Engagement — journey sequence
- 03 Copilot Engagement → 04 Escalation & Handoff to Human — journey sequence
- 04 Escalation & Handoff to Human → 05 Resolution & Prevention — journey sequence

### Groups

- Journey context: Customers hear about the brand through personal recommendations; Customer tries to find help; Initial BOT interaction begins; AI hands over to a human support; Issue handled by support engineer; Capture feedback and improve
- Measurement callouts: Indicator of trust in Copilot, Ease of access & finding help; Ease of start of a Copilot conversation, reaction time, navigation; Quantification of Copilot effectiveness, % of self-serve resolutions, cost avoidance; Signals training opportunities, scope for more self-serve content, systemic issues; Issues resolved at the first attempt AI vs. human separately, qualitative feedback provides context and emotional lens alongside data
- 01 Discovery & Access measures: Active Users # and % (W/MAU); Conversations #; Avg. conversations per User; Repeated Users (30 days) # and %
- 02 Copilot Entry measures: First Token Render; Last Token Render; Handoff time; Drop Rate
- 03 Copilot Engagement measures: Turns #; Avg. turns per conversation #; Avg. turns per user #; Red/Green Bucket; Successful Session Rate (SSR); Successful Sessions (SS) #
- 04 Escalation measures: Escalations #; Escalation Rate per conv. %; Avg. Escalation Rate per User
- 04 ASTS** measures: Escalations # & %; Current Open Days; Escalation # & % by Issue Type/Queue
- 04 Chat measures: Chat Offered #; Chat Accepted/Handled #; SL Chat %; Chat Abandoned %; Shor Abandoned %; Misroutes %; Issue Type/SAP tree; Ghost chats
- 05 Impact measures: Net Impact Rate %; Net Impact Score; User (Dis)Satisfaction Rate; Customer Verbatim in 👎
- 05 Operational measures: VOC; CSAT/5-star avg.; DSAT/1-2 scores avg.; Sentiment Score; Resolved Rate; Resolved in 24h; Achieve More %; Achieve More CSAT; Voice 360**
- Interaction modes: digital; human

## Narrative

The framework follows a customer from discovery and help-seeking into a Copilot conversation, Copilot engagement, escalation and handoff to a person, and resolution or prevention. It pairs each stage with operational and experience measures. Early measures cover reach, usage, conversation entry, latency, handoff, and drop rate. Engagement measures quantify turns and successful sessions. Handoff measures cover escalation rates, open days, issue or queue distribution, and chat handling. Resolution measures combine net impact, satisfaction, verbatim feedback, CSAT and DSAT, sentiment, resolution speed, and “Achieve More” outcomes. Dotted regions labeled “digital” and “human” indicate that the journey crosses between automated and human-supported interactions.

## Uncertainty

- One chat metric is visibly rendered as “Shor Abandoned %”; it may be a truncated or misspelled form of “Short Abandoned %,” but the missing character is not supplied.
- The dotted “digital” and “human” region boundaries overlap stages, and their exact ownership rules are not explicitly defined.
- A tiny inset image at the lower-right is too small to read and is not transcribed.
- ASTS** and Voice 360** include double-asterisk markers, but no corresponding footnote text is visible.
