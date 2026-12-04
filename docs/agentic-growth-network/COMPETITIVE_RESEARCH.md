# Competitive research: tools this replaces (checked 4 Dec 2026)

## Mass Planner → Jarvee (the tool Daniel used; confirmed by Daniel)
Windows desktop app (C#), registered on SourceForge July 2014. You entered logins for unlimited Facebook, Twitter, Pinterest and Google+ accounts. It scheduled posts, auto-joined groups, auto-commented and auto-followed/unfollowed. Paid one-off licence, with a trial.
- Mass Planner closed in 2017 after Instagram sent a cease-and-desist letter. It was rebranded/continued as Jarvee.
- Jarvee was reported permanently closed in September 2022, with no official reason given.
- Root cause: it automated logins and websites instead of using APIs, which led to bans, CAPTCHAs and legal action.

## Earlier all-in-one clients (2008–2012)
| Tool | Did | Fate |
|---|---|---|
| Digsby (free) | IM + Gmail/Hotmail/Yahoo/IMAP + Facebook/Twitter/MySpace/LinkedIn; post, reply, DM | Bought by Tagged 2011; last build July 2012 |
| Trillian Astra | IM + Facebook/Twitter/MySpace + email | Still exists; social features largely dropped |
| MySpace Marketing Manager | Auto friend-add / comment | Last version 3.21, Dec 2011 |

## Keep / drop
| Feature | Decision |
|---|---|
| Many accounts in one place, post everywhere | Keep: connectors + existing Ayrshare route |
| One inbox for replies/comments | Keep: `social_inbox` (new) |
| Scheduling | Keep: next (Ayrshare already supports `scheduleAt`) |
| Auto-follow/like/join/comment, storing main passwords | **Drop**: this is what killed Mass Planner/Jarvee |

Sources: sourceforge.net/projects/massplanner · alternativeto.net/software/mass-planner · proxyway.com/news/jarvee-shuts-down · softpedia.com (Digsby changelog) · Wikipedia (Trillian)
