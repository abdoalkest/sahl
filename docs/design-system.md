# Design system

`styles/tokens.css` holds the palette, scale and semantic styles: white foundations, green primary actions, orange accents, IBM Plex Sans Arabic and Inter. Use logical spacing and positioning. Mirror forward arrows, never non-directional symbols. Pair status color with a readable label. Keep hover motion optional and respect reduced motion.

Open `/design` in dev mode to inspect buttons, form controls, cards, badges, tabs, a table, states and a native modal. The specimen contains no marketplace inventory. Change language with the language switch to see both reading directions.

## Shells

| Shell | Navigation and purpose |
| --- | --- |
| Public | Logo, primary links, language and account entry points, main content, policy and service footer. The home reads offers, rides, homes and study spots from PostgreSQL. |
| Student | Account and verification; rides, housing requests, saved study spots, offer orders and saved items. |
| Driver | Profile, verification, vehicles, rides and incoming ride requests. |
| Property owner | Account and documents, listing management, incoming housing requests. |
| Business owner | Verification, offers, offer orders, pickup and delivery, reporting. No menus; study spots are discovery only. |
| Admin | Verification, user and service management, complaints, content, transactional reporting and audit. |

A dashboard layout is not permission enforcement. The development-only shells show no records and do not implement private operations. Production role routes must use authenticated endpoints with server-side permission and ownership checks before they are enabled.
