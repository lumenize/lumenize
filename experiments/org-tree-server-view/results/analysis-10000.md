objects: 2026-11-27T15-36-28-546Z-10000-0 (ORD), 2026-11-27T15-36-28-546Z-10000-1 (EWR); unjoined calls: 0

| n | what | arm | cpu ms per rep | across objects | wall ms per rep |
|---|---|---|---|---|---|
| 10000 | rebuild | tables | 39.5 | 38.7–40.3 | 41.7 |
| 10000 | rebuild | s3cur | 141 | 134–147 | 147 |
| 10000 | rebuild | s1written | 168 | 164–171 | 169 |
| 10000 | perm | s3sql | 0.208 | 0.188–0.227 | 0.211 |
| 10000 | subtree | view-mid | 0.004 | 0.004–0.005 | 0.004 |
| 10000 | subtree | view-root | 1.42 | 1.18–1.67 | 1.44 |
| 10000 | perm | view | 0.001 | 0.001–0.001 | 0.001 |
| 10000 | subtree | s3sql-mid | 0.158 | 0.146–0.170 | 0.163 |
| 10000 | subtree | s3sql-root | 109 | 106–112 | 111 |
| 10000 | perm | s1sql | 0.146 | 0.144–0.148 | 0.153 |
| 10000 | rebuild | s3written | 260 | 257–262 | 263 |
| 10000 | rebuild | s1cur | 77.0 | 71.0–83.0 | 77.0 |

| n | rebuild, cold | cpu ms | wall ms | samples |
|---|---|---|---|---|
| 10000 | s3written | 262 | 351 | 10 |
| 10000 | s1written | 183 | 256 | 10 |
| 10000 | s3cur | 136 | 212 | 10 |
| 10000 | tables | 45.5 | 126 | 10 |
| 10000 | s1cur | 71.5 | 148 | 10 |

rows written, 2026-11-27T15-36-28-546Z-10000-0: {"seq":1795793788547332,"tables":{"createNode":3,"setPermission (new)":2,"setPermission (tier)":1,"relabelNode":1,"reparentNode":3,"revokePermission":1},"S3":{"createNode":9,"setPermission (new)":4,"setPermission (tier)":5,"relabelNode":5,"reparentNode":11,"revokePermission":5},"S1":{"createNode":4,"setPermission (new)":5,"setPermission (tier)":5,"relabelNode":5,"reparentNode":5,"revokePermission":5},"workerMs":393,"workerColo":"IAD"}

rows written, 2026-11-27T15-36-28-546Z-10000-1: {"seq":1795793788547665,"tables":{"createNode":3,"setPermission (new)":2,"setPermission (tier)":1,"relabelNode":1,"reparentNode":3,"revokePermission":1},"S3":{"createNode":9,"setPermission (new)":4,"setPermission (tier)":5,"relabelNode":5,"reparentNode":11,"revokePermission":5},"S1":{"createNode":4,"setPermission (new)":5,"setPermission (tier)":5,"relabelNode":5,"reparentNode":5,"revokePermission":5},"workerMs":257,"workerColo":"IAD"}
