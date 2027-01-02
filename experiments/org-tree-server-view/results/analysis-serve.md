objects: 2026-11-27T16-39-01-455Z-1000-0 (IAD), 2026-11-27T16-39-01-455Z-1000-1 (ORD), 2026-11-27T16-39-01-455Z-10000-0 (EWR), 2026-11-27T16-39-01-455Z-10000-1 (EWR); unjoined calls: 0

| n | what | arm | cpu ms per rep | across objects | wall ms per rep |
|---|---|---|---|---|---|
| 1000 | serve | first-memory | 3.16 | 2.96–3.36 | 3.16 |
| 1000 | serve | first-memrows | 6.35 | 5.19–7.50 | 6.37 |
| 1000 | serve | first-query-node | 18.5 | 16.0–21.0 | 20.7 |
| 1000 | serve | change-memory | 3.16 | 2.89–3.42 | 3.24 |
| 1000 | serve | change-query | 0.082 | 0.073–0.090 | 0.083 |
| 1000 | serve | first-query-cur | 15.9 | 14.6–17.3 | 16.1 |
| 10000 | serve | first-memory | 43.8 | 41.0–46.5 | 57.4 |
| 10000 | serve | first-memrows | 79.5 | 77.0–82.0 | 130 |
| 10000 | serve | first-query-node | 194 | 188–199 | 259 |
| 10000 | serve | change-memory | 38.8 | 36.5–41.0 | 52.8 |
| 10000 | serve | first-query-cur | 185 | 182–187 | 252 |
| 10000 | serve | change-query | 0.093 | 0.087–0.099 | 0.101 |

| n | rebuild, cold | cpu ms | wall ms | samples |
|---|---|---|---|---|

rows written, 2026-11-27T16-39-01-455Z-1000-0: {"seq":1795797541456127,"tables":{"createNode":3,"setPermission (new)":2,"setPermission (tier)":1,"relabelNode":1,"reparentNode":3,"revokePermission":1},"S3":{"createNode":9,"setPermission (new)":4,"setPermission (tier)":5,"relabelNode":5,"reparentNode":11,"revokePermission":5},"S1":{"createNode":4,"setPermission (new)":5,"setPermission (tier)":5,"relabelNode":5,"reparentNode":5,"revokePermission":5},"workerMs":49,"workerColo":"IAD"}

rows written, 2026-11-27T16-39-01-455Z-1000-1: {"seq":1795797541456259,"tables":{"createNode":3,"setPermission (new)":2,"setPermission (tier)":1,"relabelNode":1,"reparentNode":3,"revokePermission":1},"S3":{"createNode":9,"setPermission (new)":4,"setPermission (tier)":5,"relabelNode":5,"reparentNode":11,"revokePermission":5},"S1":{"createNode":4,"setPermission (new)":5,"setPermission (tier)":5,"relabelNode":5,"reparentNode":5,"revokePermission":5},"workerMs":72,"workerColo":"IAD"}

rows written, 2026-11-27T16-39-01-455Z-10000-0: {"seq":1795797541456377,"tables":{"createNode":3,"setPermission (new)":2,"setPermission (tier)":1,"relabelNode":1,"reparentNode":3,"revokePermission":1},"S3":{"createNode":9,"setPermission (new)":4,"setPermission (tier)":5,"relabelNode":5,"reparentNode":11,"revokePermission":5},"S1":{"createNode":4,"setPermission (new)":5,"setPermission (tier)":5,"relabelNode":5,"reparentNode":5,"revokePermission":5},"workerMs":276,"workerColo":"IAD"}

rows written, 2026-11-27T16-39-01-455Z-10000-1: {"seq":1795797541456495,"tables":{"createNode":3,"setPermission (new)":2,"setPermission (tier)":1,"relabelNode":1,"reparentNode":3,"revokePermission":1},"S3":{"createNode":9,"setPermission (new)":4,"setPermission (tier)":5,"relabelNode":5,"reparentNode":11,"revokePermission":5},"S1":{"createNode":4,"setPermission (new)":5,"setPermission (tier)":5,"relabelNode":5,"reparentNode":5,"revokePermission":5},"workerMs":295,"workerColo":"IAD"}
